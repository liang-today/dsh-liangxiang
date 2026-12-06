import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { resolveBackendConfig } from '../src/backend/config.ts'
import { openBackendStore } from '../src/backend/store.ts'
import { LiangxiangBackendService } from '../src/backend/service.ts'
import { TheaterBoxOffice } from '../src/backend/theater.ts'
import { RadioSelectionWorker } from '../src/backend/radio-selection.ts'
import { radioDay, radioTimes } from '../src/backend/radio-editions.ts'
import { marketForClient } from '../src/shared/market-v1.ts'
import { MARKET_CAPPED_RULE_VERSION } from '../src/domain/market.ts'
import { parseTheaterWallet, TICKET_VALID_MS } from '../src/shared/theater.ts'
import catalog from '../src/backend/theater-catalog.json' with {type:'json'}
import { createMutableClock } from './helpers/backend.ts'

const cleanups: Array<() => void> = []
afterEach(() => { for (const close of cleanups.splice(0).reverse()) close() })
const start = Date.parse('2026-12-07T15:00:00+08:00')
const day = radioDay(start)
const { cutoff, midnight } = radioTimes(day)
const first = catalog.programs[0]!
const order = (id: string, price: number) => ({ program: first.id, version: first.sha256, price, request_id: id })
const submit = (id: string, price: number) => ({ action: 'submit', day, edition: true,
  nickname: '茶茶', message: '茶泡好了，来开梁。', request_id: id, price })
function accounts() {
  const dir = mkdtempSync(join(tmpdir(), 'liangxiang-community-studio-'))
  cleanups.push(() => rmSync(dir, {recursive: true, force: true}))
  const config = resolveBackendConfig({ LIANGXIANG_BACKEND_DB: join(dir,'ledger.sqlite'), LIANGXIANG_STARTER_INCENSE:'0', LIANGXIANG_ADMISSION_INVENTORY_TARGET:'0' })
  const clock = createMutableClock(start)
  const connect = () => {
    const store = openBackendStore(config.databasePath)
    cleanups.push(() => store.close())
    const service = new LiangxiangBackendService({ store, config, clock, communityMarkets:true })
    const desk = new TheaterBoxOffice(store.database, { ledger:service.studioFunds() }, { editor:'', day:radioDay, now:clock.now, scheduled:true })
    return { store, service, desk }
  }
  const session = connect()
  const seed = (owner:string, carried:number) => {
    session.service.bootstrap(owner)
    // Model an already accumulated opening balance, independent of today's mint quota.
    session.store.database.prepare('UPDATE incense_wallet SET available=? WHERE installation_id=?').run(carried, owner)
  }
  const personal = (id:string) => session.service.dailyState(id).authoritative_personal_state
  return { ...session, connect, seed, clock, personal }
}

it('uses the cumulative community wallet and rejects uninitialized, legacy and insufficient wallets', () => {
  const { service, desk } = accounts()
  expect(() => desk.state('missing')).toThrow('社区香火钱包')
  service.dailyState('legacy', start, false)
  expect(() => desk.state('legacy')).toThrow('社区香火钱包')
  service.bootstrap('newcomer')
  expect(parseTheaterWallet(desk.forClient(desk.state('newcomer',start),true))).toMatchObject({ funding:'community', balance:0, prices:{film:20_000,radio:50_000} })
  expect(() => desk.order('newcomer',order('order-unfunded',20_000),start)).toThrow('不足')
  expect(desk.state('newcomer').tickets).toEqual([])
})

it.each([[99_999,20_000,50_000],[100_000,20_000,50_000],[100_001,20_000,50_001],[200_001,20_001,100_001],[10_000_000,1_000_000,5_000_000]])(
  'prices actual stock %i including outstanding market positions', (stock,film,radio) => {
    const f = accounts(); f.seed('owner',stock)
    const state = f.service.marketState('owner'), daily=state.market!
    expect(daily.rule_version).toBe(MARKET_CAPPED_RULE_VERSION)
    expect(marketForClient(state,false).market?.batches[2]?.status).toBe('open')
    expect(f.service.setMarketPosition('owner',{ market_id:daily.id,batch:1,side:'long',amount:10_000,request_id:'market-studio-01' }).accepted).toBe(true)
    const quota=f.personal('owner').quota
    expect(f.desk.state('owner')).toMatchObject({balance:stock-10_000,prices:{film,radio}})
    expect(f.desk.order('owner',order('order-first-edition',film),start).balance).toBe(stock-10_000-film)
    expect(f.personal('owner')).toMatchObject({quota,wallet:{available_incense:stock-10_000-film,frozen_incense:10_000}})
  })

it('reuses receipts across connections, lost responses and expiry; only a new confirmed order renews', () => {
  const f=accounts(); f.seed('owner',1_000_000)
  const other=f.connect(), buy=order('order-00000001',100_000)
  const sale=f.desk.order('owner',buy,start)
  expect(sale.tickets).toHaveLength(1)
  expect(other.desk.order('owner',buy,start+1)).toMatchObject({tickets:sale.tickets,balance:900_000})
  expect(other.desk.order('owner',order('order-00000002',100_000),start+2).tickets).toEqual(sale.tickets)
  expect(()=>other.desk.order('owner',{...buy,price:1},start+2)).toThrow('单号')
  const end=start+TICKET_VALID_MS
  expect(other.desk.order('owner',buy,end+1).balance).toBe(900_000)
  expect(()=>other.desk.order('owner',order('order-new-version',100_000),end+2)).toThrow('票价')
  expect(other.desk.order('owner',order('order-renew-000',90_000),end+2)).toMatchObject({balance:810_000})
  expect(f.desk.state('owner').tickets).toHaveLength(2)
  expect(f.store.database.prepare("SELECT COUNT(*) n FROM incense_wallet_entry WHERE kind='studio_ticket'").get()?.n).toBe(2)
})

it('shares one reserve per author, releases only the last withdrawal and atomically rolls back partial orders', () => {
  const f=accounts(); f.seed('owner',100_001)
  const issue=submit('radio-reserve-01',50_001)
  const a=f.desk.broadcast('owner',issue,start)
  const b=f.desk.broadcast('owner',submit('radio-reserve-02',50_001),start)
  expect(f.connect().desk.broadcast('owner',issue,start).balance).toBe(50_000)
  const cancel=(id:string) => f.desk.broadcast('owner',{action:'cancel',day,id},start)
  expect(cancel(a.radio!.own!.id).balance).toBe(50_000)
  expect(cancel(b.radio!.own!.id).balance).toBe(100_001)
  expect(cancel(b.radio!.own!.id).balance).toBe(100_001)
  f.store.database.exec("CREATE TRIGGER fail_test_sale BEFORE INSERT ON ticket BEGIN SELECT RAISE(ABORT,'injected receipt failure'); END")
  expect(()=>f.desk.order('owner',order('sale-rollback-test',20_000),start)).toThrow('injected receipt failure')
  expect(f.personal('owner').wallet?.available_incense).toBe(100_001)
  expect(f.store.database.prepare("SELECT COUNT(*) n FROM incense_wallet_entry WHERE kind='studio_ticket'").get()?.n).toBe(0)
})

it('returns each author only their own submissions and publishes nothing before actual airing', () => {
  const f=accounts()
  f.seed('author-a',100_000)
  f.seed('author-b',100_000)
  const first=f.desk.broadcast('author-a',submit('radio-private-first',50_000),start)
  f.desk.broadcast('author-b',{...submit('radio-private-second',50_000),nickname:'小鲤',message:'在这里等你'},start)
  f.clock.set(cutoff)
  f.desk.editions!.pick(day,2,f.desk.editions!.review(day).revision)
  const wallet=f.desk.forClient(f.desk.state('author-a',cutoff),true)
  expect(wallet.radio!.round!.submissions).toEqual(first.radio!.round!.submissions)
  expect(wallet.radio!.queue).toEqual([])
  expect(JSON.stringify(wallet.radio)).not.toContain('在这里等你')
  expect(f.desk.liveBroadcast(cutoff)).toBeNull()
  const injected={id:'test-other',status:'pending',nickname:'小鲤',message:'未公开的原稿'}
  const fromOlderServer={...wallet,radio:{...wallet.radio,editor:true,queue:[injected],review:{candidates:[injected]},
    round:{...wallet.radio!.round,choice:2},own:{...wallet.radio!.own,owner:'test-account'}}}
  const projected=parseTheaterWallet(fromOlderServer)
  expect(projected.radio).toEqual(wallet.radio)
})

it('settles once at first actual airing, returns the other holds, and preserves market freezes across worker restarts', async () => {
  const f=accounts(); f.seed('winner',100_000); f.seed('other',200_000)
  const before=f.service.marketState('winner')
  f.service.setMarketPosition('winner',{market_id:before.market!.id,batch:1,side:'long',amount:40_000,request_id:'market-boxoffice'})
  const accepted=f.desk.broadcast('winner',submit('radio-first-winner',50_000),start)
  f.desk.broadcast('winner',submit('radio-second-winner',50_000),start)
  f.desk.broadcast('other',submit('radio-second-author',100_000),start)
  expect(accepted.balance).toBe(10_000)
  expect(()=>f.desk.order('winner',order('order-beyond-available',20_000),start)).toThrow('不足')
  expect(f.service.vote('winner',{case_id:before.market!.case_id,vote_type:'up',request_id:'vote-after-hold',count:5}).result.status).toBe('accepted')
  const api={select:vi.fn(async()=>1),notify:vi.fn(async()=>{})}
  const reopened=f.connect(), editor=new RadioSelectionWorker(reopened.desk.editions!,api,null)
  f.clock.set(cutoff); await editor.tick()
  expect(api.notify).toHaveBeenCalledOnce()
  f.clock.set(midnight); await editor.tick()
  expect(f.desk.liveBroadcast(midnight)).toBeNull()
  f.desk.editions!.finishDue(()=>true)
  expect(f.service.studioFunds().read('other').available_incense).toBe(200_000)
  expect(f.desk.state('winner').radio!.paid).toBe(0)
  f.desk.editions!.finishDue(()=>false)
  reopened.desk.editions!.finishDue(()=>false)
  expect(f.desk.liveBroadcast(midnight)?.message).toBe('茶茶：茶泡好了，来开梁。')
  expect(f.desk.state('winner').radio).toMatchObject({paid:50_000, own:{number:1,status:'aired'}})
  const activity=f.store.database.prepare("SELECT kind,available_delta,frozen_delta FROM incense_wallet_entry WHERE installation_id='winner' AND kind LIKE 'studio_%' ORDER BY created_at").all()
  expect(activity).toEqual([{kind:'studio_reserve',available_delta:-50_000,frozen_delta:50_000},{kind:'studio_air',available_delta:0,frozen_delta:-50_000}])
})

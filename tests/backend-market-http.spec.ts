import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerResponse } from 'node:http'
import { TheaterBoxOffice } from '../src/backend/theater.ts'
import { RehearsalTheater } from '../src/backend/rehearsal-theater.ts'
import { LEGACY_PROGRAMS, type TheaterWallet } from '../src/shared/theater.ts'
import { createBackendHttpApi, type BackendHttpOptions } from '../src/backend/http.ts'
import { generateCommunityKeypair, signRequest, type CommunityKeypair } from '../src/host/community-keys.ts'
import { DEVICE_HEADER, INSTALLATION_HEADER, PUBLIC_KEY_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, WALLET_CAPABILITY_HEADER, WALLET_CAPABILITY_VERSION } from '../src/shared/backend-v1.ts'
import { parseMarketState, parseMarketStreamEvent, type MarketStreamEvent } from '../src/shared/market-v1.ts'
import { createBackendFixture } from './helpers/backend.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.useRealTimers(); vi.restoreAllMocks() })
const START = Date.UTC(2026, 7, 16, 1)
async function setup(signed = false, singlePool = false, theater?: RehearsalTheater | 'community', theaterPractices?: BackendHttpOptions['theaterPractices']) {
  const fixture = createBackendFixture({}, START, singlePool)
  const boxOffice = theater === 'community' ? new TheaterBoxOffice(fixture.store.database, { ledger:fixture.service.studioFunds() }) : theater
  const api = createBackendHttpApi({ service: fixture.service, store: fixture.store, ...(boxOffice ? {theater:boxOffice} : {}), ...(theaterPractices && {theaterPractices}),
    voteRateLimitPerMinute: 0, allowUnsigned: !signed, log: () => undefined })
  await new Promise<void>(resolve => api.server.listen(0, '127.0.0.1', resolve))
  const address = api.server.address()
  if (address === null || typeof address === 'string') throw new Error('no HTTP listener')
  const base = `http://127.0.0.1:${address.port}`
  cleanups.push(async () => {
    await new Promise<void>(resolve => api.server.close(() => resolve()))
    api.reset()
    fixture.close()
  })
  const enroll = (fingerprint: string, incense = 0): CommunityKeypair => {
    const key = generateCommunityKeypair(fingerprint)
    fixture.store.upsertIdentity({ installation_id: key.installationId, public_key: key.publicKey,
      device_fingerprint: fingerprint, created_at: START, last_seen_at: START })
    fixture.grantIncense(key.installationId, incense)
    return key
  }
  return { ...fixture, api, base, enroll }
}
function headers(id: string | CommunityKeypair, method = 'GET', path = '/v1/market', body = ''): Record<string, string> {
  if (typeof id === 'string') return { [INSTALLATION_HEADER]: id, [WALLET_CAPABILITY_HEADER]: WALLET_CAPABILITY_VERSION, 'content-type': 'application/json' }
  const timestamp = Date.now()
  return { [WALLET_CAPABILITY_HEADER]: WALLET_CAPABILITY_VERSION, [INSTALLATION_HEADER]: id.installationId, [PUBLIC_KEY_HEADER]: id.publicKey,
    [TIMESTAMP_HEADER]: String(timestamp), [DEVICE_HEADER]: id.deviceFingerprint ?? '',
    [SIGNATURE_HEADER]: signRequest({ privateKeyPem: id.privateKeyPem, method, path,
      timestamp, body, installationId: id.installationId }), 'content-type': 'application/json' }
}
async function firstEvent(base: string, identity: string | CommunityKeypair, capabilities: Record<string, string> = {}): Promise<{ event: MarketStreamEvent, cancel: () => void }> {
  const controller = new AbortController()
  const response = await fetch(`${base}/v1/events`, { headers: { ...headers(identity, 'GET', '/v1/events'), ...capabilities }, signal: controller.signal })
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/event-stream')
  const reader = response.body!.getReader()
  let buffer = ''
  for (let i = 0; i < 20; i += 1) {
    const { value, done } = await reader.read()
    if (done) throw new Error('stream ended before first state')
    buffer += new TextDecoder().decode(value)
    const payload = buffer.split('\n').find(line => line.startsWith('data: '))
    if (payload !== undefined && buffer.includes('\n\n')) {
      return { event: parseMarketStreamEvent(JSON.parse(payload.slice(6))), cancel: () => { controller.abort(); void reader.cancel().catch(() => undefined) } }
    }
  }
  throw new Error('stream did not send a bounded initial state')
}

describe('market HTTP authority and cloud stream', () => {
  it('authenticates paid studio routes, requires current quotes, and debits the same market wallet', async () => {
    const practice=new RehearsalTheater(':memory:',100_000)
    cleanups.push(async()=>{practice.close()})
    const h=await setup(true,true,'community',[{id:'whale',label:'试演钱包',desk:practice}]), actor=h.enroll('community-media')
    const path='/v1/theater', post=path+'/order'
    const priced={'x-liangxiang-theater-catalog':'1','x-liangxiang-theater-pricing':'1'}
    expect((await fetch(h.base+path)).status).toBe(401)
    expect((await fetch(h.base+path,{headers:headers(actor,'GET',path)})).status).toBe(412)
    const forged=path+'?practice=whale'
    expect((await fetch(h.base+forged,{headers:{...headers(actor,'GET',forged),...priced}})).status).toBe(400)
    h.store.database.prepare('UPDATE incense_wallet SET available=? WHERE installation_id=?').run(100_001,actor.installationId)
    const state = await (await fetch(h.base+path,{headers:{...headers(actor,'GET',path),...priced}})).json() as TheaterWallet
    expect(state.funding).toBe('community')
    expect(state.practices).toBeUndefined()
    const film=state.catalog!.programs[0]!
    const body=JSON.stringify({program:film.id,version:film.sha256,price:20_000,request_id:'community-http-sale'})
    const buy=()=>fetch(h.base+post,{method:'POST',headers:{...headers(actor,'POST',post,body),...priced},body})
    const results=await Promise.all([buy(),buy()])
    for (const res of results) {expect(res.status).toBe(200);expect((await res.json()).balance).toBe(80_001)}
    expect(h.service.marketState(actor.installationId).wallet.available_incense).toBe(80_001)
  })

  it('keeps storage diagnostics and invalid submission bodies out of public studio errors', async () => {
    const theater=new RehearsalTheater(':memory:')
    try {
      const h=await setup(false,true,theater)
      vi.spyOn(theater,'state').mockImplementationOnce(()=>{throw Error('fixture-internal-storage-detail')})
      const state=await fetch(h.base+'/v1/theater',{headers:headers('studio-test-author')})
      expect(state.status).toBe(503)
      expect((await state.json()).error).toEqual({code:'internal_error',message:'暂时无法处理，请稍后再试。'})
      const res=await fetch(h.base+'/v1/theater/radio',{method:'POST',headers:headers('studio-test-author'),body:'{"message": fixture-draft-text}'})
      expect(res.status).toBe(400)
      expect((await res.json()).error.message).toBe('请重新确认请求。')
    } finally {theater.close()}
  })

  it('signs the selected trial wallet, rejects unknown fixtures and keeps the original purse separate',async()=>{
    const original=new RehearsalTheater(':memory:',100_000_000), practice=new RehearsalTheater(':memory:',100_001)
    try {
      const h=await setup(true,true,original,[{id:'above',label:'临界',desk:practice}])
      const actor=h.enroll('practice-subwallet'), path='/v1/theater?practice=above'
      const cap={'x-liangxiang-theater-catalog':'1','x-liangxiang-theater-pricing':'1'}
      const get=(target:string,signed=target)=>fetch(h.base+target,{headers:{...headers(actor,'GET',signed),...cap}})
      expect(await (await get(path)).json()).toMatchObject({balance:100_001,prices:{film:20_000,radio:50_001}})
      expect((await get(path,'/v1/theater')).status).toBe(401)
      expect((await get('/v1/theater?practice=absent')).status).toBe(400)
      expect((await get(path+'&practice=above')).status).toBe(400)
      expect(await (await get('/v1/theater')).json()).toMatchObject({balance:100_000_000,tickets:[]})
    } finally {original.close();practice.close()}
  })
  it('keeps large trial purchases private and exact under simultaneous signed retries', async () => {
    const theater = new RehearsalTheater(':memory:')
    try {
      const h = await setup(true, true, theater)
      const actors = [h.enroll('theater-high-a',100),h.enroll('theater-high-b',100)]
      const balances = actors.map(a => h.service.marketState(a.installationId).wallet)
      const path = '/v1/theater/order'
      for (const [wave,program] of LEGACY_PROGRAMS.entries()) {
        const responses = await Promise.all(Array.from({length:32},(_,index) => {
          const actor = actors[Math.floor(index/2)%2]!
          const body = JSON.stringify({program:program.id,version:program.sha256,price:wave===0 ? 10_000_000 : 9_000_000,
            request_id:'order-' + program.id + '-' + Math.floor(index/8)%2})
          return fetch(h.base + path,{method:'POST',headers:headers(actor,'POST',path,body),body})
        }))
        expect(responses.every(res => res.status === 200)).toBe(true)
      }
      const tickets = new Set<string>()
      for (const [i,actor] of actors.entries()) {
        const res = await fetch(h.base+'/v1/theater',{headers:headers(actor,'GET','/v1/theater')})
        const wallet = await res.json() as TheaterWallet
        expect(wallet.balance).toBe(81_000_000)
        expect(wallet.tickets).toHaveLength(2)
        for (const t of wallet.tickets) tickets.add(t.id)
        expect(h.service.marketState(actor.installationId).wallet).toEqual(balances[i])
      }
      expect(tickets.size).toBe(4)
      const ordinary = await setup(true)
      expect((await fetch(ordinary.base+'/v1/theater')).status).toBe(404)
    } finally {theater.close()}
  })

  it('negotiates the daily pool separately for simultaneous signed modern and legacy event subscribers', async () => {
    const h = await setup(true, true)
    const user = h.enroll('pool-protocol-owner', 100)
    const oldStream = await firstEvent(h.base, user)
    try {
      const modern = await firstEvent(h.base, user, {'x-liangxiang-market-schedule':'liangxiang-market-single-v1'})
      try {
        expect(oldStream.event.market_state?.market?.batches.map(b => b.status)).toEqual(['void','void','open'])
        expect(oldStream.event.market_state?.market?.id).toEqual(modern.event.market_state?.market?.id)
        expect(modern.event.market_state?.market?.batches).toHaveLength(1)
        expect(oldStream.event.market_state?.wallet).toEqual(modern.event.market_state?.wallet)
      } finally { modern.cancel() }
    } finally { oldStream.cancel() }
  })
  it('shares the revised daily pool with a signed 2.0.0 evening wallet at the same business instant', async () => {
    const h = await setup(true, true)
    const modern = h.enroll('new-pool-observer', 6000), legacy = h.enroll('old-pool-trader', 6000)
    const schedule = {'x-liangxiang-market-schedule':'liangxiang-market-single-v1'}
    const read = async (who:CommunityKeypair, native:boolean) => parseMarketState(await (await fetch(h.base+'/v1/market',
      {headers:{...headers(who),...(native ? schedule : {})}})).json())
    const before = await read(modern,true)
    async function order(who:CommunityKeypair, native:boolean, amount:number) {
      const path='/v1/market/position'
      const body=JSON.stringify({market_id:before.market!.id,batch:native ? 1 : 3,side:native ? 'long':'short',
        amount,request_id:'paired-'+(native ? 'new':'old')+'-'+amount})
      const reply=await fetch(h.base+path,{method:'POST',headers:{...headers(who,'POST',path,body),...(native ? schedule : {})},body})
      expect((await reply.json()).accepted).toBe(true)
    }
    await order(modern,true,1000)
    await order(legacy,false,500)
    const first=await read(modern,true)
    await order(legacy,false,5000)
    const current=await read(modern,true), compatible=await read(legacy,false)
    expect(current.wallet).toEqual(first.wallet)
    expect(current.server_time).toBe(first.server_time)
    expect(current.market!.revision!).toBeGreaterThan(first.market!.revision!)
    expect(compatible.market!.revision).toBe(current.market!.revision)
    expect(current.market!.batches[0]).toMatchObject({long_incense:1000,short_incense:5000,position:{side:'long',amount:1000}})
    expect(compatible.market!.batches[2]).toMatchObject({long_incense:1000,short_incense:5000,position:{side:'short',amount:5000}})
  })

  it('refreshes a same-case initial frame after a business-clock cutoff within one wall second', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const h = await setup()
    for (const id of ['cutoff-owner-a', 'cutoff-owner-b']) h.grantIncense(id, 100)
    const market = h.service.marketState('cutoff-owner-a').market!
    for (const [index, id] of ['cutoff-owner-a', 'cutoff-owner-b'].entries()) {
      h.service.setMarketPosition(id, { market_id: market.id, batch: 1,
        side: index === 0 ? 'long' : 'short', amount: 10, request_id: `cutoff-${index}` })
    }
    const before = await firstEvent(h.base, 'cutoff-owner-a')
    h.clock.advance(2 * 60 * 60 * 1000)
    h.service.tick()
    const after = await firstEvent(h.base, 'cutoff-owner-b')
    expect(after.event.server_time).toBe(h.clock.now())
    expect(after.event.market_state?.server_time).toBe(after.event.server_time)
    expect(after.event.market_state?.market?.batches[0]?.status).toBe('locked')
    before.cancel(); after.cancel()
  })

  it('destroys a persistently blocked socket after the bounded recovery window', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    const h = await setup()
    let response: ServerResponse | undefined
    h.api.server.prependListener('request', (req, res) => {
      if (req.url !== '/v1/events') return
      response = res
      const write = res.write.bind(res)
      res.write = ((text: string) => { write(text); return false }) as typeof res.write
    })
    const subscription = await firstEvent(h.base, 'blocked-stream-owner')
    await vi.advanceTimersByTimeAsync(24_000)
    expect(response?.destroyed).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(response?.destroyed).toBe(true)
    subscription.cancel()
  })

  it('keeps a backpressured connection alive and sends the latest private state after drain', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    const h = await setup()
    const writes: string[] = []
    let response: ServerResponse | undefined
    h.api.server.prependListener('request', (req, res) => {
      if (req.url !== '/v1/events') return
      response = res
      const write = res.write.bind(res)
      res.write = ((text: string) => {
        writes.push(text)
        const result = write(text)
        return writes.length === 1 ? false : result
      }) as typeof res.write
    })
    h.grantIncense('slow-stream-owner', 10)
    const subscription = await firstEvent(h.base, 'slow-stream-owner')
    expect(response?.writableEnded).toBe(false)
    h.grantIncense('slow-stream-owner', 1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(writes).toHaveLength(1)
    response!.emit('drain')
    await vi.advanceTimersByTimeAsync(1000)
    expect(writes).toHaveLength(2)
    const payload = writes[1]!.split('\n').find(l => l.startsWith('data: '))!
    expect(parseMarketStreamEvent(JSON.parse(payload.slice(6))).market_state?.wallet.available_incense).toBe(11)
    subscription.cancel()
  })

  it('initializes only a new subscriber instead of rebroadcasting across existing streams', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const h = await setup()
    const buildFrame = vi.spyOn(h.service, 'prepareMarketStreamFrame')
    const subscriptions = []
    for (let n = 0; n < 24; n += 1) subscriptions.push(await firstEvent(h.base, `stream-load-${n}`))
    // All subscribers get a full state and independent revision. Opening 24
    // streams must not perform 24 whole-population public reads/fanouts.
    expect(buildFrame).toHaveBeenCalledTimes(1)
    expect(subscriptions.every(s => s.event.revision === 1 && s.event.snapshot !== undefined)).toBe(true)
    for (const subscription of subscriptions) subscription.cancel()
  })

  it('requires signatures, protects query parameters, and rejects client-supplied balances', async () => {
    const h = await setup(true)
    const key = h.enroll('http-market-device-a', 10)
    expect((await fetch(`${h.base}/v1/market`, { headers: headers(key.installationId) })).status).toBe(401)
    const stateReply = await fetch(`${h.base}/v1/market`, { headers: headers(key) })
    const state = parseMarketState(await stateReply.json())
    const query = '/v1/market/history?limit=1'
    const valid = await fetch(`${h.base}${query}`, { headers: headers(key, 'GET', query) })
    expect(valid.status).toBe(200)
    const tampered = await fetch(`${h.base}/v1/market/history?limit=2`, { headers: headers(key, 'GET', query) })
    expect(tampered.status).toBe(401)
    const body = JSON.stringify({ market_id: state.market!.id, batch: 1, side: 'long', amount: 1,
      request_id: 'bad-balance-intent', available_incense: 999999 })
    expect((await fetch(`${h.base}/v1/market/position`, { method: 'POST', body,
      headers: headers(key, 'POST', '/v1/market/position', body) })).status).toBe(400)
    expect(h.service.marketState(key.installationId).wallet.available_incense).toBe(20) // gift + claim
  })

  it('freezes or spends the same last incense once under parallel HTTP requests', async () => {
    const h = await setup()
    const id = 'parallel-market-wallet'
    h.grantIncense(id, 1)
    const state = h.service.marketState(id)
    const replies = await Promise.all(Array.from({ length: 40 }, (_, n) => {
      const path = n % 2 === 0 ? '/v1/votes' : '/v1/market/position'
      const body = n % 2 === 0
        ? { case_id: state.market!.case_id, vote_type: 'up', request_id: `race-vote-${n}` }
        : { market_id: state.market!.id, batch: 1, side: 'long', amount: 1, request_id: `race-position-${n}` }
      return fetch(`${h.base}${path}`, { method: 'POST', headers: headers(id), body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() as Record<string, unknown> }))
    }))
    expect(replies.every(r => r.status < 500)).toBe(true)
    const wallet = h.service.marketState(id).wallet
    const spent = h.store.incenseFor(id, '2026-08-16')!.used_incense
    expect(wallet.available_incense + wallet.frozen_incense + spent).toBe(1)
    expect(spent).toBeLessThanOrEqual(1)
    expect(wallet.frozen_incense).toBeLessThanOrEqual(1)
    expect(h.store.database.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' })
  })

  it('sends only the authenticated wallet and shuts streams down with the server', async () => {
    const h = await setup(true)
    const a = h.enroll('private-stream-device-a', 5)
    const b = h.enroll('private-stream-device-b', 20)
    h.service.tick()
    const streamA = await firstEvent(h.base, a)
    const streamB = await firstEvent(h.base, b)
    expect(streamA.event.market_state!.wallet.available_incense).toBe(15)
    expect(streamB.event.market_state!.wallet.available_incense).toBe(30)
    expect(JSON.stringify(streamA.event)).not.toContain(b.installationId)
    expect(JSON.stringify(streamA.event)).not.toContain(b.privateKeyPem)
    expect(streamA.event.snapshot).toBeDefined()
    expect(streamA.event.candle_interval_ms).toBe(60_000)
    expect(streamA.event.market_state?.candle_interval_ms).toBe(60_000)
    expect(streamA.event.epoch).toBe(streamB.event.epoch)
    streamA.cancel(); streamB.cancel()
  })

  it('bounds query pages and does not mix different case histories', async () => {
    const h = await setup()
    const id = 'bounded-market-reader'
    for (const path of ['/v1/market/candles?limit=289', '/v1/market/history?limit=51',
      '/v1/market/history?limit=1&limit=2', '/v1/market/candles?cursor=bad',
      '/v1/market/candles?interval_ms=1000', '/v1/market/candles?interval_ms=6e4']) {
      expect((await fetch(`${h.base}${path}`, { headers: headers(id) })).status).toBe(400)
    }
    const candles = await fetch(`${h.base}/v1/market/candles`, { headers: headers(id) })
    expect(candles.status).toBe(200)
    const payload = await candles.json() as { candles: unknown[], interval_ms: number }
    expect(payload.candles.length).toBeLessThanOrEqual(288)
    expect(payload.interval_ms).toBe(60_000)
    const legacy = await fetch(`${h.base}/v1/market/candles?interval_ms=300000`, { headers: headers(id) })
    expect((await legacy.json() as { interval_ms: number }).interval_ms).toBe(300_000)
  })
})

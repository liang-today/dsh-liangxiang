import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { RehearsalTheater } from '../src/backend/rehearsal-theater.ts'
import { fetchTheaterMedia, theaterMedia } from '../src/host/theater-media.ts'
import { LEGACY_PROGRAMS, parseTheaterCatalog, parseTheaterWallet, TICKET_VALID_MS, studioPrices, type TheaterProgram } from '../src/shared/theater.ts'

import catalog from '../src/backend/theater-catalog.json' with {type:'json'}
const openingFilm = catalog.programs[0]!, secondFilm = catalog.programs[1]!
it('accepts new catalog entries without a static price',()=>{
  const {price: _oldPrice,...film}=openingFilm
  expect(parseTheaterCatalog({revision:1,programs:[film]}).programs[0]).toMatchObject({id:film.id,price:20_000})
})
const order = (show: TheaterProgram, request_id: string, price=20_000) => ({program:show.id, version:show.sha256, price, request_id})
it.each([
  [99_999,20_000,50_000], [100_000,20_000,50_000], [100_001,20_000,50_001],
  [200_000,20_000,100_000], [200_001,20_001,100_001], [10_000_000,1_000_000,5_000_000],
])('quotes the full %i holding, locks the confirmed request price and only debits a broadcast on air',(stock,film,radio)=>{
  const day='2026-12-07', desk=new RehearsalTheater(':memory:',stock,{editor:'editor',now:()=>1,day:()=>day})
  try {
    expect(studioPrices(stock)).toEqual({film,radio})
    const submit={action:'submit',day,nickname:'小鱼',message:'池边见',request_id:'quote-radio',price:radio}
    expect(()=>desk.broadcast('alice',{...submit,price:radio-1})).toThrow(/报价/)
    const reserved=desk.broadcast('alice',submit)
    expect(reserved).toMatchObject({balance:stock-radio,prices:{film,radio},radio:{paid:0,held:radio}})
    expect(()=>desk.order('alice',order(openingFilm,'wrong-film',film-1),1)).toThrow(/票价/)
    const buy=desk.order('alice',order(openingFilm,'paid-film',film),1)
    expect(buy.balance).toBe(stock-radio-film)
    const id=reserved.radio!.own!.id
    desk.broadcast('editor',{action:'approve',day,id})
    expect(desk.state('alice').radio).toMatchObject({held:radio,paid:0})
    desk.broadcast('editor',{action:'air',day,id})
    desk.broadcast('editor',{action:'air',day,id})
    expect(desk.state('alice')).toMatchObject({balance:buy.balance,radio:{held:0,paid:radio}})
  } finally {desk.close()}
})
it('renews at exactly 24 hours, preserves both receipts and never renews a retried original order',()=>{
  const at=Date.UTC(2026,11,6,15,59), expiry=at+TICKET_VALID_MS
  const desk=new RehearsalTheater(':memory:',100_000)
  try {
    const first=desk.order('alice',order(openingFilm,'first-stub'),at)
    expect(first.tickets[0]?.expires_at).toBe(expiry)
    expect(desk.order('alice',order(openingFilm,'second-tab'),expiry-1).balance).toBe(80_000)
    expect(desk.order('alice',order(openingFilm,'first-stub'),expiry).tickets).toHaveLength(1)
    expect(desk.forClient(desk.state('alice',expiry),true,false).tickets).toHaveLength(0)
    const again=desk.order('alice',order(openingFilm,'renew-it'),expiry)
    expect(again.balance).toBe(60_000)
    expect(again.tickets.map(t=>t.expires_at)).toEqual([expiry,expiry+TICKET_VALID_MS])
    expect(desk.order('alice',order(openingFilm,'renew-other-tab'),expiry).tickets).toEqual(again.tickets)
    expect(desk.order('alice',order(openingFilm,'first-stub'),expiry+TICKET_VALID_MS).balance).toBe(60_000)
  } finally {desk.close()}
})
describe('private rehearsal box office', () => {
  it('deduplicates intent retries and concurrent tabs, preserves private tickets after reopening and rejects insufficient funds atomically', () => {
    const dir = mkdtempSync(join(tmpdir(),'liangxiang-theater-')), file = join(dir,'tickets.sqlite')
    let desk = new RehearsalTheater(file,25_000)
    try {
      const first = desk.order('one',order(openingFilm,'purchase-1'),100)
      expect(first).toMatchObject({balance:5_000,tickets:[{program:openingFilm.id,paid:20_000,at:100}]})
      expect(desk.order('one',order(openingFilm,'purchase-1'),101)).toMatchObject({balance:first.balance,tickets:first.tickets})
      expect(desk.order('one',order(openingFilm,'another-tab'),102)).toMatchObject({balance:first.balance,tickets:first.tickets})
      expect(() => desk.order('one',order(secondFilm,'purchase-1'),103)).toThrow(/单号/)
      expect(() => desk.order('one',order(secondFilm,'not-enough'),103)).toThrow(/不足/)
      expect(() => desk.order('one',{...order(openingFilm,'bad-price'),price:0},104)).toThrow(/票价/)
      expect(desk.state('two')).toMatchObject({balance:25_000,tickets:[]})
      desk.close(); desk = new RehearsalTheater(file,25_000)
      expect(desk.state('one')).toMatchObject({balance:first.balance,tickets:first.tickets})
    } finally { desk.close(); rmSync(dir,{recursive:true,force:true}) }
  })
  it('keeps exact integer balances up to the safe-integer boundary and across two connections', () => {
    const dir = mkdtempSync(join(tmpdir(),'liangxiang-large-')), file = join(dir,'trial.sqlite')
    const a = new RehearsalTheater(file,Number.MAX_SAFE_INTEGER), b = new RehearsalTheater(file,Number.MAX_SAFE_INTEGER)
    try {
      a.order('large',order(openingFilm,'large-one',900719925474100),1)
      b.order('large',order(openingFilm,'second-tab',900719925474100),2)
      b.order('large',order(secondFilm,'large-two',810647932926690),3)
      expect(a.state('large')).toMatchObject({balance:Number.MAX_SAFE_INTEGER-900719925474100-810647932926690})
      expect(a.state('large').tickets).toHaveLength(2)
    } finally {a.close(); b.close(); rmSync(dir,{recursive:true,force:true})}
  })
  it('recovers a pre-price-change purchase and preserves the amount recorded on its ticket', () => {
    const dir = mkdtempSync(join(tmpdir(),'liangxiang-upgrade-')), file = join(dir,'trial.sqlite')
    const oldFilm = LEGACY_PROGRAMS[0]
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE ticket(owner TEXT,program TEXT,version TEXT,paid INTEGER,at INTEGER,id TEXT PRIMARY KEY, UNIQUE(owner,program,version));
      CREATE TABLE purchase(owner TEXT,request TEXT,ticket TEXT, PRIMARY KEY(owner,request));`)
    old.prepare('INSERT INTO ticket VALUES(?,?,?,?,?,?)').run('guest',oldFilm.id,oldFilm.sha256,10,1,'old-ticket')
    old.prepare('INSERT INTO purchase VALUES(?,?,?)').run('guest','old-request','old-ticket')
    old.close()
    const desk = new RehearsalTheater(file)
    try {
      const preserved = desk.order('guest',{...order(oldFilm,'old-request'),price:10},3,true)
      expect(preserved).toMatchObject({balance:99_999_990,tickets:[{paid:10,id:'old-ticket'}]})
      expect(() => desk.order('other',{...order(oldFilm,'stale-new'),price:10},4,true)).toThrow(/票价已变化/)
      expect(desk.order('guest',order(oldFilm,'current-quote'),5,true)).toMatchObject({balance:preserved.balance,tickets:preserved.tickets})
      expect(desk.order('guest',order(oldFilm,'current-quote'),6,true)).toMatchObject({balance:preserved.balance,tickets:preserved.tickets})
    } finally {desk.close();rmSync(dir,{recursive:true,force:true})}
  })
  it('resumes a short primary transfer at the precise byte and caches only verified content', async () => {
    const raw = Buffer.from('sample verified bytes')
    const program = {...openingFilm, bytes:raw.length, sha256:createHash('sha256').update(raw).digest('hex')} as TheaterProgram
    const req = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(raw.subarray(0,5)))
      .mockResolvedValueOnce(new Response(raw.subarray(5),{status:206,headers:{'content-range':'bytes 5-20/21'}}))
    const dir = mkdtempSync(join(tmpdir(),'liangxiang-media-'))
    try {
      expect(await Promise.all([theaterMedia(program,dir,req),theaterMedia(program,dir,req)])).toEqual([raw,raw])
      expect(req.mock.calls[1]?.[1]?.headers).toEqual({Range:'bytes=5-'})
      expect(await theaterMedia(program,dir,req)).toEqual(raw)
      expect(req).toHaveBeenCalledTimes(2)
      await expect(fetchTheaterMedia(program,async () => new Response(Buffer.alloc(raw.length)))).rejects.toThrow(/下载失败/)
    } finally { rmSync(dir,{recursive:true,force:true}) }
  })
})

it('serves catalog updates, retains the last valid revision and replays receipts for replaced and retired editions', () => {
  const dir = mkdtempSync(join(tmpdir(),'liangxiang-catalog-')), file = join(dir,'wallet.sqlite'), source = join(dir,'catalog.json')
  let desk = new RehearsalTheater(file,100_000,undefined,source)
  const before = desk.order('me',order(openingFilm,'old-show-intent'),1)
  const old = LEGACY_PROGRAMS[0]
  desk.order('me',order(old,'legacy-ticket'),2,true)
  const seventh = {...secondFilm,id:'seventh-program',name:'第七支'}
  const replacement = {...openingFilm,sha256:'a'.repeat(64),price:12_000}
  try {
    const programs = [replacement,...catalog.programs.slice(1),seventh]
    const save = (revision:number, shows:TheaterProgram[]) => writeFileSync(source, JSON.stringify({revision,programs:shows}))
    save(catalog.revision+1,programs)
    expect(() => desk.order('me',order(openingFilm,'stale-read-first'),3)).toThrow(/变化/)
    const current = () => parseTheaterWallet(desk.forClient(desk.state('me'),true))
    expect(current().catalog?.programs).toHaveLength(7)
    expect(current().editions).toEqual(expect.arrayContaining([openingFilm,old]))
    expect(desk.order('me',order(openingFilm,'old-show-intent'),3).tickets[0]).toEqual(before.tickets[0])
    expect(() => desk.order('me',order(openingFilm,'different-intent'),3)).toThrow(/变化/)
    desk.order('me',order(replacement,'new-show-intent'),4)
    desk.order('me',order(seventh,'seventh-intent'),5)
    expect(desk.forClient(desk.state('me'),false)).toMatchObject({balance:20_000,tickets:[{program:old.id}]})
    expect(desk.forClient(desk.state('other'),true).editions).toEqual([])
    save(catalog.revision+2,[seventh,seventh])
    expect(current().catalog?.revision).toBe(catalog.revision+1)
    writeFileSync(source,'{')
    desk.close();desk=new RehearsalTheater(file,100_000,undefined,source)
    expect(current().catalog?.programs).toHaveLength(7)
    save(catalog.revision+2,[seventh])
    expect(current().catalog?.programs).toEqual([seventh])
    expect(current().editions).toEqual(expect.arrayContaining([replacement,openingFilm,old]))
    save(catalog.revision+1,programs)
    expect(current().catalog?.programs).toEqual([seventh])
    expect(current().tickets).toHaveLength(4)
    expect(parseTheaterWallet({balance:9,tickets:[{program:'forgotten',version:'f'.repeat(64),paid:1,id:'original-ticket',at:3}]}).balance).toBe(9)
  } finally {desk.close();rmSync(dir,{recursive:true,force:true})}
})

it('discards a complete file with a mismatched digest and retries the same pinned edition on GitHub', async () => {
  const raw = Buffer.from('second mirror')
  const show = {...openingFilm,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex')}
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(Buffer.alloc(raw.length)))
    .mockResolvedValueOnce(new Response(raw))
  expect(await fetchTheaterMedia(show,request)).toEqual(raw)
  const sources=request.mock.calls.map(([url])=>new URL(String(url)))
  expect(sources.map(u=>u.hostname)).toEqual(['gitcode.com','github.com'])
  expect(decodeURIComponent(sources[1]!.pathname)).toContain(show.tag+'/'+show.githubFile)
  expect(request.mock.calls[1]?.[1]?.headers).toEqual({})
})

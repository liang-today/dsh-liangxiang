import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach,describe,expect,it,vi } from 'vitest'
import { RehearsalTheater } from '../src/backend/rehearsal-theater.ts'
import { radioDay,radioTimes,type RadioCandidate } from '../src/backend/radio-editions.ts'
import { RadioSelectionWorker,radioDelivery,radioDigest } from '../src/backend/radio-selection.ts'
import { startRadioReviewWeb } from '../src/backend/radio-review.ts'
import { parseV1SnapshotResponse } from '../src/shared/backend-v1.ts'
import { createBackendFixture } from './helpers/backend.ts'
import catalog from '../src/backend/theater-catalog.json' with {type:'json'}

const day='2027-01-31', {cutoff,midnight,end}=radioTimes(day)
const clean:Array<()=>void>=[]
afterEach(()=>{for(const close of clean.splice(0).reverse()) close()})

function setup() {
  let time=cutoff-1
  const directory=mkdtempSync(join(tmpdir(),'liangxiang-radio-round-')),file=join(directory,'studio.sqlite')
  clean.push(()=>rmSync(directory,{recursive:true,force:true}))
  const connect=()=>{
    const desk=new RehearsalTheater(file,100_001,{editor:'editor',now:()=>time,day:radioDay,scheduled:true})
    clean.push(()=>desk.close());return desk
  }
  const desk=connect(),review=desk.editions!
  const submit=(owner:string,number:number,body='原稿 '+number,nickname='梁友')=>({action:'submit' as const,edition:true as const,
    day,request_id:'radio-test-'+owner+number,price:50_001,nickname,message:body})
  const select=vi.fn(async (c:RadioCandidate[])=>c[0]!.number as number|null),notify=vi.fn(async (_title:string,_body:string)=>{})
  const worker=new RadioSelectionWorker(review,{select,notify})
  return {desk,review,submit,worker,select,notify,connect,set:(t:number)=>{time=t}}
}
describe('daily original broadcast',()=>{
  it('freezes one quote per author, closes at 22 sharp, includes all originals, changes by number and debits once on actual next-day airing',async()=>{
    const f=setup(), original=' e\u0301  月亮。 ',nickname=' 鱼 '
    f.desk.broadcast('one',f.submit('one',1))
    const second=f.desk.broadcast('one',f.submit('one',2,original,nickname))
    expect(second).toMatchObject({balance:50_000,radio:{held:50_001,paid:0,round:{submissions:[{number:2,message:original},{number:1}]}}})
    f.desk.broadcast('two',f.submit('two',3,'另一份原稿'))
    await f.worker.tick()
    expect(f.select).not.toHaveBeenCalled()
    f.set(cutoff)
    expect(()=>f.desk.broadcast('late',f.submit('late',4))).toThrow('截稿')
    expect(f.desk.broadcast('one',f.submit('one',2,original,nickname)).radio!.round!.submissions).toHaveLength(2)
    expect(()=>f.desk.broadcast('editor',{action:'air',day,id:second.radio!.own!.id})).toThrow('无权')
    await Promise.all([f.worker.tick(),f.worker.tick()])
    expect(f.select).toHaveBeenCalledOnce()
    expect(f.notify).toHaveBeenCalledOnce()
    expect(f.notify.mock.calls[0]![0]).toMatch(/^梁小号选案/)
    const digest=f.notify.mock.calls[0]![1]
    for(const line of ['#1','#2','#3',nickname+'：'+original,'另一份原稿']) expect(digest).toContain(line)
    const before=f.review.review(day)
    expect(before.choice).toBe(1)
    f.review.pick(day,2,before.revision)
    expect(()=>f.review.pick(day,3,before.revision)).toThrow('更新')
    await f.worker.tick()
    expect(f.notify.mock.calls.at(-1)![1]).toContain('人工改选 #2')
    f.set(midnight-1)
    expect(f.desk.liveBroadcast(midnight-1)).toBeNull()
    expect(f.desk.state('one').radio!.paid).toBe(0)
    const restarted=f.connect()
    f.set(midnight)
    await Promise.all([f.worker.tick(),new RadioSelectionWorker(restarted.editions!,{select:f.select,notify:f.notify}).tick()])
    const fixture=createBackendFixture()
    try{
      const frame={...fixture.service.snapshotResponse(),broadcast:restarted.liveBroadcast(midnight)}
      expect(parseV1SnapshotResponse(frame).broadcast?.message).toBe(nickname+'：'+original)
    }finally{fixture.close()}
    expect(restarted.state('one')).toMatchObject({balance:50_000,radio:{held:0,paid:50_001}})
    expect(restarted.state('two')).toMatchObject({balance:100_001,radio:{held:0,paid:0}})
    expect(f.review.review(day).candidates.map(c=>c.status)).toEqual(['expired','aired','expired'])
    expect(()=>restarted.editions!.pick(day,null,f.review.review(day).revision)).toThrow('零点')
    expect(restarted.liveBroadcast(midnight+12*3_600_000)?.expires_at).toBe(end)
    expect(restarted.liveBroadcast(end-1)?.id).toBe(restarted.liveBroadcast(midnight)?.id)
    expect(restarted.liveBroadcast(end)).toBeNull()
  })

  it('keeps manual withdrawal across restart even with an in-flight AI reply and never airs or charges',async()=>{
    const f=setup()
    f.desk.broadcast('one',f.submit('one',1))
    let resolve!:(n:number)=>void
    f.select.mockImplementation(()=>new Promise(ok=>{resolve=ok}))
    f.set(cutoff)
    const selecting=f.worker.tick()
    f.review.pick(day,null,f.review.review(day).revision)
    resolve(1);await selecting
    const restart=f.connect(),r=restart.editions!.review(day)
    expect(r).toMatchObject({decision:'withdrawn',choice:null})
    expect(f.notify).not.toHaveBeenCalled()
    f.set(midnight);await f.worker.tick()
    expect(restart.state('one')).toMatchObject({balance:100_001,radio:{held:0,paid:0}})
    expect(restart.liveBroadcast(midnight)).toBeNull()
  })

  it('handles no acceptable candidate, invalid or unavailable model replies, and an empty day without generating new copy', { timeout: 30_000 },async()=>{
    for(const result of ['empty','invalid','unavailable','zero']){
      const f=setup()
      if(result!=='zero') f.desk.broadcast('one',f.submit('one',1,'  原样保留  '))
      if(result==='unavailable') f.select.mockRejectedValue(new Error('unavailable'))
      else f.select.mockResolvedValue(result==='invalid'?876:null)
      f.set(cutoff);await f.worker.tick()
      const r=f.review.review(day)
      expect(r.decision).toBe(result==='unavailable'||result==='invalid'?'review':'empty')
      expect(r.choice).toBeNull()
      if(result==='zero') expect(f.select).not.toHaveBeenCalled()
      expect(f.notify).not.toHaveBeenCalled()
      expect(radioDigest(r)).toEqual([])
      if(result!=='zero') expect(r.candidates[0]!.message).toBe('  原样保留  ')
      f.set(midnight);await f.worker.tick()
      expect(f.desk.state('one').radio!.paid).toBe(0)
    }
  })

  it('sends no empty notice on retries or restart, then notifies a later manual selection exactly once',async()=>{
    const f=setup()
    f.desk.broadcast('one',f.submit('one',1))
    f.select.mockResolvedValue(null)
    f.set(cutoff);await f.worker.tick()
    const restart=f.connect()
    const worker=new RadioSelectionWorker(restart.editions!,{select:f.select,notify:f.notify})
    f.set(cutoff+181_000);await worker.tick()
    expect(f.notify).not.toHaveBeenCalled()
    f.review.pick(day,1,f.review.review(day).revision)
    await worker.tick();await f.worker.tick()
    expect(f.notify).toHaveBeenCalledTimes(1)
    expect(f.notify.mock.calls[0]![1]).toContain('人工改选 #1')
    f.review.pick(day,null,f.review.review(day).revision)
    await worker.tick()
    expect(f.notify).toHaveBeenCalledTimes(1)
  })

  it('retains the complete digest for retry, and an unacknowledged automatic choice never airs silently',async()=>{
    const f=setup()
    f.desk.broadcast('one',f.submit('one',1));f.set(cutoff)
    f.notify.mockRejectedValue(new Error('relay unavailable'))
    await f.worker.tick()
    expect(f.review.review(day).notified).toBe(-1)
    f.set(cutoff+181_000);await f.worker.tick()
    expect(f.notify.mock.calls).toHaveLength(2)
    expect(f.select).toHaveBeenCalledOnce()
    f.set(midnight);await f.worker.tick()
    expect(f.desk.liveBroadcast(midnight)).toBeNull()
    expect(f.desk.state('one').radio!.held).toBe(0)
    expect(f.desk.state('one').radio!.paid).toBe(0)
  })

  it('retains one quote on additional submissions and releases it only when the last live original is withdrawn',async()=>{
    const f=setup()
    const a=f.desk.broadcast('one',f.submit('one',1)).radio!.own!
    const film=catalog.programs[0]!
    f.desk.order('one',{program:film.id,version:film.sha256,price:20_000,request_id:'theater-purchase'},cutoff-1)
    const b=f.desk.broadcast('one',f.submit('one',2)).radio!.own!
    expect(f.desk.state('one')).toMatchObject({balance:30_000,radio:{held:50_001,round:{quote:50_001}}})
    expect(()=>f.desk.broadcast('other',{action:'cancel',day,id:a.id})).toThrow('无权')
    f.desk.broadcast('one',{action:'cancel',day,id:a.id})
    expect(f.desk.state('one').radio!.held).toBe(50_001)
    f.set(cutoff);await f.worker.tick()
    expect(f.review.review(day).choice).toBe(2)
    f.desk.broadcast('one',{action:'cancel',day,id:b.id})
    await f.worker.tick()
    expect(f.review.review(day)).toMatchObject({decision:'withdrawn',choice:null})
    expect(f.desk.state('one')).toMatchObject({balance:80_001,radio:{held:0}})
    expect(f.notify).toHaveBeenCalledTimes(1)
  })

  it('gives an active operator announcement priority, releases other holds at midnight, and never backfills a stale day',async()=>{
    const f=setup()
    f.desk.broadcast('one',f.submit('one',1));f.desk.broadcast('two',f.submit('two',2))
    f.set(cutoff);await f.worker.tick()
    f.set(midnight);f.review.finishDue(()=>true)
    expect(f.desk.state('two').radio!.held).toBe(0)
    expect(f.desk.state('one').radio!.held).toBe(50_001)
    f.set(end);f.review.finishDue(()=>false)
    expect(f.desk.state('one').radio!.paid).toBe(0)
  })

  it('uses only DeepSeek, accepts only a known original number, and sends Markdown with no wallet identifiers',async()=>{
    const f=setup();f.desk.broadcast('private-owner',f.submit('private-owner',1,'前  后'))
    const all=f.review.review(day).candidates, calls:{url:string;body:string}[]=[]
    let content='{"number":1}'
    const request:typeof fetch=async(input,init)=>{
      calls.push({url:String(input),body:String(init?.body)})
      return Response.json(String(input).includes('deepseek.com')?{choices:[{finish_reason:'stop',message:{content}}]}:{code:0})
    }
    const api=radioDelivery({LIANGXIANG_RADIO_DEEPSEEK_API_KEY:'fixture',LIANGXIANG_RADIO_SERVERCHAN_SENDKEY:'SCTfixture'},request)
    expect(await api.select(all)).toBe(1)
    const body=JSON.parse(calls[0]!.body)
    expect(calls[0]!.url).toBe('https://api.deepseek.com/chat/completions')
    expect(JSON.parse(body.messages[1].content)).toEqual([{number:1,nickname:'梁友',message:'前  后'}])
    for(const bad of ['{"number":1,"message":"改稿"}','{"number":"1"}','{"number":900}',' '] ){
      content=bad
      await expect(api.select(all)).rejects.toThrow()
    }
    const review=f.review.review(day)
    const many=Array.from({length:850},(_,i)=>({...all[0]!,number:i+1,message:'原文🐟'.repeat(7)}))
    const pages=radioDigest({...review,decision:'manual',choice:1,candidates:many})
    expect(pages.length).toBeGreaterThan(1)
    for(const c of many) expect(pages.some(page=>page.body.includes('#'+c.number+'  '+c.nickname+'：'+c.message))).toBe(true)
    await api.notify(pages[0]!.title,pages[0]!.body)
    const last=calls.at(-1)!
    expect(new URL(last.url).hostname).toBe('sctapi.ftqq.com')
    expect(new URLSearchParams(last.body).get('desp')).toBe(pages[0]!.body)
  })

  it('provides a private read-only-on-open mobile page, lets the operator pick or withdraw, and refuses stale changes',async()=>{
    const f=setup()
    f.desk.broadcast('one',f.submit('one',1));f.desk.broadcast('two',f.submit('two',2))
    f.set(cutoff);await f.worker.tick()
    const web=await startRadioReviewWeb(f.review)
    try{
      const base=new URL(web.entry).origin
      expect((await fetch(base)).status).toBe(403)
      const access=await fetch(web.entry,{redirect:'manual'})
      expect(access.status).toBe(303)
      const cookie=access.headers.get('set-cookie')!.split(';')[0]!
      const page=await (await fetch(base,{headers:{cookie}})).text()
      const csrf=page.match(/name="csrf" value="([^"]+)"/)![1]!
      expect(page).toContain('原稿 2')
      const act=(choice:string,revision:number)=>fetch(base+'/decision',{method:'POST',redirect:'manual',headers:{origin:base,cookie,'content-type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({day,choice,revision:String(revision),csrf})})
      const rev=f.review.review(day).revision
      expect((await act('2',rev)).status).toBe(303)
      expect((await act('none',rev)).status).toBe(409)
      expect(f.review.review(day).choice).toBe(2)
      expect((await act('none',rev+1)).status).toBe(303)
      expect(f.review.review(day).choice).toBeNull()
    }finally{await web.close()}
  })

  it('collects every separate practice wallet in one issue, preserving each wallet and one community-wide selection',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'liangxiang-radio-community-'))
    clean.push(()=>rmSync(dir,{recursive:true,force:true}))
    let now=cutoff-1
    const open=(name:string,allowance:number)=>{
      const desk=new RehearsalTheater(join(dir,name+'.sqlite'),allowance,{editor:'reviewer',now:()=>now,day:radioDay,scheduled:true,
        pool:{database:join(dir,'community.sqlite'),wallet:name}})
      clean.push(()=>desk.close());return desk
    }
    const small=open('small',100_001),large=open('large',10_000_000)
    const base={action:'submit',edition:true,day,request_id:'same-request-number',nickname:'鱼'}
    small.broadcast('same-host',{...base,price:50_001,message:'第一份'})
    large.broadcast('same-host',{...base,price:5_000_000,message:'第二份'})
    expect(small.editions!.review(day).candidates).toHaveLength(2)
    expect(large.state('same-host').radio!.round!.submissions).toHaveLength(1)
    now=cutoff
    await new RadioSelectionWorker(small.editions!,{select:async()=>2,notify:async()=>{}}).tick()
    now=midnight;small.editions!.finishDue(()=>false)
    expect(large.state('same-host')).toMatchObject({balance:5_000_000,radio:{paid:5_000_000,held:0}})
    expect(small.state('same-host')).toMatchObject({balance:100_001,radio:{paid:0,held:0}})
    expect(small.liveBroadcast(now)?.message).toBe('鱼：第二份')
  })
})

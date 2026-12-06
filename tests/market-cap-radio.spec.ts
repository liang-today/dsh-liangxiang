import {describe, it, expect} from 'vitest'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {marketLockRefunds, distributeMarketPool, type PoolPosition} from '../src/domain/market.ts'
import {RehearsalTheater} from '../src/backend/rehearsal-theater.ts'
import {parseRadioCommand, parseRadioState, radioLength, radioLine, LEGACY_RADIO_PRICE} from '../src/shared/studio-radio.ts'
import catalog from '../src/backend/theater-catalog.json' with {type:'json'}

describe('five times net profit at lock', () => {
  it('refunds 7,500 at lock, limits rare-side net profit to 2,500 and preserves every whole stick', () => {
    const orders:PoolPosition[]=[{id:1,side:'long',count:10_000},{id:2,side:'short',count:500}]
    const refunds=marketLockRefunds(orders)
    expect([...refunds]).toEqual([[1,7500]])
    const live=orders.map(p=>({...p,count:p.count-(refunds.get(p.id)??0)}))
    expect([...distributeMarketPool(live,'short').values()]).toEqual([0,3000])
    expect([...distributeMarketPool(live,'long').values()]).toEqual([3000,0])
    expect([...distributeMarketPool(live,null).values()]).toEqual([2500,500])
  })
  it('keeps proportional whole-stick exposure and bounds every winning share regardless of iteration order',()=>{
    for(let n=1;n<80;n++){
      const positions:PoolPosition[]=[{id:1,side:'long',count:n},{id:2,side:'long',count:n+3},{id:3,side:'short',count:2},{id:4,side:'short',count:1}]
      const ret=marketLockRefunds(positions),again=marketLockRefunds([...positions].reverse())
      const effective=positions.map(p=>({...p,count:p.count-(ret.get(p.id)??0)}))
      for(const p of positions) expect(ret.get(p.id)).toBe(again.get(p.id))
      for(const win of ['short','long',null] as const){
        const settled=distributeMarketPool(effective,win)
        let sum=0
        for(const p of positions){const out=(ret.get(p.id)??0)+settled.get(p.id)!;sum+=out;expect(out).toBeLessThanOrEqual(6*p.count)}
        expect(sum).toBe(positions.reduce((s,p)=>s+p.count,0))
      }
    }
  })
})

describe('private station daily broadcast',()=>{
  it('limits the signed single-line marquee in Unicode characters and uses identical preview and broadcast copy',()=>{
    const day='2027-01-02', nickname='鱼'.repeat(7)+'🐟', message='香'.repeat(23)+'🐟'
    const command={action:'submit',day,request_id:'bounded-radio',nickname,message}
    expect(parseRadioCommand(command)).toEqual(command)
    expect(radioLength(radioLine(command))).toBe(33)
    expect(parseRadioCommand({...command,nickname:'  梁友  ',message:' e\u0301 '})).toMatchObject({nickname:'  梁友  ',message:' e\u0301 '})
    for(const bad of ['',nickname+'🐟','小：鱼','岸\n边']) expect(()=>parseRadioCommand({...command,nickname:bad})).toThrow()
    for(const bad of ['',message+'🐟','看\n月亮','伪\u202E装']) expect(()=>parseRadioCommand({...command,message:bad})).toThrow()
    const base={day,held:0,paid:0,used:false,editor:false,own:null,live:null,queue:[]}
    expect(()=>parseRadioState({...base,own:{id:'bounded-radio',nickname,message:message+'鱼',status:'pending'}})).toThrow()
    expect(parseRadioState({...base,own:{id:'legacy-radio',message:'香'.repeat(40),status:'pending'}}).own?.message).toHaveLength(40)
  })

  it('preserves historical recordings, charges and unsigned replays when adding the signature column',()=>{
    const dir=mkdtempSync(join(tmpdir(),'liangxiang-radio-migrate-')),file=join(dir,'trial.db')
    const db=new DatabaseSync(file),day='2027-01-02',message='香'.repeat(40)
    db.exec(`CREATE TABLE studio_radio(id TEXT PRIMARY KEY,owner TEXT NOT NULL,day TEXT NOT NULL,
      request TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL,price INTEGER NOT NULL,aired_at INTEGER,UNIQUE(owner,request))`)
    db.prepare('INSERT INTO studio_radio VALUES(?,?,?,?,?,?,?,?)').run('legacy-receipt','alice',day,'legacy-order',message,'aired',LEGACY_RADIO_PRICE,1000)
    db.close()
    const theater=new RehearsalTheater(file,LEGACY_RADIO_PRICE+9,{editor:'reviewer',day:()=>day,now:()=>1100})
    try{
      const prior={action:'submit',day,request_id:'legacy-order',message}
      expect(theater.broadcast('alice',prior)).toMatchObject({balance:9,radio:{paid:LEGACY_RADIO_PRICE,held:0,booked:true,used:true}})
      expect(theater.liveBroadcast(1100)?.message).toBe(message)
      expect(()=>theater.broadcast('bob',{...prior,request_id:'fresh-order'})).toThrow(/昵称/)
      expect(()=>theater.broadcast('alice',{...prior,nickname:'梁友',message:'冒领旧稿'})).toThrow(/单号/)
    }finally{theater.close();rmSync(dir,{recursive:true,force:true})}
  })

  it('keeps a reservation distinct from a debit, restricts review and airs exactly once across connections and replay',()=>{
    const dir=mkdtempSync(join(tmpdir(),'liangxiang-radio-')),file=join(dir,'trial.db')
    let day='2026-12-28',now=1000,operatorOnAir=false
    const options={editor:'editor',day:()=>day,now:()=>now,operatorOnAir:()=>operatorOnAir}
    const a=new RehearsalTheater(file,80_000,options), b=new RehearsalTheater(file,80_000,options)
    const msg={action:'submit',day,request_id:'test-proposal',price:50_000,nickname:'塘边阿鱼',message:'今晚准点收工。'}
    try{
      const first=a.broadcast('alice',msg),id=first.radio!.own!.id
      expect(first).toMatchObject({balance:30_000,radio:{held:50_000,paid:0,editor:false,queue:[],live:null}})
      expect(b.broadcast('alice',msg)).toMatchObject({balance:first.balance,radio:first.radio})
      expect(()=>b.broadcast('alice',{...msg,message:'不同稿件'})).toThrow()
      expect(()=>b.broadcast('alice',{...msg,nickname:'另一条鱼'})).toThrow(/单号/)
      expect(a.state('editor').radio?.queue[0]).toMatchObject({nickname:msg.nickname,message:msg.message})
      const p=catalog.programs[0]!
      expect(a.order('alice',{program:p.id,version:p.sha256,price:20_000,request_id:'buy-ticket'},now).balance).toBe(10_000)
      const other=catalog.programs[1]!
      expect(()=>a.order('alice',{program:other.id,version:other.sha256,price:20_000,request_id:'buy-next-ticket'},now)).toThrow(/不足/)
      expect(b.broadcast('bob',msg).radio!.held).toBe(50_000)
      expect(()=>a.broadcast('bob',{action:'approve',day,id})).toThrow(/无权/)
      expect(()=>a.broadcast('editor',{action:'air',day,id})).toThrow()
      expect(a.broadcast('editor',{action:'approve',day,id}).radio!.live).toBeNull()
      expect(a.state('bob').radio).toMatchObject({booked:true,used:false,paid:0})
      expect(a.state('alice').radio!.paid).toBe(0)
      operatorOnAir=true
      expect(()=>b.broadcast('editor',{action:'air',day,id})).toThrow(/社区公告/)
      expect(a.state('alice').radio!.paid).toBe(0)
      operatorOnAir=false
      b.broadcast('editor',{action:'air',day,id})
      expect(b.liveBroadcast(now)).toMatchObject({message:msg.nickname+'：'+msg.message,starts_at:now,expires_at:now+600_000})
      a.broadcast('editor',{action:'air',day,id})
      expect(a.state('alice')).toMatchObject({balance:10_000,radio:{held:0,paid:50_000,used:true,own:{status:'aired'}}})
      expect(a.state('bob')).toMatchObject({balance:80_000,radio:{paid:0,held:0,live:{message:msg.message},queue:[]}})
      expect(()=>a.broadcast('other',msg)).toThrow(/名额/)
      now+=600_001;expect(b.liveBroadcast(now)).toBeNull();expect(a.state('bob').radio!.live).toBeNull()
      day='2026-12-29';expect(()=>a.broadcast('bob',msg)).toThrow(/换日/)
      const pending=b.broadcast('bob',{...msg,day,request_id:'another-proposal'}).radio!.own!
      b.broadcast('editor',{action:'reject',id:pending.id,day});expect(b.state('bob').balance).toBe(80_000)
      const next=b.broadcast('bob',{...msg,day,request_id:'again-proposal'}).radio!.own!
      a.broadcast('bob',{action:'cancel',id:next.id,day});expect(b.state('bob').radio!.held).toBe(0)
      a.broadcast('bob',{...msg,day,request_id:'future-proposal'});day='2026-12-30'
      expect(b.state('bob')).toMatchObject({balance:80_000,radio:{held:0,used:false}})
    }finally{a.close();b.close();rmSync(dir,{recursive:true,force:true})}
  })
})

/** Operator-only program. Run on the server over SSH, or open a private loopback browser session. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { DatabaseSync } from 'node:sqlite'
import { radioDay, radioTimes, RadioEditions, type RadioReview } from './radio-editions.ts'
import { radioLine } from '../shared/studio-radio.ts'
import { createRehearsalClock } from './rehearsal-safety.ts'

const decisionLabel={open:'等待截稿选稿',ai:'DeepSeek 已选',review:'需要主理人复核',empty:'本期留空',manual:'主理人已选',withdrawn:'主理人或作者已撤下'}
const entryLabel={pending:'候选',cancelled:'作者已撤回',aired:'已播出',expired:'已结束'}

function headline(r:RadioReview):string {
  const aired=r.candidates.find(c=>c.status==='aired')
  if(r.closed) return aired?'已播出 #'+aired.number:'本期空缺'
  return decisionLabel[r.decision]+(r.choice!==null?' #'+r.choice:'')
}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
const dateInput=(day:string)=>'<input type="date" name="day" value="'+escape(day)+'" required>'
function page(r:RadioReview,now:number,csrf:string,notice:string,simulated:boolean):string {
  const time=radioTimes(r.day), editable=now>=time.cutoff && now<time.midnight && !r.closed
  const hidden='<input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="day" value="'+r.day+'"><input type="hidden" name="revision" value="'+r.revision+'">'
  const form=(value:string,label:string)=>'<form method="post" action="/decision">'+hidden+'<button name="choice" value="'+value+'">'+label+'</button></form>'
  const cards=r.candidates.map(c=>'<li><div><b>#'+c.number+'</b> <small>'+entryLabel[c.status]+(c.number===r.choice?' · 已选中':'')+'</small><p>'+escape(radioLine(c))+'</p></div>'+
    (editable && c.status==='pending' && c.number!==r.choice?form(String(c.number),'选这份'):'')+'</li>').join('')
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>梁小号审稿台</title>'+
    '<style>:root{color-scheme:light dark;font:16px/1.55 system-ui,sans-serif}body{margin:28px auto;padding:0 16px;max-width:580px}h1{font-size:1.45rem;margin:0 0 9px}header,li,section{border-bottom:1px solid #8294aa66;padding:13px 0}header form,li,section{display:flex;gap:12px;align-items:center;justify-content:space-between}button,input{font:inherit;padding:6px 10px;border-radius:7px;border:1px solid #8294aa88}button{cursor:pointer;color:inherit}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0}li div{min-width:0}li button{white-space:nowrap}ol{padding:0;list-style:none}small{opacity:.8}b,strong{color:light-dark(#334f80,#b6cefb)}[role=status]{font-weight:600}</style>'+
    '<main><header><h1>梁小号审稿台</h1><form method="get"><label>收稿日 '+dateInput(r.day)+'</label><button>查看</button></form></header>'+
    (simulated?'<p><strong>演练时钟 · 北京时间 '+new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)+'</strong></p>':'')+
    '<p><small>北京时间 22 点截稿，'+radioDay(time.midnight)+' 零点上线，保留至下个零点</small></p>'+
    '<section><div><strong>'+headline(r)+'</strong><p><small>'+r.candidates.length+' 份原稿 · '+(r.choice===null?'本期无需通知':r.notified===r.revision?'本版通知已送达':'本版通知待确认')+'</small></p></div>'+
    (editable && r.candidates.length && r.decision!=='withdrawn'?form('none','撤下本期'):'')+'</section>'+
    (notice?'<p role="status">'+escape(notice)+'</p>':'')+
    (cards?'<ol>'+cards+'</ol>':'<p>这个收稿日还没有投稿。</p>')+'</main></html>'
}

function equalSecret(a:string,b:string):boolean {
  const x=Buffer.from(a),y=Buffer.from(b)
  return x.length===y.length && timingSafeEqual(x,y)
}

export async function startRadioReviewWeb(desk:RadioEditions,port=0,simulated=false) {
  const key=randomBytes(32).toString('hex'), csrf=randomBytes(32).toString('hex')
  const cookie=randomBytes(32).toString('hex'),cookieName='liangxiang_radio_'+randomBytes(6).toString('hex')
  let origin='',entryUsed=false,sessionEnds=0
  const server=createServer(async (req,res)=>{
    const finish=(status:number,body:string)=>{res.writeHead(status,{'content-type':'text/plain; charset=utf-8'});res.end(body)}
    res.setHeader('cache-control','no-store')
    res.setHeader('referrer-policy','no-referrer')
    res.setHeader('x-content-type-options','nosniff')
    res.setHeader('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    if(req.headers.host!==new URL(origin).host) {finish(403,'请从本机审稿入口访问。');return}
    const url=new URL(req.url ?? '/',origin)
    const authorized=Date.now()<sessionEnds && req.headers.cookie?.split(';').some(pair=>equalSecret(pair.trim(),cookieName+'='+cookie))
    if(req.method==='GET' && !entryUsed && url.pathname.startsWith('/access/') && equalSecret(url.pathname.slice(8),key)){
      entryUsed=true
      sessionEnds=Date.now()+8*3_600_000
      res.writeHead(303,{location:'/', 'set-cookie':cookieName+'='+cookie+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'})
      res.end();return
    }
    if(!authorized){finish(403,'请通过服务器账号打开审稿台。');return}
    try {
      if(req.method==='GET' && url.pathname==='/') {
        const day=url.searchParams.get('day') || radioDay(desk.now()), r=desk.review(day)
        // A same-origin form navigation must retain its Origin. The one-time access redirect keeps no-referrer.
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','referrer-policy':'same-origin'})
        res.end(page(r,desk.now(),csrf,url.searchParams.get('saved')==='1'?'已保存本期决定。':'',simulated));return
      }
      if(req.method!=='POST' || url.pathname!=='/decision'){finish(404,'无此操作。');return}
      if(req.headers.origin!==origin || req.headers['content-type']!=='application/x-www-form-urlencoded'){finish(403,'请在审稿页确认操作。');return}
      let body=''
      for await (const piece of req){body+=piece;if(Buffer.byteLength(body)>1500){finish(413,'请求过大。');return}}
      const form=new URLSearchParams(body)
      if(!equalSecret(form.get('csrf') ?? '',csrf)){finish(403,'请重新打开审稿页。');return}
      const day=form.get('day') ?? '',value=form.get('choice') ?? '',revision=form.get('revision') ?? ''
      if(!/^\d+$/.test(revision) || (value!=='none' && !/^[1-9]\d*$/.test(value))){finish(400,'编号无效。');return}
      desk.pick(day,value==='none'?null:Number(value),Number(revision))
      res.writeHead(303,{location:'/?day='+encodeURIComponent(day)+'&saved=1'});res.end()
    }catch(error){finish(409,error instanceof Error?error.message:'请刷新稿期。')}
  })
  server.requestTimeout=10_000
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)})
  const address=server.address()
  if(!address || typeof address==='string') throw Error('未取得本机审稿端口。')
  origin='http://127.0.0.1:'+address.port
  return {entry:origin+'/access/'+key,close:()=>new Promise<void>(done=>{server.close(()=>done());server.closeAllConnections()})}
}

function printReview(r:RadioReview) {
  console.log('\n'+r.day+' 收稿 · '+headline(r)+' · '+r.candidates.length+' 份')
  for(const c of r.candidates) console.log((c.number===r.choice?'● ':'  ')+'#'+c.number+' ['+entryLabel[c.status]+'] '+radioLine(c))
}

async function main(args:string[]) {
  const [file,action='menu',...values]=args
  if(!file || !existsSync(file)) throw Error('用法：radio-review <已启用播单的票房文件> menu | list [收稿日] | pick 编号 [收稿日] | withdraw [收稿日] | web [本机端口] [--open]')
  const db=new DatabaseSync(file)
  let terminal:ReturnType<typeof createInterface>|undefined
  try {
    db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON')
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='radio_edition'").get()) throw Error('这个文件没有启用梁小号播单。')
    const clock=process.env.LIANGXIANG_REHEARSAL_CLOCK_FILE
    const desk=new RadioEditions(db,clock ? createRehearsalClock(clock).now : Date.now)
    if(action==='web') {
      const port=Number(values.find(v=>v!=='--open') ?? 0)
      if(!Number.isInteger(port) || port<0 || port>65535) throw Error('端口无效。')
      const web=await startRadioReviewWeb(desk,port,Boolean(clock))
      if(values.includes('--open') && process.platform==='darwin') spawn('open',[web.entry],{stdio:'ignore'})
      else console.log('在自己的浏览器打开一次性入口：\n'+web.entry)
      console.log('本机私有审稿台已启动。关闭本窗口即可结束。')
      await new Promise<void>(done=>{process.once('SIGTERM',done);process.once('SIGINT',done)})
      await web.close();return
    }
    const today=()=>radioDay(desk.now())
    if(action==='menu') {
      terminal=createInterface({input:process.stdin,output:process.stdout})
      for(;;){
        const day=today(), review=desk.review(day)
        printReview(review)
        const answer=(await terminal.question('输入稿号改选，输入「撤下」留空；回车刷新，q 退出 > ')).trim()
        if(answer==='q') break
        if(!answer) continue
        if(answer!=='撤下' && !/^[1-9]\d*$/.test(answer)) {console.log('请输入列表中的编号。');continue}
        try{desk.pick(day,answer==='撤下'?null:Number(answer),review.revision)}catch(error){console.log(error instanceof Error?error.message:'未保存。')}
      }
    } else {
      const day=(action==='pick'?values[1]:values[0]) ?? today(),r=desk.review(day)
      if(action==='pick' && /^[1-9]\d*$/.test(values[0] ?? '')) desk.pick(day,Number(values[0]),r.revision)
      else if(action==='withdraw') desk.pick(day,null,r.revision)
      else if(action!=='list') throw Error('请选择 list、pick 编号、withdraw、menu 或 web。')
      printReview(desk.review(day))
    }
  } finally {terminal?.close();db.close()}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error=>{console.error(error instanceof Error?error.message:'审稿台未能启动。');process.exitCode=1})
}

import { useEffect, useRef, useState, type ReactElement } from 'react'
import {
  LEGACY_RADIO_PRICE, RADIO_NICKNAME_LIMIT, RADIO_TEXT_LIMIT, radioLength, radioLine,
  validRadioMessage, validRadioNickname, type RadioCommand, type RadioState,
} from '../shared/studio-radio.ts'
import { parseTheaterWallet, type TheaterWallet } from '../shared/theater.ts'
import { randomRequestId } from './request-id.ts'
import { studioAmount, studioUrl } from './theater-wallet.ts'

const labels = {pending:'待审核',approved:'已通过，等播出',aired:'已播出',rejected:'已退稿',cancelled:'已撤回',expired:'名额已释放'}
type Draft = {nickname:string; message:string; request?:{day:string; id:string;price?:number}}

function readDraft(key: string): Draft {
  try {
    const saved = key && JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved && typeof saved.nickname === 'string' && typeof saved.message === 'string') {
      const request = saved.request
      return {nickname:saved.nickname, message:saved.message, ...(request && typeof request.day === 'string' &&
        typeof request.id === 'string' && /^[\w-]{8,80}$/.test(request.id) ? {request} : {})}
    }
  } catch { /* Browser storage may be unavailable. */ }
  return {nickname:'', message:''}
}

export function StudioRadio({wallet,onWallet,scope,practice,onOrdering,onRefresh}:{wallet:TheaterWallet | null;onWallet:(next:TheaterWallet)=>void;scope:string;practice:string;onOrdering(v:boolean):void;onRefresh():void}): ReactElement {
  const storageKey = scope ? 'liangxiang.studio.radio.draft.' + scope : ''
  const [draft,setDraft] = useState(() => readDraft(storageKey))
  const [notice,setNotice] = useState(''), [busy,setBusy] = useState(false)
  const latest = useRef(draft), lock = useRef(false)
  const attached = useRef(true)
  const radio = wallet?.radio
  const round = radio?.round
  const price = round?.quote ?? wallet?.prices?.radio ?? LEGACY_RADIO_PRICE
  function save(next:Draft):void {
    latest.current = next
    setDraft(next)
    try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next)) }
    catch { /* Edits remain available in this view. */ }
  }
  function edit(field:'nickname'|'message',value:string):void {
    setNotice('')
    save({nickname:latest.current.nickname,message:latest.current.message,[field]:value})
  }
  useEffect(() => {
    attached.current = true
    function sync(event:StorageEvent):void {
      if (storageKey && event.key === storageKey) {
        latest.current = readDraft(storageKey)
        setDraft(latest.current)
      }
    }
    window.addEventListener('storage',sync)
    return () => { attached.current = false; window.removeEventListener('storage',sync) }
  },[storageKey])
  async function send(command:RadioCommand):Promise<void> {
    if (lock.current) return
    lock.current = true
    onOrdering(true)
    setBusy(true)
    setNotice('')
    try {
      const res = await fetch(studioUrl('/radio',practice),{method:'POST',headers:{'content-type':'application/json','x-liangxiang-theater':'radio'},body:JSON.stringify(command)})
      if (res.status===409 && attached.current) {
        if (command.action==='submit') save({nickname:latest.current.nickname,message:latest.current.message})
        setNotice('报价或今日名额已变，请重新确认');onRefresh();return
      }
      if (!res.ok) {
        if (attached.current) setNotice(res.status===429 ? '请稍后再试。' :
          res.status===400 ? '请核对昵称和广播内容后再试。' :
          res.status===402 ? '可用香火不足，请核对余额。' : '暂未收到回执，请稍后重试。')
        return
      }
      const next = parseTheaterWallet(await res.json())
      if (!attached.current) return
      onWallet(next)
      if (command.action === 'submit' && latest.current.request?.id === command.request_id) {
        save({nickname:latest.current.nickname, message:''})
      }
    } catch {
      if (attached.current) setNotice('暂未收到回执，重试会核对同一笔。')
    } finally {
      lock.current=false
      if (attached.current) {setBusy(false);onOrdering(false)}
    }
  }
  function submit(r:RadioState):void {
    const current = latest.current
    if (lock.current || !validRadioNickname(current.nickname) || !validRadioMessage(current.message)) return
    const request = current.request?.day === r.day ? current.request : {day:r.day,id:randomRequestId(),...(wallet?.prices && {price})}
    save({...current,request})
    void send({action:'submit',day:r.day,request_id:request.id,nickname:current.nickname,message:current.message,
      ...(r.round && {edition:true as const}),
      ...(request.price !== undefined && {price:request.price})})
  }
  const reserved = radio?.own?.status === 'pending' || radio?.own?.status === 'approved'
  const nickname = draft.nickname, message = draft.message
  const preview = nickname.trim() && message.trim() ? radioLine({nickname,message}) : ''
  const badName = !!nickname && !validRadioNickname(draft.nickname)
  const badMessage = !!message && !validRadioMessage(draft.message)
  const status = !radio ? '正在读取今日名额' : round ? (round.open ? '今日征稿中 · 北京时间 22 点截稿' : '今日已截稿，可先写下一轮草稿') : radio.used ? '今日已播出，可先写明日草稿' :
    radio.booked ? '今日已有定稿，可先写下一条' : reserved ? '稿件已送审，可另写下一条' :
    (wallet?.balance ?? 0) < price ? '可用香火不足，可先留草稿' : '今日可投稿'
  const open = round ? round.open : !reserved && !radio?.used && !radio?.booked
  const ready = !!radio && !busy && open && (round?.quote!==undefined || (wallet?.balance ?? 0)>=price) &&
    validRadioNickname(draft.nickname) && validRadioMessage(draft.message)
  return <section className="radio-sheet" aria-label="梁小号投稿">
    <header><h3>请愿上梁小号</h3><span>全社区每天一条</span></header>
    <p>{wallet?.prices && '按存量的 50% 计价，最低 5 万炷。'}{wallet ? '送审预留 '+studioAmount(round ? price : reserved ? radio!.held : price)+' 炷。' : ''}实际播出时扣香。</p>
    {round && <p>入选后，你的昵称和原文会在次日零点向全社区播出，展示一天。当天多次投稿只预留一次香火。</p>}
    <div className="radio-fields">
      <label className="radio-input"><span>昵称 <small>{radioLength(nickname)}/{RADIO_NICKNAME_LIMIT}</small></span>
        <input aria-label="昵称" placeholder="你的昵称" autoComplete="off" maxLength={128} aria-invalid={badName} value={draft.nickname}
          onChange={event => edit('nickname',event.target.value)}/></label>
      <label className="radio-input"><span>广播内容 <small>{radioLength(message)}/{RADIO_TEXT_LIMIT}</small></span>
        <input aria-label="广播内容" placeholder="梁小号广播内容" autoComplete="off" maxLength={512} aria-invalid={badMessage} value={draft.message}
          onChange={event => edit('message',event.target.value)}/></label>
    </div>
    {preview && <p className="radio-preview" aria-label="播出预览"><span>播出预览</span> <span className="radio-original">{preview}</span></p>}
    {wallet?.prices && !reserved && !radio?.used && <p>{wallet.balance>=price ? '送审后可用 '+studioAmount(wallet.balance-price) : '可用还差 '+studioAmount(price-wallet.balance)} 炷</p>}
    <p className="radio-status" role="status">{notice || (badName ? '昵称限 8 个字，请避开冒号。' : badMessage ? '正文限 24 个字，请精简后送审。' : status)}</p>
    <button className="buy" disabled={!ready} onClick={() => radio && submit(radio)}>{busy ? '正在核对…' : round && !round.open ? '本轮已截稿' : round?.quote!==undefined ? '再投一份原稿' : reserved && !round ? '已送审' : wallet ? '预留 '+studioAmount(price)+' 炷并送审' : '读取报价…'}</button>
    {radio && <>
      <p>已预留 {studioAmount(radio.held)} 炷 · 累计实付 {studioAmount(radio.paid)} 炷</p>
      {round?.previous && <p className="radio-receipt">此前待审稿 · <span className="radio-original">{radioLine(round.previous)}</span>{' '}
        <button disabled={busy} onClick={()=>void send({action:'cancel',day:radio.day,id:round.previous!.id})}>撤回旧稿并解冻</button></p>}
      {round?.submissions.map(item=><p className="radio-receipt" key={item.id}>#{item.number} · {labels[item.status]} · <span className="radio-original">{radioLine(item)}</span>{' '}
        {(item.status==='pending' || item.status==='approved') && <button disabled={busy} onClick={()=>void send({action:'cancel',day:radio.day,id:item.id})}>撤回此稿</button>}</p>)}
      {radio.own && (!round || !round.submissions.length) && <p className="radio-receipt">{labels[radio.own.status]} · {radioLine(radio.own)}{' '}
        {reserved && !round && <button disabled={busy} onClick={() => void send({action:'cancel',day:radio.day,id:radio.own!.id})}>撤回并解冻</button>}</p>}
      {wallet?.funding !== 'community' && radio.editor && <section aria-label="试演审核席"><h3>试演审核席</h3>
        {!radio.queue.length && <p>暂无待审核的稿件</p>}
        {radio.queue.map(item => <div key={item.id} className="radio-review"><p>{radioLine(item)}</p>
          {item.status === 'pending' ? <button disabled={busy} onClick={() => void send({action:'approve',id:item.id,day:radio.day})}>审核通过</button>
            : <button className="buy" disabled={busy} onClick={() => void send({action:'air',id:item.id,day:radio.day})}>播出并扣香</button>}
          <button disabled={busy} onClick={() => void send({action:'reject',id:item.id,day:radio.day})}>退稿并解冻</button></div>)}</section>}
    </>}
  </section>
}

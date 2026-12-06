import { useEffect, useRef, useState, type ReactElement } from 'react'
import { type TheaterProgram, type TheaterTicket, type TheaterWallet, parseTheaterWallet, validTicket } from '../shared/theater.ts'
import { LIANGZI_STATE_LABELS } from '../shared/index.ts'
import { LIANGZI_ART } from './liangzi-art.ts'
import { studioAmount, studioUrl, ticketTime } from './theater-wallet.ts'
import { randomRequestId } from './request-id.ts'
import { SOUND_LEVEL_GAIN, type SoundLevel } from './sound.ts'

const portraits = new Map(Object.entries(LIANGZI_ART).map(([state,src]) => [LIANGZI_STATE_LABELS[state as keyof typeof LIANGZI_ART],src]))
type Action = 'intro' | 'buy' | 'replay'
interface Props {
  show: TheaterProgram; ticket?: TheaterTicket | undefined; receipt?: TheaterTicket | undefined; wallet: TheaterWallet | null; sound: SoundLevel
  canBuy:boolean; receiptExpired:boolean; practice:string; onRefresh():void; onIssued(id:string):void
  scope: string; visible: boolean
  onWallet(wallet: TheaterWallet): void; onOrdering(busy: boolean): void
}

function decode(player: HTMLVideoElement, url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const listeners = new AbortController()
    const finish = (ok: boolean) => {
      clearTimeout(timer); listeners.abort()
      if (ok) resolve(); else reject(Error('影片暂时无法播放'))
    }
    const timer = setTimeout(() => finish(false), 20_000)
    player.addEventListener('error', () => finish(false), {once:true,signal:listeners.signal})
    player.addEventListener('loadeddata', () => finish(true), {signal:listeners.signal})
    signal.addEventListener('abort', () => finish(false), {signal:listeners.signal})
    player.src = url
  })
}

export function TheaterPlayer({show,ticket,receipt,receiptExpired,wallet,sound,scope,practice,canBuy,visible,onWallet,onOrdering,onRefresh,onIssued}:Props): ReactElement {
  const video = useRef<HTMLVideoElement>(null), url = useRef(''), active = useRef<AbortController | null>(null)
  const intro = useRef(false), request = useRef<{id:string;price:number}|null>(null), sending = useRef(false)
  const [busy,setBusy] = useState(false), [ready,setReady] = useState(false), [notice,setNotice] = useState('')
  const [failed,setFailed] = useState<Action | null>(null)
  const price = wallet?.prices?.film ?? show.price
  const orderKey = ['liangxiang.theater.intent',scope,show.id,show.sha256].join('.')
  function forget():void {
    request.current=null
    try {if (scope) sessionStorage.removeItem(orderKey)} catch { /* in-memory only */ }
  }
  useEffect(()=>{if (!ticket && !intro.current) video.current?.pause()},[ticket?.id])
  useEffect(() => {
    const player = video.current!
    const pause = () => { if (document.hidden) player.pause() }
    document.addEventListener('visibilitychange',pause)
    return () => {
      document.removeEventListener('visibilitychange',pause); active.current?.abort()
      player.pause(); player.removeAttribute('src'); player.load()
      if (url.current) URL.revokeObjectURL(url.current)
    }
  }, [])
  useEffect(() => {
    if (video.current) { video.current.volume = SOUND_LEVEL_GAIN[sound]; video.current.muted = sound === 0 }
  }, [sound])
  useEffect(() => {
    if (!visible) { video.current?.pause(); if (!sending.current && active.current) { active.current.abort(); setNotice('') } }
  }, [visible])
  async function start(action: Action): Promise<void> {
    const player = video.current
    if (action === 'buy' && ticket) action = 'replay'
    if (!player || document.hidden || !visible || active.current || (action === 'buy' && (!wallet || !canBuy || wallet.balance < price))) return
    const stop = new AbortController()
    active.current = stop; setBusy(true); setFailed(null)
    let issued = false
    try {
      if (!ready || !url.current) {
        setNotice('正在备片…')
        const query = new URLSearchParams({id:show.id,version:show.sha256})
        // A Host predating catalog support accepts only the two original IDs without a version parameter.
        if (wallet && !wallet.catalog) query.delete('version')
        const response = await fetch(studioUrl('/media',practice,query), {signal:stop.signal})
        if (!response.ok) throw Error('影片暂时无法播放')
        const blob = await response.blob()
        stop.signal.throwIfAborted()
        if (url.current) URL.revokeObjectURL(url.current)
        url.current = URL.createObjectURL(blob)
        await decode(player,url.current,stop.signal)
        setReady(true)
      }
      stop.signal.throwIfAborted()
      if (document.hidden) { setNotice('已备片，请点播放'); return }
      if (action === 'replay' && wallet?.prices) {
        setNotice('正在验票…')
        const res = await fetch(studioUrl('',practice),{signal:stop.signal,cache:'no-store'})
        if (!res.ok) {setNotice('暂时无法验票，请稍后再试');return}
        const verified = parseTheaterWallet(await res.json())
        stop.signal.throwIfAborted()
        onWallet(verified)
        if (!verified.tickets.some(t=>t.program===show.id && t.version===show.sha256 && validTicket(t,verified.server_time!))) {
          setNotice('票根已到期');return
        }
        if (document.hidden) return
      }
      intro.current = action === 'intro'
      player.currentTime = 0
      // A charge is sent only after the actual browser decoder and play() both succeed.
      await player.play()
      stop.signal.throwIfAborted()
      if (action !== 'buy') { setNotice(intro.current ? '引子开演' : '正在放映'); return }
      player.pause(); player.currentTime = 0
      if (document.hidden) { setNotice('已备片，请确认点播'); return }
      sending.current = true; onOrdering(true); setNotice('正在出票…')
      try {
        const saved = scope && JSON.parse(sessionStorage.getItem(orderKey) || 'null')
        if (!request.current && saved && typeof saved.id==='string' && Number.isSafeInteger(saved.price)) request.current=saved
      } catch { /* local fallback */ }
      request.current ??= {id:randomRequestId(),price}
      try { if (scope) sessionStorage.setItem(orderKey,JSON.stringify(request.current)) } catch { /* same intent stays in memory */ }
      const res = await fetch(studioUrl('/order',practice), {method:'POST',signal:stop.signal,
        headers:{'content-type':'application/json','x-liangxiang-theater':'order'},
        body:JSON.stringify({program:show.id,version:show.sha256,price:request.current.price,request_id:request.current.id})})
      if (res.status===409) {forget();setNotice('场次或报价已变，请重新确认');onRefresh();return}
      if (!res.ok) throw Error('回执待确认，可重试')
      const result = parseTheaterWallet(await res.json())
      const stubs = result.tickets.filter(t => t.program === show.id && t.version === show.sha256)
      if (!stubs.length) throw Error('回执待确认，可重试')
      stop.signal.throwIfAborted()
      forget();onWallet(result)
      const activeStub=stubs.find(t=>validTicket(t,result.server_time ?? Date.now()))
      if (!activeStub) {setNotice('上一笔票根已到期，请重新确认');return}
      onIssued(activeStub.id)
      issued = true
      if (!document.hidden) { await player.play(); setNotice('正在放映') }
      else setNotice('已出票')
    } catch (e) {
      if (!stop.signal.aborted) {
        if (issued) setNotice('已出票，点凭票重看')
        else {
          setFailed(action)
          setNotice(sending.current ? '回执待确认，可重试' :
            e instanceof DOMException && e.name === 'NotAllowedError' ? '已备片，请再点播放' : '影片暂时无法播放')
        }
      }
    } finally {
      if (active.current === stop) {
        active.current = null; setBusy(false)
        if (sending.current) { sending.current = false; onOrdering(false) }
      }
    }
  }
  return <>
    <div className="stage">
      {!ready && <div className="film-cover">{portraits.has(show.character) && <img alt="" src={portraits.get(show.character)}/>}<small>{show.character}</small><strong>{show.name}</strong><span>{show.description}</span></div>}
      <video ref={video} style={{visibility:ready && visible ? 'visible' : 'hidden'}} playsInline preload="none" controls={!!ticket && ready}
        aria-label={show.name} onError={() => { if (url.current && !active.current) {setReady(false);setNotice('影片暂时无法播放')} }}
        onTimeUpdate={() => {
          const p = video.current
          if (intro.current && p && p.currentTime >= 1.5) { p.pause(); intro.current=false; setNotice('引子放完了') }
        }} onEnded={() => setNotice(intro.current ? '引子放完了' : '谢幕')}/>
    </div>
    <div className="actions">
      <button disabled={busy || (!canBuy && !ticket)} onClick={() => void start('intro')}>看引子</button>
      <button className="buy" disabled={busy || (!ticket && (!canBuy || !wallet || wallet.balance < price))}
        onClick={() => void start(ticket ? 'replay' : 'buy')}>{ticket ? (receiptExpired ? '用新票重看' : '凭票重看') : !canBuy ? '该版已下架' : (receipt ? '重新购票' : '确认点这场')+' · '+studioAmount(price)+' 炷'}</button>
    </div>
    <footer className="foot"><span title={receipt?.id}>{receipt
      ? <><span>私人票根 · {receipt.id.slice(0,8)} · 已付 {studioAmount(receipt.paid)} 炷</span>
        {receipt.expires_at !== undefined && <span>{receiptExpired ? '已到期' : '到期'} · {ticketTime(receipt.expires_at)}（北京时间）</span>}</>
      : wallet ? <><span>{wallet.balance>=price ? '购票后余 '+studioAmount(wallet.balance-price) : '还差 '+studioAmount(price-wallet.balance)} 炷</span>
        {wallet.prices && <span title="按个人存量的 10% 计价，最低 2 万炷，出票后 24 小时内可重看">24 小时内可重看 · 存量 10%，最低 2 万</span>}</> : '正在读取私人票根…'}</span>
      <small role="status" aria-live="polite">{notice}{failed && <button aria-label="重试播放或核对回执" onClick={() => void start(failed)}>重试</button>}</small>
    </footer>
  </>
}

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { editionKey, LEGACY_CATALOG, parseTheaterWallet, validTicket, type TheaterProgram, type TheaterWallet } from '../shared/theater.ts'
import { DialogCloseButton } from './DialogCloseButton.tsx'
import { formatMarketIncense } from './market/market-presentation.ts'
import type { SoundLevel } from './sound.ts'
import { StudioRadio } from './StudioRadio.tsx'
import { TheaterPlayer } from './TheaterPlayer.tsx'
import { studioAmount, studioUrl, ticketTime } from './theater-wallet.ts'

const styles = `
[data-liangxiang-theater]{width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 28px);box-sizing:border-box;margin:auto;padding:16px;border:1px solid var(--liangxiang-main-line);border-radius:16px;background:var(--liangxiang-main-paper);color:var(--liangxiang-main-ink);font:13px/1.5 system-ui;box-shadow:0 12px 48px #10223d45;overflow:auto}
[data-liangxiang-theater]::backdrop{background:#15223868}
[data-liangxiang-theater] header{display:flex;gap:8px;align-items:center;justify-content:space-between}
[data-liangxiang-theater] header h2{margin:0;white-space:nowrap;font-size:18px}
[data-liangxiang-theater] .balance{margin-inline-start:auto;color:var(--liangxiang-main-sub);font-variant-numeric:tabular-nums;text-align:end}
[data-liangxiang-theater] .balance b{white-space:nowrap}
[data-liangxiang-theater] .shows{margin:12px 0 10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
[data-liangxiang-theater] button:not([data-liangxiang-dialog-close]){font:inherit;cursor:pointer;padding:5px 9px;border:1px solid var(--liangxiang-main-line);border-radius:7px;color:var(--liangxiang-main-deep);background:var(--liangxiang-main-soft)}
[data-liangxiang-theater] .shows button{text-align:start}
[data-liangxiang-theater] .shows span{display:block;color:var(--liangxiang-main-sub);font-size:11px}
[data-liangxiang-theater] button[aria-pressed=true]{outline:1px solid var(--liangxiang-main-blue)}
[data-liangxiang-theater] button.buy{background:var(--liangxiang-main-fill);color:white}
[data-liangxiang-theater] button:disabled{opacity:.55;cursor:default}
[data-liangxiang-theater] .stage{position:relative;background:#1c293b;border-radius:9px;overflow:hidden;display:grid;place-items:center;aspect-ratio:4/3;width:100%;max-height:44dvh;color:#d5e5fa}
[data-liangxiang-theater] video{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:contain}
[data-liangxiang-theater] .actions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:6px;margin:10px 0}
[data-liangxiang-theater] .actions button{min-width:0;padding:5px 2px;white-space:nowrap;font-size:12px}
[data-liangxiang-theater] p{margin:6px 0}
[data-liangxiang-theater] .foot{display:grid;grid-template-columns:minmax(0,1fr) max-content;align-items:center;gap:6px;box-sizing:content-box;height:26px;border-top:1px solid var(--liangxiang-main-line);padding-top:5px;color:var(--liangxiang-main-sub);font-size:12px;line-height:16px}
[data-liangxiang-theater] .foot small{color:var(--liangxiang-main-deep);font:inherit}
[data-liangxiang-theater] .foot button{padding:2px 5px;font-size:12px}
[data-liangxiang-theater] .studio-sections{display:flex;gap:4px;margin:8px 0 0;border-bottom:1px solid var(--liangxiang-main-line)}
[data-liangxiang-theater] .studio-sections button{border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;outline:0}
[data-liangxiang-theater] .studio-sections button[aria-pressed=true]{border-color:var(--liangxiang-main-blue);font-weight:650}
[data-liangxiang-theater] .studio-sections button:focus-visible{outline:2px solid var(--liangxiang-main-blue);outline-offset:-2px}
[data-liangxiang-theater] .studio-sections select{min-width:0;max-width:40%;margin-inline-start:auto;align-self:center;color:var(--liangxiang-main-sub);background:var(--liangxiang-main-paper);border:1px solid var(--liangxiang-main-line);border-radius:5px;font:inherit;font-size:11px}
[data-liangxiang-theater] .studio-body{position:relative;display:flow-root}
[data-liangxiang-theater] .radio-sheet{position:absolute;inset:0;overflow:auto;padding:10px 2px}
[data-liangxiang-theater] .radio-sheet h3{margin:3px 0;font-size:14px}
[data-liangxiang-theater] .radio-sheet label{font-size:12px}
[data-liangxiang-theater] .radio-fields{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.8fr);gap:9px;margin:10px 0}
[data-liangxiang-theater] .radio-input{display:grid;gap:4px;min-width:0}
[data-liangxiang-theater] .radio-input>span{display:flex;justify-content:space-between;align-items:baseline;gap:4px}
[data-liangxiang-theater] .radio-input small,[data-liangxiang-theater] .radio-sheet header>span{color:var(--liangxiang-main-sub);font-variant-numeric:tabular-nums}
[data-liangxiang-theater] .radio-input input{box-sizing:border-box;width:100%;min-width:0;padding:6px 8px;border:1px solid var(--liangxiang-main-line);border-radius:7px;background:var(--liangxiang-main-paper);color:inherit;font:inherit}
[data-liangxiang-theater] .radio-input input::placeholder{color:var(--liangxiang-main-sub);opacity:1}
[data-liangxiang-theater] .radio-input input:focus-visible{outline:2px solid var(--liangxiang-main-blue);outline-offset:1px}
[data-liangxiang-theater] .radio-preview{padding:5px 8px;border-radius:6px;background:var(--liangxiang-main-soft);overflow-wrap:anywhere}
[data-liangxiang-theater] .radio-preview span,[data-liangxiang-theater] .radio-status{color:var(--liangxiang-main-sub);font-size:12px}
[data-liangxiang-theater] .radio-original{white-space:pre-wrap;overflow-wrap:anywhere;color:inherit}
[data-liangxiang-theater] .radio-receipt,[data-liangxiang-theater] .radio-review{overflow-wrap:anywhere}
[data-liangxiang-theater] .radio-review{border-top:1px solid var(--liangxiang-main-line);padding:4px 0}
[data-liangxiang-theater] .radio-sheet button+button{margin-inline-start:6px}
@media(max-width:400px){[data-liangxiang-theater] header h2{font-size:16px}[data-liangxiang-theater] .balance{display:grid;font-size:12px;line-height:16px}[data-liangxiang-theater] .foot{height:32px}[data-liangxiang-theater] .actions{gap:4px}}


[data-liangxiang-theater]{width:min(480px,calc(100vw - 20px))}
[data-liangxiang-theater] .library-tools{display:flex;align-items:center;gap:8px;min-height:28px;margin:7px 0 3px}
[data-liangxiang-theater] .library-tools button{font-size:12px;padding:2px 8px}
[data-liangxiang-theater] .library-tools .active{background:var(--liangxiang-main-soft);font-weight:650}
[data-liangxiang-theater] .shows{margin:0 0 9px;padding:2px;box-sizing:border-box;height:146px;overflow-y:auto;overscroll-behavior:contain;align-content:start;grid-auto-rows:43px;gap:5px;scrollbar-width:thin}
[data-liangxiang-theater] .shows button{min-width:0;overflow:hidden;padding:2px 8px;line-height:17px}
[data-liangxiang-theater] .shows b,[data-liangxiang-theater] .shows span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-liangxiang-theater] .stage{max-height:35dvh;background:var(--liangxiang-main-soft);color:var(--liangxiang-main-ink)}
[data-liangxiang-theater] .film-cover{display:grid;gap:7px;text-align:center;padding:12px 22px}
[data-liangxiang-theater] .film-cover img{display:block;margin:0 auto;width:80px;height:min(80px,10dvh);object-fit:contain}
[data-liangxiang-theater] .film-cover strong{font-size:clamp(18px,4vw,25px)}
[data-liangxiang-theater] .film-cover small,[data-liangxiang-theater] .film-cover span{color:var(--liangxiang-main-sub)}
[data-liangxiang-theater] .foot{grid-template-columns:minmax(0,1fr) auto;height:34px}
[data-liangxiang-theater] .foot small{max-width:15em}
[data-liangxiang-theater] .foot small button{margin-inline-start:4px}
[data-liangxiang-theater] .foot>span{min-width:0;line-height:15px}
[data-liangxiang-theater] .foot>span>span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
@media(max-width:410px){[data-liangxiang-theater] .shows{grid-template-columns:minmax(0,1fr);height:119px;grid-auto-rows:35px}[data-liangxiang-theater] .shows button{display:flex;align-items:center;justify-content:space-between;gap:5px}[data-liangxiang-theater] .shows span{flex-shrink:0}}
`

const keyOf = (p: TheaterProgram) => editionKey(p.id,p.sha256)

interface DeskProps { sound: SoundLevel; onClose(): void; scope: string; initialSection:'film'|'radio' }
export function TheaterDialog(props: DeskProps): ReactElement {
  const [practice,setPractice] = useState('')
  const [section,setSection] = useState(props.initialSection)
  return <Desk key={practice} {...props} scope={practice ? props.scope+'.practice.'+practice : props.scope}
    practice={practice} setPractice={setPractice} section={section} setSection={setSection}/>
}
function Desk({sound,onClose,scope,practice,setPractice,section,setSection}: DeskProps & {
  practice:string;setPractice(v:string):void;section:'film'|'radio';setSection(v:'film'|'radio'):void
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [receipts,setReceipts] = useState(false), [selected,select] = useState('')
  const [wallet,setWallet] = useState<TheaterWallet | null>(null), [walletError,setWalletError] = useState(false)
  const readVersion = useRef(0), writing = useRef(false), receivedAt = useRef(0)
  const [clock,tick] = useState(0)
  const acceptWallet = useCallback((value: TheaterWallet) => {
    readVersion.current++
    receivedAt.current = Date.now()
    tick(receivedAt.current)
    setWallet(value); setWalletError(false)
  }, [])
  const [ordering,setOrdering] = useState(false), [retry,reload] = useState(0)
  const catalog = wallet?.catalog ?? LEGACY_CATALOG
  const live = wallet ? catalog.programs : []
  const known = new Map([...live,...(wallet?.editions ?? [])].map(p => [keyOf(p),p]))
  const tickets = new Map(wallet?.tickets.map(t => [editionKey(t.program,t.version),t]))
  const records = new Map(wallet?.tickets.map(t=>[t.id,t]))
  const items = receipts ? [...records.keys()].reverse() : live.map(keyOf)
  const selection = (items.includes(selected) ? selected : items[0]) ?? ''
  const record = receipts ? records.get(selection) : undefined
  const current = record ? editionKey(record.program,record.version) : selection
  // The initial film is a real selection too. Inserting a premiere above it must not stop playback.
  useEffect(() => {if (selection && selection !== selected) select(selection)},[selection,selected])
  const show = known.get(current), ticket = tickets.get(current)
  const serverNow = wallet?.server_time === undefined ? clock : wallet.server_time+Math.max(0,clock-receivedAt.current)
  const canBuy = live.some(p=>keyOf(p)===current)
  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useEffect(() => {
    const stop = new AbortController()
    let loading = false
    async function refresh(): Promise<void> {
      if (writing.current || loading || document.hidden) return
      const before = readVersion.current
      loading = true
      try {
        const res = await fetch(studioUrl('',practice),{signal:stop.signal,cache:'no-store'})
        if (!res.ok) throw Error()
        const result = parseTheaterWallet(await res.json())
        if (!stop.signal.aborted && before === readVersion.current && !writing.current) acceptWallet(result)
      } catch { if (!stop.signal.aborted && before === readVersion.current) setWalletError(true) }
      finally {loading = false}
    }
    void refresh()
    const timer = window.setInterval(refresh,8000)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return () => {stop.abort();clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
  }, [retry,acceptWallet,practice])
  useEffect(() => {
    if (wallet?.server_time === undefined) return
    const elapsed = Date.now()-receivedAt.current
    const expiry = wallet.tickets.reduce((soon,t)=>t.expires_at! > serverNow ? Math.min(soon,t.expires_at!) : soon, Infinity)
    if (!Number.isFinite(expiry)) return
    const timer = window.setTimeout(()=>tick(Date.now()),Math.max(0,expiry-wallet.server_time-elapsed))
    return () => clearTimeout(timer)
  }, [wallet,serverNow])
  function working(value:boolean):void {
    writing.current=value;readVersion.current++;setOrdering(value)
  }
  return <dialog ref={dialog} data-liangxiang-theater="" aria-labelledby="liangxiang-theater-title"
    onCancel={event => {event.preventDefault();onClose()}} onKeyDown={event => event.stopPropagation()}
    onClick={event => {if (event.target === dialog.current) {const box = dialog.current.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose()}}}>
    <style>{styles}</style>
    <header><h2 id="liangxiang-theater-title">点映 &amp; 请愿</h2><span className="balance" title={wallet?.balance.toLocaleString('zh-CN')}><span>{wallet?.practices?.length ? '试演可用' : '可用香火'}</span> <b>{wallet ? studioAmount(wallet.balance) : '—'} 炷</b></span><DialogCloseButton label="关闭点映与请愿" onClose={onClose}/></header>
    <nav className="studio-sections" aria-label="点映与请愿栏目"><button disabled={ordering} aria-pressed={section === 'film'} onClick={() => setSection('film')}>节目点映</button>
      <button disabled={ordering} aria-pressed={section === 'radio'} onClick={() => setSection('radio')}>请愿上梁小号</button>
      {!!wallet?.practices?.length && <select aria-label="试玩钱包" disabled={ordering} value={practice} onChange={e=>setPractice(e.currentTarget.value)}>
        <option value="">原试玩钱包</option>{wallet.practices.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select>}</nav>
    <div className="studio-body"><div className="film-sheet" aria-hidden={section !== 'film'} ref={el => { if (el) el.inert = section !== 'film' }} style={{visibility:section === 'film' ? 'visible' : 'hidden'}}>
      <div className="library-tools">{records.size ? <button disabled={ordering} aria-pressed={!receipts} onClick={() => setReceipts(false)}>节目库 · {live.length}</button> : <strong>节目库 · {live.length}</strong>}
        {!!records.size && <button disabled={ordering} aria-pressed={receipts} onClick={() => setReceipts(true)}>我的票根 · {records.size}</button>}</div>
      <div className="shows" aria-label={receipts ? '购票记录' : '节目库'}>{items.map(key => {
        const t = receipts ? records.get(key) : tickets.get(key), p = known.get(receipts && t ? editionKey(t.program,t.version) : key)
        return <button key={key} disabled={ordering} aria-pressed={key === selection} onClick={() => select(key)}>
          <b>{p?.name ?? t?.program}</b><span>{receipts && t ? ticketTime(t.at)+' 出票' : p ? p.character + ' · ' + Math.round(p.durationMs/1000) + ' 秒' : '历史场次'}{t ? validTicket(t,serverNow) ? ' · 有票' : ' · 已到期' : ''}</span>
        </button>
      })}</div>
      {show ? <TheaterPlayer key={current} show={show} receipt={record ?? ticket} receiptExpired={!validTicket(record ?? ticket,serverNow)} ticket={validTicket(ticket,serverNow) ? ticket : undefined}
        canBuy={canBuy} practice={practice} sound={sound} scope={scope} wallet={wallet} visible={section === 'film'}
        onWallet={acceptWallet} onIssued={id=>{if (receipts) select(id)}} onRefresh={()=>reload(n=>n+1)} onOrdering={working}/> : <><div className="stage">{ticket ? '此版片源暂不可用' : walletError ? '香火钱包暂时无法连接' : wallet ? '暂无在映节目' : '正在读取节目库…'}</div>
          <div className="actions" aria-hidden="true" style={{visibility:'hidden'}}><button disabled>看引子</button><button disabled>点映</button></div>
          <footer className="foot">{record && <span>私人票根 · {record.id.slice(0,8)} · 已付 {formatMarketIncense(record.paid)} 炷</span>}
          {walletError && <button onClick={() => reload(n => n+1)}>重新载入</button>}</footer></>}
    </div>{section === 'radio' && <StudioRadio wallet={wallet} scope={scope} practice={practice} onWallet={acceptWallet} onOrdering={working} onRefresh={()=>reload(n=>n+1)}/>}</div>
  </dialog>
}

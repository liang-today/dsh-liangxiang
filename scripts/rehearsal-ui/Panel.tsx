import { useEffect, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { Panel as MainPanel, type PanelProps } from '../../src/client/Panel.tsx'

declare const __LIANGXIANG_REHEARSAL_PAIRED_PORTS__: readonly number[]

/** Only the separate rehearsal build imports this wrapper. */
export function Panel(props: PanelProps): ReactElement {
  const [water, setWater] = useState<number | null>(null), [amount,setAmount] = useState(5)
  const [sequence, pulse] = useState(0), [run,setRun] = useState(0), [expanded,setExpanded] = useState(false)
  useEffect(() => {
    if (!run) return
    const beat = window.setInterval(() => pulse(n => n + 1), 3000)
    const end = window.setTimeout(() => setRun(0), 12_000)
    return () => { window.clearInterval(beat); window.clearTimeout(end) }
  }, [run])
  const simulate = (): void => { pulse(n => n + 1); setRun(n => n+1) }
  return <MainPanel {...props} pondPreview={{water, amount:run ? amount : 0, sequence:-sequence}} previewControls={createPortal(
    <aside data-liangxiang-preview-only="" style={{position:'fixed',right:8,bottom:8,zIndex:300,boxSizing:'border-box',maxWidth:'min(315px,calc(100vw - 16px))',background:'light-dark(#f4f8ff,#253347)',color:'light-dark(#355175,#dce9ff)',border:'1px solid light-dark(#bbcfe7,#516b89)',borderRadius:10,padding:'6px 9px',font:'12px/1.6 system-ui'}}>
      <style>{'[data-liangxiang-preview-only] button,[data-liangxiang-preview-only] select{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:5px;margin:2px;padding:1px 5px}'}</style>
      <button onClick={simulate}>模拟凝香</button><button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>演练工具</button>
      {run > 0 && <button onClick={() => setRun(0)}>结束模拟</button>}
      {expanded && <div><label>水位 <select value={water ?? 'live'} onChange={e => setWater(e.target.value === 'live' ? null : Number(e.target.value))}>
        <option value="live">真实水位</option>{[0,10,50,100,200,300,400,500].map(n => <option key={n} value={n}>{n} 炷</option>)}</select></label>
        <label>凝香 <select value={amount} onChange={e => setAmount(Number(e.target.value))}>{[1,5,20].map(n => <option key={n} value={n}>{n} 炷</option>)}</select></label>
        <div><button onClick={e => props.onOpenMarket?.('panel',e.currentTarget,e.detail === 0)}>查看日盘</button></div>
        {__LIANGXIANG_REHEARSAL_PAIRED_PORTS__.length === 2 && <div>五倍日盘演练
          {__LIANGXIANG_REHEARSAL_PAIRED_PORTS__.map((port, index) => <a key={port} href={`http://127.0.0.1:${port}/#liangxiang-open`}
            target="_blank" rel="noreferrer" style={{marginInlineStart:6,color:'inherit'}}>{index === 0 ? '新版钱包' : '2.0.0 钱包'}</a>)}</div>}
      </div>}</aside>, document.body)} />
}

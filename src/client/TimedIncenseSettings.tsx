import { useRef, useState, type ReactElement } from 'react'
import { VOTE_COUNT_MAX } from '../domain/vote.ts'
import { MAX_INTERVAL_MINUTES, type IncenseSchedule } from '../shared/day-end.ts'
import { DAILY_VOTE_LIMIT } from '../shared/incense-quota.ts'
import { color } from './theme.ts'

const settingsStyle = `
[data-liangxiang-timer-edit]{display:grid;place-items:center;align-self:stretch;width:24px;padding:0;border:0;background:transparent;color:${color.textSecondary};cursor:pointer}
[data-liangxiang-timer-edit]:hover,[data-liangxiang-timer-edit]:focus-visible{color:${color.brand};background:${color.bgHover}}
[data-liangxiang-timer-form]{box-sizing:border-box;width:min(280px,calc(100vw - 32px));padding:18px;border:1px solid ${color.border};border-radius:14px;background:${color.bgLayer};color:${color.textPrimary};box-shadow:0 12px 40px #07183330;font:inherit}
[data-liangxiang-timer-form]::backdrop{background:#16213355}
[data-liangxiang-timer-form] h3{margin:0 0 14px;font-size:15px}
[data-liangxiang-timer-form] label{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0;font-size:13px}
[data-liangxiang-timer-form] label span{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;width:96px;box-sizing:border-box;border:1px solid ${color.border};border-radius:7px;background:${color.bgSubtle};font-size:12px}
[data-liangxiang-timer-form] label span:focus-within{outline:2px solid ${color.brand}}
[data-liangxiang-timer-form] input{width:0;flex:1;min-width:0;padding:2px 0;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-variant-numeric:tabular-nums}
[data-liangxiang-timer-form] p{margin:12px 0;color:${color.textSecondary};font-size:12px;line-height:1.55}
[data-liangxiang-timer-form] footer{display:flex;justify-content:flex-end;gap:7px;margin-top:14px}
[data-liangxiang-timer-form] footer button{border:1px solid ${color.border};border-radius:7px;padding:5px 13px;background:${color.bgSubtle};color:inherit;font:inherit;font-size:12px}
[data-liangxiang-timer-form] footer button[type=submit]{color:${color.buttonPrimaryText};background:${color.buttonPrimaryFill}}
`

export function TimedIncenseSettings({ schedule, disabled, onSave }: {
  schedule: IncenseSchedule, disabled: boolean, onSave: (plan: IncenseSchedule) => Promise<boolean>
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState({ minutes: '', amount: '' })
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const minutes = Number(draft.minutes), amount = Number(draft.amount)
  const legacy = schedule.intervalMinutes > MAX_INTERVAL_MINUTES && minutes === schedule.intervalMinutes
  const valid = Number.isInteger(minutes) && minutes >= 1 && (legacy || minutes <= MAX_INTERVAL_MINUTES)
    && Number.isInteger(amount) && amount >= 1 && amount <= VOTE_COUNT_MAX
  const perDay = Math.min(DAILY_VOTE_LIMIT, Math.round(1440 * amount / minutes))
  return <>
    <style>{settingsStyle}</style>
    <button type="button" data-liangxiang-timer-edit="" disabled={disabled} aria-label="设置上香间隔和数量" aria-haspopup="dialog"
      onClick={() => { setDraft({ minutes: String(schedule.intervalMinutes), amount: String(schedule.amount) }); setError(false); dialog.current?.showModal() }}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h6m4 0h4M3 14h2m4 0h8"/><circle cx="11" cy="6" r="2"/><circle cx="7" cy="14" r="2"/></svg>
    </button>
    <dialog ref={dialog} data-liangxiang-timer-form="" aria-label="定时上香设置" onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}>
      <form onSubmit={async event => {
        event.preventDefault()
        if (!valid || saving) return
        setSaving(true)
        try {
          if (await onSave({ intervalMinutes: minutes, amount })) dialog.current?.close()
          else setError(true)
        } catch { setError(true) } finally { setSaving(false) }
      }}>
        <h3>定时上香</h3>
        <label>上香间隔<span><input aria-label="上香间隔" name="minutes" type="number" required min={1} max={legacy ? minutes : MAX_INTERVAL_MINUTES}
          value={draft.minutes} onChange={e => setDraft({ ...draft, minutes: e.target.value })} />分钟</span></label>
        <label>每次最多<span><input aria-label="每次炷数" name="amount" type="number" required min={1} max={VOTE_COUNT_MAX}
          value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} />炷</span></label>
        {legacy && <p>沿用原间隔。调整时可选 1–60 分钟。</p>}
        <p aria-live="polite">{valid ? `按全天折算，约 ${perDay.toLocaleString('zh-CN')} 炷。` : '请输入 1–60 分钟、1–500 炷。'}当日投满后歇到次日。</p>
        {error && <p role="alert">设置未保存，请重试。</p>}
        <footer><button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button type="submit" disabled={!valid || disabled || saving}>{saving ? '保存中…' : '保存'}</button></footer>
      </form>
    </dialog>
  </>
}

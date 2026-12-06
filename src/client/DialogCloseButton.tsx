import type { CSSProperties, ReactElement } from 'react'
import { mainColor } from './main-panel-theme.ts'

/** One centred, full-square close target across the blue dialogs. */
export function DialogCloseButton({ label, onClose, style, compact = false, ...attributes }: {
  label: string
  onClose: (keyboard?: boolean) => void
  style?: CSSProperties
  className?: string
  compact?: boolean
  'data-liangci-close'?: string
  'data-liangxiang-utility-close'?: string
}): ReactElement {
  return <><style>{`[data-liangxiang-dialog-close]:hover{filter:brightness(1.04)}[data-liangxiang-dialog-close]:active{transform:translateY(2px)}@media(prefers-reduced-motion:reduce){[data-liangxiang-dialog-close]:active{transform:none}}`}</style><button type="button" {...attributes} data-liangxiang-dialog-close="" aria-label={label} onClick={event => onClose(event.detail === 0)}
    style={{ display: 'grid', placeItems: 'center', flexShrink: 0, boxSizing: 'border-box', width: compact ? '20px' : '28px', height: compact ? '20px' : '28px',
      minWidth: compact ? '20px' : '28px', minHeight: compact ? '20px' : '28px', padding: 0, border: `1px solid ${mainColor.line}`, borderRadius: compact ? '6px' : '9px',
      color: mainColor.sub, background: mainColor.soft, boxShadow: compact ? 'none' : '0 2px 0 #111a261c', cursor: 'pointer', pointerEvents: 'auto', ...style }}>
    <svg width={compact ? 13 : 17} height={compact ? 13 : 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false" style={{ display: 'block', pointerEvents: 'none' }}><path d="m6 6 12 12M18 6 6 18" /></svg>
  </button></>
}

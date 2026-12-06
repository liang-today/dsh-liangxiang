import { DAILY_VOTE_FULL } from '../shared/incense-quota.ts'
import { DEFAULT_INCENSE_SCHEDULE, type IncenseSchedule } from '../shared/day-end.ts'
import { TimedIncenseSettings } from './TimedIncenseSettings.tsx'
import { liangziPolicyForVersion, LIANGZI_POLICY_VERSION } from '../domain/index.ts'
/**
 * The expanded 梁相 panel — exactly four visual regions (frozen UI contract):
 *
 *   1. 今日梁案 (single active case)
 *   2. overlay flanks | centered 梁子 + 香火环 | 梁位
 *   3. two equal-width vote buttons 夯 · 升梁 / 拉 · 降梁
 *   4. 三界香火 + 五行香客 + 右侧礼仪控制列（梁相案牍 / 进入梁祠）
 *
 * No personal-growth section, no ranking, no third option.
 * Presentational only (no hooks); the container wires state and callbacks.
 */
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement, ReactNode, RefObject } from 'react'
import { DialogCloseButton } from './DialogCloseButton.tsx'
import { LIANG_POSITION_DECIMALS, VOTE_COUNT_MAX, formatIncenseShare, formatRatioPercents, type LocalEpithet, type LocalIncenseStats, type VoteType } from '../domain/index.ts'
import {
  ABSURD_CLAIM_NOTICE,
  ACCOUNTING_UNAVAILABLE_HINT,
  COMMUNITY_UNAVAILABLE_REASON,
  WALLET_CLIENT_UPGRADE_HINT,
  AUTHORITY_MODE_NOTES,
  INCENSE_STAT_HINT,
  INCENSE_STAT_LABEL,
  MY_INCENSE_STAT_HINT,
  MY_INCENSE_STAT_LABEL,
  LIANGZI_STATE_LABELS,
  LIANG_POSITION_LABEL,
  LIANGCI_ENTRY_HINT,
  LIANGCI_ENTRY_LABEL,
  MARKET_TITLE,
  NO_INCENSE_REASON,
  OFFLINE_REASON,
  PANEL_TITLE,
  PANEL_TITLE_LOCAL,
  PLUGIN_VERSION,
  CYCLE_LOCAL_CASE_LABEL,
  STAT_LIFETIME_LABEL,
  STAT_SHARE_LABEL,
  STAT_TODAY_LABEL,
  VOTER_STAT_HINT,
  VOTER_STAT_LABEL,
  VOTE_DOWN_LABEL,
  VOTE_DOWN_NAME,
  VOTE_UP_LABEL,
  VOTE_UP_NAME,
  LOCAL_EPITHET_TITLE,
  formatLocalEpithetLine,
  isEmptyIncenseFeedback,
  RECONCILE_CONFIRM_CANCEL,
  RECONCILE_CONFIRM_OK,
  RECONCILE_CONFIRM_PROMPT,
  MODE_CONFIRM_CANCEL,
  MODE_CONFIRM_LOCAL,
  MODE_CONFIRM_OK,
  MODE_CONFIRM_ONLINE,
  UTILITY_BARS_HINT,
  UTILITY_BARS_LABEL,
  UTILITY_HINT,
  UTILITY_HOME_HINT,
  UTILITY_HOME_LABEL,
  UTILITY_LABEL,
  UTILITY_RECONCILE_LABEL,
  UTILITY_MODE_LOCAL_HINT,
  UTILITY_MODE_LOCAL_LABEL,
  UTILITY_MODE_ONLINE_HINT,
  UTILITY_MODE_ONLINE_LABEL,
  UTILITY_VERSION_LABEL,
  WELCOME_GIFT_LINE,
  WELCOME_LOCAL_LABEL,
  WELCOME_ONLINE_LABEL,
  WELCOME_PLAY_LINE,
  WELCOME_PRIVACY_NOTE,
  WELCOME_TAGLINE,
  WELCOME_TITLE,
  liangziRatioRangeText,
} from '../shared/index.ts'
import { DUMP_ARMED_CHARGE } from './vote-charge.ts'
import { BADGE_SIZE, PANEL_GAP, PANEL_WIDTH, type PanelPlacement } from './badge-position.ts'
import { duration, radius } from './tokens.ts'
import { HeavenHearIcon } from './HeavenHearIcon.tsx'
import { ArchiveDeskIcon, BarsGlyphIcon, HomepageIcon, MarketMiniatureIcon, ModeSwitchIcon, VersionSealIcon } from './UtilityIcons.tsx'
import { ThreeRealmsIncenseIcon, FivePhasePilgrimIcon } from './SocialStatIcons.tsx'
import { LiangAvatar } from './LiangAvatar.tsx'
import { LiangciIcon } from './LiangciIcon.tsx'
import { LiangQiRing, AVATAR_SLOT, RING_SIZE } from './LiangQiRing.tsx'
import { SoundIcon } from './SoundIcon.tsx'
import type { LiangxiangViewState } from './store.ts'
import { color, font } from './theme.ts'
import type { ThrottledProgress } from './use-throttle-fill.ts'
import { QqGroupCard } from './QqGroupCard.tsx'
import { ReleaseNotesDialog } from './ReleaseNotesDialog.tsx'
import { MAIN_PANEL_THEME_CSS, mainColor } from './main-panel-theme.ts'
import { MainPanelPond } from './MainPanelPond.tsx'
import { PersonalIncenseCaption, type PersonalIncenseCaptionState } from './PersonalIncenseCaption.tsx'
import { formatMainIncense } from './main-panel-presentation.ts'

const versionSuffixAt = PLUGIN_VERSION.search(/[-+]/)
const versionBase = versionSuffixAt < 0 ? PLUGIN_VERSION : PLUGIN_VERSION.slice(0, versionSuffixAt)
const versionSuffix = versionSuffixAt < 0 ? '' : PLUGIN_VERSION.slice(versionSuffixAt + 1)
const marketEntryHint = `${MARKET_TITLE}：查看行情与仓位`

export interface PanelProps {
  /** Optional visual inputs from the private rehearsal wrapper. */
  pondPreview?: { water: number | null; sequence: number; amount: number }
  previewControls?: ReactNode
  state: LiangxiangViewState
  reducedMotion: boolean
  /** Smoothed + rate-extrapolated fill for the 油门 animation (optional). */
  throttle?: ThrottledProgress
  /** Sound volume step 0-3 (无/小/中/大). */
  soundLevel: number
  onCycleSound: () => void
  /** First-run welcome overlay visibility. */
  welcomeVisible: boolean
  onChooseOnline: () => void
  /** First-run: switch this Host to the in-process local loop. */
  onChooseLocal: () => void
  /** Version-scoped update notes; first installs see this after welcome. */
  releaseNotesVisible: boolean
  onReleaseNotesClose: () => void
  avatarPulse: boolean
  /** Actual incense gained in the latest live update; 0 means no feedback. */
  condensedIncense: number
  /** Transient confirmed settlement feedback; never derived from request activity. */
  incenseCaption?: PersonalIncenseCaptionState
  onInspectIncense?: () => void
  pondRef?: RefObject<HTMLDivElement>
  /** Transient feedback line under the buttons (e.g. 已上香), empty = none. */
  voteFeedback: string
  /** Play one short pop on the 梁位 value (the container detects the change). */
  positionPulse?: boolean
  /** Where to draw relative to the (freely placeable) badge. */
  placement?: PanelPlacement
  /** Presentation-only tweened counts from the container. */ 
  displayTotalIncense?: number
  displayUniqueVoters?: number
  onDayEndConfigure?: (schedule: IncenseSchedule) => Promise<boolean>
  onDayEndToggle?: () => void
  onDayEndDirection?: (voteType: VoteType) => void
  dayEndPending?: boolean
  onVote: (voteType: VoteType) => void
  /** Synthetic/read-screen click. Pointer holds must not also fire this. */
  onVoteClick?: (voteType: VoteType) => void
  /** Pointer charge for dump; the container owns timers (this file stays hook-free). */
  onVotePointerDown?: (voteType: VoteType, event: PointerEvent<HTMLButtonElement>) => void
  onVotePointerUp?: (voteType: VoteType, event: PointerEvent<HTMLButtonElement>) => void
  onVotePointerCancel?: () => void
  chargeVoteType?: VoteType | null
  /** 0..1 lightning intensity while a button is held. */
  charge?: number
  /** After a dump lands: strike the vote row once. */
  dumpBurst?: VoteType | null
  /** Local-only 梁号 painted in the reserved feedback row when idle. */
  localEpithet?: LocalEpithet | null
  /** Local-only incense ledger painted inside the 三界香火 detail. */
  localIncense?: LocalIncenseStats | null
  /** Last broadcast hidden by this browser; a new server ID remains visible. */
  dismissedBroadcastId?: string | null
  /** Cosmetic acknowledgement for the currently visible broadcast. */
  onBroadcastDismiss?: (broadcastId: string) => void
  /** Empty-pool click: never sends a vote; plays the playful local cue. */
  onInsufficientVote: (voteType: VoteType) => void
  onClose: () => void
  /** First click: open the confirm chip. Confirm is the expensive sync. */
  onReconcileAsk: () => void
  onReconcileConfirm: () => void
  onReconcileCancel: () => void
  reconcilePending: boolean
  /** Region 4's themed utility drawer; normal synchronization remains automatic. */
  utilityOpen: boolean
  onUtilityToggle: () => void
  onUtilityClose: (returnFocus?: boolean) => void
  utilityHintSuppressed?: boolean
  ritualResting?: Partial<Record<'market' | 'utility' | 'liangci', 'pointer' | 'keyboard'>>
  onRitualReactivate?: (kind: 'market' | 'utility' | 'liangci') => void
  onRitualLeave?: (kind: 'market' | 'utility' | 'liangci') => void
  onUtilityEnter?: () => void
  onUtilityLeave?: () => void
  onUtilityFocus?: (keyboard: boolean, trigger: boolean) => void
  onUtilityBlur?: () => void
  onUtilityPointerInput?: () => void
  onUtilityKeyboardInput?: (key: string) => void
  onOpenHomepage: () => void
  modeConfirmOpen: boolean
  modeChanging: boolean
  onModeAsk: () => void
  onModeConfirm: () => void
  onModeCancel: () => void
  onShowVersion: () => void
  /** Separate market window; this does not add a fifth main-panel region. */
  onOpenMarket?: (origin: 'panel' | 'utility', trigger: HTMLButtonElement, keyboard: boolean) => void
  /** Open the read-only 梁祠 calendar; remains inside Region 4. */
  onOpenLiangci: () => void
  /**
   * 走势: open the read-only 梁位 chart. It sits on its own full-width row under
   * the 2x2 tiles and never becomes a fifth panel region.
   */
  onOpenBars?: () => void
  /** Whether the chart dialog is on screen. */
  barsOpen?: boolean
  /** LOCAL_FAKE_DEV only: cycle the prepared 今日梁案 list. */
  onCycleLocalCase?: () => void
}

function panelChrome(): CSSProperties {
  return {
  position: 'absolute',
  width: `${PANEL_WIDTH}px`,
  maxWidth: '100vw',
  overflow: 'visible',
  boxSizing: 'border-box',
  padding: '10px 12px 8px',
  borderRadius: `${radius.xl}px`,
  border: `1px solid ${mainColor.line}`,
  background: mainColor.paper,
  color: mainColor.ink,
  fontFamily: font.family,
  boxShadow: '0 18px 48px rgba(0, 0, 0, 0.24), 0 2px 8px rgba(0, 0, 0, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
  pointerEvents: 'auto',
  isolation: 'isolate',
  outline: 'none',
  }
}

const STAT_ICON_SIZE = 16
const BROADCAST_MARQUEE_MIN_CHARS = 20
const UTILITY_DRAWER_WIDTH = 242

const statStyle: CSSProperties = {
  position: 'relative',
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  gridTemplateRows: 'subgrid',
  gridRow: '1 / 3',
  columnGap: '3px',
  alignItems: 'center',
  minWidth: 0,
  whiteSpace: 'nowrap',
  cursor: 'help',
  outline: 'none',
}

const statIconStyle: CSSProperties = {
  gridColumn: 1,
  gridRow: '1 / 3',
  alignSelf: 'center',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
}

const statLabelRowStyle: CSSProperties = {
  gridColumn: 2,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 0,
}

const statLabelStyle: CSSProperties = {
  fontSize: '11px',
  fontWeight: 600,
  lineHeight: '16px',
  letterSpacing: '0px',
  color: color.textPrimary,
}

const statValueStyle: CSSProperties = {
  gridColumn: 2,
  fontVariantNumeric: 'tabular-nums',
  fontFeatureSettings: '"tnum"',
  fontSize: '13px',
  fontWeight: 700,
  lineHeight: '16px',
  color: color.textPrimary,
  textAlign: 'center',
  width: '100%',
  minWidth: 0,
  whiteSpace: 'nowrap',
}

/** Keep tiny social slots bounded; the custom detail and aria keep exact counts. */
function socialCount(value: number): string {
  return formatMainIncense(value)
}

/**
 * Flank numbers use compact K/M/B so `5 炷` and `50K 当量` stay the same
 * visual width. The ring is already overlay-centered; this stops the *text*
 * of the two wings from looking ragged when one side hits thousands.
 */
const numericStyle: CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
  fontFeatureSettings: '"tnum"',
}

/** One voice for `梁位 83.021952% → 梁祖` — same size/weight, quiet glue vs facts. */
const positionLineStyle: CSSProperties = {
  fontFamily: font.family,
  fontSize: '11px',
  fontWeight: 600,
  lineHeight: '18px',
  letterSpacing: '0.15px',
}

const positionGlueStyle: CSSProperties = {
  ...positionLineStyle,
  color: color.textSecondary,
}

const positionFactStyle: CSSProperties = {
  ...positionLineStyle,
  color: color.textPrimary,
}

/**
 * Personal flanks overlay the core; they never take in-flow width.
 * Different digit widths must never pull `space-between` off-center, otherwise
 * the 梁子, ring, and incense dots drift sideways.
 */
const FLANK_WIDTH = 52
/** Top pad must clear 日/月 glyphs that sit outside the 126px ring box. */
const CORE_PAD_Y = 10
/** Room for the absolutely positioned 梁位 pill under the ring. */
const CORE_PAD_BOTTOM = 32

const coreStyle: CSSProperties = {
  position: 'relative',
  padding: `${CORE_PAD_Y}px 0 ${CORE_PAD_BOTTOM}px`,
  overflow: 'visible',
  isolation: 'isolate',
}

const coreAnchorStyle: CSSProperties = {
  position: 'relative',
  zIndex: 3,
  display: 'flex',
  justifyContent: 'center',
}

const flankStyle: CSSProperties = {
  position: 'absolute',
  top: `${CORE_PAD_Y}px`,
  height: `${RING_SIZE}px`,
  width: `${FLANK_WIDTH}px`,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '2px',
  overflow: 'visible',
  whiteSpace: 'nowrap',
  pointerEvents: 'auto',
}

const voteRowStyle: CSSProperties = {
  position: 'relative',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '8px',
  marginTop: '6px',
}

const voteButtonBase: CSSProperties = {
  position: 'relative',
  isolation: 'isolate',
  overflow: 'hidden',
  width: '100%',
  boxSizing: 'border-box',
  minHeight: '38px',
  padding: '7px 0',
  borderRadius: '11px',
  fontFamily: font.family,
  fontSize: '13px',
  fontWeight: 700,
  lineHeight: '18px',
  textAlign: 'center',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  border: `1px solid ${color.border}`,
  touchAction: 'manipulation',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  transition: 'transform 100ms ease, box-shadow 120ms ease, filter 120ms ease, border-color 120ms ease',
}

/** Anchor the panel above or below the badge — never beside it. */
function placementStyle(placement: PanelPlacement): CSSProperties {
  const stack = placement.stack === 'below'
    ? { top: `calc(100% + ${PANEL_GAP}px)` }
    : { bottom: `calc(100% + ${PANEL_GAP}px)` }
  const horizontal = { left: placement.offsetX === undefined
    ? placement.align === 'end' ? `calc(${BADGE_SIZE}px - ${PANEL_WIDTH}px)` : '0px'
    : `${placement.offsetX}px` }
  return { ...horizontal, ...stack }
}

/** Panel-scoped CSS that inline styles cannot express (focus ring, keyframes). */
// Expand selector prefixes once; the resulting CSS is byte-for-byte unchanged.
/* Transform gives each button a stacking context. A visible pointer hint must
   also clear an adjacent keyboard hint; suppressed hints never raise a layer. */
const PANEL_CSS = `${MAIN_PANEL_THEME_CSS}
[data-~panel]{animation:@Lpanel-enter 110ms cubic-bezier(.2,.8,.2,1) both;}[data-~panel] button:focus-visible{outline:2px solid ${color.brand};outline-offset:2px;}[data-~panel] button[disabled]{opacity:0.55;cursor:not-allowed;}[data-~panel] button[aria-disabled="true"]:not([disabled]){opacity:0.72;cursor:pointer;}[data-~inspect-incense]{transition:transform 160ms ease;}[data-~inspect-incense]:active{transform:scale(1.04,.96);}[data-~vote]:hover:not([disabled]){transform:translateY(-1px);filter:brightness(1.04);box-shadow:0 8px 18px rgba(0, 0, 0, 0.16);}[data-~vote]:active:not([disabled]){transform:translateY(1px) scale(0.985);box-shadow:0 2px 7px rgba(0, 0, 0, 0.14);}[data-~vote][data-charging]{--charge:0;z-index:1;color:#f5fcff !important;filter:brightness(calc(1.08 + (var(--charge) * 1.15))) saturate(calc(1 + (var(--charge) * 0.55)));box-shadow:0 0 calc(10px + (var(--charge) * 28px)) color-mix(in srgb, #dff2ff calc(40% + (var(--charge) * 60%)), transparent),
    0 0 calc(22px + (var(--charge) * 36px)) color-mix(in srgb, #8cc8f6 calc(var(--charge) * 70%), transparent),
    inset 0 0 calc(12px + (var(--charge) * 18px)) color-mix(in srgb, #c6e8ff calc(var(--charge) * 55%), transparent);animation:@Lvote-quake calc(130ms - (var(--charge) * 80ms)) linear infinite;}[data-~vote][data-charging][data-armed]{animation-duration:55ms;}[data-~vote="down"][data-charging]{color:#f4fbff !important;background:linear-gradient(135deg, ${color.ritualCool}, color-mix(in srgb, ${color.ritualCool} 46%, #182232)) !important;border-color:color-mix(in srgb, ${color.ritualCool} 82%, #b7dcff) !important;filter:brightness(calc(1.04 + (var(--charge) * 0.4))) saturate(calc(1.12 + (var(--charge) * 0.38)));box-shadow:0 0 calc(10px + (var(--charge) * 28px)) color-mix(in srgb, #9fd0ff calc(38% + (var(--charge) * 52%)), transparent),
    0 0 calc(22px + (var(--charge) * 36px)) color-mix(in srgb, #3d6aa8 calc(var(--charge) * 72%), transparent),
    inset 0 0 calc(12px + (var(--charge) * 18px)) color-mix(in srgb, #d4efff calc(var(--charge) * 42%), transparent);}[data-~vote-fill]{position:absolute;left:0;right:0;bottom:0;height:calc(var(--charge) * 100%);pointer-events:none;background:linear-gradient(180deg, rgba(245, 252, 255, 0.96) 0%, rgba(140, 200, 246, 0.88) 55%, rgba(53, 95, 159, 0.72) 100%);opacity:calc(0.25 + (var(--charge) * 0.7));mix-blend-mode:screen;}[data-~vote="down"] [data-~vote-fill]{background:linear-gradient(180deg, rgba(245, 252, 255, 0.96) 0%, rgba(120, 190, 255, 0.82) 55%, rgba(40, 70, 160, 0.7) 100%);}[data-~vote-bolt]{position:absolute;top:-28%;width:18px;height:160%;pointer-events:none;background:linear-gradient(180deg, #ffffff 0%, #dff2ff 38%, #8cc8f6 70%, transparent 100%);clip-path:polygon(42% 0, 78% 22%, 52% 22%, 88% 58%, 36% 40%, 58% 40%, 12% 100%, 48% 62%, 30% 62%, 62% 0);mix-blend-mode:plus-lighter;opacity:calc(var(--charge) * 0.95);filter:drop-shadow(0 0 6px #c6e8ff);animation:@Lvote-bolt calc(160ms - (var(--charge) * 90ms)) steps(2, end) infinite;}[data-~vote="down"] [data-~vote-bolt]{background:linear-gradient(180deg, #ffffff 0%, #d7f0ff 38%, #7ec8ff 70%, transparent 100%);filter:drop-shadow(0 0 6px #c8ecff);}[data-~vote-bolt="a"]{left:18%;}[data-~vote-bolt="b"]{right:16%;transform:scaleX(-1);animation-delay:40ms;}[data-~vote-label]{position:relative;z-index:1;}[data-~broadcast-dismiss]:hover,
[data-~broadcast-dismiss]:focus-visible{color:${color.textPrimary} !important;opacity:1 !important;background:color-mix(in srgb, ${color.ritualEmber} 10%, ${color.bgSubtle}) !important;border-color:color-mix(in srgb, ${color.ritualEmber} 40%, ${color.border}) !important;}[data-~broadcast-viewport]:hover [data-~broadcast-track][data-scrolling]{animation-play-state:paused;}[data-~region="vote"][data-dump-burst]{animation:@Ldump-row 420ms ease-out;}[data-~region="vote"][data-dump-burst]::after{content:"";position:absolute;inset:-18px -8px;pointer-events:none;background:linear-gradient(100deg, transparent 30%, rgba(245, 252, 255, 0.88) 48%, rgba(140, 200, 246, 0.55) 50%, rgba(245, 252, 255, 0.88) 52%, transparent 70%),
    radial-gradient(ellipse at 50% 50%, rgba(198, 232, 255, 0.55), transparent 62%);mix-blend-mode:screen;animation:@Ldump-sheet 420ms ease-out both;}[data-~region="vote"][data-dump-burst="down"]::after{background:linear-gradient(100deg, transparent 30%, rgba(230, 246, 255, 0.9) 48%, rgba(110, 180, 255, 0.55) 50%, rgba(230, 246, 255, 0.9) 52%, transparent 70%),
    radial-gradient(ellipse at 50% 50%, rgba(180, 220, 255, 0.55), transparent 62%);}@keyframes @Lvote-quake{0%{transform:translate(0, 0) rotate(0deg);}25%{transform:translate(calc(var(--charge) * -3.6px), calc(var(--charge) * 2.4px)) rotate(calc(var(--charge) * -1.4deg));}50%{transform:translate(calc(var(--charge) * 3.2px), calc(var(--charge) * -2.2px)) rotate(calc(var(--charge) * 1.1deg));}75%{transform:translate(calc(var(--charge) * -2.6px), calc(var(--charge) * -1.8px)) rotate(calc(var(--charge) * 0.9deg));}100%{transform:translate(0, 0) rotate(0deg);}}@keyframes @Lvote-bolt{0%{opacity:0.05;transform:translateY(8%) scaleY(0.86);}50%{opacity:calc(0.55 + (var(--charge) * 0.45));transform:translateY(-4%) scaleY(1.12);}100%{opacity:0.12;transform:translateY(6%) scaleY(0.9);}}@keyframes @Ldump-row{0%{filter:brightness(2.2);transform:scale(1.03);}100%{filter:brightness(1);transform:scale(1);}}@keyframes @Ldump-sheet{0%{opacity:1;}100%{opacity:0;}}@keyframes @Lpanel-enter{from{opacity:0.8;}to{opacity:1;}}@keyframes @Lposition-pop{0%{transform:translateY(6px) scale(0.92);opacity:0.35;}40%{transform:translateY(-2px) scale(1.08);opacity:1;filter:brightness(1.7);}100%{transform:translateY(0) scale(1);opacity:1;}}@keyframes @Lbroadcast-marquee{from{transform:translateX(0);}to{transform:translateX(-50%);}}[data-~ritual]{position:relative;display:inline-flex;align-items:center;gap:3px;border:none;background:${color.bgSubtle};padding:3px 6px;margin:0;border-radius:9px;cursor:pointer;font-family:inherit;font-size:12px;line-height:16px;letter-spacing:0.2px;color:${color.textSecondary};box-shadow:inset 0 0 0 1px ${color.border};transform:translateY(0);transition:color 60ms ease, background-color 60ms ease, box-shadow 60ms ease, transform 60ms ease;}[data-~ritual]:hover:not(:disabled),
[data-~ritual]:focus-visible{color:${color.textPrimary};background:${color.bgLayer};box-shadow:inset 0 0 0 1px ${color.brand}, 0 4px 10px rgba(0, 0, 0, 0.12);transform:translateY(-1px);}[data-~ritual]:focus-visible:not([data-~ritual-resting]):not([data-~hint-suppressed]){z-index:1;}[data-~ritual]:hover:not(:disabled):not([data-~ritual-resting]):not([data-~hint-suppressed]){z-index:2;}[data-~market-entry]{--@Lritual-rest-color:${color.ritualEmberText};--@Lritual-rest-background:color-mix(in srgb, ${color.ritualEmber} 7%, ${color.bgLayer});--@Lritual-rest-shadow:inset 0 0 0 1px color-mix(in srgb, ${color.ritualEmber} 28%, ${color.border});width:78px;box-sizing:border-box;justify-content:center;padding:3px 5px;font-weight:700;color:var(--@Lritual-rest-color);background:var(--@Lritual-rest-background);box-shadow:var(--@Lritual-rest-shadow);}[data-~market-entry] > svg{width:20px;height:16px;flex-shrink:0;}[data-~utility-slot][data-~compact] [data-~utility-trigger],
[data-~utility-slot][data-~compact] [data-~liangci-entry]{width:37px;box-sizing:border-box;justify-content:center;gap:3px;padding:3px 4px;letter-spacing:0;font-weight:700;}[data-~utility-drawer]{animation:@Lpanel-enter 120ms cubic-bezier(.2,.8,.2,1) both;}[data-~utility-action]{box-sizing:border-box;min-width:0;min-height:48px;height:48px;display:grid;grid-template-columns:20px minmax(0, 1fr);grid-template-rows:auto auto;align-items:center;column-gap:6px;padding:6px;border:1px solid ${color.border};border-radius:9px;background:${color.bgSubtle};color:${color.textPrimary};font:inherit;line-height:14px;text-align:left;cursor:pointer;}[data-~utility-action] > svg{grid-row:1 / 3;color:${color.ritualEmber};}[data-~utility-action="reconcile"]{height:auto;}[data-~utility-action] > strong,
[data-~utility-action] > span:not([data-~version-label]){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.@Lutility-mini-candle{transform-box:fill-box;transform-origin:center;transition:transform 150ms ease;}[data-~market-entry]:is(:hover, :focus-visible) .@Lutility-mini-candle:nth-of-type(even){transform:translateY(-1px);}[data-~market-entry][data-motion="false"] .@Lutility-mini-candle{transform:none;transition:none;}[data-~version-label]{grid-column:2;grid-row:1 / 3;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:3px;min-width:0;text-align:left;line-height:1.3;white-space:nowrap;}[data-~version-label] strong{font-size:11px;}[data-~version-label] > span{font-size:10px;color:${color.textSecondary};}[data-~utility-action]:hover:not(:disabled),
[data-~utility-action]:focus-visible{border-color:${color.brand};background:color-mix(in srgb, ${color.brand} 5%, ${color.bgLayer});}[data-~utility-action="day-end"][aria-pressed="true"]{border-color:color-mix(in srgb, ${color.ritualGold} 55%, ${color.border});background:color-mix(in srgb, ${color.ritualGold} 9%, ${color.bgLayer});}[data-~day-end-hint]{position:absolute;right:0;bottom:calc(100% + 6px);z-index:4;width:max-content;max-width:min(200px, calc(100vw - 32px));box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid ${color.border};background:${color.bgLayer};box-shadow:0 6px 16px rgba(0, 0, 0, 0.16);color:${color.textPrimary};font-size:11px;line-height:1.5;text-align:left;white-space:normal;visibility:hidden;opacity:0;transform:translateY(3px);pointer-events:none;transition:opacity 60ms ease, transform 60ms ease;}[data-~day-end-control]:hover [data-~day-end-hint],
[data-~utility-action="day-end"]:focus-visible + [data-~day-end-hint]{visibility:visible;opacity:1;transform:translateY(0);}[data-~day-end-summary]{display:block;}[data-~day-end-direction]{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;padding-top:6px;border-top:1px solid ${color.border};color:${color.textSecondary};white-space:nowrap;}[data-~day-end-direction] strong{color:${color.ritualEmberText};font-weight:600;}[data-~ritual] [data-~hint]{position:absolute;right:0;bottom:calc(100% + 6px);z-index:2;padding:5px 8px;border-radius:9px;border:1px solid ${color.border};background:${color.bgLayer};box-shadow:0 6px 16px rgba(0, 0, 0, 0.16);color:${color.textPrimary};font-size:11px;letter-spacing:0;line-height:1.35;white-space:nowrap;opacity:0;transform:translateY(4px);pointer-events:none;transition:opacity 40ms ease, transform 40ms ease;transition-delay:0s;}[data-~ritual]:hover:not(:disabled) [data-~hint],
[data-~ritual]:focus-visible [data-~hint]{opacity:1;transform:translateY(0);}[data-~utility-trigger] [data-~hint]{top:calc(100% + 6px);bottom:auto;transform:translateY(-4px);}[data-~utility-slot][data-~compact] [data-~liangci-entry] [data-~hint]{top:calc(100% + 6px);bottom:auto;transform:translateY(-4px);}[data-~utility-slot]:has([data-~ritual]:hover) [data-~ritual]:focus-visible:not(:hover) [data-~hint]{opacity:0;}[data-~utility-slot] [data-~ritual][data-~hint-suppressed] [data-~hint]{opacity:0;}[data-~utility-slot] [data-~ritual][data-~ritual-resting] [data-~hint]{opacity:0;transition:none;}[data-~utility-slot] [data-~ritual][data-~ritual-resting="pointer"]{outline:none;color:var(--@Lritual-rest-color, ${color.textSecondary});background:var(--@Lritual-rest-background, ${color.bgSubtle});box-shadow:var(--@Lritual-rest-shadow, inset 0 0 0 1px ${color.border});transform:translateY(0);transition:none;}[data-~stat] [data-~stat-hint]{position:absolute;left:0;bottom:calc(100% + 8px);z-index:3;min-width:168px;padding:8px 10px;border-radius:10px;border:1px solid ${color.border};background:${color.bgLayer};box-shadow:0 8px 20px rgba(0, 0, 0, 0.16);color:${color.textPrimary};opacity:0;transform:translateY(4px);pointer-events:none;transition:opacity 40ms ease, transform 40ms ease;}[data-~stat]:hover [data-~stat-hint],
[data-~stat]:focus-within [data-~stat-hint]{opacity:1;transform:translateY(0);}@keyframes @Lstate-cross{0%{filter:none;transform:scale(1);}35%{filter:drop-shadow(0 0 16px color-mix(in srgb, ${color.ritualGold} 88%, transparent)) drop-shadow(0 0 28px color-mix(in srgb, ${color.ritualEmber} 55%, transparent));transform:scale(1.08);}100%{filter:none;transform:scale(1);}}[data-~avatar][data-crossing]{animation:@Lstate-cross ${duration.crossMs}ms ease-out 1;}[data-~stat-hint] strong{display:block;font-size:11px;font-weight:700;letter-spacing:0.2px;margin-bottom:6px;}[data-~stat-hint] dl{margin:0;display:grid;grid-template-columns:auto 1fr;column-gap:12px;row-gap:3px;font-size:11px;line-height:1.35;}[data-~stat-hint] dt{margin:0;color:${color.textTertiary};font-weight:500;}[data-~stat-hint] dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;font-feature-settings:"tnum";font-weight:600;color:${color.textPrimary};}[data-~stat-mine]{margin-top:8px;padding-top:8px;border-top:1px solid color-mix(in srgb, ${color.border} 80%, transparent);}@keyframes @Lcondense{0%{opacity:0;transform:translate(-50%, 16px) scale(0.72);}18%{opacity:1;transform:translate(-50%, -2px) scale(1.08);}62%{opacity:1;transform:translate(-50%, -8px) scale(1);}100%{opacity:0;transform:translate(-50%, -16px) scale(0.9);}}@media (prefers-reduced-motion: reduce){[data-~panel],
  [data-~panel] *{animation:none !important;transition:none !important;}[data-~inspect-incense]:active{transform:none !important;}}`.replaceAll('@L', 'liangxiang-').replaceAll('[data-~', '[data-liangxiang-')

const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

function formatMineLine(total: number, upShare: string, up: number, down: number): string {
  if (total <= 0) return `0 · ${upShare}`
  return `${total.toLocaleString('zh-CN')} · 夯${upShare}（${up}/${down}）`
}

function SocialStatHint(props: {
  kind: 'incense' | 'voters'
  label: string
  today: number
  lifetime: number
  mine?: LocalIncenseStats | null
}): ReactElement {
  const todayText = props.today.toLocaleString('zh-CN')
  const lifetimeText = props.lifetime.toLocaleString('zh-CN')
  const mine = props.mine
  return (
    <div data-liangxiang-stat-hint={props.kind} role="tooltip">
      <strong>{props.label}</strong>
      <dl>
        <dt>{STAT_TODAY_LABEL}</dt>
        <dd>{todayText}</dd>
        <dt>{STAT_LIFETIME_LABEL}</dt>
        <dd>{lifetimeText}</dd>
      </dl>
      {mine === undefined || mine === null ? null : (
        <div data-liangxiang-stat-mine="">
          <strong>{MY_INCENSE_STAT_LABEL}</strong>
          <dl>
            <dt>{STAT_TODAY_LABEL}</dt>
            <dd>{formatMineLine(mine.today.total, mine.today.upShare, mine.today.up, mine.today.down)}</dd>
            <dt>{STAT_LIFETIME_LABEL}</dt>
            <dd>{formatMineLine(mine.lifetime.total, mine.lifetime.upShare, mine.lifetime.up, mine.lifetime.down)}</dd>
            <dt>{STAT_SHARE_LABEL}</dt>
            <dd>
              {STAT_TODAY_LABEL}
              {' '}
              {'—（本机按日累计）'}
              {' · '}
              {STAT_LIFETIME_LABEL}
              {' '}
              {formatIncenseShare(mine.lifetime.total, props.lifetime)}
            </dd>
          </dl>
        </div>
      )}
    </div>
  )
}

export function Panel(props: PanelProps): ReactElement {
  const {
    state, reducedMotion, throttle, soundLevel, onCycleSound,
    welcomeVisible, onChooseOnline, onChooseLocal, releaseNotesVisible, onReleaseNotesClose,
    avatarPulse, incenseCaption, onInspectIncense, pondRef, voteFeedback,
    onVote,
    onDayEndToggle = () => undefined, onDayEndDirection = () => undefined, dayEndPending = false,
    onVoteClick = () => undefined,
    onVotePointerDown = () => undefined,
    onVotePointerUp = () => undefined,
    onVotePointerCancel = () => undefined,
    chargeVoteType = null,
    charge = 0,
    dumpBurst = null,
    localEpithet = null,
    localIncense = null,
    dismissedBroadcastId = null,
    onBroadcastDismiss = () => undefined,
    onInsufficientVote, onClose, onReconcileAsk, onReconcileConfirm, onReconcileCancel,
    reconcilePending, utilityOpen, onUtilityToggle, onUtilityClose, onOpenHomepage,
    utilityHintSuppressed = false, ritualResting = {}, onRitualReactivate, onRitualLeave, onUtilityEnter, onUtilityLeave, onUtilityFocus, onUtilityBlur, onUtilityPointerInput, onUtilityKeyboardInput,
    modeConfirmOpen, modeChanging, onModeAsk, onModeConfirm, onModeCancel,
    onShowVersion, onOpenMarket, onOpenLiangci, onCycleLocalCase,
    onOpenBars = () => undefined,
    barsOpen = false,
  } = props
  const placement = props.placement ?? { stack: 'above', align: 'start' }
  const positionPulse = props.positionPulse ?? false
  const { snapshot, personal, activeCase, lifetimeIncense, lifetimeVoters } = state
  const shownIncense = props.displayTotalIncense ?? snapshot.totalIncense
  const shownVoters = props.displayUniqueVoters ?? snapshot.uniqueVoters
  // Smoothed confirmed ring geometry, exact numeric captions. The
  // authoritative remaining incense / vote availability stay on `personal`.
  const displayFill = throttle?.fill ?? personal.liangQiFill
  const unknownTokenPolicy = state.activeCase.id === 'connecting' && !state.authorityAvailable
  const streamingActive = state.connection === 'live' && state.streamingActive === true
  const offline = state.connection !== 'live'
  const communityUnavailable = state.authorityMode === 'DEV_STAGING_ONLY' && !state.authorityAvailable
  const targetMode = state.authorityMode === 'LOCAL_FAKE_DEV' ? 'online' : 'local'
  const modeLabel = targetMode === 'online' ? UTILITY_MODE_ONLINE_LABEL : UTILITY_MODE_LOCAL_LABEL
  const modeHint = targetMode === 'online' ? UTILITY_MODE_ONLINE_HINT : UTILITY_MODE_LOCAL_HINT
  const modePrompt = targetMode === 'online' ? MODE_CONFIRM_ONLINE : MODE_CONFIRM_LOCAL
  const authorityUnavailable = offline || communityUnavailable
  const communityUnavailableReason = state.authorityReason === null
    ? COMMUNITY_UNAVAILABLE_REASON
    : state.authorityReason === WALLET_CLIENT_UPGRADE_HINT
      ? WALLET_CLIENT_UPGRADE_HINT
      : `无法连接天庭：${state.authorityReason}`
  const plan = state.dayEnd?.schedule ?? (state.dayEnd?.enabled ? undefined : DEFAULT_INCENSE_SCHEDULE)
  const scheduleCopy = plan ? `每 ${plan.intervalMinutes} 分钟，最多 ${plan.amount} 炷` : '满 500 炷后每 10 分钟上香，23:59 收尾'
  const outOfIncense = personal.remainingIncense <= 0
  const dailyFull = state.quota?.vote_remaining === 0
  const votingDisabled = outOfIncense || authorityUnavailable || dailyFull
  const disabledReason = offline
    ? OFFLINE_REASON
    : communityUnavailable
      ? communityUnavailableReason
    : dailyFull ? DAILY_VOTE_FULL : outOfIncense
      ? NO_INCENSE_REASON
      : ''
  const absurdNotice = state.accountingNotice === 'claim_capped_absurd'
  const epithetLine = localEpithet === null ? '' : formatLocalEpithetLine(localEpithet.dedication, localEpithet.stance)
  const visibleBroadcast = state.broadcast !== null && state.broadcast.id !== dismissedBroadcastId
    ? state.broadcast
    : null
  const broadcastLine = visibleBroadcast === null
    ? ''
    : visibleBroadcast.id.startsWith('studio-') ? visibleBroadcast.message
    : `${visibleBroadcast.level === 'emergency' ? '梁相急报' : '梁相广播'}：${visibleBroadcast.message}`
  // Only confirmed receipts/explicit inspection drive this text. Keep the
  // two captions permanent and reuse the existing row instead of extra badges.
  const incenseFeedback = incenseCaption?.view === 'gain'
    ? `凝香 +${formatMainIncense(incenseCaption.gain)}炷 · 余${formatMainIncense(personal.remainingIncense)}炷`
    : incenseCaption?.view === 'balance'
      ? `个人余香 ${formatMainIncense(personal.remainingIncense)} 炷`
      : ''
  const statusLine = offline
    ? OFFLINE_REASON
    : communityUnavailable
      ? communityUnavailableReason
    : !state.accountingAvailable
      ? ACCOUNTING_UNAVAILABLE_HINT
      : absurdNotice
        ? ABSURD_CLAIM_NOTICE
        : voteFeedback !== ''
          ? voteFeedback
          : incenseFeedback !== ''
            ? incenseFeedback
          : broadcastLine !== '' ? broadcastLine
          : dailyFull ? (state.quota?.mint_remaining === 0 ? '今日上香、凝香均已满' : DAILY_VOTE_FULL)
          : state.quota?.mint_remaining === 0 ? '今日凝香已满，余香可照常使用'
          : epithetLine
  const showingEpithet = statusLine === epithetLine && epithetLine !== '' && localEpithet !== null
  const showingBroadcast = statusLine === broadcastLine && broadcastLine !== ''
  const broadcastCharacters = visibleBroadcast?.id.startsWith('studio-') ? [...broadcastLine].length : broadcastLine.length
  const scrollingBroadcast = showingBroadcast
    && !reducedMotion
    && broadcastCharacters > BROADCAST_MARQUEE_MIN_CHARS
  const broadcastMarqueeSeconds = Math.max(9, broadcastCharacters * 0.34)

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (releaseNotesVisible) onReleaseNotesClose()
      else if (modeConfirmOpen) onModeCancel()
      else if (reconcilePending) onReconcileCancel()
      else if (utilityOpen) onUtilityClose(true)
      else onClose()
    }
  }

  // Percentages come from the snapshot's own raw counts, so they can never
  // contradict the Liangzi state rendered beside them (AGENTS.md §12).
  const panelTitle = state.authorityMode === 'LOCAL_FAKE_DEV' ? PANEL_TITLE_LOCAL : PANEL_TITLE
  const percents = formatRatioPercents(snapshot.upVotes, snapshot.downVotes, LIANG_POSITION_DECIMALS)
  const earnedToday = personal.earnedIncenseToday
  const earnedExact = earnedToday.toLocaleString('zh-CN')
  const remainingExact = personal.remainingIncense.toLocaleString('zh-CN')
  const toNextExact = personal.tokensToNextIncense.toLocaleString('zh-CN')
  const summary = `当前梁子状态：${LIANGZI_STATE_LABELS[snapshot.liangziState]}`
    + `（${liangziRatioRangeText(snapshot.liangziState, liangziPolicyForVersion(snapshot.liangziPolicyVersion ?? LIANGZI_POLICY_VERSION))}）。`
    + `${LIANG_POSITION_LABEL} ${percents.up}（即${VOTE_UP_NAME} ${percents.up}，${VOTE_DOWN_NAME} ${percents.down}）。`
    + `今日生成香火 ${earnedExact} 炷，剩余 ${remainingExact} 炷，${unknownTokenPolicy ? '下一炷进度等待社区连接后确认' : `距下一炷还差 ${toNextExact} 当量（Pro 口径）`}。`
    + `${AUTHORITY_MODE_NOTES[state.authorityMode]}。`

  return (
    <section
      role="dialog"
      aria-label={panelTitle}
      data-liangxiang-panel=""
      data-liangxiang-authority={state.authorityMode}
      tabIndex={-1}
      style={{ ...panelChrome(), ...placementStyle(placement) }}
      onKeyDown={onKeyDown}
      onPointerDownCapture={(event: PointerEvent<HTMLElement>) => {
        if (!utilityOpen) return
        const target = event.target
        if (target instanceof Element && target.closest('[data-liangxiang-utility-slot]') !== null) return
        onUtilityClose()
      }}
    >
      <style>{PANEL_CSS}</style>

      {props.previewControls}
      {welcomeVisible && (
        <div
          role="dialog"
          aria-label={WELCOME_TITLE}
          data-liangxiang-welcome=""
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 5,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '11px',
            padding: '22px 20px 20px',
            borderRadius: '18px',
            border: `1px solid color-mix(in srgb, ${color.ritualGold} 24%, ${color.border})`,
            background: `linear-gradient(180deg, color-mix(in srgb, ${color.ritualGold} 9%, ${color.bgLayer}), color-mix(in srgb, ${color.bgLayer} 94%, transparent))`,
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.10)',
            backdropFilter: 'blur(7px)',
            boxSizing: 'border-box',
          }}
        >
          <strong style={{ fontSize: '18px', fontWeight: 700, color: color.textPrimary, letterSpacing: '0.4px' }}>{WELCOME_TITLE}</strong>
          <p
            data-liangxiang-welcome-tagline=""
            style={{
              margin: 0,
              padding: '4px 12px',
              borderTop: `1px solid color-mix(in srgb, ${color.ritualGold} 48%, transparent)`,
              borderBottom: `1px solid color-mix(in srgb, ${color.ritualGold} 48%, transparent)`,
              color: color.ritualEmber,
              fontSize: '14px',
              lineHeight: 1.4,
              fontWeight: 750,
              letterSpacing: '1.4px',
            }}
          >
            {WELCOME_TAGLINE}
          </p>
          <p
            data-liangxiang-welcome-gift=""
            style={{
              margin: 0,
              fontSize: '15px',
              lineHeight: 1.45,
              fontWeight: 700,
              color: color.ritualEmber,
              textAlign: 'center',
            }}
          >
            {WELCOME_GIFT_LINE}
          </p>
          <p
            data-liangxiang-welcome-play=""
            style={{
              margin: 0,
              fontSize: '13px',
              lineHeight: 1.5,
              color: color.textSecondary,
              textAlign: 'center',
            }}
          >
            {WELCOME_PLAY_LINE}
          </p>
          <p
            data-liangxiang-welcome-privacy=""
            style={{
              margin: 0,
              fontSize: '11px',
              lineHeight: 1.45,
              color: color.textTertiary,
              textAlign: 'center',
            }}
          >
            {WELCOME_PRIVACY_NOTE}
          </p>
          <QqGroupCard context="welcome" />
          <div style={{ display: 'flex', gap: '8px', marginTop: '2px', width: '100%' }}>
            <button
              type="button"
              data-liangxiang-welcome-online=""
              onClick={onChooseOnline}
              style={{
                flex: 1,
                border: 'none',
                borderRadius: '10px',
                padding: '8px 10px',
                background: `linear-gradient(180deg, color-mix(in srgb, ${mainColor.fill} 84%, #ffffff), ${mainColor.fill})`,
                color: '#ffffff',
                fontFamily: font.family,
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {WELCOME_ONLINE_LABEL}
            </button>
            <button
              type="button"
              data-liangxiang-welcome-local=""
              onClick={onChooseLocal}
              style={{
                flex: 1,
                border: `1px solid ${color.border}`,
                borderRadius: '10px',
                padding: '8px 10px',
                background: 'transparent',
                color: color.textSecondary,
                fontFamily: font.family,
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {WELCOME_LOCAL_LABEL}
            </button>
          </div>
        </div>
      )}

      {!welcomeVisible && releaseNotesVisible && <ReleaseNotesDialog onClose={onReleaseNotesClose} />}

      {/* Region 1 — 今日梁案 */}
      <header
        data-liangxiang-region="case"
        style={{ position: 'relative', marginBottom: '2px', padding: '0 24px', textAlign: 'center' }}
      >
        <h2 style={{ margin: 0, fontSize: '12px', fontWeight: 700, color: color.textTertiary, letterSpacing: '1.6px' }}>
          {panelTitle}
        </h2>
        <p
          data-liangxiang-case-title=""
          title={activeCase.title}
          style={{
            // Sound / close controls only occupy the title row. Let the case
            // copy reclaim the full panel content width beneath them.
            margin: '6px -24px 0',
            fontSize: '14px',
            lineHeight: '20px',
            fontWeight: 650,
            color: color.textPrimary,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            whiteSpace: 'normal',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {activeCase.title}
        </p>
        {onCycleLocalCase !== undefined && (
          <button
            type="button"
            data-liangxiang-cycle-case=""
            onClick={onCycleLocalCase}
            style={{
              margin: '4px 0 0',
              border: 'none',
              background: 'transparent',
              color: color.brand,
              fontSize: '11px',
              fontWeight: 600,
              lineHeight: '14px',
              padding: '0',
              cursor: 'pointer',
            }}
          >
            {CYCLE_LOCAL_CASE_LABEL}
          </button>
        )}
        <button
          type="button"
          aria-label={`声音：${['无', '小', '中', '大'][soundLevel] ?? ''}`}
          aria-pressed={soundLevel > 0}
          onClick={onCycleSound}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            border: 'none',
            background: 'transparent',
            color: soundLevel > 0 ? color.textSecondary : color.textTertiary,
            padding: '4px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SoundIcon level={soundLevel} />
        </button>
        <button
          type="button"
          aria-label="关闭面板"
          onClick={onClose}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            border: 'none',
            background: 'transparent',
            color: color.textTertiary,
            fontSize: '16px',
            lineHeight: '16px',
            padding: '4px',
            cursor: 'pointer',
          }}
        >
          ×
        </button>
      </header>

      {/*
        Region 2 — the ring/avatar/incense-dots occupy the only in-flow column
        and are therefore always the panel's horizontal center. Personal
        numbers overlay left/right and cannot shove that column.

          个人余香 M 炷   [香火环 + 梁子]   今日凝香 N 炷
                          梁位 83.021952% → 梁祖
      */}
      <div data-liangxiang-region="core" style={coreStyle}>
        <MainPanelPond remainingIncense={props.pondPreview?.water ?? personal.remainingIncense} reducedMotion={reducedMotion}
          streamingActive={streamingActive}
          condensedIncense={props.pondPreview?.amount || (incenseCaption?.view === 'gain' ? incenseCaption.gain : 0)}
          settlementSequence={props.pondPreview?.amount ? props.pondPreview.sequence : incenseCaption?.sequence ?? 0}
          active={!utilityOpen && !welcomeVisible && !releaseNotesVisible}
          {...(pondRef === undefined ? {} : { pondRef })} />
        <div data-liangxiang-core-anchor="" style={coreAnchorStyle}>
          <LiangQiRing
            personal={personal}
            reducedMotion={reducedMotion}
            condensedIncense={0}
            streamingActive={streamingActive && !utilityOpen && !welcomeVisible && !releaseNotesVisible}
            fillOverride={displayFill}
            progressKnown={!unknownTokenPolicy}

          >
            <button type="button" data-liangxiang-inspect-incense="" aria-label="轻拍梁子，查看个人余香"
              onClick={onInspectIncense} style={{ padding: 0, border: 0, background: 'none', cursor: 'pointer', lineHeight: 0 }}>
            <LiangAvatar
              state={snapshot.liangziState}
              policyVersion={snapshot.liangziPolicyVersion ?? LIANGZI_POLICY_VERSION}
              pulse={avatarPulse}
              crossing={avatarPulse}
              reducedMotion={reducedMotion}
              size={snapshot.liangziState === 'liang_sheng' ? 100 : snapshot.liangziState === 'liang_zu' ? 102 : AVATAR_SLOT}
              hideLabel
              cleanEdge
              chrome="none"
              liangQiFill={displayFill}
            />
            </button>
          </LiangQiRing>
        </div>
              <span
                data-liangxiang-liang-position=""
                title={`${VOTE_UP_NAME} ${percents.up} / ${VOTE_DOWN_NAME} ${percents.down} → ${LIANGZI_STATE_LABELS[snapshot.liangziState]}`}
                style={{
                  position: 'absolute',
                  left: 0,
                  bottom: 0,
                  width: '100%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  boxSizing: 'border-box',
                  padding: '3px 6px',
                  borderRadius: '9px',
                  border: `1px solid color-mix(in srgb, ${color.ritualGold} 20%, ${color.border})`,
                  background: `color-mix(in srgb, ${color.bgLayer} 90%, ${color.ritualGold})`,
                  boxShadow: 'none',
                  whiteSpace: 'nowrap',
                  ...positionLineStyle,
                }}
              >
                <span data-liangxiang-liang-position-label="" style={positionGlueStyle}>
                  {LIANG_POSITION_LABEL}
                </span>
                <strong
                  data-liangxiang-liang-position-value=""
                  style={{
                    ...positionFactStyle,
                    ...numericStyle,
                    animation: positionPulse && !reducedMotion
                      ? 'liangxiang-position-pop 0.5s ease-out 1'
                      : undefined,
                  }}
                >
                  {percents.up}
                </strong>
                <span aria-hidden="true" data-liangxiang-liang-position-causal="" style={{ ...positionGlueStyle, color: color.textTertiary }}>→</span>
                <span
                  data-liangxiang-liangzi-title=""
                  title={`${LIANGZI_STATE_LABELS[snapshot.liangziState]}：${liangziRatioRangeText(snapshot.liangziState, liangziPolicyForVersion(snapshot.liangziPolicyVersion ?? LIANGZI_POLICY_VERSION))}`}
                  style={{ ...positionFactStyle, color: color.ritualEmberText }}
                >
                  {LIANGZI_STATE_LABELS[snapshot.liangziState]}
                </span>
              </span>
        <div
          style={{ ...flankStyle, left: '-5px', zIndex: 5 }}
          data-liangxiang-personal="available"
        >
          <PersonalIncenseCaption kind="available" earnedIncenseToday={earnedToday} remainingIncense={personal.remainingIncense}
            reducedMotion={reducedMotion} {...(incenseCaption === undefined ? {} : { caption: incenseCaption })} />
        </div>
        <div style={{ ...flankStyle, right: '-5px', zIndex: 5 }} data-liangxiang-personal="incense">
          <PersonalIncenseCaption earnedIncenseToday={earnedToday} remainingIncense={personal.remainingIncense}
            reducedMotion={reducedMotion} {...(incenseCaption === undefined ? {} : { caption: incenseCaption })} />
        </div>
      </div>

      {/* Region 3 — exactly two equal-width vote buttons */}
      <div
        data-liangxiang-region="vote"
        data-dump-burst={dumpBurst ?? undefined}
        style={voteRowStyle}
      >
        <button
          type="button"
          data-liangxiang-vote="up"
          disabled={authorityUnavailable || dailyFull}
          aria-disabled={votingDisabled}
          aria-description={votingDisabled ? disabledReason : `${VOTE_UP_NAME}一炷香，长按倾炉；右键设定时默认夯`}
          data-charging={chargeVoteType === 'up' ? '' : undefined}
          data-armed={chargeVoteType === 'up' && charge >= DUMP_ARMED_CHARGE ? '' : undefined}
          onContextMenu={(event) => { event.preventDefault(); onVotePointerCancel(); onDayEndDirection('up') }}
          onClick={() => {
            if (outOfIncense) onInsufficientVote('up')
            else onVoteClick('up')
          }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); onDayEndDirection('up'); return }
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            if (outOfIncense) onInsufficientVote('up')
            else onVote('up')
          }}
          onPointerDown={(event) => {
            if (votingDisabled) return
            onVotePointerDown('up', event)
          }}
          onPointerUp={(event) => onVotePointerUp('up', event)}
          onPointerCancel={onVotePointerCancel}
          style={{
            ...voteButtonBase,
            ...(chargeVoteType === 'up' ? { ['--charge']: String(charge) } as CSSProperties : {}),
            background: `linear-gradient(180deg, color-mix(in srgb, ${mainColor.fill} 84%, #ffffff), ${mainColor.fill})`,
            borderColor: `color-mix(in srgb, ${color.ritualEmber} 84%, ${color.border})`,
            color: '#ffffff',
            boxShadow: `0 5px 14px color-mix(in srgb, ${color.ritualEmber} 18%, transparent), inset 0 1px 0 rgba(255, 255, 255, 0.18)`,
          }}
        >
          {chargeVoteType === 'up' ? (
            <>
              <span data-liangxiang-vote-fill="" />
              <span data-liangxiang-vote-bolt="a" />
              <span data-liangxiang-vote-bolt="b" />
            </>
          ) : null}
          <span data-liangxiang-vote-label="">
            {chargeVoteType === 'up' && charge >= DUMP_ARMED_CHARGE
              ? `倾炉 ×${Math.min(personal.remainingIncense, state.quota?.vote_remaining ?? VOTE_COUNT_MAX, VOTE_COUNT_MAX)}`
              : VOTE_UP_LABEL}
          </span>
        </button>
        <button
          type="button"
          data-liangxiang-vote="down"
          disabled={authorityUnavailable || dailyFull}
          aria-disabled={votingDisabled}
          aria-description={votingDisabled ? disabledReason : `${VOTE_DOWN_NAME}一炷香，长按倾炉；右键设定时默认拉`}
          data-charging={chargeVoteType === 'down' ? '' : undefined}
          data-armed={chargeVoteType === 'down' && charge >= DUMP_ARMED_CHARGE ? '' : undefined}
          onContextMenu={(event) => { event.preventDefault(); onVotePointerCancel(); onDayEndDirection('down') }}
          onClick={() => {
            if (outOfIncense) onInsufficientVote('down')
            else onVoteClick('down')
          }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); onDayEndDirection('down'); return }
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            if (outOfIncense) onInsufficientVote('down')
            else onVote('down')
          }}
          onPointerDown={(event) => {
            if (votingDisabled) return
            onVotePointerDown('down', event)
          }}
          onPointerUp={(event) => onVotePointerUp('down', event)}
          onPointerCancel={onVotePointerCancel}
          style={{
            ...voteButtonBase,
            ...(chargeVoteType === 'down' ? { ['--charge']: String(charge) } as CSSProperties : {}),
            background: mainColor.soft,
            borderColor: mainColor.line,
            color: mainColor.deep,
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
          }}
        >
          {chargeVoteType === 'down' ? (
            <>
              <span data-liangxiang-vote-fill="" />
              <span data-liangxiang-vote-bolt="a" />
              <span data-liangxiang-vote-bolt="b" />
            </>
          ) : null}
          <span data-liangxiang-vote-label="">
            {chargeVoteType === 'down' && charge >= DUMP_ARMED_CHARGE
              ? `倾炉 ×${Math.min(personal.remainingIncense, state.quota?.vote_remaining ?? VOTE_COUNT_MAX, VOTE_COUNT_MAX)}`
              : VOTE_DOWN_LABEL}
          </span>
        </button>
      </div>
      <div
        role="status"
        data-liangxiang-vote-feedback=""
        data-liangxiang-epithet={showingEpithet ? '' : undefined}
        data-liangxiang-broadcast={showingBroadcast ? visibleBroadcast?.level : undefined}
        title={showingBroadcast ? broadcastLine : undefined}
        style={{
          position: 'relative',
          margin: '6px 0 0',
          minHeight: '22px',
          height: '22px',
          lineHeight: '22px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          fontSize: '12px',
          fontWeight: voteFeedback !== '' || showingBroadcast ? 700 : 600,
          color: offline || absurdNotice || isEmptyIncenseFeedback(voteFeedback)
            ? color.warn
            : showingBroadcast
              ? (visibleBroadcast?.level === 'emergency' ? color.warn : color.ritualEmberText)
              : voteFeedback !== ''
                ? color.textPrimary
                : color.textSecondary,
          textAlign: 'center',
        }}
      >
        {showingBroadcast && visibleBroadcast !== null ? (
          <span
            data-liangxiang-broadcast-shell=""
            style={{
              display: 'flex',
              alignItems: 'center',
              width: '100%',
              minWidth: 0,
              height: '22px',
            }}
          >
            <button
              type="button"
              data-liangxiang-broadcast-dismiss=""
              aria-label="关闭本条梁相广播"
              title="关闭本条广播"
              onClick={() => onBroadcastDismiss(visibleBroadcast.id)}
              style={{
                display: 'inline-grid',
                placeItems: 'center',
                flex: '0 0 auto',
                width: '16px',
                height: '16px',
                margin: '0 5px 0 0',
                padding: 0,
                borderRadius: '50%',
                border: `1px solid color-mix(in srgb, ${color.ritualEmber} 24%, ${color.border})`,
                background: color.bgSubtle,
                color: color.textTertiary,
                font: 'inherit',
                fontSize: '13px',
                fontWeight: 650,
                lineHeight: 1,
                opacity: 0.78,
                cursor: 'pointer',
              }}
            >
              <span aria-hidden="true" style={{ transform: 'translateY(-0.5px)' }}>×</span>
            </button>
            <span
              data-liangxiang-broadcast-viewport=""
              title={broadcastLine}
              style={{
                display: 'block',
                minWidth: 0,
                flex: '1 1 auto',
                overflow: 'hidden',
                textAlign: scrollingBroadcast ? 'left' : 'center',
                WebkitMaskImage: scrollingBroadcast
                  ? 'linear-gradient(90deg, transparent 0, #000 7px, #000 calc(100% - 7px), transparent 100%)'
                  : undefined,
                maskImage: scrollingBroadcast
                  ? 'linear-gradient(90deg, transparent 0, #000 7px, #000 calc(100% - 7px), transparent 100%)'
                  : undefined,
              }}
            >
              <span
                data-liangxiang-broadcast-track=""
                data-scrolling={scrollingBroadcast ? '' : undefined}
                style={{
                  display: scrollingBroadcast ? 'flex' : 'block',
                  width: scrollingBroadcast ? 'max-content' : 'auto',
                  minWidth: 0,
                  overflow: scrollingBroadcast ? undefined : 'hidden',
                  textOverflow: scrollingBroadcast ? undefined : 'ellipsis',
                  whiteSpace: 'pre',
                  animation: scrollingBroadcast
                    ? `liangxiang-broadcast-marquee ${broadcastMarqueeSeconds}s linear 1.2s infinite`
                    : undefined,
                  willChange: scrollingBroadcast ? 'transform' : undefined,
                }}
              >
                <span data-liangxiang-broadcast-copy="" style={{ flex: '0 0 auto', paddingRight: scrollingBroadcast ? '32px' : 0 }}>
                  {broadcastLine}
                </span>
                {scrollingBroadcast ? (
                  <span aria-hidden="true" style={{ flex: '0 0 auto', paddingRight: '32px' }}>{broadcastLine}</span>
                ) : null}
              </span>
            </span>
          </span>
        ) : showingEpithet && localEpithet !== null ? (
          <span
            data-liangxiang-epithet-line=""
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              maxWidth: '100%',
              overflow: 'hidden',
            }}
          >
            <span data-liangxiang-epithet-title="" style={{ color: color.textTertiary, fontWeight: 650 }}>
              {LOCAL_EPITHET_TITLE}：
            </span>
            {localEpithet.dedication}
            <span
              data-liangxiang-epithet-mark=""
              aria-hidden="true"
              style={{
                display: 'block',
                width: '5px',
                height: '5px',
                margin: '0 5px',
                borderRadius: '50%',
                background: color.ritualEmber,
                flex: '0 0 auto',
              }}
            />
            {localEpithet.stance}
          </span>
        ) : statusLine === incenseFeedback && incenseCaption?.view === 'gain' ? (
          <span key={incenseCaption.sequence} data-liangxiang-condensation-receipt=""
            style={{ display: 'inline-block', color: mainColor.deep, fontWeight: 700,
              animation: reducedMotion ? undefined : 'liangxiang-receipt-arrive 1.5s ease both' }}>{statusLine}</span>
        ) : statusLine}
      </div>

      {/* Region 4 — two metric columns + the two ritual chips. Subgrid so
          labels share 梁相案牍's row and numbers share 进入梁祠's row; both
          rows vertically center. Numbers sit on the column centerline. */}
      <footer
        data-liangxiang-region="social"
        style={{
          display: 'grid',
          gridTemplateColumns: `minmax(0, 1fr) minmax(0, 1fr) ${onOpenMarket ? '78px' : 'auto'}`,
          gridTemplateRows: 'auto auto',
          alignItems: 'center',
          columnGap: '4px',
          rowGap: '6px',
          marginTop: 0,
          paddingTop: '8px',
          borderTop: `1px solid ${color.border}`,
          color: color.textSecondary,
        }}
      >
        <span
          data-liangxiang-stat="incense"
          tabIndex={0}
          aria-label={`${INCENSE_STAT_LABEL}。${INCENSE_STAT_HINT}。${STAT_TODAY_LABEL} ${snapshot.totalIncense.toLocaleString('zh-CN')}，${STAT_LIFETIME_LABEL} ${lifetimeIncense.toLocaleString('zh-CN')}。${MY_INCENSE_STAT_LABEL}。${MY_INCENSE_STAT_HINT}`}
          style={{ ...statStyle, gridColumn: 1 }}
        >
          <span data-liangxiang-stat-icon="incense" style={statIconStyle}>
            <ThreeRealmsIncenseIcon size={STAT_ICON_SIZE} />
          </span>
          <span style={statLabelRowStyle}>
            <span data-liangxiang-stat-label="incense" style={statLabelStyle}>{INCENSE_STAT_LABEL}</span>
            <SocialStatHint
              kind="incense"
              label={INCENSE_STAT_LABEL}
              today={snapshot.totalIncense}
              lifetime={lifetimeIncense}
              mine={localIncense}
            />
          </span>
          <strong data-liangxiang-stat-value="incense" style={{ ...statValueStyle,
            fontSize: socialCount(shownIncense).length >= 6 ? '11px' : '13px' }}>{socialCount(shownIncense)}</strong>
        </span>
        <span
          data-liangxiang-stat="voters"
          tabIndex={0}
          aria-label={`${VOTER_STAT_LABEL}。${VOTER_STAT_HINT}。${STAT_TODAY_LABEL} ${snapshot.uniqueVoters.toLocaleString('zh-CN')}，${STAT_LIFETIME_LABEL} ${lifetimeVoters.toLocaleString('zh-CN')}`}
          style={{ ...statStyle, gridColumn: 2 }}
        >
          <span data-liangxiang-stat-icon="voters" style={statIconStyle}>
            <FivePhasePilgrimIcon size={STAT_ICON_SIZE} />
          </span>
          <span style={statLabelRowStyle}>
            <span data-liangxiang-stat-label="voters" style={statLabelStyle}>{VOTER_STAT_LABEL}</span>
            <SocialStatHint
              kind="voters"
              label={VOTER_STAT_LABEL}
              today={snapshot.uniqueVoters}
              lifetime={lifetimeVoters}
            />
          </span>
          <strong data-liangxiang-stat-value="voters" style={{ ...statValueStyle,
            fontSize: socialCount(shownVoters).length >= 6 ? '11px' : '13px' }}>{socialCount(shownVoters)}</strong>
        </span>
        <div data-liangxiang-utility-slot="" data-liangxiang-compact={onOpenMarket ? '' : undefined} style={{ display: 'contents' }}
          onPointerEnter={event => { if (event.pointerType !== 'touch') onUtilityEnter?.() }}
          onPointerLeave={event => { if (event.pointerType !== 'touch') onUtilityLeave?.() }}
          onPointerDownCapture={() => onUtilityPointerInput?.()}
          onKeyDownCapture={event => onUtilityKeyboardInput?.(event.key)}
          onFocusCapture={event => onUtilityFocus?.(event.target.matches(':focus-visible'), event.target.hasAttribute('data-liangxiang-utility-trigger'))}
          onBlurCapture={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onUtilityBlur?.() }}>
          {onOpenMarket && <button type="button" data-liangxiang-market-entry="" data-liangxiang-ritual=""
            data-liangxiang-ritual-resting={ritualResting.market}
            data-liangxiang-hint-suppressed={utilityOpen ? '' : undefined}
            data-motion={!reducedMotion}
            style={{ gridColumn: 3, gridRow: 1, justifySelf: 'end' }}
            aria-label={marketEntryHint}
            onPointerEnter={() => onRitualReactivate?.('market')}
            onPointerLeave={() => onRitualLeave?.('market')}
            onClick={event => onOpenMarket('panel', event.currentTarget, event.detail === 0)}>
            <MarketMiniatureIcon /><span>梁股</span>
            <span data-liangxiang-hint="" aria-hidden="true">{marketEntryHint}</span>
          </button>}
          <div
            data-liangxiang-utility-desk=""
            style={{ position: 'relative', gridColumn: 3, gridRow: onOpenMarket ? 2 : 1, justifySelf: 'end', ...(onOpenMarket ? { width: '78px' } : {}) }}
          >
          <button
            type="button"
            data-liangxiang-utility-trigger=""
            data-liangxiang-ritual=""
            data-liangxiang-hint-suppressed={utilityOpen || utilityHintSuppressed ? '' : undefined}
            data-liangxiang-ritual-resting={ritualResting.utility}
            onPointerEnter={() => onRitualReactivate?.('utility')}
            onPointerLeave={() => onRitualLeave?.('utility')}
            aria-label={`${UTILITY_LABEL}：${UTILITY_HINT}`}
            aria-expanded={utilityOpen}
            onClick={onUtilityToggle}
          >
            <ArchiveDeskIcon size={onOpenMarket ? 12 : 14} />
            {onOpenMarket ? '牍' : UTILITY_LABEL}
            <span data-liangxiang-hint="" aria-hidden="true">{UTILITY_HINT}</span>
          </button>
          {utilityOpen
            ? (
              <span
                aria-hidden="true"
                data-liangxiang-utility-bridge=""
                style={{
                  position: 'absolute',
                  right: 0,
                  bottom: '100%',
                  zIndex: 2,
                  width: `${UTILITY_DRAWER_WIDTH}px`,
                  height: '7px',
                }}
              />
            )
            : null}
          {utilityOpen
            ? (
              <div
                role="group"
                aria-label={UTILITY_LABEL}
                data-liangxiang-utility-drawer=""
                style={{
                  position: 'absolute',
                  right: 0,
                  bottom: 'calc(100% + 6px)',
                  zIndex: 3,
                  width: `${UTILITY_DRAWER_WIDTH}px`,
                  height: onOpenMarket ? '172px' : '220px',
                  boxSizing: 'border-box',
                  padding: '10px',
                  borderRadius: '12px',
                  border: `1px solid ${color.border}`,
                  background: `linear-gradient(180deg, color-mix(in srgb, ${color.ritualGold} 7%, ${color.bgLayer}), ${color.bgLayer})`,
                  boxShadow: '0 12px 28px rgba(0, 0, 0, 0.2)',
                }}
              >
                <div data-liangxiang-utility-header="" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '20px', marginBottom: '6px' }}>
                  <strong style={{ fontSize: '12px', letterSpacing: '1px', color: color.textPrimary }}>{UTILITY_LABEL}</strong>
                  <DialogCloseButton compact label="关闭案牍" data-liangxiang-utility-close="" onClose={() => onUtilityClose(true)} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <button
                    type="button"
                    data-liangxiang-utility-action="home"
                    aria-label={`${UTILITY_HOME_LABEL} ${UTILITY_HOME_HINT}`}
                    onClick={onOpenHomepage}
                  >
                    <HomepageIcon />
                    <strong style={{ fontSize: '11px' }}>{UTILITY_HOME_LABEL}</strong>
                    <span style={{ fontSize: '10px', color: color.textSecondary }}>liang.today</span>
                  </button>
                  <div data-liangxiang-day-end-control="" style={{ position: 'relative', display: 'flex', minWidth: 0, height: '48px', boxSizing: 'border-box',
                    border: `1px solid ${color.border}`, borderRadius: 8, background: state.dayEnd?.enabled ? `color-mix(in srgb, ${color.brand} 7%, ${color.bgLayer})` : color.bgLayer }}>
                    <button
                      type="button"
                      data-liangxiang-utility-action="day-end"
                      aria-pressed={state.dayEnd?.enabled ?? false}
                      aria-busy={dayEndPending}
                      aria-label={`定时上香：${state.dayEnd?.enabled ? '已开启' : '已关闭'}，${scheduleCopy}，默认${state.dayEnd?.voteType === 'down' ? '拉' : '夯'}`}
                      aria-describedby="liangxiang-day-end-hint"
                      disabled={dayEndPending || !state.dayEnd?.available}
                      onClick={onDayEndToggle}
                      style={{ flex: 1, height: '100%', minHeight: 0, border: 0, paddingInline: '5px 0', background: 'transparent' }}
                    >
                      <HeavenHearIcon size={19} />
                      <strong style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>定时上香</strong>
                      <span data-liangxiang-day-end-state="" style={{ fontSize: '10px', color: color.textSecondary, whiteSpace: 'nowrap' }}>
                        {dayEndPending ? '保存中…' : !state.dayEnd?.available ? '暂不可用' : state.dayEnd.enabled ? '已开启' : '已关闭'}
                      </span>
                    </button>
                    <span id="liangxiang-day-end-hint" data-liangxiang-day-end-hint="" role="tooltip">
                      {state.dayEnd?.available
                        ? <>
                          <span data-liangxiang-day-end-summary="">{scheduleCopy}</span>
                          <span data-liangxiang-day-end-direction="">
                            <span>右键夯/拉设置方向</span>
                            <strong>当前：{state.dayEnd.voteType === 'down' ? '拉' : '夯'}</strong>
                          </span>
                        </>
                        : '定时设置暂不可用，请确认 DSH 已连接并加载新版插件。'}
                    </span>
                    {props.onDayEndConfigure && <TimedIncenseSettings schedule={plan ?? { intervalMinutes: 10, amount: VOTE_COUNT_MAX }}
                      disabled={!state.dayEnd?.available || dayEndPending} onSave={props.onDayEndConfigure} />}
                  </div>
                  <button
                    type="button"
                    data-liangxiang-utility-action="mode"
                    disabled={modeChanging}
                    aria-label={`${modeLabel}：${modeHint}`}
                    onClick={onModeAsk}
                  >
                    <ModeSwitchIcon online={targetMode === 'online'} />
                    <strong style={{ fontSize: '11px' }}>{modeChanging ? '切换中…' : modeLabel}</strong>
                    <span style={{ fontSize: '10px', color: color.textSecondary }}>{targetMode === 'online' ? '加入社区玩法' : '本机独立玩法'}</span>
                  </button>
                  <button
                    type="button"
                    data-liangxiang-utility-action="version"
                    aria-label={`${UTILITY_VERSION_LABEL} v${PLUGIN_VERSION}`}
                    onClick={onShowVersion}
                  >
                    <VersionSealIcon />
                    <span data-liangxiang-version-label="">
                      <strong>v{versionBase}</strong>
                      {versionSuffix ? <span>{versionSuffix}</span> : null}
                    </span>
                  </button>
                </div>
                {!onOpenMarket && <button
                  type="button"
                  data-liangxiang-utility-action="bars"
                  aria-pressed={barsOpen}
                  aria-label={`${UTILITY_BARS_LABEL}：${UTILITY_BARS_HINT}`}
                  onClick={onOpenBars}
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: '7px' }}
                >
                  <BarsGlyphIcon size={16} />
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                    <strong style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>{UTILITY_BARS_LABEL}</strong>
                    <span style={{ fontSize: '9px', color: color.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{UTILITY_BARS_HINT}</span>
                  </span>
                </button>}
                <button type="button" data-liangxiang-utility-action="reconcile" disabled={offline} onClick={onReconcileAsk}
                  style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 0, marginTop: '4px', border: 0,
                    background: 'none', color: mainColor.sub, padding: '2px 0 0', font: `10px ${font.family}`, lineHeight: 1.4, cursor: 'pointer' }}>
                  显示异常？ · {UTILITY_RECONCILE_LABEL}
                </button>
                {reconcilePending && (
                  <div
                    role="alertdialog"
                    aria-label={RECONCILE_CONFIRM_PROMPT}
                    data-liangxiang-reconcile-confirm=""
                    style={{ position: 'absolute', inset: 0, zIndex: 5, padding: '18px 12px', borderRadius: '12px', boxSizing: 'border-box', background: mainColor.paper, overflow: 'auto' }}
                  >
                    <strong style={{ display: 'block', fontSize: '12px', marginBottom: '10px', color: mainColor.ink }}>{UTILITY_RECONCILE_LABEL}</strong>
                    <span style={{ display: 'block', fontSize: '10px', color: color.warn, lineHeight: 1.45 }}>
                      {RECONCILE_CONFIRM_PROMPT}
                    </span>
                    <span style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '7px' }}>
                      <button type="button" data-liangxiang-reconcile-cancel="" onClick={onReconcileCancel} style={{ border: `1px solid ${color.border}`, background: color.bgSubtle, color: color.textPrimary, borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer', fontFamily: font.family }}>{RECONCILE_CONFIRM_CANCEL}</button>
                      <button type="button" data-liangxiang-reconcile-ok="" onClick={onReconcileConfirm} style={{ border: 'none', background: color.buttonPrimaryFill, color: color.buttonPrimaryText, borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer', fontFamily: font.family }}>{RECONCILE_CONFIRM_OK}</button>
                    </span>
                  </div>
                )}
                {modeConfirmOpen && (
                  <div
                    role="alertdialog"
                    aria-label={modePrompt}
                    data-liangxiang-mode-confirm=""
                    style={{ position: 'absolute', inset: 0, zIndex: 5, padding: '18px 12px', borderRadius: '12px', boxSizing: 'border-box', background: mainColor.paper, overflow: 'auto' }}
                  >
                    <span style={{ display: 'block', fontSize: '10px', color: color.warn, lineHeight: 1.45 }}>
                      {modePrompt}
                    </span>
                    <span style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '7px' }}>
                      <button type="button" data-liangxiang-mode-cancel="" disabled={modeChanging} onClick={onModeCancel} style={{ border: `1px solid ${color.border}`, background: color.bgSubtle, color: color.textPrimary, borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer', fontFamily: font.family }}>{MODE_CONFIRM_CANCEL}</button>
                      <button type="button" data-liangxiang-mode-ok="" disabled={modeChanging} onClick={onModeConfirm} style={{ border: 'none', background: color.buttonPrimaryFill, color: color.buttonPrimaryText, borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer', fontFamily: font.family }}>{modeChanging ? '切换中…' : MODE_CONFIRM_OK}</button>
                    </span>
                  </div>
                )}
              </div>
            )
            : null}
          </div>
          <button
            type="button"
            data-liangxiang-liangci-entry=""
            data-liangxiang-ritual=""
            data-liangxiang-ritual-resting={ritualResting.liangci}
            onPointerEnter={() => onRitualReactivate?.('liangci')}
            onPointerLeave={() => onRitualLeave?.('liangci')}
            aria-label={`${LIANGCI_ENTRY_LABEL}：${LIANGCI_ENTRY_HINT}`}
            onClick={onOpenLiangci}
            style={{ gridColumn: 3, gridRow: 2, justifySelf: 'end' }}
          >
            <LiangciIcon size={onOpenMarket ? 12 : 14} />
            {onOpenMarket ? '祠' : LIANGCI_ENTRY_LABEL}
            <span data-liangxiang-hint="" aria-hidden="true">{LIANGCI_ENTRY_HINT}</span>
          </button>
        </div>
      </footer>


      {/* Screen-reader summary of the full state. */}
      <p aria-live="polite" style={visuallyHidden}>{summary}</p>
    </section>
  )
}

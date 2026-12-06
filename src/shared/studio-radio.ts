import { StudioRequestError } from './api-error.ts'
export const LEGACY_RADIO_PRICE = 1_000_000
export const RADIO_NICKNAME_LIMIT = 8
export const RADIO_TEXT_LIMIT = 24
const LEGACY_TEXT_LIMIT = 40
const statuses = ['pending', 'approved', 'aired', 'rejected', 'cancelled', 'expired'] as const
export type RadioStatus = typeof statuses[number]
export interface RadioCopy { nickname?: string; message: string }
export type RadioCommand =
  | ({ action:'submit'; day:string; request_id:string; price?:number; edition?:true } & RadioCopy)
  | { action:'cancel' | 'approve' | 'reject' | 'air'; day:string; id:string }
export interface RadioItem extends RadioCopy { id:string; status:RadioStatus; number?:number }
export interface RadioRound { cutoff_at:number; air_at:number; open:boolean; quote?:number; submissions:RadioItem[]; previous?:RadioItem }
export interface RadioState {
  day:string; held:number; paid:number; used:boolean; booked?:boolean; editor:boolean
  own:RadioItem | null; live:RadioItem | null; queue:RadioItem[]; round?:RadioRound
}

export function radioLength(value: string): number {
  return [...value].length
}
function validLine(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && [...value].length <= limit &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
}
export function validRadioNickname(value: unknown): value is string {
  return validLine(value, RADIO_NICKNAME_LIMIT) && !/[:：]/u.test(value)
}
export function validRadioMessage(value: unknown): value is string {
  return validLine(value, RADIO_TEXT_LIMIT)
}
export function radioLine(copy: RadioCopy): string {
  // Older receipts contain only the original message and have no nickname.
  return copy.nickname ? copy.nickname + '：' + copy.message : copy.message
}
export function parseRadioCommand(value: unknown): RadioCommand {
  const v = value as Record<string,unknown> | null
  if (!v || typeof v.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)) throw new StudioRequestError('请刷新今天的广播。')
  if (v.action === 'submit') {
    if (typeof v.request_id !== 'string' || !/^[\w-]{8,80}$/.test(v.request_id)) throw new StudioRequestError('投稿单号无效。')
    if (!Object.hasOwn(v,'nickname') && Object.keys(v).length === 4 && validLine(v.message, LEGACY_TEXT_LIMIT)) {
      // The service accepts this shape only as a replay of a stored unsigned receipt.
      return {action:'submit', day:v.day, request_id:v.request_id, message:v.message}
    }
    const hasPrice = Object.hasOwn(v,'price')
    if (hasPrice && (typeof v.price !== 'number' || !Number.isSafeInteger(v.price) || v.price < 1)) throw new StudioRequestError('请重新确认请愿报价。')
    const edition = v.edition === true
    if (Object.keys(v).length !== 5 + Number(hasPrice) + Number(edition) || !validRadioNickname(v.nickname)) throw new StudioRequestError('昵称请写 1 至 8 个字，避开冒号或换行。')
    if (!validRadioMessage(v.message)) throw new StudioRequestError('正文请写在一行内，最多 24 个字。')
    return {action:'submit', day:v.day, request_id:v.request_id, nickname:v.nickname, message:v.message, ...(hasPrice && {price:v.price as number}), ...(edition && {edition:true as const})}
  }
  if ((v.action === 'cancel' || v.action === 'approve' || v.action === 'reject' || v.action === 'air') &&
      Object.keys(v).length === 3 && typeof v.id === 'string' && /^[\w-]{8,80}$/.test(v.id)) return {action:v.action,day:v.day,id:v.id}
  throw new StudioRequestError('广播操作无效。')
}
export function parseRadioState(value: unknown, allowEditor = true): RadioState {
  const v = value as RadioState | null
  function item(x: RadioItem): boolean {
    return !!x && typeof x.id === 'string' && statuses.includes(x.status) && (x.number===undefined || (Number.isSafeInteger(x.number) && x.number>0)) &&
      (x.nickname === undefined ? validLine(x.message, LEGACY_TEXT_LIMIT) : validRadioNickname(x.nickname) && validRadioMessage(x.message))
  }
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v.day) || !Number.isSafeInteger(v.held) || v.held < 0 ||
    !Number.isSafeInteger(v.paid) || v.paid < 0 || typeof v.used !== 'boolean' || typeof v.editor !== 'boolean' ||
    (v.booked !== undefined && typeof v.booked !== 'boolean') ||
    (v.own !== null && !item(v.own)) || (v.live !== null && (!item(v.live) || v.live.status !== 'aired')) ||
    !Array.isArray(v.queue) || v.queue.length > 30 || !v.queue.every(item)) throw Error('广播状态暂时无法读取。')
  const round=v.round
  if (round!==undefined && (!round || !Number.isSafeInteger(round.cutoff_at) || !Number.isSafeInteger(round.air_at) ||
    round.air_at<=round.cutoff_at || typeof round.open!=='boolean' || (round.quote!==undefined && (!Number.isSafeInteger(round.quote) || round.quote<1)) ||
    !Array.isArray(round.submissions) || !round.submissions.every(item) || (round.previous!==undefined && !item(round.previous)))) throw Error('广播稿期暂时无法读取。')
  // Only the fields used by a player's receipt may cross the Host / browser boundary.
  function receipt({id, number, status, nickname, message}: RadioItem): RadioItem {
    return {id, status, message, ...(number !== undefined && {number}), ...(nickname !== undefined && {nickname})}
  }
  const editor = allowEditor && v.editor
  return {day:v.day, held:v.held, paid:v.paid, used:v.used, ...(v.booked !== undefined && {booked:v.booked}),
    own:v.own && receipt(v.own), live:v.live && receipt(v.live), editor, queue:editor ? v.queue.map(receipt) : [],
    ...(round && {round:{cutoff_at:round.cutoff_at, air_at:round.air_at, open:round.open,
      submissions:round.submissions.map(receipt), ...(round.quote !== undefined && {quote:round.quote}),
      ...(round.previous && {previous:receipt(round.previous)})}})}
}

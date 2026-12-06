import { StudioRequestError } from './api-error.ts'
import { parseRadioState, type RadioCommand, type RadioState } from './studio-radio.ts'

export interface TheaterProgram {
  id: string; name: string; character: string; description: string; durationMs: number
  price: number; bytes: number; sha256: string; tag: string; gitcodeFile: string; githubFile: string
}
export interface TheaterCatalog { revision: number; programs: TheaterProgram[] }
export const THEATER_CATALOG_HEADER = 'x-liangxiang-theater-catalog'
export const THEATER_PRICING_HEADER = 'x-liangxiang-theater-pricing'
export const TICKET_VALID_MS = 24 * 60 * 60_000
export function studioPrices(stock: number): { film:number; radio:number } {
  return {film:Math.max(20_000, Math.ceil(stock / 10)), radio:Math.max(50_000, Math.ceil(stock / 2))}
}
const oldTag = 'media-test-20261205-01'
// These two editions are the entire repertoire understood by the original trial Host.
export const LEGACY_PROGRAMS: [TheaterProgram, TheaterProgram] = [
  { id: 'bell', name: '多响了一声', character: '大肥鱼', description: '手已经收好，尾巴又碰响了桌铃。', durationMs: 7000, price: 10_000, bytes: 708701,
    sha256: '8cfe6699497f254a56c148a0896bfcc4fc1cc31df510a34296b61f699d60cc56', tag: oldTag,
    gitcodeFile: '01-多响了一声.mp4', githubFile: 'liangxiang-fish-bell-v1.mp4' },
  { id: 'bubble', name: '一口吹个大的', character: '大肥鱼', description: '大肥鱼攒足一口气，用指尖戳破彩泡。', durationMs: 6000, price: 10_000, bytes: 826398,
    sha256: '723cde6a123eba07672094ecbd874397df936ad877282e2fc3e1b972847983c8', tag: oldTag,
    gitcodeFile: '02-一口吹个大的.mp4', githubFile: 'liangxiang-fish-bubble-v1.mp4' },
]
export const LEGACY_CATALOG: TheaterCatalog = { revision: 1, programs: LEGACY_PROGRAMS }
export interface TheaterOrder { program: string; version: string; price: number; request_id: string }
export interface TheaterTicket { program: string; version: string; paid: number; at: number; id: string; expires_at?: number }
export function validTicket(ticket: TheaterTicket | undefined, at: number): boolean {
  return !!ticket && (ticket.expires_at === undefined || at < ticket.expires_at)
}
export type StudioIntent = TheaterOrder | RadioCommand
export interface TheaterWallet {
  funding?: 'community'
  balance: number; tickets: TheaterTicket[]; radio?: RadioState; catalog?: TheaterCatalog; editions?: TheaterProgram[]
  prices?: ReturnType<typeof studioPrices>; server_time?: number; practices?: {id:string; label:string}[]
}

const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s)
const validHash = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const integer = (n: unknown, min: number, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
const label = (s: unknown, max: number): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s)
const filmFile = (s: unknown): s is string =>
  typeof s === 'string' && /^[\p{L}\p{M}\p{N}_ -]{1,160}\.mp4$/u.test(s)
function isProgram(v: unknown): v is TheaterProgram {
  const p = v as Partial<TheaterProgram> | null
  return !!p && validId(p.id) && validHash(p.sha256) && label(p.name, 80) && label(p.character, 24) &&
    label(p.description, 250) && integer(p.bytes, 1, 128 * 1024 * 1024) && integer(p.durationMs, 1, 86_400_000) &&
    integer(p.price, 1) && typeof p.tag === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(p.tag) &&
    filmFile(p.gitcodeFile) && filmFile(p.githubFile)
}
export function parseTheaterCatalog(v: unknown): TheaterCatalog {
  const c = v as Partial<TheaterCatalog> | null
  if (!c || !integer(c.revision, 1) || !Array.isArray(c.programs) || c.programs.length > 500) throw Error('节目目录无效。')
  // Catalogs can omit the former per-film price. Earlier trial players still need a numeric field.
  const programs = c.programs.map(p=>p && typeof p==='object' && !Object.hasOwn(p,'price') ? {...p,price:studioPrices(0).film} : p)
  if (!programs.every(isProgram) || new Set(programs.map(p=>p.id)).size!==programs.length) throw Error('节目目录无效。')
  return {revision:c.revision,programs}
}
export function editionKey(program: string, hash: string): string { return program + '@' + hash }
export function parseTheaterOrder(value: unknown): TheaterOrder {
  const order = value as Partial<TheaterOrder> | null
  if (!order || !validId(order.program) || !validHash(order.version) || Object.keys(order).length !== 4 ||
      !integer(order.price, 1)) throw new StudioRequestError('场次或票价无效。')
  if (typeof order.request_id !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(order.request_id)) throw new StudioRequestError('点播单号无效。')
  return { program: order.program, version: order.version, price: order.price, request_id: order.request_id }
}
export function parseTheaterWallet(value: unknown): TheaterWallet {
  const w = value as Partial<TheaterWallet> | null
  if (!w || !integer(w.balance, 0) || !Array.isArray(w.tickets) || w.tickets.some(t =>
    !t || !validId(t.program) || !validHash(t.version) || !integer(t.at, 0) || !integer(t.paid, 0) || !label(t.id, 128) ||
    (t.expires_at !== undefined && !integer(t.expires_at,t.at+1))) ||
    (w.prices !== undefined && (!w.prices || !integer(w.prices.film,1) || !integer(w.prices.radio,1) ||
      !integer(w.server_time,0) || w.tickets.some(t=>t.expires_at === undefined))) ||
    (w.practices !== undefined && (!Array.isArray(w.practices) || w.practices.length>20 ||
      !w.practices.every(p => p && validId(p.id) && label(p.label,32)))) ||
    (w.editions !== undefined && (!Array.isArray(w.editions) || !w.editions.every(isProgram)))) throw Error('放映台钱包暂时无法读取。')
  return { balance: w.balance, tickets: w.tickets, ...(w.funding==='community' && {funding:'community' as const}), ...(w.prices && {prices:w.prices,server_time:w.server_time!}),
    ...(w.funding !== 'community' && w.practices && {practices:w.practices}), ...(w.catalog === undefined ? {} : {catalog: parseTheaterCatalog(w.catalog)}),
    ...(w.editions === undefined ? {} : {editions: w.editions}), ...(w.radio === undefined ? {} : {radio: parseRadioState(w.radio, w.funding !== 'community')}) }
}

import type { MarketBatch, MarketBatchId } from '../../shared/market-v1.ts'
import { marketRatioLabel, marketTime, pointRatio, sideLabel } from './chart-model.ts'
import type { MarketPoint } from '../../shared/market-v1.ts'

const NAMES = ['早盘', '午盘', '晚盘'] as const
const STATUS: Record<MarketBatch['status'], string> = {
  pending: '待开放', open: '可投入', locked: '争梁位', live: '已定梁', settled: '已收盘', void: '已取消',
}

export function marketBatchName(batch: MarketBatchId, single = false): string { return single ? '日盘' : NAMES[batch - 1]! }
export function marketBatchStatus(batch: MarketBatch): string { return STATUS[batch.status] }
export function marketHour(at: number, timezone: string): string {
  const time = marketTime(at, timezone)
  return time.endsWith(':00') ? `${Number(time.slice(0, 2))}点` : time
}

export function marketPoolReport(batch: MarketBatch, single = false): string {
  const total = BigInt(batch.long_incense) + BigInt(batch.short_incense)
  const head = `${marketBatchName(batch.batch, single)}香池${formatMarketIncense(total)}炷`
  return total === 0n ? `${head}\n还没有投入，等香火落池～` : head + ([['多', batch.long_incense], ['空', batch.short_incense]] as const)
    .map(([side, count]) => `\n${side}${formatMarketIncense(count)}炷 · ${Number(BigInt(count) * 10000n / total) / 100}%`).join('')
}

/** Conditional pool share, not a quote or a promise; the server allocates remainders. */
export function marketWinningReturn(batch: MarketBatch): bigint | null {
  const position = batch.position
  if (!position) return null
  const own = BigInt(position.side === 'long' ? batch.long_incense : batch.short_incense)
  const other = BigInt(position.side === 'long' ? batch.short_incense : batch.long_incense)
  const amount = BigInt(position.amount)
  if (own < amount) return null
  const profit = amount * other / own
  return amount + (batch.profit_cap && profit > amount * BigInt(batch.profit_cap) ? amount * BigInt(batch.profit_cap) : profit)
}

/** Three short factual lines for an explicit batch selection. */
export function marketBatchSelectionReport(batch: MarketBatch, point: MarketPoint | null, single = false): string {
  if (!batch.position) return marketPoolReport(batch, single) + (batch.lock_refund ? `\n封盘已退${formatMarketIncense(batch.lock_refund)}炷` : '')
  const position = batch.position, name = marketBatchName(batch.batch, single)
  const head = `${name} · ${sideLabel(position.side)}${formatMarketIncense(position.amount)}炷${batch.lock_refund ? `（封盘已退${formatMarketIncense(batch.lock_refund)}炷）` : ''} · 梁位${marketRatioLabel(pointRatio(point))}`
  const pool = `香池${formatMarketIncense(BigInt(batch.long_incense) + BigInt(batch.short_incense))}炷 · 多${formatMarketIncense(batch.long_incense)} / 空${formatMarketIncense(batch.short_incense)}`
  if (position.payout !== null) {
    const returned = BigInt(position.payout) + BigInt(batch.lock_refund ?? 0)
    return `${head}\n${pool}\n${batch.lock_refund ? '合计' : '已'}返还${formatMarketIncense(returned)}炷（含本金）`
  }
  if (batch.result === 'void' || batch.result === 'draw') return `${head}\n${pool}\n本盘退回本金，到账以回执为准`
  const amount = marketWinningReturn(batch)
  return `${head}\n${pool}\n${amount === null ? '香池核对中，暂不估算' : `若获胜约返${formatMarketIncense(amount)}炷（含本），约赚${formatMarketIncense(amount - BigInt(position.amount))}炷`}`
}

/** Presentation only: truncate magnitude without rounding spendable money up. */
export function formatMarketIncense(value: number | bigint): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return '--'
  if (!value) return '0'
  const sign = value < 0 ? '-' : '', magnitude = value < 0 ? -value : value, digits = magnitude.toString()
  if (digits.length < 5) return sign + magnitude.toLocaleString('en-US')
  const unit = Math.floor((digits.length - 1) / 4), whole = (digits.length - 1) % 4 + 1
  const leading = digits.slice(0, 4), fraction = leading.slice(whole).replace(/0+$/, '')
  return sign + leading.slice(0, whole) + (fraction ? `.${fraction}` : '')
    + (unit % 2 ? '万' : '') + '亿'.repeat(Math.floor(unit / 2))
}

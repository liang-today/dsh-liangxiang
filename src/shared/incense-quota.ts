/** Remaining allowances are separate from wallet balances. An older authority may omit them. */
export interface IncenseQuota {
  vote_remaining: number
  mint_remaining: number
  vote_available_now?: number
}
export const DAILY_VOTE_FULL = '今日上香已满，明日再来'
export const DAILY_VOTE_LIMIT = 5_000
export const DAILY_MINT_LIMIT = 10_000

export function parseIncenseQuota(raw: unknown): IncenseQuota {
  if (typeof raw !== 'object' || raw === null) throw new Error('invalid incense quota')
  const { vote_remaining, mint_remaining, vote_available_now } = raw as IncenseQuota
  for (const count of [vote_remaining, mint_remaining, ...(vote_available_now === undefined ? [] : [vote_available_now])]) {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('invalid incense quota')
  }
  return { vote_remaining, mint_remaining, ...(vote_available_now === undefined ? {} : { vote_available_now }) }
}

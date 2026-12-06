import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBackendFixture, DAY_MS, type BackendFixture } from './helpers/backend.ts'
import { legacyDailyPersonal } from '../src/backend/legacy-wallet.ts'
import { parseV1PersonalState } from '../src/shared/backend-v1.ts'

const id = 'daily-quota-installation'
let f: BackendFixture
beforeEach(() => { f = createBackendFixture({ LIANGXIANG_ABSURD_CLAIM_TOKENS: '0' }) })
afterEach(() => f.close())
function bind(installation: string): void {
  f.store.upsertIdentity({ installation_id: installation, public_key: installation, device_fingerprint: 'quota-test-device',
    created_at: f.clock.now(), last_seen_at: f.clock.now() })
}
function vote(count: number, request: string, direction: 'up' | 'down' = 'up') {
  const day = f.service.dailyState(id)
  return f.service.vote(id, { case_id: day.active_case.id, vote_type: direction, count, request_id: request })
}

describe('ordinary community incense quotas', () => {
  it('includes the gift, consumes over-cap observations and never retroactively mints them', () => {
    bind(id)
    const boot = f.service.bootstrap(id)
    const gift = boot.authoritative_personal_state.earned_incense
    expect(gift).toBe(10)
    const target = (12_000 * f.config.tokenPerIncense) + 934
    const claim = { claimed_effective_tokens: target, claim_business_date: boot.business_date }
    const first = f.service.applyTokenClaim(id, claim)
    expect(first).toMatchObject({ claim_applied: true, authoritative_personal_state: {
      claimed_effective_tokens: target, earned_incense: 10_000, remaining_incense: 10_000,
      token_remainder: 0, quota: { mint_remaining: 0, vote_remaining: 5000 } } })
    expect(f.service.applyTokenClaim(id, claim).authoritative_personal_state.wallet).toEqual(first.authoritative_personal_state.wallet)
    f.clock.advance(DAY_MS)
    const tomorrow = f.service.dailyState(id).authoritative_personal_state
    expect(tomorrow).toMatchObject({ earned_incense: gift, remaining_incense: 10_000 + gift, token_remainder: 0,
      quota: { vote_remaining: 5000, mint_remaining: 10_000 - gift } })
    expect(f.service.applyTokenClaim(id, claim).claim_applied).toBe(false)
  })

  it('shares the last daily sticks across directions, preserves receipt replays and the untouched wallet', () => {
    f.grantIncense(id, 7000)
    for (let i = 0; i < 9; i++) vote(500, `quota-vote-${i}`)
    vote(498, 'quota-vote-almost')
    const finish = vote(400, 'quota-last-two', 'down')
    expect(finish.result).toMatchObject({ status: 'accepted', spent_incense: 2 })
    expect(finish.authoritative_personal_state).toMatchObject({ remaining_incense: 2000, used_incense: 5000,
      quota: { vote_remaining: 0, mint_remaining: 3000 } })
    expect(vote(400, 'quota-last-two', 'down').result).toMatchObject({ status: 'accepted', replayed: true, accepted_incense: 2 })
    expect(vote(1, 'quota-over-limit').result).toMatchObject({ status: 'rejected', reason: 'invalid_intent' })
    // Market deposits and withdrawals spend/freeze a different budget even after a day is full.
    const market = f.service.marketState(id).market!
    const order = { market_id: market.id, batch: 2 as const, side: 'short' as const, amount: 20, request_id: 'quota-market-position' }
    f.service.setMarketPosition(id, order)
    expect(f.service.marketState(id).wallet.frozen_incense).toBe(20)
    f.service.setMarketPosition(id, { ...order, side: null, amount: 0, request_id: 'quota-market-withdraw' })
    expect(f.service.dailyState(id).authoritative_personal_state).toMatchObject({ remaining_incense: 2000, quota: { vote_remaining: 0 } })
    // Resetting displayed public participation cannot refill the ordinary-vote allowance.
    f.store.resetUsedIncenseForDate(f.service.businessDate(), f.clock.now())
    f.service.publishCase('同日新梁案')
    expect(f.service.dailyState(id).authoritative_personal_state.quota?.vote_remaining).toBe(0)
    f.clock.advance(DAY_MS)
    expect(vote(1, 'quota-new-day').result).toMatchObject({ status: 'accepted', spent_incense: 1 })
  })

  it('carries both daily counters across a permitted empty-wallet rebind, without granting the gift twice', () => {
    bind(id)
    f.grantIncense(id, 490)
    expect(vote(500, 'quota-empty-wallet').result.status).toBe('accepted')
    f.service.unbindIdentity(id)
    bind('quota-new-key')
    expect(f.service.dailyState('quota-new-key').authoritative_personal_state).toMatchObject({
      earned_incense: 0, remaining_incense: 0, quota: { vote_remaining: 4500, mint_remaining: 9500 } })
  })

  it('preserves above-limit upgrade-day balances without issuing or spending another stick', () => {
    f.grantIncense(id, 10)
    const date = f.service.businessDate()
    f.store.database.prepare('UPDATE daily_incense_state SET used_incense=6000 WHERE installation_id=?').run(id)
    f.store.database.prepare('UPDATE incense_wallet_cursor SET minted_incense=12000 WHERE installation_id=?').run(id)
    f.store.database.prepare('UPDATE incense_wallet SET available=6000,token_remainder=1234 WHERE installation_id=?').run(id)
    f.service.applyTokenClaim(id, { claim_business_date: date, claimed_effective_tokens: 15_000 * f.config.tokenPerIncense })
    expect(f.service.dailyState(id).authoritative_personal_state).toMatchObject({ earned_incense: 12000,
      used_incense: 6000, remaining_incense: 6000, token_remainder: 1234, quota: { vote_remaining: 0, mint_remaining: 0 } })
  })

  it('keeps the frozen daily protocol equations at the mint cap', () => {
    const boot = f.service.bootstrap(id, undefined, false)
    const claim = f.service.applyTokenClaim(id, { claim_business_date: boot.business_date,
      claimed_effective_tokens: 15_000 * f.config.tokenPerIncense + 42 }, undefined, false)
    const view = legacyDailyPersonal(claim.authoritative_personal_state)
    expect(parseV1PersonalState(view)).toMatchObject({ earned_incense: 10000, remaining_incense: 10000,
      claimed_effective_tokens: 10000 * f.config.tokenPerIncense })
    expect(claim.authoritative_personal_state.claimed_effective_tokens).toBeGreaterThan(view.claimed_effective_tokens)
  })
})

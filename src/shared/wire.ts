import { parseIncenseQuota, type IncenseQuota } from './incense-quota.ts'
/**
 * Host <-> Client wire contracts. The wire carries RAW counts only; both
 * sides derive ratios / Liangzi state / LiangQi progress through the domain
 * constructors, so snapshot consistency and accounting invariants hold by
 * construction and a payload that cannot satisfy them fails validation.
 *
 * Every payload is validated at the boundary (host validates request bodies,
 * client validates responses/frames) — no blind casts of remote data.
 */
import {
  assertRequestId,
  liangziPolicyForVersion,
  assertValidCase,
  assertVoteType,
  isVoteType,
  VOTE_COUNT_MAX,
  VOTE_COUNT_MIN,
  parseIncenseWeightPolicy,
  LEGACY_INCENSE_WEIGHT_POLICY,
  type IncenseWeightPolicy,
  type DailyLiangCase,
  type VoteRejectionReason,
  type VoteResult,
  type VoteType,
} from '../domain/index.ts'

import { parseIncenseSchedule, parseTimedIncenseLedger, type DayEndPreferences, type TimedIncenseLedger } from './day-end.ts'
import { parseMarketWallet, type MarketWallet } from './market-v1.ts'

export const WIRE_SCHEMA_VERSION = 1

const personalField = (field: string): string => `state.personal.${field}`
const globalField = (field: string): string => `state.global.${field}`
const accountingField = (field: string): string => `state.accounting.${field}`
const broadcastField = (field: string): string => `state.broadcast.${field}`

/**
 * Authority modes the host can serve, honestly named by contract:
 *
 *   LOCAL_FAKE_DEV     everything in-process (`FakeAuthoritativeLiangService`)
 *   DEV_STAGING_ONLY   the online backend is authority, but identity is a
 *                      pseudonymous installation id and the Token figure is an
 *                      unverifiable host claim (Decision Gate A3, docs/043)
 *
 * `VERIFIED_PRODUCTION` is deliberately absent: nothing in this build can honor
 * it, so it must not be representable on the wire.
 */
export const AUTHORITY_MODES = ['LOCAL_FAKE_DEV', 'DEV_STAGING_ONLY'] as const
export type AuthorityMode = (typeof AUTHORITY_MODES)[number]

/** Host-owned manual configuration; never inferred from network reachability. */
export type HostAuthorityPreference = 'online' | 'local'
export interface WireDayEnd extends DayEndPreferences { available: boolean }

export function isAuthorityMode(value: unknown): value is AuthorityMode {
  return typeof value === 'string' && (AUTHORITY_MODES as readonly string[]).includes(value)
}

/** Raw global counts of one published snapshot (ratios derived client-side). */
export interface WireGlobalCounts {
  liangziPolicyVersion?: string
  caseId: string
  upVotes: number
  downVotes: number
  uniqueVoters: number
  capturedAt: number
  sequence: number
  /** All-time accepted votes across archived cases; defaults to today. */
  lifetimeIncense: number
  /** All-time unique voters across archived cases; defaults to today. */
  lifetimeVoters: number
}

/** Raw personal accounting (LiangQi progress derived via the domain fold). */
export interface WirePersonalCounts {
  quota?: IncenseQuota
  /** Explicit cumulative authority; absence retains the legacy daily contract. */
  wallet?: MarketWallet
  earnedIncenseToday?: number
  /** Server-acknowledged claim watermark; not a proof of provider usage. */
  confirmedEffectiveTokensToday?: number
  effectiveTokensToday: number
  usedIncenseToday: number
  /** Authoritative spendable incense (server ledger), for the vote button. */
  remainingIncense: number
  tokenPerIncense: number
}

/** Local observed-usage diagnostics (never prompts/paths/keys). */
export interface WireAccounting {
  /** False when the DSH projection/session seams are absent. */
  available: boolean
  inputTokensToday: number
  outputTokensToday: number
  /** Epoch ms of the last observed usage change; null before any. */
  observedAt: number | null
  /** Backend guard notice (e.g. an absurd claim was clamped); null normally. */
  notice: string | null
}

export interface WireBroadcast {
  id: string
  level: 'important' | 'emergency'
  message: string
  startsAt: number
  expiresAt: number
  updatedAt: number
}

/** One full state frame (GET /state and every SSE frame). */
export interface LiangxiangWireState {
  /** Transient Host activity, not Token usage or a spend authority. */
  streamingActive?: boolean
  /** The static earning-rate metadata; additive for rolling upgrades. */
  incenseWeightPolicy?: IncenseWeightPolicy
  schemaVersion: typeof WIRE_SCHEMA_VERSION
  /** Monotonic; stale frames must be dropped by the client. */
  revision: number
  /**
   * Host process start identity. Revision is process-local: a new epoch
   * means the Host restarted and the client must accept a low revision.
   */
  hostEpoch: number
  authorityMode: AuthorityMode
  /**
   * Whether the selected authority can currently be reached. Local mode is
   * always available. In online mode a false value means the Host keeps
   * observing/persisting Token usage, but voting must remain disabled until
   * the backend reconnects and the personal ledger is reconciled.
   */
  authorityAvailable: boolean
  /** Short safe reason for the latest online-authority failure; never a secret. */
  authorityReason: string | null
  snapshotRefreshSeconds: number
  /** Additive preference only; never a balance or spend authority. */
  dayEnd?: WireDayEnd
  /** Host-local automatic participation, additive to browser manual counts. */
  timedIncense?: TimedIncenseLedger
  businessDate: string
  /** Scalar signal only; 梁祠 arrays use the separate `/api/history` route. */
  archiveVersion: number
  activeCase: DailyLiangCase
  global: WireGlobalCounts
  personal: WirePersonalCounts
  accounting: WireAccounting
  /** Short operator notice; the client paints it in the existing 梁小号 row. */
  broadcast: WireBroadcast | null
}

/** POST /vote body — minimum intent only (no self-reported balances/identity). */
export interface WireVoteRequest {
  caseId: string
  voteType: VoteType
  requestId: string
  count?: number
}

/** POST /vote response: the business result plus the fresh full state. */
export interface WireVoteResponse {
  schemaVersion: typeof WIRE_SCHEMA_VERSION
  result: VoteResult
  state: LiangxiangWireState
}

/** Boundary-validation failure, discriminated by the offending field path. */
export class WireError extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'WireError'
    this.field = field
  }
}

function asRecord(raw: unknown, field: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new WireError(field, 'expected an object')
  }
  return raw as Record<string, unknown>
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) {
    throw new WireError(field, 'expected a non-empty string')
  }
  return value
}

function requireCount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new WireError(field, 'expected a non-negative safe integer')
  }
  return value
}

function requireFinite(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new WireError(field, 'expected a finite number')
  }
  return value
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new WireError(field, 'expected a boolean')
  return value
}

function parseBroadcast(raw: unknown): WireBroadcast | null {
  if (raw === undefined || raw === null) return null
  const record = asRecord(raw, 'state.broadcast')
  if (record.level !== 'important' && record.level !== 'emergency') {
    throw new WireError(broadcastField('level'), 'expected important/emergency')
  }
  const startsAt = requireFinite(record.startsAt, broadcastField('startsAt'))
  const expiresAt = requireFinite(record.expiresAt, broadcastField('expiresAt'))
  if (expiresAt <= startsAt) throw new WireError(broadcastField('expiresAt'), 'must be after startsAt')
  return {
    id: requireString(record.id, broadcastField('id')),
    level: record.level,
    message: requireString(record.message, broadcastField('message')),
    startsAt,
    expiresAt,
    updatedAt: requireFinite(record.updatedAt, broadcastField('updatedAt')),
  }
}

const REJECTION_REASONS: readonly VoteRejectionReason[] = [
  'insufficient_incense',
  'case_not_active',
  'stale_case',
  'idempotency_conflict',
  'invalid_intent',
]

function parseCase(raw: unknown, field: string): DailyLiangCase {
  const record = asRecord(raw, field)
  const parsed: DailyLiangCase = {
    id: requireString(record.id, `${field}.id`),
    businessDate: requireString(record.businessDate, `${field}.businessDate`),
    title: requireString(record.title, `${field}.title`),
    status: requireString(record.status, `${field}.status`) as DailyLiangCase['status'],
    createdAt: requireFinite(record.createdAt, `${field}.createdAt`),
    tokenPerIncense: requireCount(record.tokenPerIncense, `${field}.tokenPerIncense`),
  }
  try {
    assertValidCase(parsed)
  } catch (error) {
    throw new WireError(field, error instanceof Error ? error.message : String(error))
  }
  return parsed
}

/** Validate one full state frame (domain invariants enforced downstream). */
export function parseWireState(raw: unknown): LiangxiangWireState {
  const record = asRecord(raw, 'state')
  if (record.schemaVersion !== WIRE_SCHEMA_VERSION) {
    throw new WireError('state.schemaVersion', `unsupported schema version ${String(record.schemaVersion)}`)
  }
  if (!isAuthorityMode(record.authorityMode)) {
    throw new WireError('state.authorityMode', `unknown authority mode ${String(record.authorityMode)}`)
  }
  const authorityMode = record.authorityMode
  const globalRecord = asRecord(record.global, 'state.global')
  const personalRecord = asRecord(record.personal, 'state.personal')
  const accountingRecord = asRecord(record.accounting, 'state.accounting')
  const uniqueVoters = requireCount(globalRecord.uniqueVoters, globalField('uniqueVoters'))
  const upVotes = requireCount(globalRecord.upVotes, globalField('upVotes'))
  const downVotes = requireCount(globalRecord.downVotes, globalField('downVotes'))
  if (uniqueVoters > upVotes + downVotes) {
    throw new WireError(globalField('uniqueVoters'), 'uniqueVoters exceeds total votes')
  }
  const personal: WirePersonalCounts = {
    ...(personalRecord.quota === undefined ? {} : { quota: parseIncenseQuota(personalRecord.quota) }),
    ...(personalRecord.wallet === undefined ? {} : { wallet: parseMarketWallet(personalRecord.wallet) }),
    ...(personalRecord.earnedIncenseToday === undefined ? {} : {
      earnedIncenseToday: requireCount(personalRecord.earnedIncenseToday, personalField('earnedIncenseToday')),
    }),
    ...(personalRecord.confirmedEffectiveTokensToday === undefined ? {} : {
      confirmedEffectiveTokensToday: requireCount(personalRecord.confirmedEffectiveTokensToday, personalField('confirmedEffectiveTokensToday')),
    }),
    effectiveTokensToday: requireCount(personalRecord.effectiveTokensToday, personalField('effectiveTokensToday')),
    usedIncenseToday: requireCount(personalRecord.usedIncenseToday, personalField('usedIncenseToday')),
    remainingIncense: requireCount(personalRecord.remainingIncense, personalField('remainingIncense')),
    tokenPerIncense: requireCount(personalRecord.tokenPerIncense, personalField('tokenPerIncense')),
  }
  if (personal.tokenPerIncense <= 0) {
    throw new WireError(personalField('tokenPerIncense'), 'must be positive')
  }
  if (personal.wallet === undefined && personal.usedIncenseToday > Math.floor(personal.effectiveTokensToday / personal.tokenPerIncense)) {
    throw new WireError(personalField('usedIncenseToday'), 'used exceeds earned')
  }
  if (personal.wallet !== undefined && (personal.remainingIncense !== personal.wallet.available_incense
    || personal.tokenPerIncense !== personal.wallet.token_per_incense)) {
    throw new WireError(personalField('wallet'), 'does not match available balance or token threshold')
  }
  if (personal.confirmedEffectiveTokensToday !== undefined && personal.confirmedEffectiveTokensToday > personal.effectiveTokensToday) {
    throw new WireError(personalField('confirmedEffectiveTokensToday'), 'acknowledged claim exceeds observed total')
  }
  return {
    schemaVersion: WIRE_SCHEMA_VERSION,
    ...(record.streamingActive === undefined ? {} : { streamingActive: requireBoolean(record.streamingActive, 'state.streamingActive') }),
    incenseWeightPolicy: record.incenseWeightPolicy === undefined
      ? LEGACY_INCENSE_WEIGHT_POLICY
      : parseIncenseWeightPolicy(record.incenseWeightPolicy),
    revision: requireCount(record.revision, 'state.revision'),
    hostEpoch: requireCount(record.hostEpoch, 'state.hostEpoch'),
    authorityMode,
    // Backward-compatible for one rolling client/Host upgrade: old Host
    // frames predate this additive field and were implicitly available.
    authorityAvailable: record.authorityAvailable === undefined
      ? true
      : requireBoolean(record.authorityAvailable, 'state.authorityAvailable'),
    authorityReason: record.authorityReason === undefined || record.authorityReason === null
      ? null
      : requireString(record.authorityReason, 'state.authorityReason'),
    snapshotRefreshSeconds: requireCount(record.snapshotRefreshSeconds, 'state.snapshotRefreshSeconds'),
    ...(record.dayEnd === undefined ? {} : { dayEnd: parseWireDayEnd(record.dayEnd) }),
    ...(record.timedIncense === undefined ? {} : { timedIncense: (() => {
      try { return parseTimedIncenseLedger(record.timedIncense) }
      catch { throw new WireError('state.timedIncense', 'invalid timed incense counts') }
    })() }),
    businessDate: requireString(record.businessDate, 'state.businessDate'),
    archiveVersion: record.archiveVersion === undefined
      ? 0
      : requireCount(record.archiveVersion, 'state.archiveVersion'),
    activeCase: parseCase(record.activeCase, 'state.activeCase'),
    global: {
      ...(globalRecord.liangziPolicyVersion === undefined ? {} : { liangziPolicyVersion: parseLiangziVersion(globalRecord.liangziPolicyVersion) }),
      caseId: requireString(globalRecord.caseId, globalField('caseId')),
      upVotes,
      downVotes,
      uniqueVoters,
      capturedAt: requireFinite(globalRecord.capturedAt, globalField('capturedAt')),
      sequence: requireCount(globalRecord.sequence, globalField('sequence')),
      lifetimeIncense: globalRecord.lifetimeIncense === undefined
        ? upVotes + downVotes
        : requireCount(globalRecord.lifetimeIncense, globalField('lifetimeIncense')),
      lifetimeVoters: globalRecord.lifetimeVoters === undefined
        ? uniqueVoters
        : requireCount(globalRecord.lifetimeVoters, globalField('lifetimeVoters')),
    },
    personal,
    accounting: {
      available: requireBoolean(accountingRecord.available, accountingField('available')),
      inputTokensToday: requireCount(accountingRecord.inputTokensToday, accountingField('inputTokensToday')),
      outputTokensToday: requireCount(accountingRecord.outputTokensToday, accountingField('outputTokensToday')),
      observedAt: accountingRecord.observedAt === null
        ? null
        : requireFinite(accountingRecord.observedAt, accountingField('observedAt')),
      notice: accountingRecord.notice == null
        ? null
        : requireString(accountingRecord.notice, accountingField('notice')),
    },
    broadcast: parseBroadcast(record.broadcast),
  }
}

/** Validate a vote request body (host boundary). */
export function parseWireVoteRequest(raw: unknown): WireVoteRequest {
  const record = asRecord(raw, 'vote')
  const caseId = requireString(record.caseId, 'vote.caseId')
  const voteType = record.voteType
  if (!isVoteType(voteType)) {
    throw new WireError('vote.voteType', `expected "up" or "down", got ${String(voteType)}`)
  }
  const requestId = requireString(record.requestId, 'vote.requestId')
  try {
    assertRequestId(requestId)
  } catch {
    throw new WireError('vote.requestId', 'must match [A-Za-z0-9._-]{8,128}')
  }
  let count: number | undefined
  if (record.count !== undefined) {
    count = requireCount(record.count, 'vote.count')
    if (count < VOTE_COUNT_MIN || count > VOTE_COUNT_MAX) {
      throw new WireError('vote.count', `expected an integer in [${VOTE_COUNT_MIN}, ${VOTE_COUNT_MAX}]`)
    }
  }
  return count === undefined ? { caseId, voteType, requestId } : { caseId, voteType, requestId, count }
}

/** Validate a vote result payload (client boundary). */
export function parseWireVoteResult(raw: unknown): VoteResult {
  const record = asRecord(raw, 'result')
  const requestId = requireString(record.requestId, 'result.requestId')
  if (record.status === 'accepted') {
    try {
      assertVoteType(record.voteType)
    } catch {
      throw new WireError('result.voteType', 'expected "up" or "down"')
    }
    return {
      status: 'accepted',
      requestId,
      voteType: record.voteType as VoteType,
      usedIncenseToday: requireCount(record.usedIncenseToday, 'result.usedIncenseToday'),
      remainingIncense: requireCount(record.remainingIncense, 'result.remainingIncense'),
      ...(record.acceptedIncense === undefined ? {} : { acceptedIncense: requireCount(record.acceptedIncense, 'result.acceptedIncense') }),
      spentIncense: record.spentIncense === undefined
        ? 1
        : requireCount(record.spentIncense, 'result.spentIncense'),
    }
  }
  if (record.status === 'rejected') {
    const reason = record.reason
    if (typeof reason !== 'string' || !REJECTION_REASONS.includes(reason as VoteRejectionReason)) {
      throw new WireError('result.reason', `unknown rejection reason ${String(reason)}`)
    }
    return {
      status: 'rejected',
      requestId,
      reason: reason as VoteRejectionReason,
      message: requireString(record.message, 'result.message'),
    }
  }
  throw new WireError('result.status', `expected accepted/rejected, got ${String(record.status)}`)
}

/** Validate a full vote response (client boundary). */
export function parseWireVoteResponse(raw: unknown): WireVoteResponse {
  const record = asRecord(raw, 'voteResponse')
  if (record.schemaVersion !== WIRE_SCHEMA_VERSION) {
    throw new WireError('voteResponse.schemaVersion', `unsupported schema version ${String(record.schemaVersion)}`)
  }
  return {
    schemaVersion: WIRE_SCHEMA_VERSION,
    result: parseWireVoteResult(record.result),
    state: parseWireState(record.state),
  }
}

function parseLiangziVersion(raw: unknown): string {
  const version = requireString(raw, globalField('liangziPolicyVersion'))
  try { liangziPolicyForVersion(version) }
  catch { throw new WireError(globalField('liangziPolicyVersion'), `unsupported Liangzi policy ${version}`) }
  return version
}

function parseWireDayEnd(raw: unknown): WireDayEnd {
  const r = asRecord(raw, 'state.dayEnd')
  if (r.voteType !== 'up' && r.voteType !== 'down') throw new WireError('state.dayEnd.voteType', 'must be up/down')
  return { enabled: requireBoolean(r.enabled, 'state.dayEnd.enabled'), voteType: r.voteType, available: requireBoolean(r.available, 'state.dayEnd.available'),
    ...(r.schedule === undefined ? {} : { schedule: parseIncenseSchedule(r.schedule) }) }
}

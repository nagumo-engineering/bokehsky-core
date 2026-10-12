export type BokehStage = 0 | 1 | 2 | 3

/** Hard cap applied when summing domain penalties into a feed target score. */
export const DOMAIN_PENALTY_CAP = 20

/** Minimum penalty that maps to each stage via `penaltyToStage`. */
export const STAGE_PENALTY_FLOOR: Record<BokehStage, number> = {
  0: 0,
  1: 10,
  2: 30,
  3: 60,
}

export function penaltyToStage(penalty: number): BokehStage {
  if (penalty >= 60) return 3
  if (penalty >= 30) return 2
  if (penalty >= 10) return 1
  return 0
}

export const PENALTY_WEIGHT = {
  /**
   * Pass-through skip. Stage 1 floor is 10 — two flicks (~5 each) reach visible
   * smoke; previously 3.0 required four passes before any stage change.
   */
  flick: 5.0,
  quick_exit: 15.0,
  /** Intentional deepen from the post options menu. */
  manual: 15.0,
  mute: 50.0,
  block: 100.0,
} as const

export const POSITIVE_WEIGHT = {
  like: 10.0,
  repost: 15.0,
  quote: 15.0,
  reply: 20.0,
  deep_read: 5.0,
  double_take: 8.0,
} as const

export type PositiveReason = keyof typeof POSITIVE_WEIGHT

/** Runtime-mutable copy of penalty action magnitudes. */
export type BokehPenaltyWeights = {
  -readonly [K in keyof typeof PENALTY_WEIGHT]: number
}

/** Runtime-mutable copy of positive action magnitudes. */
export type BokehPositiveWeights = {
  -readonly [K in keyof typeof POSITIVE_WEIGHT]: number
}

export type BokehWeights = {
  penalty: BokehPenaltyWeights
  positive: BokehPositiveWeights
}

/** Partial overrides persisted in `bokehsky.config`. */
export type BokehCustomWeights = {
  penalty?: Partial<BokehPenaltyWeights>
  positive?: Partial<BokehPositiveWeights>
}

/** Inclusive upper bound for user-tunable action weights. */
export const WEIGHT_VALUE_MAX = 100

export const DEFAULT_BOKEH_WEIGHTS: BokehWeights = {
  penalty: {
    flick: PENALTY_WEIGHT.flick,
    quick_exit: PENALTY_WEIGHT.quick_exit,
    manual: PENALTY_WEIGHT.manual,
    mute: PENALTY_WEIGHT.mute,
    block: PENALTY_WEIGHT.block,
  },
  positive: {
    like: POSITIVE_WEIGHT.like,
    repost: POSITIVE_WEIGHT.repost,
    quote: POSITIVE_WEIGHT.quote,
    reply: POSITIVE_WEIGHT.reply,
    deep_read: POSITIVE_WEIGHT.deep_read,
    double_take: POSITIVE_WEIGHT.double_take,
  },
}

const PENALTY_WEIGHT_KEYS = Object.keys(
  PENALTY_WEIGHT,
) as Array<keyof typeof PENALTY_WEIGHT>
const POSITIVE_WEIGHT_KEYS = Object.keys(
  POSITIVE_WEIGHT,
) as Array<keyof typeof POSITIVE_WEIGHT>

function sanitizeWeightValue(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined
  }
  return Math.min(WEIGHT_VALUE_MAX, Math.round(value * 10) / 10)
}

/**
 * Merge stored custom weights onto defaults. Unknown / invalid keys are dropped.
 */
export function resolveBokehWeights(
  custom?: BokehCustomWeights | null,
): BokehWeights {
  const penalty = {...DEFAULT_BOKEH_WEIGHTS.penalty}
  const positive = {...DEFAULT_BOKEH_WEIGHTS.positive}
  if (custom?.penalty) {
    for (const key of PENALTY_WEIGHT_KEYS) {
      const next = sanitizeWeightValue(custom.penalty[key])
      if (next !== undefined) penalty[key] = next
    }
  }
  if (custom?.positive) {
    for (const key of POSITIVE_WEIGHT_KEYS) {
      const next = sanitizeWeightValue(custom.positive[key])
      if (next !== undefined) positive[key] = next
    }
  }
  return {penalty, positive}
}

/**
 * Keep only keys that differ from defaults (and pass sanitize).
 */
export function sanitizeCustomWeights(
  custom?: BokehCustomWeights | null,
): BokehCustomWeights {
  if (!custom || typeof custom !== 'object') return {}
  const resolved = resolveBokehWeights(custom)
  const penalty: Partial<BokehPenaltyWeights> = {}
  const positive: Partial<BokehPositiveWeights> = {}
  for (const key of PENALTY_WEIGHT_KEYS) {
    if (resolved.penalty[key] !== DEFAULT_BOKEH_WEIGHTS.penalty[key]) {
      penalty[key] = resolved.penalty[key]
    }
  }
  for (const key of POSITIVE_WEIGHT_KEYS) {
    if (resolved.positive[key] !== DEFAULT_BOKEH_WEIGHTS.positive[key]) {
      positive[key] = resolved.positive[key]
    }
  }
  const out: BokehCustomWeights = {}
  if (Object.keys(penalty).length > 0) out.penalty = penalty
  if (Object.keys(positive).length > 0) out.positive = positive
  return out
}

/**
 * Deep-merge two custom-weight patches, then drop keys equal to defaults.
 */
export function mergeCustomWeights(
  base?: BokehCustomWeights | null,
  patch?: BokehCustomWeights | null,
): BokehCustomWeights {
  return sanitizeCustomWeights({
    penalty: {...base?.penalty, ...patch?.penalty},
    positive: {...base?.positive, ...patch?.positive},
  })
}

const SNAP_CLEAR_REASONS: ReadonlySet<PositiveReason> = new Set([
  'like',
  'repost',
  'quote',
  'reply',
])

export function shouldSnapClearPositive(
  reason: PositiveReason,
  previousPenalty: number,
  newPenalty: number,
): boolean {
  return (
    SNAP_CLEAR_REASONS.has(reason) &&
    penaltyToStage(previousPenalty) >= 2 &&
    newPenalty > 0
  )
}

/** Half-life for exponential penalty decay (12 hours). */
export const DECAY_HALF_LIFE_MS = 12 * 60 * 60 * 1000

/** Scores at or below this floor are treated as fully decayed. */
export const DECAY_FLOOR = 0.05

/**
 * Pure exponential decay. Returns 0 when the next score falls under the floor.
 * Clock rewind (now < lastSignalAt) is treated as zero elapsed — never negative
 * scores, NaN, or Infinity.
 */
export function decayPenaltyScore(
  penaltyScore: number,
  lastSignalAt: number,
  now: number = Date.now(),
  halfLifeMs: number = DECAY_HALF_LIFE_MS,
  floor: number = DECAY_FLOOR,
): number {
  if (!Number.isFinite(penaltyScore) || penaltyScore <= floor) return 0
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(lastSignalAt) ||
    !Number.isFinite(halfLifeMs) ||
    halfLifeMs <= 0 ||
    !Number.isFinite(floor)
  ) {
    return 0
  }
  const elapsed = Math.max(0, now - lastSignalAt)
  const next = penaltyScore * Math.pow(0.5, elapsed / halfLifeMs)
  if (!Number.isFinite(next) || next < floor) return 0
  return next
}

export type PenaltyTarget = {
  authorDid: string
  repostByDid?: string
  domain?: string
  weight: number
}

export type PenaltyDelta = {
  entityId: string
  entityType: 'did' | 'domain'
  delta: number
  cap?: number
}

/**
 * Expand a feed-level penalty into per-entity deltas (author / repost / domain).
 * Pure — no I/O. Callers persist the returned deltas.
 */
export function expandPenaltyDeltas(
  target: PenaltyTarget,
  options?: {viewerDid?: string; authorOnly?: boolean},
): PenaltyDelta[] {
  if (!target.authorDid) return []
  if (options?.viewerDid && target.authorDid === options.viewerDid) return []
  const weight = target.weight
  if (!(Number.isFinite(weight) && weight !== 0)) return []

  if (options?.authorOnly) {
    return [{entityId: target.authorDid, entityType: 'did', delta: weight}]
  }

  const viaRepost = Boolean(target.repostByDid)
  const deltas: PenaltyDelta[] = [
    {
      entityId: target.authorDid,
      entityType: 'did',
      delta: weight * (viaRepost ? 0.7 : 1.0),
    },
  ]
  if (target.repostByDid) {
    deltas.push({
      entityId: target.repostByDid,
      entityType: 'did',
      delta: weight * 0.3,
    })
  }
  if (target.domain) {
    deltas.push({
      entityId: target.domain,
      entityType: 'domain',
      delta: weight * 0.5,
      cap: DOMAIN_PENALTY_CAP,
    })
  }
  return deltas
}

/**
 * Apply a numeric delta to an existing score with optional cap.
 * Non-positive results should delete the persisted entity.
 */
export function applyScoreDelta(
  existing: number | undefined,
  delta: number,
  cap?: number,
): number {
  if (!Number.isFinite(delta) || delta === 0) return existing ?? 0
  const uncapped = (existing ?? 0) + delta
  if (cap === undefined) return uncapped
  return Math.min(cap, Math.max(0, uncapped))
}

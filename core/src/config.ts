import {
  resolveBokehWeights,
  sanitizeCustomWeights,
  type BokehCustomWeights,
  type BokehWeights,
} from './stage'

/**
 * Tunable physical-judgment parameters for the Bokeh motion sensor.
 * Presets share one shape so callers can swap modes without branching.
 */
export type BokehPresetId = 'distill' | 'balanced' | 'silent_reader'

export type {
  BokehCustomWeights,
  BokehPenaltyWeights,
  BokehPositiveWeights,
  BokehWeights,
} from './stage'
export {
  DEFAULT_BOKEH_WEIGHTS,
  WEIGHT_VALUE_MAX,
  mergeCustomWeights,
  resolveBokehWeights,
  sanitizeCustomWeights,
} from './stage'

export type BokehMotionParams = {
  /** Center dwell before `deep_read` fires (Stage 0/1 only). */
  deepReadMs: number
  /** Hold flick candidates before committing to DB. */
  pendingFlickMs: number
  /** Still time after upward re-entry before `double_take`. */
  doubleTakeMs: number
  /** |v| above this is treated as inertial pass-through. */
  inertiaVelocityPxMs: number
  /** scrollY below this locks scoring (PTR / bounce). */
  bounceLockY: number
  /** |v| at or below this counts as "still" for double-take. */
  stillVelocityPxMs: number
  /** Max dwell to qualify as a flick when velocity is high enough. */
  maxDwellMs: number
  /** Min |v| (with short dwell) to enqueue a flick candidate. */
  minVelocityPxMs: number
  /**
   * When true (distill), inertial leave always commits the pass-through
   * penalty. When false, ledger commit on inertial leave follows the
   * `penalizeFastScrolling` UI pref.
   */
  passThroughDecay: boolean
}

/**
 * @deprecated Exclusive enum kept for storage migration only.
 * Prefer `showScrollFeedback` / `enableScrollHaptics`.
 */
export type BokehFeedbackStyle = 'float' | 'pulse' | 'haptics' | 'off'

/** Min gap between Edge HUD chips during rapid scroll (0 = no limit). */
export type BokehFeedbackThrottleMs = 0 | 100 | 250

/** Orthogonal scroll-feedback channels (composable). */
export type BokehFeedbackPrefs = {
  /** Edge HUD on scroll score commits (default: true). */
  showScrollFeedback: boolean
  /** Haptic on scroll score commits (default: true). */
  enableScrollHaptics: boolean
  /**
   * Min gap between Edge HUD chips during rapid scroll commits.
   * `0` shows every judged event immediately (last-write-wins on the host).
   */
  feedbackThrottleMs: BokehFeedbackThrottleMs
  /**
   * Tiny chrome live-dot while the motion sensor is active (default: false).
   * Independent of `showScrollFeedback`.
   */
  showLiveStatusIndicator: boolean
}

export type BokehQuickKeepTrigger =
  | 'badge_longpress'
  | 'action_button'
  | 'off'

export type BokehUiPrefs = BokehFeedbackPrefs & {
  /**
   * Master switch. When false, host adapters pass through official UI
   * (no blur, motion, feedback, menu, or ledger writes).
   */
  enabled: boolean
  /** Soft stage badge on post cards. */
  showFocusIndicator: boolean
  /**
   * DEV-only numeric overlay with ±30 controls. Ignored outside development.
   */
  showDebugHud: boolean
  /**
   * Success toasts for Keep / blur adjust / focus restore (errors always show).
   */
  showActionToasts: boolean
  /**
   * One-tap / long-press Keep in focus shortcut. Protection ON only;
   * removal stays on the post menu and Focus Management.
   */
  quickKeepTrigger: BokehQuickKeepTrigger
  /**
   * When true, inertial (fast skim) leave commits the pass-through penalty
   * and shows commit feedback (−N · Fast Skip). When false (default),
   * inertial leave skips the ledger write and emits no score feedback
   * unless the preset forces decay (`passThroughDecay`).
   */
  penalizeFastScrolling: boolean
  /** One-time Focus badge coach dismissed. */
  hasSeenBadgeCoach: boolean
  /** One-time first Stage ≥ 1 blur explanation dismissed. */
  hasSeenFirstBlur: boolean
}

export type BokehConfig = BokehMotionParams &
  BokehUiPrefs & {
    preset: BokehPresetId
    /** Resolved action magnitudes (defaults + customWeights). */
    weights: BokehWeights
  }

export type BokehConfigStored = {
  preset: BokehPresetId
  /**
   * Optional per-key overrides applied on top of the active preset.
   * Unknown keys are ignored at load time.
   */
  overrides?: Partial<BokehMotionParams>
  /**
   * Optional per-action weight overrides. Unknown / invalid keys ignored.
   */
  customWeights?: BokehCustomWeights
  enabled?: boolean
  showFocusIndicator?: boolean
  showDebugHud?: boolean
  /** @deprecated Read for migration into showScrollFeedback / enableScrollHaptics. */
  feedbackStyle?: BokehFeedbackStyle
  showScrollFeedback?: boolean
  enableScrollHaptics?: boolean
  feedbackThrottleMs?: BokehFeedbackThrottleMs
  showLiveStatusIndicator?: boolean
  showActionToasts?: boolean
  quickKeepTrigger?: BokehQuickKeepTrigger
  penalizeFastScrolling?: boolean
  hasSeenBadgeCoach?: boolean
  hasSeenFirstBlur?: boolean
}

const BALANCED_PARAMS: BokehMotionParams = {
  deepReadMs: 3000,
  /*
   * Ledger commit grace after exit. Leave-time HUD may preview immediately;
   * ledger / haptic commit after this window (cancels if the cell returns).
   */
  pendingFlickMs: 70,
  doubleTakeMs: 1500,
  inertiaVelocityPxMs: 4.0,
  bounceLockY: 50,
  stillVelocityPxMs: 0.35,
  /*
   * Glance-then-flick window (direction-agnostic |v|). Tuned so everyday
   * "rest eyes briefly, then flick past" scrolls still qualify.
   */
  maxDwellMs: 700,
  minVelocityPxMs: 1.5,
  passThroughDecay: false,
}

/**
 * Built-in presets. `balanced` matches the shipped 5-signal defaults.
 */
export const BOKEH_PRESETS: Record<BokehPresetId, BokehMotionParams> = {
  distill: {
    ...BALANCED_PARAMS,
    passThroughDecay: true,
  },
  balanced: BALANCED_PARAMS,
  silent_reader: {
    ...BALANCED_PARAMS,
    // ROM-oriented: easier dwell recovery, harder accidental flicks.
    deepReadMs: 2000,
    pendingFlickMs: 120,
    doubleTakeMs: 1000,
    inertiaVelocityPxMs: 5.0,
    stillVelocityPxMs: 0.25,
    maxDwellMs: 500,
    minVelocityPxMs: 2.4,
    passThroughDecay: false,
  },
}

export const DEFAULT_BOKEH_PRESET: BokehPresetId = 'balanced'

export const DEFAULT_BOKEH_FEEDBACK: BokehFeedbackPrefs = {
  showScrollFeedback: true,
  enableScrollHaptics: true,
  feedbackThrottleMs: 100,
  showLiveStatusIndicator: false,
}

export const DEFAULT_BOKEH_UI: BokehUiPrefs = {
  enabled: true,
  showFocusIndicator: true,
  showDebugHud: false,
  ...DEFAULT_BOKEH_FEEDBACK,
  showActionToasts: true,
  quickKeepTrigger: 'badge_longpress',
  penalizeFastScrolling: false,
  hasSeenBadgeCoach: false,
  hasSeenFirstBlur: false,
}

export const DEFAULT_BOKEH_CONFIG: BokehConfig = {
  preset: DEFAULT_BOKEH_PRESET,
  ...BOKEH_PRESETS[DEFAULT_BOKEH_PRESET],
  ...DEFAULT_BOKEH_UI,
  weights: resolveBokehWeights(),
}

const MOTION_PARAM_KEYS = [
  'deepReadMs',
  'pendingFlickMs',
  'doubleTakeMs',
  'inertiaVelocityPxMs',
  'bounceLockY',
  'stillVelocityPxMs',
  'maxDwellMs',
  'minVelocityPxMs',
  'passThroughDecay',
] as const satisfies ReadonlyArray<keyof BokehMotionParams>

export function isBokehPresetId(value: unknown): value is BokehPresetId {
  return (
    value === 'distill' || value === 'balanced' || value === 'silent_reader'
  )
}

export function isBokehFeedbackStyle(
  value: unknown,
): value is BokehFeedbackStyle {
  return (
    value === 'float' ||
    value === 'pulse' ||
    value === 'haptics' ||
    value === 'off'
  )
}

export function isBokehQuickKeepTrigger(
  value: unknown,
): value is BokehQuickKeepTrigger {
  return (
    value === 'badge_longpress' ||
    value === 'action_button' ||
    value === 'off'
  )
}

export function isBokehFeedbackThrottleMs(
  value: unknown,
): value is BokehFeedbackThrottleMs {
  return value === 0 || value === 100 || value === 250
}

/**
 * Map legacy exclusive `feedbackStyle` into orthogonal scroll-feedback prefs.
 * `pulse` is abolished as a visual channel → haptics-only equivalent.
 */
export function feedbackPrefsFromLegacyStyle(
  style: BokehFeedbackStyle,
): BokehFeedbackPrefs {
  const throttle = DEFAULT_BOKEH_FEEDBACK.feedbackThrottleMs
  const live = DEFAULT_BOKEH_FEEDBACK.showLiveStatusIndicator
  switch (style) {
    case 'float':
      return {
        showScrollFeedback: true,
        enableScrollHaptics: true,
        feedbackThrottleMs: throttle,
        showLiveStatusIndicator: live,
      }
    case 'pulse':
    case 'haptics':
      return {
        showScrollFeedback: false,
        enableScrollHaptics: true,
        feedbackThrottleMs: throttle,
        showLiveStatusIndicator: live,
      }
    case 'off':
      return {
        showScrollFeedback: false,
        enableScrollHaptics: false,
        feedbackThrottleMs: throttle,
        showLiveStatusIndicator: live,
      }
  }
}

/**
 * Compat snapshot for older readers that still expect `feedbackStyle`.
 */
export function legacyFeedbackStyleFromPrefs(
  prefs: BokehFeedbackPrefs,
): BokehFeedbackStyle {
  if (!prefs.showScrollFeedback && !prefs.enableScrollHaptics) return 'off'
  if (!prefs.showScrollFeedback && prefs.enableScrollHaptics) return 'haptics'
  return 'float'
}

function resolveFeedbackThrottleMs(
  stored?: BokehConfigStored | null,
): BokehFeedbackThrottleMs {
  return isBokehFeedbackThrottleMs(stored?.feedbackThrottleMs)
    ? stored.feedbackThrottleMs
    : DEFAULT_BOKEH_FEEDBACK.feedbackThrottleMs
}

function resolveLiveStatusIndicator(
  stored?: BokehConfigStored | null,
): boolean {
  return typeof stored?.showLiveStatusIndicator === 'boolean'
    ? stored.showLiveStatusIndicator
    : DEFAULT_BOKEH_FEEDBACK.showLiveStatusIndicator
}

function resolveFeedbackPrefs(
  stored?: BokehConfigStored | null,
): BokehFeedbackPrefs {
  const feedbackThrottleMs = resolveFeedbackThrottleMs(stored)
  const showLiveStatusIndicator = resolveLiveStatusIndicator(stored)
  const hasScroll =
    typeof stored?.showScrollFeedback === 'boolean'
  const hasHaptics =
    typeof stored?.enableScrollHaptics === 'boolean'
  if (hasScroll || hasHaptics) {
    return {
      showScrollFeedback: hasScroll
        ? (stored!.showScrollFeedback as boolean)
        : DEFAULT_BOKEH_FEEDBACK.showScrollFeedback,
      enableScrollHaptics: hasHaptics
        ? (stored!.enableScrollHaptics as boolean)
        : DEFAULT_BOKEH_FEEDBACK.enableScrollHaptics,
      feedbackThrottleMs,
      showLiveStatusIndicator,
    }
  }
  if (isBokehFeedbackStyle(stored?.feedbackStyle)) {
    return {
      ...feedbackPrefsFromLegacyStyle(stored.feedbackStyle),
      feedbackThrottleMs,
      showLiveStatusIndicator,
    }
  }
  return {...DEFAULT_BOKEH_FEEDBACK, feedbackThrottleMs, showLiveStatusIndicator}
}

function resolveUiPrefs(stored?: BokehConfigStored | null): BokehUiPrefs {
  return {
    enabled:
      typeof stored?.enabled === 'boolean'
        ? stored.enabled
        : DEFAULT_BOKEH_UI.enabled,
    showFocusIndicator:
      typeof stored?.showFocusIndicator === 'boolean'
        ? stored.showFocusIndicator
        : DEFAULT_BOKEH_UI.showFocusIndicator,
    showDebugHud:
      typeof stored?.showDebugHud === 'boolean'
        ? stored.showDebugHud
        : DEFAULT_BOKEH_UI.showDebugHud,
    ...resolveFeedbackPrefs(stored),
    showActionToasts:
      typeof stored?.showActionToasts === 'boolean'
        ? stored.showActionToasts
        : DEFAULT_BOKEH_UI.showActionToasts,
    quickKeepTrigger: isBokehQuickKeepTrigger(stored?.quickKeepTrigger)
      ? stored.quickKeepTrigger
      : DEFAULT_BOKEH_UI.quickKeepTrigger,
    penalizeFastScrolling:
      typeof stored?.penalizeFastScrolling === 'boolean'
        ? stored.penalizeFastScrolling
        : DEFAULT_BOKEH_UI.penalizeFastScrolling,
    hasSeenBadgeCoach:
      typeof stored?.hasSeenBadgeCoach === 'boolean'
        ? stored.hasSeenBadgeCoach
        : DEFAULT_BOKEH_UI.hasSeenBadgeCoach,
    hasSeenFirstBlur:
      typeof stored?.hasSeenFirstBlur === 'boolean'
        ? stored.hasSeenFirstBlur
        : DEFAULT_BOKEH_UI.hasSeenFirstBlur,
  }
}

/**
 * Merge a preset with optional overrides into a concrete runtime config.
 */
export function resolveBokehConfig(
  stored?: BokehConfigStored | null,
): BokehConfig {
  const preset = isBokehPresetId(stored?.preset)
    ? stored.preset
    : DEFAULT_BOKEH_PRESET
  const base = BOKEH_PRESETS[preset]
  const overrides = sanitizeOverrides(stored?.overrides)
  return {
    preset,
    ...base,
    ...overrides,
    ...resolveUiPrefs(stored),
    weights: resolveBokehWeights(stored?.customWeights),
  }
}

export function sanitizeOverrides(
  overrides?: Partial<BokehMotionParams> | null,
): Partial<BokehMotionParams> {
  if (!overrides || typeof overrides !== 'object') return {}
  const next: Partial<BokehMotionParams> = {}
  for (const key of MOTION_PARAM_KEYS) {
    const value = overrides[key]
    if (value === undefined) continue
    if (key === 'passThroughDecay') {
      if (typeof value === 'boolean') next.passThroughDecay = value
      continue
    }
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      next[key] = value
    }
  }
  return next
}

export function toStoredBokehConfig(config: BokehConfig): BokehConfigStored {
  const base = BOKEH_PRESETS[config.preset]
  const overrides: Partial<BokehMotionParams> = {}
  for (const key of MOTION_PARAM_KEYS) {
    if (config[key] !== base[key]) {
      ;(overrides as Record<string, unknown>)[key] = config[key]
    }
  }
  const stored: BokehConfigStored = {preset: config.preset}
  if (Object.keys(overrides).length > 0) {
    stored.overrides = overrides
  }
  if (config.enabled !== DEFAULT_BOKEH_UI.enabled) {
    stored.enabled = config.enabled
  }
  if (config.showFocusIndicator !== DEFAULT_BOKEH_UI.showFocusIndicator) {
    stored.showFocusIndicator = config.showFocusIndicator
  }
  if (config.showDebugHud !== DEFAULT_BOKEH_UI.showDebugHud) {
    stored.showDebugHud = config.showDebugHud
  }
  if (config.showScrollFeedback !== DEFAULT_BOKEH_UI.showScrollFeedback) {
    stored.showScrollFeedback = config.showScrollFeedback
  }
  if (config.enableScrollHaptics !== DEFAULT_BOKEH_UI.enableScrollHaptics) {
    stored.enableScrollHaptics = config.enableScrollHaptics
  }
  if (config.feedbackThrottleMs !== DEFAULT_BOKEH_UI.feedbackThrottleMs) {
    stored.feedbackThrottleMs = config.feedbackThrottleMs
  }
  if (
    config.showLiveStatusIndicator !== DEFAULT_BOKEH_UI.showLiveStatusIndicator
  ) {
    stored.showLiveStatusIndicator = config.showLiveStatusIndicator
  }
  /*
   * Persist a derived legacy style so older builds that only read
   * feedbackStyle still approximate the user's channels.
   */
  const legacyStyle = legacyFeedbackStyleFromPrefs(config)
  if (legacyStyle !== 'float') {
    stored.feedbackStyle = legacyStyle
  }
  if (config.showActionToasts !== DEFAULT_BOKEH_UI.showActionToasts) {
    stored.showActionToasts = config.showActionToasts
  }
  if (config.quickKeepTrigger !== DEFAULT_BOKEH_UI.quickKeepTrigger) {
    stored.quickKeepTrigger = config.quickKeepTrigger
  }
  if (
    config.penalizeFastScrolling !== DEFAULT_BOKEH_UI.penalizeFastScrolling
  ) {
    stored.penalizeFastScrolling = config.penalizeFastScrolling
  }
  if (config.hasSeenBadgeCoach !== DEFAULT_BOKEH_UI.hasSeenBadgeCoach) {
    stored.hasSeenBadgeCoach = config.hasSeenBadgeCoach
  }
  if (config.hasSeenFirstBlur !== DEFAULT_BOKEH_UI.hasSeenFirstBlur) {
    stored.hasSeenFirstBlur = config.hasSeenFirstBlur
  }
  const customWeights = sanitizeCustomWeights({
    penalty: config.weights.penalty,
    positive: config.weights.positive,
  })
  if (
    customWeights.penalty ||
    customWeights.positive
  ) {
    stored.customWeights = customWeights
  }
  return stored
}

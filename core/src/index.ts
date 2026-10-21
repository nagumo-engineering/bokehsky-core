export {
  BOKEH_PRESETS,
  DEFAULT_BOKEH_CONFIG,
  DEFAULT_BOKEH_FEEDBACK,
  DEFAULT_BOKEH_PRESET,
  DEFAULT_BOKEH_UI,
  DEFAULT_BOKEH_WEIGHTS,
  WEIGHT_VALUE_MAX,
  feedbackPrefsFromLegacyStyle,
  isBokehFeedbackStyle,
  isBokehFeedbackThrottleMs,
  isBokehPresetId,
  isBokehQuickKeepTrigger,
  legacyFeedbackStyleFromPrefs,
  mergeCustomWeights,
  resolveBokehConfig,
  resolveBokehWeights,
  sanitizeCustomWeights,
  sanitizeOverrides,
  toStoredBokehConfig,
  type BokehConfig,
  type BokehConfigStored,
  type BokehCustomWeights,
  type BokehFeedbackPrefs,
  type BokehFeedbackStyle,
  type BokehFeedbackThrottleMs,
  type BokehMotionParams,
  type BokehPenaltyWeights,
  type BokehPositiveWeights,
  type BokehPresetId,
  type BokehQuickKeepTrigger,
  type BokehUiPrefs,
  type BokehWeights,
} from './config'

export {
  isBokehEngageSuppressed,
  suppressBokehEngage,
  __resetEngageGateForTests,
} from './engageGate'

export {
  applyScoreDelta,
  decayPenaltyScore,
  DECAY_FLOOR,
  DECAY_HALF_LIFE_MS,
  DOMAIN_PENALTY_CAP,
  expandPenaltyDeltas,
  PENALTY_WEIGHT,
  POSITIVE_WEIGHT,
  penaltyToStage,
  shouldSnapClearPositive,
  STAGE_PENALTY_FLOOR,
  type BokehStage,
  type PenaltyDelta,
  type PenaltyTarget,
  type PositiveReason,
} from './stage'

export {
  penaltyKeysFromTarget,
  sumPenalties,
  type SignalTarget,
  type SignalTargetExtras,
} from './targets'

export {
  formatFeedbackChipLabel,
  formatFocusDelta,
  formatFocusPts,
} from './focusDisplay'

export {itemToSignalTarget, type BokehItemTarget} from './types'

export {
  __resetPenaltyStoreForTests,
  clearAllDebugDeltas,
  clearDebugDelta,
  getPenaltyStoreState,
  getTargetPenaltyScore,
  patchDebugDelta,
  replacePenalties,
  patchPenalties,
  patchPinnedAdd,
  patchPinnedRemove,
  patchSanctuaryAdd,
  patchSanctuaryRemove,
  replacePinnedPosts,
  replaceSanctuary,
  setDebugDeltas,
  setPenaltyViewerDid,
  subscribePenaltyStore,
} from './penaltyStore'

export {
  __resetMotionHudForTests,
  getMotionHud,
  resetMotionHud,
  setMotionHud,
  subscribeMotionHud,
  type MotionHudState,
} from './motionHudStore'

export {
  canPruneSanctuary,
  type GraphFetchResult,
} from './sanctuarySync'

export {
  __resetPenaltyLogForTests,
  appendPenaltyEvent,
  bindPenaltyLogKvStore,
  flushPenaltyLogPersists,
  getPenaltyEventsSnapshot,
  listPenaltyEvents,
  setPenaltyLogAccountScope,
  subscribePenaltyLog,
  type BokehPenaltyAction,
  type BokehPenaltyEvent,
} from './penaltyLog'

export {
  __resetBokehKillSwitchForTests,
  configureBokehKillSwitchLogger,
  isBokehRuntimeKilled,
  killBokehRuntime,
} from './killSwitch'

export {
  bokehStorageKey,
  createAccountScope,
  createGuestScope,
  createUnsetScope,
  legacyBokehStorageKey,
  scopeFromViewerDid,
  scopesEqual,
  LEGACY_BOKEH_KEYS,
  type BokehScopeMode,
  type BokehStorageLeaf,
} from './accountScope'

export {
  __resetBokehStoreForTests,
  __setMaxPenaltyEntitiesForTests,
  addPenalty,
  addToSanctuary,
  applyPositiveSignal,
  cleanupOldEntities,
  configureBokehKvStore,
  countPenaltyEntities,
  decayPenalties,
  flushPendingPersists,
  getAllEntityPenalties,
  getBokehAccountScope,
  getDatabase,
  getEntityPenalties,
  initializeDatabase,
  isPinnedPost,
  isSanctuary,
  listPinnedPostUris,
  listSanctuaryDids,
  pinPost,
  reducePenalty,
  removeFromSanctuary,
  resetAllPenalties,
  resetPenalty,
  setBokehAccountScope,
  setEntityPenaltyScore,
  syncSanctuary,
  unpinPost,
  type BokehGraphFetcher,
  type BokehKvStore,
  type NoiseDatabase,
  type NoiseEntity,
  type SanctuaryEntity,
} from './noiseDatabase'

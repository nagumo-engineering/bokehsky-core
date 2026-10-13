import type {
  BokehConfig,
  BokehCustomWeights,
  BokehMotionParams,
  BokehPresetId,
  BokehUiPrefs,
  PenaltyTarget,
  PositiveReason,
} from '@bokehsky/core'

/** Host-backed config persistence used by BokehProvider. */
export type BokehConfigApi = {
  get(): BokehConfig
  load(): Promise<BokehConfig>
  /**
   * Bind config KV to a viewer DID (or guest memory-only). Must run before
   * `load` when the signed-in account changes.
   */
  setAccountScope(viewerDid: string | undefined): Promise<BokehConfig>
  subscribe(listener: (config: BokehConfig) => void): () => void
  setPreset(preset: BokehPresetId): Promise<BokehConfig>
  setOverrides(overrides: Partial<BokehMotionParams>): Promise<BokehConfig>
  setUiPrefs(prefs: Partial<BokehUiPrefs>): Promise<BokehConfig>
  setWeights(
    weights: BokehCustomWeights,
    options?: {replace?: boolean},
  ): Promise<BokehConfig>
  reset(): Promise<BokehConfig>
}

/** Host-backed penalty / sanctuary persistence used by BokehProvider. */
export type BokehPersistence = {
  initialize(): Promise<void>
  getAllEntityPenalties(): Promise<Map<string, number>>
  listSanctuaryDids(): Promise<Set<string>>
  decayPenalties(): Promise<void>
  cleanupOldEntities(): Promise<number>
  addPenalty(
    target: PenaltyTarget,
    options?: {viewerDid?: string; authorOnly?: boolean},
  ): Promise<boolean>
  applyPositiveSignal(
    did: string,
    reason: PositiveReason,
    amount?: number,
  ): Promise<number>
  addToSanctuary(
    did: string,
    type?: 'mutual' | 'manual',
  ): Promise<void>
  removeFromSanctuary(
    did: string,
    onlyType?: 'mutual' | 'manual',
  ): Promise<void>
  isSanctuary(did: string): Promise<boolean>
  pinPost(postUri: string): Promise<void>
  unpinPost(postUri: string): Promise<void>
  isPinnedPost(postUri: string): Promise<boolean>
  listPinnedPostUris(): Promise<Set<string>>
  resetPenalty(entityId: string): Promise<void>
  setEntityPenaltyScore(
    entityId: string,
    entityType: 'did' | 'domain',
    penalty_score: number,
  ): Promise<void>
  resetAllPenalties(): Promise<void>
}

export type BokehHapticStrength = 'Light' | 'Medium' | 'Heavy'

export type BokehLogger = {
  warn: (message: string, meta?: Record<string, unknown>) => void
  debug?: (message: string, meta?: Record<string, unknown>) => void
}

export type NegativeSignalReason = 'flick' | 'quick_exit' | 'manual'

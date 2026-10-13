import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {InteractionManager} from 'react-native'
import {
  appendPenaltyEvent,
  clearAllDebugDeltas,
  clearDebugDelta,
  DEFAULT_BOKEH_CONFIG,
  expandPenaltyDeltas,
  getTargetPenaltyScore,
  listPenaltyEvents,
  patchDebugDelta,
  patchPenalties,
  patchPinnedAdd,
  patchPinnedRemove,
  patchSanctuaryAdd,
  patchSanctuaryRemove,
  penaltyToStage,
  replacePenalties,
  replacePinnedPosts,
  replaceSanctuary,
  resetMotionHud,
  setBokehAccountScope,
  setPenaltyViewerDid,
  setPulseUris,
  STAGE_PENALTY_FLOOR,
  type BokehConfig,
  type BokehCustomWeights,
  type BokehMotionParams,
  type BokehPenaltyEvent,
  type BokehPresetId,
  type BokehStage,
  type BokehUiPrefs,
  type PositiveReason,
  type SignalTarget,
} from '@bokehsky/core'

import {emitBokehFeedback} from './feedbackEvents'
import {clearAllPostRevealed} from './revealedCache'
import type {
  BokehConfigApi,
  BokehHapticStrength,
  BokehLogger,
  BokehPersistence,
  NegativeSignalReason,
} from './types'

const DECAY_INTERVAL_MS = 30 * 60 * 1000
/** Long enough that a quick scroll-back still shows the pulse frame. */
const PULSE_MS = 1400
/** Min gap between inertial haptics-only buzzes (avoid scroll motor spam). */
const INERTIAL_HAPTICS_THROTTLE_MS = 400
/** Min gap between viewport-top pass-through floats during fast skim. */
const EDGE_TOP_FLOAT_THROTTLE_MS = 200

export type BokehFeedbackOptions = {
  /**
   * Pass-through under high |v|: skip legacy `edge` float/pulse.
   * Light haptic still fires (throttled) so skim feedback is perceptible;
   * `edgeTop` float still shows for viewport-boundary feedback.
   */
  inertial?: boolean
  /** Focus-degree float: -1 defocus / pass-through, +1 focus restore. */
  sign?: 1 | -1
  placement?: 'edge' | 'edgeTop' | 'badge'
  /** Keep shield float vs stage +/- . Defaults to step. */
  kind?: 'step' | 'keep'
  /**
   * Skip float / pulse / haptic. Used when ledger commits after an immediate
   * pass-through preview already fired visual feedback.
   */
  silent?: boolean
}

export type BokehKeepOptions = {
  /** When true, host `onActionError` is invoked if Keep/Remove fails. */
  reportError?: boolean
}

type HeavyPenaltyReason = 'mute' | 'block'

const BOKEH_CONTEXT_UNSET = Symbol('bokeh.context.unset')

export type BokehFocusLedgerEntry = {
  did: string
  score: number
  protected: boolean
}

export type BokehContextValue = {
  ready: boolean
  viewerDid?: string
  config: BokehConfig
  setPreset: (preset: BokehPresetId) => Promise<void>
  setConfigOverrides: (overrides: Partial<BokehMotionParams>) => Promise<void>
  setUiPrefs: (prefs: Partial<BokehUiPrefs>) => Promise<void>
  setWeights: (
    weights: BokehCustomWeights,
    options?: {replace?: boolean},
  ) => Promise<void>
  resetConfig: () => Promise<boolean>
  resetPenalties: () => Promise<boolean>
  penaltyFor: (target: SignalTarget) => number
  applyNegative: (
    target: SignalTarget,
    reason: NegativeSignalReason,
    feedback?: BokehFeedbackOptions,
  ) => Promise<boolean>
  /**
   * Immediate viewport-top − float (and optional haptic) when a cell leaves.
   * Ledger writes stay on `applyNegative` after the pending-flick grace.
   */
  previewPassThroughFeedback: (options?: {
    inertial?: boolean
    postUri?: string
  }) => void
  applyPositive: (did: string, reason: PositiveReason) => Promise<void>
  applyMuteBlock: (did: string, reason: HeavyPenaltyReason) => Promise<void>
  resetFocus: (target: SignalTarget) => Promise<void>
  engageFocus: (target: SignalTarget) => Promise<boolean>
  /** Sanctuary protect: block future penalties and clear current blur. */
  keepInFocus: (
    target: SignalTarget,
    options?: BokehKeepOptions,
  ) => Promise<boolean>
  /** Remove manual sanctuary protect for this author. */
  removeKeepInFocus: (
    did: string,
    options?: BokehKeepOptions,
  ) => Promise<boolean>
  /**
   * Quick Keep: pin / unpin a single post URI (does not clear author DID penalty).
   * Returns the resulting pinned state, or null on failure / no-op.
   */
  togglePinnedPost: (
    target: SignalTarget,
    options?: BokehKeepOptions,
  ) => Promise<boolean | null>
  /** DID rows with score > 0 for the Focus Management ledger. */
  listFocusLedger: () => Promise<BokehFocusLedgerEntry[]>
  /** Newest-first activity log (ring buffer). */
  listPenaltyEvents: () => Promise<BokehPenaltyEvent[]>
  /** Clear one author's persisted penalty score (Stage 0). */
  resetAuthorPenalty: (did: string) => Promise<boolean>
  nudgeFocusStage: (
    target: SignalTarget,
    delta: 1 | -1,
  ) => Promise<BokehStage | null>
  debugShift: (did: string, delta: number) => void
  reload: () => Promise<void>
  /** Present only on the createContext default — never set by Provider. */
  [BOKEH_CONTEXT_UNSET]?: true
}

const defaultBokehContext: BokehContextValue = {
  ready: false,
  config: DEFAULT_BOKEH_CONFIG,
  setPreset: async () => {},
  setConfigOverrides: async () => {},
  setUiPrefs: async () => {},
  setWeights: async () => {},
  resetConfig: async () => false,
  resetPenalties: async () => false,
  penaltyFor: () => 0,
  applyNegative: async () => false,
  previewPassThroughFeedback: () => {},
  applyPositive: async () => {},
  applyMuteBlock: async () => {},
  resetFocus: async () => {},
  engageFocus: async () => false,
  keepInFocus: async () => false,
  removeKeepInFocus: async () => false,
  togglePinnedPost: async () => null,
  listFocusLedger: async () => [],
  listPenaltyEvents: async () => [],
  resetAuthorPenalty: async () => false,
  nudgeFocusStage: async () => null,
  debugShift: () => {},
  reload: async () => {},
  [BOKEH_CONTEXT_UNSET]: true,
}

const BokehContext = createContext<BokehContextValue>(defaultBokehContext)
BokehContext.displayName = 'BokehContext'

let warnedMissingBokehProvider = false

export function useBokeh(): BokehContextValue {
  const value = useContext(BokehContext)
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    value[BOKEH_CONTEXT_UNSET] &&
    !warnedMissingBokehProvider
  ) {
    warnedMissingBokehProvider = true
    console.error(
      '[bokeh] useBokeh() called outside <BokehProvider>. APIs are no-ops.',
    )
  }
  return value
}

export type BokehProviderProps = {
  children: React.ReactNode
  /** Signed-in viewer DID (injected by host session). */
  viewerDid?: string
  configApi: BokehConfigApi
  persistence: BokehPersistence
  playHaptic?: (strength?: BokehHapticStrength) => void
  /**
   * Optional mutual-follow sanctuary sync. Host supplies appview client wiring.
   */
  syncSanctuary?: (viewerDid: string) => Promise<void>
  logger?: BokehLogger
  /** Host UI for portable Keep failures (e.g. Toast). */
  onActionError?: (action: 'keep_in_focus' | 'remove_keep_in_focus') => void
  /** Host toast / UI after Quick Keep pin toggle. */
  onPinnedPostChange?: (pinned: boolean) => void
}

export function BokehProvider({
  children,
  viewerDid,
  configApi,
  persistence,
  playHaptic,
  syncSanctuary,
  logger,
  onActionError,
  onPinnedPostChange,
}: BokehProviderProps) {
  const [ready, setReady] = useState(false)
  const [config, setConfig] = useState<BokehConfig>(() => configApi.get())
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pulseUrisRef = useRef<Set<string>>(new Set())
  const lastInertialHapticAtRef = useRef(0)
  const lastEdgeTopFloatAtRef = useRef(0)
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reloadWaitersRef = useRef<Array<{
    resolve: () => void
    reject: (error: unknown) => void
  }>>([])

  const reloadNow = useCallback(async () => {
    const [nextPenalties, nextSanctuary, nextPinned] = await Promise.all([
      persistence.getAllEntityPenalties(),
      persistence.listSanctuaryDids(),
      persistence.listPinnedPostUris(),
    ])
    replacePenalties(nextPenalties)
    replaceSanctuary(nextSanctuary)
    replacePinnedPosts(nextPinned)
  }, [persistence])

  /**
   * Coalesce rapid signal-driven reloads so continuous flick/engage bursts
   * only emit once to subscribers (~1 frame of UI lag is acceptable).
   */
  const reload = useCallback(() => {
    return new Promise<void>((resolve, reject) => {
      reloadWaitersRef.current.push({resolve, reject})
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current)
      reloadTimerRef.current = setTimeout(() => {
        reloadTimerRef.current = null
        const waiters = reloadWaitersRef.current
        reloadWaitersRef.current = []
        void reloadNow()
          .then(() => {
            for (const waiter of waiters) waiter.resolve()
          })
          .catch(error => {
            for (const waiter of waiters) waiter.reject(error)
          })
      }, 250)
    })
  }, [reloadNow])

  useEffect(() => {
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current)
      const waiters = reloadWaitersRef.current
      reloadWaitersRef.current = []
      for (const waiter of waiters) waiter.resolve()
    }
  }, [])

  const configRef = useRef(config)
  configRef.current = config

  const flashPenalty = useCallback(
    (postUri: string | undefined, options?: BokehFeedbackOptions) => {
      if (options?.silent) return
      if (!configRef.current.enabled) return

      const style = configRef.current.feedbackStyle
      if (style === 'off') {
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.log('[bokeh:haptic] flashPenalty skip', {
            reason: 'feedback_style_off',
          })
        }
        return
      }

      const placement = options?.placement ?? 'edge'
      const sign = options?.sign ?? -1
      const kind = options?.kind ?? 'step'
      const inertial = Boolean(options?.inertial)
      /*
       * Legacy `edge` float/pulse stays suppressed under inertia. Viewport
       * `edgeTop` float fires on leave (throttled). Light haptic always
       * available under inertia (throttled) so skim is not silent.
       */
      const skipFloat = inertial && placement === 'edge'
      const skipPulse = inertial && placement !== 'badge'
      let skipHaptic = false
      let skipHapticReason: string | undefined
      if (inertial) {
        const now = Date.now()
        if (
          now - lastInertialHapticAtRef.current <
          INERTIAL_HAPTICS_THROTTLE_MS
        ) {
          skipHaptic = true
          skipHapticReason = 'inertial_throttle'
        }
      }

      if (kind === 'step' && style === 'pulse' && postUri && !skipPulse) {
        const next = new Set<string>(pulseUrisRef.current)
        next.add(postUri)
        pulseUrisRef.current = next
        setPulseUris(next)
        if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current)
        pulseTimerRef.current = setTimeout(() => {
          const cleared = new Set<string>(pulseUrisRef.current)
          cleared.delete(postUri)
          pulseUrisRef.current = cleared
          setPulseUris(cleared)
          pulseTimerRef.current = null
        }, PULSE_MS)
      }

      if (style === 'float' && !skipFloat) {
        if (placement === 'edgeTop') {
          const now = Date.now()
          if (
            now - lastEdgeTopFloatAtRef.current <
            EDGE_TOP_FLOAT_THROTTLE_MS
          ) {
            /* Keep tempo during fast skim — drop surplus − glyphs. */
          } else {
            lastEdgeTopFloatAtRef.current = now
            emitBokehFeedback({sign, placement, kind})
          }
        } else {
          emitBokehFeedback({sign, placement, kind})
        }
      }

      if (
        !skipHaptic &&
        (style === 'float' || style === 'pulse' || style === 'haptics')
      ) {
        /*
         * Inertial skim: Light + throttle. Keep / stage / normal flick: Medium.
         */
        if (inertial) {
          lastInertialHapticAtRef.current = Date.now()
        }
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.log('[bokeh:haptic] flashPenalty play', {
            style,
            placement,
            sign,
            inertial,
            strength: inertial ? 'Light' : 'Medium',
          })
        }
        playHaptic?.(inertial ? 'Light' : 'Medium')
      } else if (typeof __DEV__ !== 'undefined' && __DEV__ && skipHaptic) {
        console.log('[bokeh:haptic] flashPenalty skip', {
          style,
          placement,
          inertial,
          reason: skipHapticReason,
        })
      }
    },
    [playHaptic],
  )

  const previewPassThroughFeedback = useCallback(
    (options?: {inertial?: boolean; postUri?: string}) => {
      flashPenalty(options?.postUri, {
        placement: 'edgeTop',
        sign: -1,
        inertial: options?.inertial,
      })
    },
    [flashPenalty],
  )

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current)
    }
  }, [])

  useEffect(() => {
    return configApi.subscribe(next => {
      setConfig(next)
    })
  }, [configApi])

  useEffect(() => {
    let cancelled = false
    let maintenanceTask: {cancel: () => void} | null = null
    async function boot() {
      setReady(false)
      try {
        /*
         * Account switch / logout: flush+rebind KV scope, drop in-memory
         * caches so the previous DID cannot leak into the next session.
         */
        setPenaltyViewerDid(viewerDid)
        clearAllDebugDeltas()
        clearAllPostRevealed()
        resetMotionHud()
        setPulseUris(new Set())
        replacePenalties(new Map())
        replaceSanctuary(new Set())
        replacePinnedPosts(new Set())

        await setBokehAccountScope(viewerDid)
        await configApi.setAccountScope(viewerDid)
        if (cancelled) return

        const [nextConfig] = await Promise.all([
          configApi.load(),
          persistence.initialize(),
        ])
        if (cancelled) return
        setConfig(nextConfig)
        /*
         * Hydrate scores, then unblock the feed immediately. Decay / cleanup
         * run after interactions so cold start never waits on N×persist.
         */
        await reloadNow()
        await listPenaltyEvents()
        if (cancelled) return
        setReady(true)

        if (!nextConfig.enabled) return
        maintenanceTask = InteractionManager.runAfterInteractions(() => {
          void (async () => {
            try {
              await persistence.decayPenalties()
              await persistence.cleanupOldEntities()
              if (!cancelled) await reloadNow()
            } catch (e) {
              logger?.debug?.('bokeh: deferred decay failed', {
                message: String(e),
              })
            }
          })()
        })
      } catch (e) {
        logger?.warn('bokeh: failed to initialize', {message: String(e)})
        if (!cancelled) setReady(true)
      }
    }
    void boot()
    return () => {
      cancelled = true
      maintenanceTask?.cancel()
    }
  }, [viewerDid, configApi, logger, persistence, reloadNow])

  useEffect(() => {
    if (!ready || !config.enabled) return
    const id = setInterval(() => {
      void (async () => {
        try {
          await persistence.decayPenalties()
          await persistence.cleanupOldEntities()
          await reloadNow()
        } catch (e) {
          logger?.debug?.('bokeh: decay failed', {message: String(e)})
        }
      })()
    }, DECAY_INTERVAL_MS)
    return () => clearInterval(id)
  }, [ready, config.enabled, reloadNow, persistence, logger])

  useEffect(() => {
    if (!ready || !config.enabled || !viewerDid || !syncSanctuary) return
    let cancelled = false
    void (async () => {
      try {
        await syncSanctuary(viewerDid)
        if (!cancelled) await reloadNow()
      } catch (e) {
        logger?.debug?.('bokeh: sanctuary sync failed', {message: String(e)})
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ready, config.enabled, viewerDid, syncSanctuary, reloadNow, logger])

  const penaltyFor = useCallback((target: SignalTarget) => {
    return getTargetPenaltyScore(target)
  }, [])

  const debugShift = useCallback((did: string, delta: number) => {
    patchDebugDelta(did, delta)
  }, [])

  const applyNegative = useCallback(
    async (
      target: SignalTarget,
      reason: NegativeSignalReason,
      feedback?: BokehFeedbackOptions,
    ) => {
      if (!config.enabled) return false
      if (!target.authorDid || !target.postUri) return false
      if (
        target.isThreadReply &&
        target.threadRootAuthorDid &&
        target.authorDid === target.threadRootAuthorDid
      ) {
        return false
      }
      const weight = config.weights.penalty[reason]
      const penaltyTarget = {
        authorDid: target.authorDid,
        repostByDid: target.isThreadReply ? undefined : target.repostByDid,
        domain: target.isThreadReply ? undefined : target.domain,
        weight,
      }
      const options = {
        viewerDid,
        authorOnly: Boolean(target.isThreadReply),
      }
      const applied = await persistence.addPenalty(penaltyTarget, options)
      if (applied) {
        /*
         * Optimistic store patch so stage dots / blur advance immediately —
         * before the coalesced reload — and haptic fires while the gesture
         * is still in muscle memory (even if the cell already left the viewport).
         */
        patchPenalties(expandPenaltyDeltas(penaltyTarget, options))
        flashPenalty(target.postUri, {
          placement: 'edge',
          sign: -1,
          ...feedback,
        })
        void appendPenaltyEvent({
          did: target.authorDid,
          action: reason,
          delta: weight,
          newScore: getTargetPenaltyScore(target),
          postUri: target.postUri,
        })
        await reload()
      }
      return applied
    },
    [
      viewerDid,
      flashPenalty,
      reload,
      persistence,
      config.enabled,
      config.weights.penalty,
    ],
  )

  const applyPositive = useCallback(
    async (did: string, reason: PositiveReason) => {
      if (!config.enabled) return
      const amount = config.weights.positive[reason]
      await persistence.applyPositiveSignal(did, reason, amount)
      await reload()
      const scores = await persistence.getAllEntityPenalties()
      void appendPenaltyEvent({
        did,
        action: reason,
        delta: -amount,
        newScore: scores.get(did) ?? 0,
      })
    },
    [reload, persistence, config.enabled, config.weights.positive],
  )

  const applyMuteBlock = useCallback(
    async (did: string, reason: HeavyPenaltyReason) => {
      if (!config.enabled) return
      const weight = config.weights.penalty[reason]
      await persistence.removeFromSanctuary(did)
      await persistence.addPenalty(
        {
          authorDid: did,
          weight,
        },
        {viewerDid},
      )
      await reload()
      const scores = await persistence.getAllEntityPenalties()
      void appendPenaltyEvent({
        did,
        action: reason,
        delta: weight,
        newScore: scores.get(did) ?? 0,
      })
    },
    [viewerDid, reload, persistence, config.enabled, config.weights.penalty],
  )

  const resetFocus = useCallback(
    async (target: SignalTarget) => {
      if (!target.authorDid) return
      const before = getTargetPenaltyScore(target)
      await persistence.resetPenalty(target.authorDid)
      if (target.repostByDid) await persistence.resetPenalty(target.repostByDid)
      if (target.domain) await persistence.resetPenalty(target.domain)
      await reload()
      void appendPenaltyEvent({
        did: target.authorDid,
        action: 'reset',
        delta: -before,
        newScore: 0,
        postUri: target.postUri,
      })
    },
    [reload, persistence],
  )

  const engageFocus = useCallback(
    async (target: SignalTarget): Promise<boolean> => {
      if (!target.authorDid) return false
      clearDebugDelta(target.authorDid)
      await resetFocus(target)
      return true
    },
    [resetFocus],
  )

  const keepInFocus = useCallback(
    async (
      target: SignalTarget,
      options?: BokehKeepOptions,
    ): Promise<boolean> => {
      if (!target.authorDid) return false
      if (viewerDid && target.authorDid === viewerDid) return false
      try {
        clearDebugDelta(target.authorDid)
        await persistence.addToSanctuary(target.authorDid, 'manual')
        await persistence.resetPenalty(target.authorDid)
        if (target.repostByDid) {
          await persistence.resetPenalty(target.repostByDid)
        }
        if (target.domain) await persistence.resetPenalty(target.domain)
      } catch (e) {
        logger?.warn('bokeh: keepInFocus failed', {message: String(e)})
        if (options?.reportError) onActionError?.('keep_in_focus')
        return false
      }
      /*
       * Optimistic sanctuary membership so badges / blur / action-bar Keep
       * hide before the coalesced reload finishes. Flash only after persist
       * succeeded so we never show a shield for a failed Keep.
       */
      patchSanctuaryAdd(target.authorDid)
      flashPenalty(target.postUri, {
        kind: 'keep',
        placement: 'badge',
        sign: 1,
      })
      void appendPenaltyEvent({
        did: target.authorDid,
        action: 'keep',
        delta: 0,
        newScore: 0,
        postUri: target.postUri,
      })
      try {
        await reload()
      } catch (e) {
        logger?.warn('bokeh: keepInFocus reload failed', {message: String(e)})
      }
      return true
    },
    [viewerDid, flashPenalty, reload, persistence, logger, onActionError],
  )

  const removeKeepInFocus = useCallback(
    async (did: string, options?: BokehKeepOptions): Promise<boolean> => {
      if (!did) return false
      try {
        await persistence.removeFromSanctuary(did, 'manual')
      } catch (e) {
        logger?.warn('bokeh: removeKeepInFocus failed', {message: String(e)})
        if (options?.reportError) onActionError?.('remove_keep_in_focus')
        return false
      }
      patchSanctuaryRemove(did)
      try {
        await reload()
      } catch (e) {
        logger?.warn('bokeh: removeKeepInFocus reload failed', {
          message: String(e),
        })
      }
      return true
    },
    [reload, persistence, logger, onActionError],
  )

  const togglePinnedPost = useCallback(
    async (
      target: SignalTarget,
      options?: BokehKeepOptions,
    ): Promise<boolean | null> => {
      if (!target.postUri || !target.authorDid) return null
      if (viewerDid && target.authorDid === viewerDid) return null
      const currentlyPinned = await persistence.isPinnedPost(target.postUri)
      try {
        if (currentlyPinned) {
          await persistence.unpinPost(target.postUri)
          patchPinnedRemove(target.postUri)
          flashPenalty(target.postUri, {
            placement: 'badge',
            sign: 1,
            kind: 'step',
          })
          onPinnedPostChange?.(false)
          void appendPenaltyEvent({
            did: target.authorDid,
            action: 'unpin',
            delta: 0,
            newScore: getTargetPenaltyScore(target),
            postUri: target.postUri,
          })
        } else {
          await persistence.pinPost(target.postUri)
          patchPinnedAdd(target.postUri)
          flashPenalty(target.postUri, {
            kind: 'keep',
            placement: 'badge',
            sign: 1,
          })
          onPinnedPostChange?.(true)
          void appendPenaltyEvent({
            did: target.authorDid,
            action: 'pin',
            delta: 0,
            newScore: 0,
            postUri: target.postUri,
          })
        }
      } catch (e) {
        logger?.warn('bokeh: togglePinnedPost failed', {message: String(e)})
        if (options?.reportError) {
          onActionError?.(
            currentlyPinned ? 'remove_keep_in_focus' : 'keep_in_focus',
          )
        }
        return null
      }
      try {
        await reload()
      } catch (e) {
        logger?.warn('bokeh: togglePinnedPost reload failed', {
          message: String(e),
        })
      }
      return !currentlyPinned
    },
    [
      viewerDid,
      persistence,
      flashPenalty,
      reload,
      logger,
      onActionError,
      onPinnedPostChange,
    ],
  )

  const listFocusLedger = useCallback(async (): Promise<
    BokehFocusLedgerEntry[]
  > => {
    const [penalties, sanctuary] = await Promise.all([
      persistence.getAllEntityPenalties(),
      persistence.listSanctuaryDids(),
    ])
    const rows: BokehFocusLedgerEntry[] = []
    for (const [entityId, score] of penalties) {
      if (!entityId.startsWith('did:') || !(score > 0)) continue
      rows.push({
        did: entityId,
        score,
        protected: sanctuary.has(entityId),
      })
    }
    rows.sort((a, b) => b.score - a.score)
    return rows
  }, [persistence])

  const resetAuthorPenalty = useCallback(
    async (did: string): Promise<boolean> => {
      if (!did) return false
      const before =
        (await persistence.getAllEntityPenalties()).get(did) ?? 0
      clearDebugDelta(did)
      await persistence.resetPenalty(did)
      await reload()
      void appendPenaltyEvent({
        did,
        action: 'reset',
        delta: -before,
        newScore: 0,
      })
      return true
    },
    [reload, persistence],
  )

  const nudgeFocusStage = useCallback(
    async (target: SignalTarget, delta: 1 | -1): Promise<BokehStage | null> => {
      if (!target.authorDid || !target.postUri) return null
      if (viewerDid && target.authorDid === viewerDid) {
        return null
      }
      if (await persistence.isSanctuary(target.authorDid)) return null

      const currentStage = penaltyToStage(getTargetPenaltyScore(target))
      const nextStage = Math.max(
        0,
        Math.min(3, currentStage + delta),
      ) as BokehStage
      if (nextStage === currentStage) return currentStage

      clearDebugDelta(target.authorDid)
      await persistence.resetPenalty(target.authorDid)
      if (target.repostByDid) await persistence.resetPenalty(target.repostByDid)
      if (target.domain) await persistence.resetPenalty(target.domain)
      const floor = STAGE_PENALTY_FLOOR[nextStage]
      if (floor > 0) {
        await persistence.setEntityPenaltyScore(
          target.authorDid,
          'did',
          floor,
        )
      }
      /*
       * Stage delta +1 deepens blur (defocus → −); −1 restores focus (+).
       */
      flashPenalty(target.postUri, {
        placement: 'badge',
        sign: delta < 0 ? 1 : -1,
      })
      await reload()
      void appendPenaltyEvent({
        did: target.authorDid,
        action: 'stage_nudge',
        delta: 0,
        newScore: getTargetPenaltyScore(target),
        postUri: target.postUri,
      })
      return nextStage
    },
    [viewerDid, flashPenalty, reload, persistence],
  )

  const setPreset = useCallback(
    async (preset: BokehPresetId) => {
      setConfig(await configApi.setPreset(preset))
    },
    [configApi],
  )

  const setConfigOverrides = useCallback(
    async (overrides: Partial<BokehMotionParams>) => {
      setConfig(await configApi.setOverrides(overrides))
    },
    [configApi],
  )

  const setUiPrefs = useCallback(
    async (prefs: Partial<BokehUiPrefs>) => {
      setConfig(await configApi.setUiPrefs(prefs))
    },
    [configApi],
  )

  const setWeights = useCallback(
    async (
      weights: BokehCustomWeights,
      options?: {replace?: boolean},
    ) => {
      setConfig(await configApi.setWeights(weights, options))
    },
    [configApi],
  )

  const resetConfig = useCallback(async (): Promise<boolean> => {
    setConfig(await configApi.reset())
    return true
  }, [configApi])

  const resetPenalties = useCallback(async (): Promise<boolean> => {
    await persistence.resetAllPenalties()
    clearAllDebugDeltas()
    await reloadNow()
    return true
  }, [reloadNow, persistence])

  const value = useMemo<BokehContextValue>(
    () => ({
      ready,
      viewerDid,
      config,
      setPreset,
      setConfigOverrides,
      setUiPrefs,
      setWeights,
      resetConfig,
      resetPenalties,
      penaltyFor,
      applyNegative,
      previewPassThroughFeedback,
      applyPositive,
      applyMuteBlock,
      resetFocus,
      engageFocus,
      keepInFocus,
      removeKeepInFocus,
      togglePinnedPost,
      listFocusLedger,
      listPenaltyEvents,
      resetAuthorPenalty,
      nudgeFocusStage,
      debugShift,
      reload,
    }),
    [
      ready,
      viewerDid,
      config,
      setPreset,
      setConfigOverrides,
      setUiPrefs,
      setWeights,
      resetConfig,
      resetPenalties,
      penaltyFor,
      applyNegative,
      previewPassThroughFeedback,
      applyPositive,
      applyMuteBlock,
      resetFocus,
      engageFocus,
      keepInFocus,
      removeKeepInFocus,
      togglePinnedPost,
      listFocusLedger,
      resetAuthorPenalty,
      nudgeFocusStage,
      debugShift,
      reload,
    ],
  )

  return <BokehContext.Provider value={value}>{children}</BokehContext.Provider>
}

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
  clearAllDebugDeltas,
  clearDebugDelta,
  DEFAULT_BOKEH_CONFIG,
  expandPenaltyDeltas,
  getTargetPenaltyScore,
  patchDebugDelta,
  patchPenalties,
  patchSanctuaryAdd,
  patchSanctuaryRemove,
  PENALTY_WEIGHT,
  penaltyToStage,
  replacePenalties,
  replaceSanctuary,
  setPenaltyViewerDid,
  setPulseUris,
  STAGE_PENALTY_FLOOR,
  type BokehConfig,
  type BokehMotionParams,
  type BokehPresetId,
  type BokehStage,
  type BokehUiPrefs,
  type PositiveReason,
  type SignalTarget,
} from '@bokehsky/core'

import {emitBokehFeedback} from './feedbackEvents'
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

export type BokehFeedbackOptions = {
  /**
   * Pass-through under high |v|: skip legacy `edge` float/pulse and skip
   * haptics unless Feedback Style is `haptics` (throttled). `edgeTop` float
   * still shows so viewport-boundary feedback stays visible off-screen.
   */
  inertial?: boolean
  /** Badge stepper / pass-through sign. Flick attenuation uses -1. */
  sign?: 1 | -1
  placement?: 'edge' | 'edgeTop' | 'badge'
  /** Keep shield float vs stage +/- . Defaults to step. */
  kind?: 'step' | 'keep'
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
  resetConfig: () => Promise<boolean>
  resetPenalties: () => Promise<boolean>
  penaltyFor: (target: SignalTarget) => number
  applyNegative: (
    target: SignalTarget,
    reason: NegativeSignalReason,
    feedback?: BokehFeedbackOptions,
  ) => Promise<boolean>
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
  /** DID rows with score > 0 for the Focus Management ledger. */
  listFocusLedger: () => Promise<BokehFocusLedgerEntry[]>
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
  resetConfig: async () => false,
  resetPenalties: async () => false,
  penaltyFor: () => 0,
  applyNegative: async () => false,
  applyPositive: async () => {},
  applyMuteBlock: async () => {},
  resetFocus: async () => {},
  engageFocus: async () => false,
  keepInFocus: async () => false,
  removeKeepInFocus: async () => false,
  listFocusLedger: async () => [],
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
}: BokehProviderProps) {
  const [ready, setReady] = useState(false)
  const [config, setConfig] = useState<BokehConfig>(() => configApi.get())
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pulseUrisRef = useRef<Set<string>>(new Set())
  const lastInertialHapticAtRef = useRef(0)
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reloadWaitersRef = useRef<Array<{
    resolve: () => void
    reject: (error: unknown) => void
  }>>([])

  useEffect(() => {
    setPenaltyViewerDid(viewerDid)
  }, [viewerDid])

  const reloadNow = useCallback(async () => {
    const [nextPenalties, nextSanctuary] = await Promise.all([
      persistence.getAllEntityPenalties(),
      persistence.listSanctuaryDids(),
    ])
    replacePenalties(nextPenalties)
    replaceSanctuary(nextSanctuary)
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
      const style = configRef.current.feedbackStyle
      if (style === 'off') return

      const placement = options?.placement ?? 'edge'
      const sign = options?.sign ?? 1
      const kind = options?.kind ?? 'step'
      const inertial = Boolean(options?.inertial)
      /*
       * Legacy `edge` float/pulse stays suppressed under inertia. Viewport
       * `edgeTop` float always fires so pass-through remains perceptible.
       * Haptics-only mode still buzzes under inertia (throttled) so the
       * setting never feels dead during fast skim.
       */
      const skipFloat = inertial && placement === 'edge'
      const skipPulse = inertial && placement !== 'badge'
      let skipHaptic = false
      if (inertial) {
        if (style === 'haptics') {
          const now = Date.now()
          if (
            now - lastInertialHapticAtRef.current <
            INERTIAL_HAPTICS_THROTTLE_MS
          ) {
            skipHaptic = true
          }
        } else {
          skipHaptic = true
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
        emitBokehFeedback({sign, placement, kind})
      }

      if (
        !skipHaptic &&
        (style === 'float' || style === 'pulse' || style === 'haptics')
      ) {
        /*
         * Medium: Keep / stage / flick all need a clear tick. Host
         * `useBokehHaptics` honors this on Android; official Like stays Light.
         */
        if (inertial && style === 'haptics') {
          lastInertialHapticAtRef.current = Date.now()
        }
        playHaptic?.('Medium')
      }
    },
    [playHaptic],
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
      try {
        const [nextConfig] = await Promise.all([
          configApi.load(),
          persistence.initialize(),
        ])
        if (!cancelled) setConfig(nextConfig)
        if (!cancelled) {
          /*
           * Hydrate scores, then unblock the feed immediately. Decay / cleanup
           * run after interactions so cold start never waits on N×persist.
           */
          await reloadNow()
          setReady(true)
        }
        if (cancelled) return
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
  }, [configApi, logger, persistence, reloadNow])

  useEffect(() => {
    if (!ready) return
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
  }, [ready, reloadNow, persistence, logger])

  useEffect(() => {
    if (!ready || !viewerDid || !syncSanctuary) return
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
  }, [ready, viewerDid, syncSanctuary, reloadNow, logger])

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
      if (!target.authorDid || !target.postUri) return false
      if (
        target.isThreadReply &&
        target.threadRootAuthorDid &&
        target.authorDid === target.threadRootAuthorDid
      ) {
        return false
      }
      const penaltyTarget = {
        authorDid: target.authorDid,
        repostByDid: target.isThreadReply ? undefined : target.repostByDid,
        domain: target.isThreadReply ? undefined : target.domain,
        weight: PENALTY_WEIGHT[reason],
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
          sign: 1,
          ...feedback,
        })
        await reload()
      }
      return applied
    },
    [viewerDid, flashPenalty, reload, persistence],
  )

  const applyPositive = useCallback(
    async (did: string, reason: PositiveReason) => {
      await persistence.applyPositiveSignal(did, reason)
      await reload()
    },
    [reload, persistence],
  )

  const applyMuteBlock = useCallback(
    async (did: string, reason: HeavyPenaltyReason) => {
      await persistence.removeFromSanctuary(did)
      await persistence.addPenalty(
        {
          authorDid: did,
          weight: PENALTY_WEIGHT[reason],
        },
        {viewerDid},
      )
      await reload()
    },
    [viewerDid, reload, persistence],
  )

  const resetFocus = useCallback(
    async (target: SignalTarget) => {
      if (!target.authorDid) return
      await persistence.resetPenalty(target.authorDid)
      if (target.repostByDid) await persistence.resetPenalty(target.repostByDid)
      if (target.domain) await persistence.resetPenalty(target.domain)
      await reload()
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
      clearDebugDelta(did)
      await persistence.resetPenalty(did)
      await reload()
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
      flashPenalty(target.postUri, {
        placement: 'badge',
        sign: delta,
      })
      await reload()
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
      resetConfig,
      resetPenalties,
      penaltyFor,
      applyNegative,
      applyPositive,
      applyMuteBlock,
      resetFocus,
      engageFocus,
      keepInFocus,
      removeKeepInFocus,
      listFocusLedger,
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
      resetConfig,
      resetPenalties,
      penaltyFor,
      applyNegative,
      applyPositive,
      applyMuteBlock,
      resetFocus,
      engageFocus,
      keepInFocus,
      removeKeepInFocus,
      listFocusLedger,
      resetAuthorPenalty,
      nudgeFocusStage,
      debugShift,
      reload,
    ],
  )

  return <BokehContext.Provider value={value}>{children}</BokehContext.Provider>
}

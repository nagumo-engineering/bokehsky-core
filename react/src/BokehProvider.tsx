import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  clearAllDebugDeltas,
  clearDebugDelta,
  DEFAULT_BOKEH_CONFIG,
  getTargetPenaltyScore,
  patchDebugDelta,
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

import type {
  BokehConfigApi,
  BokehHapticStrength,
  BokehLogger,
  BokehPersistence,
  NegativeSignalReason,
} from './types'

const DECAY_INTERVAL_MS = 30 * 60 * 1000
const PULSE_MS = 700

type HeavyPenaltyReason = 'mute' | 'block'

const BOKEH_CONTEXT_UNSET = Symbol('bokeh.context.unset')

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
  ) => Promise<boolean>
  applyPositive: (did: string, reason: PositiveReason) => Promise<void>
  applyMuteBlock: (did: string, reason: HeavyPenaltyReason) => Promise<void>
  resetFocus: (target: SignalTarget) => Promise<void>
  engageFocus: (target: SignalTarget) => Promise<boolean>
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
}

export function BokehProvider({
  children,
  viewerDid,
  configApi,
  persistence,
  playHaptic,
  syncSanctuary,
  logger,
}: BokehProviderProps) {
  const [ready, setReady] = useState(false)
  const [config, setConfig] = useState<BokehConfig>(() => configApi.get())
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pulseUrisRef = useRef<Set<string>>(new Set())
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

  const flashPenalty = useCallback(
    (postUri: string) => {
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
      playHaptic?.('Light')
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
    async function boot() {
      try {
        const [nextConfig] = await Promise.all([
          configApi.load(),
          persistence.initialize(),
        ])
        if (!cancelled) setConfig(nextConfig)
        await persistence.decayPenalties()
        await persistence.cleanupOldEntities()
        if (!cancelled) {
          /*
           * Hydrate the in-memory penalty store before flipping `ready`.
           * Shells hide session content while `!ready` to avoid a clear → blur
           * flash on the first paint after cold start.
           */
          await reloadNow()
          setReady(true)
        }
      } catch (e) {
        logger?.warn('bokeh: failed to initialize', {message: String(e)})
        if (!cancelled) setReady(true)
      }
    }
    void boot()
    return () => {
      cancelled = true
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
    async (target: SignalTarget, reason: NegativeSignalReason) => {
      if (!target.authorDid || !target.postUri) return false
      if (
        target.isThreadReply &&
        target.threadRootAuthorDid &&
        target.authorDid === target.threadRootAuthorDid
      ) {
        return false
      }
      const applied = await persistence.addPenalty(
        {
          authorDid: target.authorDid,
          repostByDid: target.isThreadReply ? undefined : target.repostByDid,
          domain: target.isThreadReply ? undefined : target.domain,
          weight: PENALTY_WEIGHT[reason],
        },
        {
          viewerDid,
          authorOnly: Boolean(target.isThreadReply),
        },
      )
      if (applied) {
        flashPenalty(target.postUri)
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
      flashPenalty(target.postUri)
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
      nudgeFocusStage,
      debugShift,
      reload,
    ],
  )

  return <BokehContext.Provider value={value}>{children}</BokehContext.Provider>
}

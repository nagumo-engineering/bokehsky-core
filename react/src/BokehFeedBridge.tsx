import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
} from 'react'
import {useSharedValue} from 'react-native-reanimated'
import {scheduleOnRN} from 'react-native-worklets'
import {
  getPenaltyStoreState,
  getTargetPenaltyScore,
  isBokehRuntimeKilled,
  killBokehRuntime,
  penaltyToStage,
  resetMotionHud,
  setMotionHud,
  type SignalTarget,
} from '@bokehsky/core'

import {useBokeh} from './BokehProvider'
import {acknowledgeBokehInterest} from './interestEvents'
import {BokehMotionActionsProvider} from './motionActions'
import {
  useMotionSensor,
  type MotionSensorApi,
} from './useMotionSensor'

const MOTION_CONTEXT_UNSET = Symbol('bokeh.motion.unset')

type BokehMotionValue = {
  markDetailOpened: (target: SignalTarget) => void
  acknowledgeInterest: (target: SignalTarget) => void
  onItemVisibilityChange: (
    item: unknown,
    isVisible: boolean,
    index: number,
  ) => void
  [MOTION_CONTEXT_UNSET]?: true
}

const defaultMotionValue: BokehMotionValue = {
  markDetailOpened: target => {
    acknowledgeBokehInterest(target)
  },
  acknowledgeInterest: target => {
    acknowledgeBokehInterest(target)
  },
  onItemVisibilityChange: () => {},
  [MOTION_CONTEXT_UNSET]: true,
}

const BokehMotionContext = createContext<BokehMotionValue>(defaultMotionValue)
BokehMotionContext.displayName = 'BokehMotionContext'

let warnedMissingMotion = false

export function useBokehMotion(): BokehMotionValue {
  const value = useContext(BokehMotionContext)
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    value[MOTION_CONTEXT_UNSET] &&
    !warnedMissingMotion
  ) {
    warnedMissingMotion = true
    console.error(
      '[bokeh] useBokehMotion() outside BokehFeedBridge — motion APIs are no-ops.',
    )
  }
  return value
}

type ScrollOffsetEvent = {
  contentOffset: {y: number}
}

/**
 * Host scroll handlers may use Reanimated's full event type. We only require
 * `contentOffset.y` at call sites, so keep the host surface intentionally wide.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type HostScrollHandler = (e: any, ctx?: any) => void

export type BokehFeedBridgeScrollHandlers = {
  onBeginDrag?: HostScrollHandler
  onEndDrag?: HostScrollHandler
  onScroll?: HostScrollHandler
  onMomentumEnd?: HostScrollHandler
}

export type BokehFeedBridgeScrollProviderProps = {
  children: React.ReactNode
  onBeginDrag?: HostScrollHandler
  onEndDrag?: HostScrollHandler
  onScroll?: HostScrollHandler
  onMomentumEnd?: HostScrollHandler
}

export type BokehFeedBridgeErrorBoundaryProps = {
  children?: React.ReactNode
  renderError?: (error: unknown) => React.ReactNode
  getErrorMetadata?: (error: Error) => Record<string, unknown>
}

/** Host-injected scroll context + error boundary for the portable feed bridge. */
export type BokehFeedBridgeHost = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ScrollProvider: React.ComponentType<any>
  useScrollHandlers: () => BokehFeedBridgeScrollHandlers
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ErrorBoundary: React.ComponentType<any>
}

type VisibilityChangeHandler<T> = (
  item: T,
  isVisible: boolean,
  index: number,
) => void

type BridgeChildren<T> = (motion: {
  /**
   * Undefined when Bokeh is off / killed so host List can skip registering
   * a visibility viewability pair entirely.
   */
  onItemVisibilityChange?: VisibilityChangeHandler<T>
}) => React.ReactNode

/** Cap JS-bridge rate during fast flings (~30Hz). */
const SCROLL_BRIDGE_THROTTLE_MS = 32
/** Ignore sub-pixel jitter between throttled samples. */
const SCROLL_BRIDGE_MIN_DELTA_Y = 6

/**
 * Stable callback whose identity never changes; always invokes the latest `fn`.
 * Used so worklets can schedule into JS without capturing a stale closure.
 */
function useNonReactiveCallback<T extends (...args: never[]) => unknown>(
  fn: T,
): T {
  const ref = useRef(fn)
  useInsertionEffect(() => {
    ref.current = fn
  }, [fn])
  return useCallback((...args: never[]) => ref.current(...args), []) as T
}

function plainFeedChildren<T>(children: BridgeChildren<T>): React.ReactNode {
  return children({})
}

/**
 * Isolates Bokeh scroll/motion wiring from the host List. On any render error,
 * engages the kill switch and falls back to an unwrapped feed.
 *
 * Scroll context and ErrorBoundary are host-injected so the package stays free
 * of app-specific logger / ScrollContext modules.
 */
export function BokehFeedBridge<T>({
  getTarget,
  children,
  host,
}: {
  getTarget: (item: T) => SignalTarget | undefined
  children: BridgeChildren<T>
  host: BokehFeedBridgeHost
}) {
  const {ErrorBoundary} = host
  const {config} = useBokeh()

  /*
   * Master OFF or kill latch: do not intercept scroll / viewability.
   * Official List keeps its parent ScrollContext untouched.
   */
  if (isBokehRuntimeKilled() || !config.enabled) {
    return plainFeedChildren(children)
  }

  return (
    <ErrorBoundary
      getErrorMetadata={() => ({feature: 'bokeh-feed-bridge'})}
      renderError={() => (
        <BokehFeedBridgeFallback>
          {plainFeedChildren(children)}
        </BokehFeedBridgeFallback>
      )}>
      <BokehFeedBridgeInner getTarget={getTarget} host={host}>
        {children}
      </BokehFeedBridgeInner>
    </ErrorBoundary>
  )
}

function BokehFeedBridgeFallback({children}: {children: React.ReactNode}) {
  useEffect(() => {
    killBokehRuntime('feed-bridge-error')
  }, [])
  return children
}

function BokehFeedBridgeInner<T>({
  getTarget,
  children,
  host,
}: {
  getTarget: (item: T) => SignalTarget | undefined
  children: BridgeChildren<T>
  host: BokehFeedBridgeHost
}) {
  const {ScrollProvider, useScrollHandlers} = host
  const bokeh = useBokeh()
  const parent = useScrollHandlers()
  const parentRef = useRef(parent)
  parentRef.current = parent

  const motionEnabled =
    bokeh.ready && bokeh.config.enabled && !isBokehRuntimeKilled()

  const motion = useMotionSensor<T>({
    getTarget,
    enabled: motionEnabled,
    params: bokeh.config,
    penalizeFastScrolling: bokeh.config.penalizeFastScrolling,
    getStage: target => penaltyToStage(getTargetPenaltyScore(target)),
    /*
     * Leave: optimistic Edge HUD when ledger will commit. Haptics stay on
     * applyNegative after pendingFlickMs (cancelled pending = no buzz / 0pt).
     */
    onPassThroughFeedback: (target, meta) => {
      if (
        target.authorDid &&
        getPenaltyStoreState().sanctuary.has(target.authorDid)
      ) {
        return
      }
      const inertial = Boolean(meta?.inertial)
      const allowLedger =
        !inertial ||
        bokeh.config.passThroughDecay ||
        bokeh.config.penalizeFastScrolling
      if (!allowLedger) return
      bokeh.previewPassThroughFeedback({
        inertial,
        postUri: target.postUri,
        authorDid: target.authorDid,
      })
    },
    onNegativeSignal: (target, reason, meta) => {
      void bokeh.applyNegative(target, reason, {
        inertial: meta?.inertial,
        placement: 'edgeTop',
      })
    },
    onDeepRead: target => {
      if (penaltyToStage(getTargetPenaltyScore(target)) >= 2) return
      void bokeh.applyPositive(target.authorDid, 'deep_read')
    },
    onDoubleTake: target => {
      void bokeh.applyPositive(target.authorDid, 'double_take')
    },
    onHudChange: next => {
      setMotionHud(next)
    },
  })

  const motionRef = useRef<MotionSensorApi<T>>(motion)
  motionRef.current = motion

  const lastBridgeAtSV = useSharedValue(0)
  const lastBridgeYSV = useSharedValue(Number.NaN)

  const reportScrollY = useNonReactiveCallback((y: number) => {
    motionRef.current.reportScrollY(y)
  })

  const onScroll = useCallback(
    (e: ScrollOffsetEvent, ctx?: unknown) => {
      'worklet'
      parentRef.current.onScroll?.(e as never, ctx as never)

      const y = e.contentOffset.y
      const now = Date.now()
      const elapsed = now - lastBridgeAtSV.value
      if (elapsed < SCROLL_BRIDGE_THROTTLE_MS) {
        return
      }

      const lastY = lastBridgeYSV.value
      if (
        !Number.isNaN(lastY) &&
        Math.abs(y - lastY) < SCROLL_BRIDGE_MIN_DELTA_Y
      ) {
        return
      }

      lastBridgeAtSV.value = now
      lastBridgeYSV.value = y
      scheduleOnRN(reportScrollY, y)
    },
    [lastBridgeAtSV, lastBridgeYSV, reportScrollY],
  )

  const flushScrollY = useCallback(
    (
      e: ScrollOffsetEvent,
      kind: 'endDrag' | 'momentumEnd',
      ctx?: unknown,
    ) => {
      'worklet'
      if (kind === 'endDrag') {
        parentRef.current.onEndDrag?.(e as never, ctx as never)
      } else {
        parentRef.current.onMomentumEnd?.(e as never, ctx as never)
      }
      const y = e.contentOffset.y
      lastBridgeAtSV.value = Date.now()
      lastBridgeYSV.value = y
      scheduleOnRN(reportScrollY, y)
    },
    [lastBridgeAtSV, lastBridgeYSV, reportScrollY],
  )

  const onEndDrag = useCallback(
    (e: ScrollOffsetEvent, ctx?: unknown) => {
      'worklet'
      flushScrollY(e, 'endDrag', ctx)
    },
    [flushScrollY],
  )

  const onMomentumEnd = useCallback(
    (e: ScrollOffsetEvent, ctx?: unknown) => {
      'worklet'
      flushScrollY(e, 'momentumEnd', ctx)
    },
    [flushScrollY],
  )

  const onBeginDrag = useCallback(
    (e: ScrollOffsetEvent, ctx?: unknown) => {
      'worklet'
      parentRef.current.onBeginDrag?.(e as never, ctx as never)
    },
    [],
  )

  const value = useMemo<BokehMotionValue>(
    () => ({
      markDetailOpened: target => {
        motionRef.current.markDetailOpened(target)
      },
      acknowledgeInterest: target => {
        motionRef.current.acknowledgeInterest(target)
      },
      onItemVisibilityChange: (item, isVisible, index) => {
        motionRef.current.onItemVisibilityChange(item as T, isVisible, index)
      },
    }),
    [],
  )

  useEffect(() => {
    return () => {
      resetMotionHud()
    }
  }, [])

  const motionActions = useMemo(
    () => ({
      acknowledgeInterest: value.acknowledgeInterest,
    }),
    [value.acknowledgeInterest],
  )

  return (
    <BokehMotionContext.Provider value={value}>
      <BokehMotionActionsProvider value={motionActions}>
        <ScrollProvider
          onBeginDrag={onBeginDrag}
          onEndDrag={onEndDrag}
          onScroll={onScroll}
          onMomentumEnd={onMomentumEnd}>
          {children({
            onItemVisibilityChange: value.onItemVisibilityChange as (
              item: T,
              isVisible: boolean,
              index: number,
            ) => void,
          })}
        </ScrollProvider>
      </BokehMotionActionsProvider>
    </BokehMotionContext.Provider>
  )
}

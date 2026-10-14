import {useEffect, useRef} from 'react'
import {AppState, type AppStateStatus} from 'react-native'

import {
  DEFAULT_BOKEH_CONFIG,
  type BokehMotionParams,
  type BokehStage,
  type MotionHudState,
  type SignalTarget,
} from '@bokehsky/core'

import {registerBokehInterestHandler} from './interestEvents'

export type {BokehStage, MotionHudState}

export type NegativeSignalReason = 'flick' | 'quick_exit' | 'manual'
// Prefer `@bokehsky/react` for shared DI types; keep local alias for motion.ts.

export type MotionSensorApi<T> = {
  reportScrollY: (y: number) => void
  onItemVisibilityChange: (
    item: T,
    isVisible: boolean,
    index: number,
  ) => void
  markDetailOpened: (target: SignalTarget) => void
  acknowledgeInterest: (target: SignalTarget) => void
}

export type NegativeSignalMeta = {
  /** True when |scroll velocity| is in the inertia band at commit time. */
  inertial?: boolean
}

export type MotionSensorOptions<T> = {
  getTarget: (item: T) => SignalTarget | undefined
  onNegativeSignal: (
    target: SignalTarget,
    reason: NegativeSignalReason,
    meta?: NegativeSignalMeta,
  ) => void
  /**
   * Fires when a flick candidate is armed (cell left viewport).
   * Host UI must not treat this as a score commit — ledger writes and
   * user-visible feedback stay on `onNegativeSignal` after `pendingFlickMs`
   * (cancelled on re-entry / interest).
   */
  onPassThroughFeedback?: (
    target: SignalTarget,
    meta?: NegativeSignalMeta,
  ) => void
  onDeepRead?: (target: SignalTarget) => void
  onDoubleTake?: (target: SignalTarget) => void
  getStage?: (target: SignalTarget) => BokehStage
  onHudChange?: (hud: MotionHudState) => void
  enabled?: boolean
  /** Resolved motion params from BokehConfig. */
  params?: BokehMotionParams
  /**
   * UI pref: commit ledger on inertial leave. When false, inertial leave
   * still arms `onPassThroughFeedback` but skips `onNegativeSignal`
   * unless `params.passThroughDecay` is true (distill).
   */
  penalizeFastScrolling?: boolean
}

/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const DEEP_READ_MS = DEFAULT_BOKEH_CONFIG.deepReadMs
/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const PENDING_FLICK_MS = DEFAULT_BOKEH_CONFIG.pendingFlickMs
/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const DOUBLE_TAKE_MS = DEFAULT_BOKEH_CONFIG.doubleTakeMs
/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const INERTIA_VELOCITY_PX_MS = DEFAULT_BOKEH_CONFIG.inertiaVelocityPxMs
/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const BOUNCE_LOCK_Y = DEFAULT_BOKEH_CONFIG.bounceLockY
/** @deprecated Prefer reading from BokehConfig / useBokeh().config */
export const STILL_VELOCITY_PX_MS = DEFAULT_BOKEH_CONFIG.stillVelocityPxMs

type DwellEntry = {
  enteredAt: number
  target: SignalTarget
  index: number
}

type PendingFlick = {
  target: SignalTarget
  timer: ReturnType<typeof setTimeout>
  /** |v| at leave time — used so commit still knows if leave was inertial. */
  inertial: boolean
}

export function useMotionSensor<T>({
  getTarget,
  onNegativeSignal,
  onPassThroughFeedback,
  onDeepRead,
  onDoubleTake,
  getStage,
  onHudChange,
  enabled = true,
  params = DEFAULT_BOKEH_CONFIG,
  penalizeFastScrolling = DEFAULT_BOKEH_CONFIG.penalizeFastScrolling,
}: MotionSensorOptions<T>): MotionSensorApi<T> {
  const getTargetRef = useRef(getTarget)
  getTargetRef.current = getTarget
  const onNegativeSignalRef = useRef(onNegativeSignal)
  onNegativeSignalRef.current = onNegativeSignal
  const onPassThroughFeedbackRef = useRef(onPassThroughFeedback)
  onPassThroughFeedbackRef.current = onPassThroughFeedback
  const onDeepReadRef = useRef(onDeepRead)
  onDeepReadRef.current = onDeepRead
  const onDoubleTakeRef = useRef(onDoubleTake)
  onDoubleTakeRef.current = onDoubleTake
  const getStageRef = useRef(getStage)
  getStageRef.current = getStage
  const onHudChangeRef = useRef(onHudChange)
  onHudChangeRef.current = onHudChange
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const pausedRef = useRef(false)
  const paramsRef = useRef(params)
  paramsRef.current = params
  const penalizeFastScrollingRef = useRef(penalizeFastScrolling)
  penalizeFastScrollingRef.current = penalizeFastScrolling

  const isLive = () => enabledRef.current && !pausedRef.current

  const signedVelocityRef = useRef(0)
  const lastScrollRef = useRef({y: 0, t: Date.now()})
  const dwellRef = useRef(new Map<string, DwellEntry>())
  const pendingFlickRef = useRef(new Map<string, PendingFlick>())
  const doubleTakeTimerRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  )
  const doubleTakeCandidateRef = useRef(new Map<string, SignalTarget>())
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const deepReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const centeredUriRef = useRef<string | null>(null)
  const deepReadFiredRef = useRef(new Set<string>())

  const absVelocity = () => {
    const dt = Date.now() - lastScrollRef.current.t
    if (dt > 100) return 0
    return Math.abs(signedVelocityRef.current)
  }

  const signedVelocity = () => {
    const dt = Date.now() - lastScrollRef.current.t
    if (dt > 100) return 0
    return signedVelocityRef.current
  }

  const clearDeepReadTimer = () => {
    if (deepReadTimerRef.current) {
      clearTimeout(deepReadTimerRef.current)
      deepReadTimerRef.current = null
    }
  }

  const clearDoubleTake = (uri: string) => {
    const timer = doubleTakeTimerRef.current.get(uri)
    if (!timer) return
    clearTimeout(timer)
    doubleTakeTimerRef.current.delete(uri)
  }

  const cancelPendingFlick = (uri: string) => {
    const pending = pendingFlickRef.current.get(uri)
    if (!pending) return false
    clearTimeout(pending.timer)
    pendingFlickRef.current.delete(uri)
    return true
  }

  const clearAllPendingFlicks = () => {
    for (const uri of [...pendingFlickRef.current.keys()]) {
      cancelPendingFlick(uri)
    }
  }

  const commitPendingFlick = (target: SignalTarget, inertial: boolean) => {
    pendingFlickRef.current.delete(target.postUri)
    if (!isLive()) return
    /*
     * Score feedback is owned by the host on `onNegativeSignal` (ledger
     * commit). Inertial leave skips the ledger unless the preset forces
     * decay or the user toggled penalize-fast — no commit ⇒ no feedback.
     */
    const allowLedger =
      !inertial ||
      paramsRef.current.passThroughDecay ||
      penalizeFastScrollingRef.current
    if (!allowLedger) return
    onNegativeSignalRef.current(target, 'flick', {inertial})
  }

  const enqueuePendingFlick = (target: SignalTarget) => {
    cancelPendingFlick(target.postUri)
    const inertial =
      absVelocity() >= paramsRef.current.inertiaVelocityPxMs
    onPassThroughFeedbackRef.current?.(target, {inertial})
    const timer = setTimeout(() => {
      commitPendingFlick(target, inertial)
    }, paramsRef.current.pendingFlickMs)
    pendingFlickRef.current.set(target.postUri, {target, timer, inertial})
  }

  const armDoubleTake = (target: SignalTarget) => {
    if (doubleTakeTimerRef.current.has(target.postUri)) return
    const timer = setTimeout(() => {
      doubleTakeTimerRef.current.delete(target.postUri)
      doubleTakeCandidateRef.current.delete(target.postUri)
      if (!isLive()) return
      if (!dwellRef.current.has(target.postUri)) return
      if (absVelocity() > paramsRef.current.stillVelocityPxMs) return
      onDoubleTakeRef.current?.(target)
    }, paramsRef.current.doubleTakeMs)
    doubleTakeTimerRef.current.set(target.postUri, timer)
  }

  const scheduleDoubleTakes = () => {
    const moving = absVelocity() > paramsRef.current.stillVelocityPxMs
    for (const [uri, target] of doubleTakeCandidateRef.current) {
      if (!dwellRef.current.has(uri)) {
        clearDoubleTake(uri)
        doubleTakeCandidateRef.current.delete(uri)
        continue
      }
      if (moving) {
        clearDoubleTake(uri)
        continue
      }
      armDoubleTake(target)
    }
  }

  const updateCentered = () => {
    const visible = [...dwellRef.current.values()].sort(
      (a, b) => a.index - b.index,
    )
    const centered = visible.length
      ? visible[Math.floor((visible.length - 1) / 2)]
      : undefined
    const nextUri = centered?.target.postUri ?? null
    if (nextUri === centeredUriRef.current) return

    centeredUriRef.current = nextUri
    clearDeepReadTimer()
    const stage = centered ? (getStageRef.current?.(centered.target) ?? 0) : 0
    const canArm =
      Boolean(nextUri && centered && isLive() && onDeepReadRef.current) &&
      !deepReadFiredRef.current.has(nextUri ?? '') &&
      stage < 2
    onHudChangeRef.current?.({
      centeredUri: nextUri,
      deepReadPending: canArm,
    })
    if (!canArm || !centered || !nextUri) {
      return
    }
    const target = centered.target
    deepReadTimerRef.current = setTimeout(() => {
      deepReadTimerRef.current = null
      if (!isLive()) return
      if (centeredUriRef.current !== nextUri) return
      const liveStage = getStageRef.current?.(target) ?? 0
      if (liveStage >= 2) {
        onHudChangeRef.current?.({
          centeredUri: nextUri,
          deepReadPending: false,
        })
        return
      }
      deepReadFiredRef.current.add(nextUri)
      onHudChangeRef.current?.({
        centeredUri: nextUri,
        deepReadPending: false,
      })
      onDeepReadRef.current?.(target)
    }, paramsRef.current.deepReadMs)
  }

  const reportScrollY = (y: number) => {
    if (!isLive()) return
    const t = Date.now()
    const dt = t - lastScrollRef.current.t
    if (dt > 0) {
      signedVelocityRef.current = (y - lastScrollRef.current.y) / dt
    }
    lastScrollRef.current = {y, t}
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    scheduleDoubleTakes()
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null
      if (!isLive()) return
      scheduleDoubleTakes()
    }, 120)
  }

  const onItemVisibilityChange = (
    item: T,
    isVisible: boolean,
    index: number,
  ) => {
    if (!isLive()) return
    const target = getTargetRef.current(item)
    if (!target) return
    const uri = target.postUri
    const now = Date.now()
    const stage = getStageRef.current?.(target) ?? 0
    const cfg = paramsRef.current

    if (isVisible) {
      if (!dwellRef.current.has(uri)) {
        dwellRef.current.set(uri, {
          enteredAt: now,
          target,
          index,
        })
      } else {
        const existing = dwellRef.current.get(uri)
        if (existing) existing.index = index
      }
      if (pendingFlickRef.current.has(uri) && signedVelocity() <= 0) {
        cancelPendingFlick(uri)
        doubleTakeCandidateRef.current.set(uri, target)
        scheduleDoubleTakes()
      }
      updateCentered()
      return
    }

    deepReadFiredRef.current.delete(uri)
    clearDoubleTake(uri)
    doubleTakeCandidateRef.current.delete(uri)
    const entered = dwellRef.current.get(uri)
    dwellRef.current.delete(uri)
    updateCentered()
    if (!entered) return
    if (!isLive()) return
    if (stage >= 3) return
    const scrollY = lastScrollRef.current.y
    if (scrollY < cfg.bounceLockY) return
    /*
     * Direction-agnostic: |v| only. Inertial leave still arms feedback;
     * ledger commit is gated in `commitPendingFlick`.
     */
    const speed = absVelocity()
    const dwellMs = now - entered.enteredAt
    if (dwellMs < cfg.maxDwellMs && speed > cfg.minVelocityPxMs) {
      enqueuePendingFlick(entered.target)
    }
  }

  const acknowledgeInterest = (target: SignalTarget) => {
    cancelPendingFlick(target.postUri)
    clearDoubleTake(target.postUri)
    doubleTakeCandidateRef.current.delete(target.postUri)
  }

  const markDetailOpened = (target: SignalTarget) => {
    acknowledgeInterest(target)
  }

  const acknowledgeInterestRef = useRef(acknowledgeInterest)
  acknowledgeInterestRef.current = acknowledgeInterest

  useEffect(() => {
    return registerBokehInterestHandler(target => {
      acknowledgeInterestRef.current(target)
    })
  }, [])

  const pauseAll = () => {
    pausedRef.current = true
    clearDeepReadTimer()
    clearAllPendingFlicks()
    for (const uri of [...doubleTakeTimerRef.current.keys()]) {
      clearDoubleTake(uri)
    }
    doubleTakeCandidateRef.current.clear()
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
    onHudChangeRef.current?.({
      centeredUri: null,
      deepReadPending: false,
    })
  }

  useEffect(() => {
    const onAppState = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        pauseAll()
      } else if (next === 'active') {
        pausedRef.current = false
      }
    }
    const sub = AppState.addEventListener('change', onAppState)
    return () => {
      sub.remove()
    }
  }, [])

  useEffect(() => {
    return () => {
      pauseAll()
    }
  }, [])

  return {
    reportScrollY,
    onItemVisibilityChange,
    markDetailOpened,
    acknowledgeInterest,
  }
}
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals'
import {act, renderHook} from '@testing-library/react-native'

import {DEFAULT_BOKEH_CONFIG, type SignalTarget} from '@bokehsky/core'

import {acknowledgeBokehInterest} from '@bokehsky/react/interestEvents'
import {
  useMotionSensor,
  type MotionSensorApi,
} from '@bokehsky/react/useMotionSensor'

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}))

type FeedItem = {uri: string}

const TARGET: SignalTarget = {
  postUri: 'at://did:plc:author/app.bsky.feed.post/abc',
  authorDid: 'did:plc:author',
}

const ITEM: FeedItem = {uri: TARGET.postUri}

function makeSensor(options?: {
  getStage?: (target: SignalTarget) => 0 | 1 | 2 | 3
  params?: typeof DEFAULT_BOKEH_CONFIG
  penalizeFastScrolling?: boolean
}) {
  const onNegativeSignal = jest.fn()
  const onPassThroughFeedback = jest.fn()
  const onDeepRead = jest.fn()
  const onDoubleTake = jest.fn()
  const {result} = renderHook(() =>
    useMotionSensor<FeedItem>({
      getTarget: item => (item.uri === TARGET.postUri ? TARGET : undefined),
      onNegativeSignal,
      onPassThroughFeedback,
      onDeepRead,
      onDoubleTake,
      getStage: options?.getStage ?? (() => 0),
      params: options?.params ?? DEFAULT_BOKEH_CONFIG,
      penalizeFastScrolling:
        options?.penalizeFastScrolling ??
        DEFAULT_BOKEH_CONFIG.penalizeFastScrolling,
      enabled: true,
    }),
  )
  return {
    api: result.current,
    onNegativeSignal,
    onPassThroughFeedback,
    onDeepRead,
    onDoubleTake,
  }
}

/** Establish a known velocity within the last 100ms window. */
function applyVelocity(
  api: MotionSensorApi<FeedItem>,
  y: number,
  velocityPxMs: number,
  dtMs = 40,
) {
  act(() => {
    api.reportScrollY(y)
  })
  act(() => {
    jest.advanceTimersByTime(dtMs)
  })
  act(() => {
    api.reportScrollY(y + velocityPxMs * dtMs)
  })
}

describe('useMotionSensor physical judgment', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  it('double-take: pending flick is cancelled and double_take fires after upward re-entry + still', () => {
    const {api, onNegativeSignal, onPassThroughFeedback, onDoubleTake} =
      makeSensor()

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })

    // Short dwell then leave downward fast enough for flick pending.
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 2.0)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    // Armed on leave; host must wait for ledger commit before score UI.
    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)
    expect(onPassThroughFeedback).toHaveBeenCalledWith(TARGET, {
      inertial: false,
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()

    // Before pending commits, scroll back up and re-enter.
    // Leave headroom for applyVelocity's internal dt (40ms) so the flick
    // timer does not fire mid-gesture under short pendingFlickMs.
    const pendingMs = DEFAULT_BOKEH_CONFIG.pendingFlickMs
    act(() => {
      jest.advanceTimersByTime(Math.max(0, pendingMs - 50))
    })
    applyVelocity(api, 280, -1.0)
    act(() => {
      api.onItemVisibilityChange(ITEM, true, 0)
    })

    // Settle velocity window + double_take still window.
    act(() => {
      jest.advanceTimersByTime(120 + 1500)
    })

    expect(onDoubleTake).toHaveBeenCalledTimes(1)
    expect(onDoubleTake).toHaveBeenCalledWith(TARGET)
    expect(onNegativeSignal).not.toHaveBeenCalled()

    // Pending flick timer would have fired by now if not cancelled.
    act(() => {
      jest.advanceTimersByTime(DEFAULT_BOKEH_CONFIG.pendingFlickMs + 200)
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()
  })

  it('flick: arms on leave, ledger commit after pendingFlickMs', () => {
    const {api, onNegativeSignal, onPassThroughFeedback, onDoubleTake} =
      makeSensor()
    const pendingMs = DEFAULT_BOKEH_CONFIG.pendingFlickMs

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 2.0)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)
    expect(onPassThroughFeedback).toHaveBeenCalledWith(TARGET, {
      inertial: false,
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()

    act(() => {
      jest.advanceTimersByTime(pendingMs - 1)
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()

    act(() => {
      jest.advanceTimersByTime(1)
    })
    expect(onNegativeSignal).toHaveBeenCalledTimes(1)
    expect(onNegativeSignal).toHaveBeenCalledWith(TARGET, 'flick', {
      inertial: false,
    })
    expect(onDoubleTake).not.toHaveBeenCalled()
  })

  it('flick: acknowledgeBokehInterest cancels pending before commit', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor()
    const pendingMs = DEFAULT_BOKEH_CONFIG.pendingFlickMs

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 2.0)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)

    act(() => {
      acknowledgeBokehInterest(TARGET)
    })
    act(() => {
      jest.advanceTimersByTime(pendingMs + 200)
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()
  })

  it('deep_read: fires after 3s centered dwell on Stage 0/1 only', () => {
    const stage0 = makeSensor({getStage: () => 0})
    act(() => {
      stage0.api.reportScrollY(200)
      stage0.api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(2999)
    })
    expect(stage0.onDeepRead).not.toHaveBeenCalled()
    act(() => {
      jest.advanceTimersByTime(1)
    })
    expect(stage0.onDeepRead).toHaveBeenCalledTimes(1)

    const stage1 = makeSensor({getStage: () => 1})
    act(() => {
      stage1.api.reportScrollY(200)
      stage1.api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(3000)
    })
    expect(stage1.onDeepRead).toHaveBeenCalledTimes(1)

    const stage2 = makeSensor({getStage: () => 2})
    act(() => {
      stage2.api.reportScrollY(200)
      stage2.api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(3500)
    })
    expect(stage2.onDeepRead).not.toHaveBeenCalled()

    const stage3 = makeSensor({getStage: () => 3})
    act(() => {
      stage3.api.reportScrollY(200)
      stage3.api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(3500)
    })
    expect(stage3.onDeepRead).not.toHaveBeenCalled()
  })

  it('inertia band: arms on leave, ledger skipped when penalizeFastScrolling is off', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor({
      params: {...DEFAULT_BOKEH_CONFIG, passThroughDecay: false},
      penalizeFastScrolling: false,
    })

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 4.5)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)
    expect(onPassThroughFeedback).toHaveBeenCalledWith(TARGET, {
      inertial: true,
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()

    act(() => {
      jest.advanceTimersByTime(3000)
    })
    expect(onNegativeSignal).not.toHaveBeenCalled()
  })

  it('inertia band: ledger commits when penalizeFastScrolling is on', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor({
      params: {...DEFAULT_BOKEH_CONFIG, passThroughDecay: false},
      penalizeFastScrolling: true,
    })

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 4.5)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledWith(TARGET, {
      inertial: true,
    })

    act(() => {
      jest.advanceTimersByTime(DEFAULT_BOKEH_CONFIG.pendingFlickMs)
    })
    expect(onNegativeSignal).toHaveBeenCalledTimes(1)
    expect(onNegativeSignal).toHaveBeenCalledWith(TARGET, 'flick', {
      inertial: true,
    })
  })

  it('inertia band: passThroughDecay still commits ledger without toggle', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor({
      params: {...DEFAULT_BOKEH_CONFIG, passThroughDecay: true},
      penalizeFastScrolling: false,
    })

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, 4.5)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)

    act(() => {
      jest.advanceTimersByTime(DEFAULT_BOKEH_CONFIG.pendingFlickMs)
    })
    expect(onNegativeSignal).toHaveBeenCalledWith(TARGET, 'flick', {
      inertial: true,
    })
  })

  it('flick: upward leave (|v|) also arms pass-through', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor()

    act(() => {
      api.reportScrollY(200)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    applyVelocity(api, 200, -2.0)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    expect(onPassThroughFeedback).toHaveBeenCalledTimes(1)
    expect(onPassThroughFeedback).toHaveBeenCalledWith(TARGET, {
      inertial: false,
    })

    act(() => {
      jest.advanceTimersByTime(DEFAULT_BOKEH_CONFIG.pendingFlickMs)
    })
    expect(onNegativeSignal).toHaveBeenCalledWith(TARGET, 'flick', {
      inertial: false,
    })
  })

  it('bounce lock: scrollY=30 blocks flick judgment', () => {
    const {api, onNegativeSignal, onPassThroughFeedback} = makeSensor()

    act(() => {
      api.reportScrollY(30)
      api.onItemVisibilityChange(ITEM, true, 0)
    })
    act(() => {
      jest.advanceTimersByTime(50)
    })
    // Keep y under bounce lock while establishing flick-speed velocity.
    applyVelocity(api, 20, 2.0, 10)
    act(() => {
      api.onItemVisibilityChange(ITEM, false, 0)
    })

    act(() => {
      jest.advanceTimersByTime(3000)
    })
    expect(onPassThroughFeedback).not.toHaveBeenCalled()
    expect(onNegativeSignal).not.toHaveBeenCalled()
  })
})

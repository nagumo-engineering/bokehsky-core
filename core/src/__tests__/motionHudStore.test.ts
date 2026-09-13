import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals'
import {act, renderHook} from '@testing-library/react-native'

import {
  __resetMotionHudForTests,
  resetMotionHud,
  setMotionHud,
  subscribeMotionHud,
} from '@bokehsky/core'
import {useIsDeepReadPending} from '#/lib/bokeh/motionHudStore'

describe('motionHudStore', () => {
  beforeEach(() => {
    __resetMotionHudForTests()
  })

  afterEach(() => {
    __resetMotionHudForTests()
  })

  it('only the centered URI reports deep-read pending', () => {
    const uriA = 'at://did:plc:a/app.bsky.feed.post/1'
    const uriB = 'at://did:plc:b/app.bsky.feed.post/2'
    const hookA = renderHook(() => useIsDeepReadPending(uriA))
    const hookB = renderHook(() => useIsDeepReadPending(uriB))

    act(() => {
      setMotionHud({centeredUri: uriA, deepReadPending: true})
    })

    expect(hookA.result.current).toBe(true)
    expect(hookB.result.current).toBe(false)
  })

  it('empty / missing postUri never reports pending', () => {
    const hook = renderHook(() => useIsDeepReadPending(''))
    act(() => {
      setMotionHud({centeredUri: '', deepReadPending: true})
    })
    expect(hook.result.current).toBe(false)
  })

  it('unrelated HUD updates do not re-render non-centered cells', () => {
    const uriA = 'at://a/1'
    const uriB = 'at://b/1'
    let rendersB = 0
    renderHook(() => useIsDeepReadPending(uriA))
    renderHook(() => {
      rendersB += 1
      return useIsDeepReadPending(uriB)
    })
    const baseline = rendersB

    act(() => {
      setMotionHud({centeredUri: uriA, deepReadPending: true})
    })
    expect(rendersB).toBe(baseline)

    act(() => {
      setMotionHud({centeredUri: uriA, deepReadPending: false})
    })
    expect(rendersB).toBe(baseline)
  })

  it('subscribeMotionHud cleans up listeners', () => {
    let ticks = 0
    const unsub = subscribeMotionHud(() => {
      ticks += 1
    })
    setMotionHud({centeredUri: 'at://x', deepReadPending: true})
    expect(ticks).toBe(1)
    unsub()
    resetMotionHud()
    expect(ticks).toBe(1)
  })
})

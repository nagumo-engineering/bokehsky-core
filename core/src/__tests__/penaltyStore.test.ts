import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals'
import {act, renderHook} from '@testing-library/react-native'

import {
  __resetPenaltyStoreForTests,
  getTargetPenaltyScore,
  patchDebugDelta,
  patchPinnedAdd,
  patchPinnedRemove,
  replacePenalties,
  replacePinnedPosts,
  setPulseUris,
  subscribePenaltyStore,
  type SignalTarget,
} from '@bokehsky/core'
import {
  useIsPinnedUri,
  useIsPulsing,
  useTargetPenaltyScore,
} from '#/lib/bokeh/penaltyStore'

const AUTHOR_A = 'did:plc:author-a'
const AUTHOR_B = 'did:plc:author-b'

function target(
  authorDid: string,
  postUri: string,
  extras?: Partial<SignalTarget>,
): SignalTarget {
  return {postUri, authorDid, ...extras}
}

describe('penaltyStore selective subscription', () => {
  beforeEach(() => {
    __resetPenaltyStoreForTests()
  })

  afterEach(() => {
    __resetPenaltyStoreForTests()
  })

  it('getTargetPenaltyScore treats missing / empty authorDid as 0', () => {
    replacePenalties(new Map([[AUTHOR_A, 40]]))
    expect(getTargetPenaltyScore(target('', 'at://x'))).toBe(0)
    expect(
      getTargetPenaltyScore({
        postUri: 'at://x',
        authorDid: undefined as unknown as string,
      }),
    ).toBe(0)
  })

  it('deleted map keys resolve to 0 without throwing', () => {
    replacePenalties(new Map([[AUTHOR_A, 15]]))
    expect(getTargetPenaltyScore(target(AUTHOR_A, 'at://a/1'))).toBe(15)
    replacePenalties(new Map())
    expect(getTargetPenaltyScore(target(AUTHOR_A, 'at://a/1'))).toBe(0)
  })

  it('same-author posts share score; other authors stay unchanged', () => {
    const postA1 = target(AUTHOR_A, 'at://a/1')
    const postA2 = target(AUTHOR_A, 'at://a/2')
    const postB = target(AUTHOR_B, 'at://b/1')

    const hookA1 = renderHook(() => useTargetPenaltyScore(postA1))
    const hookA2 = renderHook(() => useTargetPenaltyScore(postA2))
    const hookB = renderHook(() => useTargetPenaltyScore(postB))

    expect(hookA1.result.current).toBe(0)
    expect(hookA2.result.current).toBe(0)
    expect(hookB.result.current).toBe(0)

    act(() => {
      replacePenalties(new Map([[AUTHOR_A, 15]]))
    })

    expect(hookA1.result.current).toBe(15)
    expect(hookA2.result.current).toBe(15)
    expect(hookB.result.current).toBe(0)
  })

  it('unrelated penalty updates do not re-render other-author subscribers', () => {
    const postA = target(AUTHOR_A, 'at://a/1')
    const postB = target(AUTHOR_B, 'at://b/1')
    let rendersB = 0

    renderHook(() => useTargetPenaltyScore(postA))
    renderHook(() => {
      rendersB += 1
      return useTargetPenaltyScore(postB)
    })

    const baseline = rendersB
    act(() => {
      replacePenalties(new Map([[AUTHOR_A, 30]]))
    })
    expect(rendersB).toBe(baseline)

    act(() => {
      replacePenalties(new Map([[AUTHOR_A, 30], [AUTHOR_B, 10]]))
    })
    expect(rendersB).toBeGreaterThan(baseline)
  })

  it('pulse subscription is scoped to postUri', () => {
    const uriA = 'at://a/1'
    const uriB = 'at://b/1'
    const hookA = renderHook(() => useIsPulsing(uriA))
    const hookB = renderHook(() => useIsPulsing(uriB))

    act(() => {
      setPulseUris(new Set([uriA]))
    })

    expect(hookA.result.current).toBe(true)
    expect(hookB.result.current).toBe(false)
  })

  it('subscribePenaltyStore unsubscribes on cleanup (no listener leak)', () => {
    const seen: number[] = []
    const unsub = subscribePenaltyStore(() => {
      seen.push(1)
    })
    replacePenalties(new Map([[AUTHOR_A, 1]]))
    expect(seen).toHaveLength(1)
    unsub()
    replacePenalties(new Map([[AUTHOR_A, 2]]))
    expect(seen).toHaveLength(1)
  })

  it('debug delta floor deletes zero entries', () => {
    patchDebugDelta(AUTHOR_A, 30)
    expect(getTargetPenaltyScore(target(AUTHOR_A, 'at://a/1'))).toBe(30)
    patchDebugDelta(AUTHOR_A, -30)
    expect(getTargetPenaltyScore(target(AUTHOR_A, 'at://a/1'))).toBe(0)
  })

  it('pinned postUri zeros score for that post only', () => {
    replacePenalties(new Map([[AUTHOR_A, 40]]))
    const pinnedUri = 'at://a/pinned'
    const otherUri = 'at://a/other'
    expect(getTargetPenaltyScore(target(AUTHOR_A, pinnedUri))).toBe(40)

    act(() => {
      patchPinnedAdd(pinnedUri)
    })
    expect(getTargetPenaltyScore(target(AUTHOR_A, pinnedUri))).toBe(0)
    expect(getTargetPenaltyScore(target(AUTHOR_A, otherUri))).toBe(40)

    const hook = renderHook(() => useIsPinnedUri(pinnedUri))
    expect(hook.result.current).toBe(true)

    act(() => {
      patchPinnedRemove(pinnedUri)
    })
    expect(getTargetPenaltyScore(target(AUTHOR_A, pinnedUri))).toBe(40)
    expect(hook.result.current).toBe(false)

    act(() => {
      replacePinnedPosts(new Set([otherUri]))
    })
    expect(getTargetPenaltyScore(target(AUTHOR_A, otherUri))).toBe(0)
    expect(getTargetPenaltyScore(target(AUTHOR_A, pinnedUri))).toBe(40)
  })
})

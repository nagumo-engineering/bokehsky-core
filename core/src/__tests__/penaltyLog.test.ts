import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals'

import {
  __resetPenaltyLogForTests,
  appendPenaltyEvent,
  configureBokehKvStore,
  flushPendingPersists,
  listPenaltyEvents,
  type BokehKvStore,
} from '@bokehsky/core'

function createMemoryKvStore(): BokehKvStore {
  const map = new Map<string, string>()
  return {
    async getItem(key) {
      return map.has(key) ? map.get(key)! : null
    },
    async setItem(key, value) {
      map.set(key, value)
    },
    async removeItem(key) {
      map.delete(key)
    },
  }
}

describe('penalty activity log', () => {
  beforeEach(async () => {
    configureBokehKvStore(createMemoryKvStore())
    await __resetPenaltyLogForTests()
  })

  afterEach(async () => {
    await __resetPenaltyLogForTests()
  })

  it('appends newest-first and persists through flush', async () => {
    await appendPenaltyEvent({
      did: 'did:plc:a',
      action: 'like',
      delta: -10,
      newScore: 5,
    })
    await appendPenaltyEvent({
      did: 'did:plc:b',
      action: 'manual',
      delta: 15,
      newScore: 15,
    })
    await flushPendingPersists()

    const events = await listPenaltyEvents()
    expect(events).toHaveLength(2)
    expect(events[0].action).toBe('manual')
    expect(events[1].action).toBe('like')
  })

  it('coalesces rapid flicks for the same DID', async () => {
    jest.useFakeTimers()
    const t0 = Date.now()
    await appendPenaltyEvent({
      did: 'did:plc:a',
      action: 'flick',
      delta: 5,
      newScore: 5,
      timestamp: t0,
      postUri: 'at://a/1',
    })
    await appendPenaltyEvent({
      did: 'did:plc:a',
      action: 'flick',
      delta: 5,
      newScore: 10,
      timestamp: t0 + 500,
      postUri: 'at://a/2',
    })
    const events = await listPenaltyEvents()
    expect(events).toHaveLength(1)
    expect(events[0].delta).toBe(10)
    expect(events[0].newScore).toBe(10)
    jest.useRealTimers()
  })
})

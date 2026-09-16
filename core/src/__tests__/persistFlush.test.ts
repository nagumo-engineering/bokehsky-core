import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals'

import {
  __resetBokehKillSwitchForTests,
  __resetBokehStoreForTests,
  addPenalty,
  canPruneSanctuary,
  configureBokehKvStore,
  flushPendingPersists,
  getDatabase,
  isBokehRuntimeKilled,
  killBokehRuntime,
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

beforeEach(() => {
  configureBokehKvStore(createMemoryKvStore())
})

describe('flushPendingPersists', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    jest.useRealTimers()
    await __resetBokehStoreForTests()
  })

  it('is safe to call when nothing is pending', async () => {
    await expect(flushPendingPersists()).resolves.toBeUndefined()
    await expect(flushPendingPersists()).resolves.toBeUndefined()
  })

  it('completes a debounced write without waiting for the debounce timer', async () => {
    jest.useFakeTimers({legacyFakeTimers: false})
    const db = await getDatabase()

    const pending = addPenalty(db, {
      authorDid: 'did:plc:flush-test',
      postUri: 'at://did:plc:flush-test/app.bsky.feed.post/1',
    })

    // Flush microtasks so the debounce timer is scheduled, but do not advance 300ms.
    await Promise.resolve()
    await flushPendingPersists()

    // If flush worked, the addPenalty awaiter resolves without timer advance.
    await expect(pending).resolves.toEqual(expect.any(Boolean))
  })
})

describe('kill switch', () => {
  afterEach(() => {
    __resetBokehKillSwitchForTests()
  })

  it('latches once engaged', () => {
    expect(isBokehRuntimeKilled()).toBe(false)
    killBokehRuntime('test')
    expect(isBokehRuntimeKilled()).toBe(true)
    killBokehRuntime('again')
    expect(isBokehRuntimeKilled()).toBe(true)
  })
})

describe('canPruneSanctuary (re-export sanity)', () => {
  it('matches package helper', () => {
    expect(canPruneSanctuary(true, true)).toBe(true)
    expect(canPruneSanctuary(false, true)).toBe(false)
  })
})

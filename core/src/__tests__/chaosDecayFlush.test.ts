import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals'

import {
  DECAY_FLOOR,
  DECAY_HALF_LIFE_MS,
  PENALTY_WEIGHT,
  __resetBokehStoreForTests,
  addPenalty,
  configureBokehKvStore,
  decayPenalties,
  decayPenaltyScore,
  flushPendingPersists,
  getDatabase,
  getEntityPenalties,
  type BokehKvStore,
} from '@bokehsky/core'

function createInstrumentedKvStore(): BokehKvStore & {
  setItemCalls: number
  map: Map<string, string>
} {
  const map = new Map<string, string>()
  const store = {
    map,
    setItemCalls: 0,
    async getItem(key: string) {
      return map.has(key) ? map.get(key)! : null
    },
    async setItem(key: string, value: string) {
      store.setItemCalls += 1
      map.set(key, value)
    },
    async removeItem(key: string) {
      map.delete(key)
    },
  }
  return store
}

beforeEach(() => {
  configureBokehKvStore(createInstrumentedKvStore())
})

describe('decayPenaltyScore clock / non-finite resilience', () => {
  it('treats clock rewind as zero elapsed (no negative score)', () => {
    const score = 48
    const lastSignalAt = 2_000_000
    const now = 1_000_000
    const next = decayPenaltyScore(score, lastSignalAt, now)
    expect(next).toBe(score)
    expect(next).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(next)).toBe(true)
  })

  it('decays toward zero on extreme future jump without NaN / Infinity', () => {
    const next = decayPenaltyScore(80, 0, DECAY_HALF_LIFE_MS * 100)
    expect(next).toBe(0)
    expect(Number.isFinite(next)).toBe(true)
  })

  it('collapses non-finite inputs to 0', () => {
    expect(decayPenaltyScore(Number.NaN, 0, 1_000)).toBe(0)
    expect(decayPenaltyScore(Number.POSITIVE_INFINITY, 0, 1_000)).toBe(0)
    expect(decayPenaltyScore(40, Number.NaN, 1_000)).toBe(0)
    expect(decayPenaltyScore(40, 0, Number.NaN)).toBe(0)
    expect(decayPenaltyScore(40, 0, 1_000, 0)).toBe(0)
    expect(decayPenaltyScore(40, 0, 1_000, Number.NaN)).toBe(0)
    expect(decayPenaltyScore(-12, 0, 1_000)).toBe(0)
  })

  it('never returns values below the floor except exact 0', () => {
    const almostFloor = decayPenaltyScore(
      DECAY_FLOOR * 1.5,
      0,
      DECAY_HALF_LIFE_MS * 4,
    )
    expect(almostFloor === 0 || almostFloor >= DECAY_FLOOR).toBe(true)
  })
})

describe('decayPenalties with clock skew (Date.now spy)', () => {
  let nowSpy: ReturnType<typeof jest.spyOn>

  beforeEach(async () => {
    await __resetBokehStoreForTests()
    nowSpy = jest.spyOn(Date, 'now')
  })

  afterEach(async () => {
    nowSpy.mockRestore()
    await __resetBokehStoreForTests()
  })

  it('survives Date.now rewind then jump while keeping finite non-negative scores', async () => {
    const start = 1_700_000_000_000
    nowSpy.mockReturnValue(start)

    const db = await getDatabase()
    await addPenalty(db, {
      authorDid: 'did:plc:clock-skew',
      postUri: 'at://did:plc:clock-skew/app.bsky.feed.post/1',
      weight: PENALTY_WEIGHT.flick,
    })
    await flushPendingPersists()

    // Device clock jumps backward.
    nowSpy.mockReturnValue(start - 6 * 60 * 60 * 1000)
    await decayPenalties(db)
    let scores = await getEntityPenalties(db, ['did:plc:clock-skew'])
    const afterRewind = scores.get('did:plc:clock-skew')
    expect(afterRewind).toBeDefined()
    expect(Number.isFinite(afterRewind!)).toBe(true)
    expect(afterRewind!).toBeGreaterThanOrEqual(0)

    // Then leaps far into the future — score should decay toward cleared.
    nowSpy.mockReturnValue(start + DECAY_HALF_LIFE_MS * 40)
    await decayPenalties(db)
    scores = await getEntityPenalties(db, ['did:plc:clock-skew'])
    const afterJump = scores.get('did:plc:clock-skew')
    expect(afterJump === undefined || afterJump === 0).toBe(true)
  })
})

describe('high-frequency addPenalty + flushPendingPersists', () => {
  let kv: ReturnType<typeof createInstrumentedKvStore>

  beforeEach(async () => {
    kv = createInstrumentedKvStore()
    configureBokehKvStore(kv)
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
  })

  it('coalesces a burst of penalties into consistent state after flush', async () => {
    const db = await getDatabase()
    const BURST = 80
    const dids = Array.from({length: 8}, (_, i) => `did:plc:burst-${i}`)

    const pending = Array.from({length: BURST}, (_, i) =>
      addPenalty(db, {
        authorDid: dids[i % dids.length],
        postUri: `at://did:plc:burst/app.bsky.feed.post/${i}`,
        weight: PENALTY_WEIGHT.flick,
      }),
    )

    // Let debounce timers schedule; do not wait 300ms — flush drains the queue.
    await Promise.resolve()
    await Promise.resolve()

    const writesBeforeFlush = kv.setItemCalls
    expect(writesBeforeFlush).toBeLessThan(BURST / 4)

    await flushPendingPersists()
    await expect(Promise.all(pending)).resolves.toEqual(
      expect.arrayContaining([expect.any(Boolean)]),
    )

    expect(kv.setItemCalls).toBeGreaterThan(writesBeforeFlush)
    // Coalesced: far fewer KV writes than penalty events.
    expect(kv.setItemCalls).toBeLessThan(BURST / 2)

    const scores = await getEntityPenalties(db, dids)
    for (const did of dids) {
      const score = scores.get(did)
      expect(score).toBeDefined()
      expect(Number.isFinite(score!)).toBe(true)
      expect(score!).toBeGreaterThan(0)
    }

    const writesAfter = kv.setItemCalls
    await flushPendingPersists()
    expect(kv.setItemCalls).toBe(writesAfter)
  })
})

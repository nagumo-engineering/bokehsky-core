import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals'

import {
  __resetBokehStoreForTests,
  addPenalty,
  appendPenaltyEvent,
  bokehStorageKey,
  configureBokehKvStore,
  flushPendingPersists,
  getAllEntityPenalties,
  getDatabase,
  listPenaltyEvents,
  setBokehAccountScope,
  type BokehKvStore,
} from '@bokehsky/core'

function createMemoryKvStore(): BokehKvStore & {map: Map<string, string>} {
  const map = new Map<string, string>()
  return {
    map,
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

describe('Bokeh account-scoped persistence', () => {
  let kv: ReturnType<typeof createMemoryKvStore>

  beforeEach(async () => {
    kv = createMemoryKvStore()
    configureBokehKvStore(kv)
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
  })

  it('isolates noise entities between two viewer DIDs', async () => {
    await setBokehAccountScope('did:plc:alice')
    const db = await getDatabase()
    await addPenalty(db, {authorDid: 'did:plc:author', weight: 30})
    await flushPendingPersists()

    const aliceKey = bokehStorageKey(
      {kind: 'account', did: 'did:plc:alice'},
      'noise_entities',
    )
    expect(aliceKey).toBe('bokehsky.did:plc:alice.noise_entities')
    expect(kv.map.has(aliceKey!)).toBe(true)

    await setBokehAccountScope('did:plc:bob')
    const bobScores = await getAllEntityPenalties(await getDatabase())
    expect(bobScores.size).toBe(0)

    await addPenalty(await getDatabase(), {
      authorDid: 'did:plc:other',
      weight: 10,
    })
    await flushPendingPersists()

    await setBokehAccountScope('did:plc:alice')
    const aliceScores = await getAllEntityPenalties(await getDatabase())
    expect(aliceScores.get('did:plc:author')).toBe(30)
    expect(aliceScores.has('did:plc:other')).toBe(false)
  })

  it('isolates penalty activity log between accounts', async () => {
    await setBokehAccountScope('did:plc:alice')
    await appendPenaltyEvent({
      did: 'did:plc:author',
      action: 'like',
      delta: -10,
      newScore: 0,
    })
    await flushPendingPersists()

    await setBokehAccountScope('did:plc:bob')
    expect(await listPenaltyEvents()).toEqual([])

    await appendPenaltyEvent({
      did: 'did:plc:bob-target',
      action: 'flick',
      delta: 15,
      newScore: 15,
    })
    await flushPendingPersists()

    await setBokehAccountScope('did:plc:alice')
    const aliceEvents = await listPenaltyEvents()
    expect(aliceEvents).toHaveLength(1)
    expect(aliceEvents[0].action).toBe('like')
  })

  it('guest scope stays memory-only and does not write KV', async () => {
    await setBokehAccountScope('did:plc:alice')
    await addPenalty(await getDatabase(), {
      authorDid: 'did:plc:author',
      weight: 20,
    })
    await flushPendingPersists()
    const before = kv.map.size

    await setBokehAccountScope(undefined)
    await addPenalty(await getDatabase(), {
      authorDid: 'did:plc:guest-noise',
      weight: 40,
    })
    await flushPendingPersists()

    expect(kv.map.size).toBe(before)
    const guestScores = await getAllEntityPenalties(await getDatabase())
    expect(guestScores.get('did:plc:guest-noise')).toBe(40)

    await setBokehAccountScope('did:plc:alice')
    const aliceScores = await getAllEntityPenalties(await getDatabase())
    expect(aliceScores.get('did:plc:guest-noise')).toBeUndefined()
    expect(aliceScores.get('did:plc:author')).toBe(20)
  })
})

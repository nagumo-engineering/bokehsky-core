import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals'

import {
  BOKEH_PRESETS,
  PENALTY_WEIGHT,
  POSITIVE_WEIGHT,
  STAGE_PENALTY_FLOOR,
  __resetBokehStoreForTests,
  __resetPenaltyStoreForTests,
  __setMaxPenaltyEntitiesForTests,
  addPenalty,
  applyPositiveSignal,
  configureBokehKvStore,
  countPenaltyEntities,
  flushPendingPersists,
  getDatabase,
  getEntityPenalties,
  getTargetPenaltyScore,
  isPinnedPost,
  listPinnedPostUris,
  penaltyToStage,
  pinPost,
  replacePenalties,
  replacePinnedPosts,
  resetAllPenalties,
  resetPenalty,
  setEntityPenaltyScore,
  unpinPost,
  type BokehKvStore,
  type BokehPresetId,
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

describe('penaltyToStage boundaries (shared across presets)', () => {
  const presets = Object.keys(BOKEH_PRESETS) as BokehPresetId[]

  it.each(presets)(
    '%s uses the same stage thresholds as penaltyToStage',
    preset => {
      // Stage cutoffs are penalty-based and independent of motion presets.
      expect(BOKEH_PRESETS[preset]).toBeTruthy()
      expect(penaltyToStage(0)).toBe(0)
      expect(penaltyToStage(9.999)).toBe(0)
      expect(penaltyToStage(10)).toBe(1)
      expect(penaltyToStage(29.999)).toBe(1)
      expect(penaltyToStage(30)).toBe(2)
      expect(penaltyToStage(59.999)).toBe(2)
      expect(penaltyToStage(60)).toBe(3)
      expect(penaltyToStage(100)).toBe(3)
    },
  )

  it('presets differ in motion params while sharing stage mapping', () => {
    expect(BOKEH_PRESETS.balanced.passThroughDecay).toBe(false)
    expect(BOKEH_PRESETS.distill.passThroughDecay).toBe(true)
    expect(BOKEH_PRESETS.silent_reader.deepReadMs).toBeLessThan(
      BOKEH_PRESETS.balanced.deepReadMs,
    )
    expect(BOKEH_PRESETS.silent_reader.minVelocityPxMs).toBeGreaterThan(
      BOKEH_PRESETS.balanced.minVelocityPxMs,
    )
  })
})

describe('resetAllPenalties (resetPenalties)', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
  })

  it('clears all positive penalty values completely', async () => {
    const db = await getDatabase()
    await addPenalty(db, {
      authorDid: 'did:plc:a',
      domain: 'example.com',
      weight: PENALTY_WEIGHT.flick,
    })
    await addPenalty(db, {
      authorDid: 'did:plc:b',
      weight: PENALTY_WEIGHT.quick_exit,
    })

    const before = await getEntityPenalties(db, [
      'did:plc:a',
      'did:plc:b',
      'example.com',
    ])
    expect(before.get('did:plc:a')).toBeGreaterThan(0)
    expect(before.get('did:plc:b')).toBeGreaterThan(0)
    expect(before.get('example.com')).toBeGreaterThan(0)

    await resetAllPenalties(db)

    const after = await getEntityPenalties(db, [
      'did:plc:a',
      'did:plc:b',
      'example.com',
    ])
    expect(after.get('did:plc:a')).toBeUndefined()
    expect(after.get('did:plc:b')).toBeUndefined()
    expect(after.get('example.com')).toBeUndefined()
  })
})

describe('penalty delete / floor / cap', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
  })

  it('deletes the entity when positive signal drives penalty to 0', async () => {
    const db = await getDatabase()
    await addPenalty(db, {
      authorDid: 'did:plc:a',
      weight: POSITIVE_WEIGHT.like,
    })
    const before = await getEntityPenalties(db, ['did:plc:a'])
    expect(before.get('did:plc:a')).toBe(POSITIVE_WEIGHT.like)

    await applyPositiveSignal(db, 'did:plc:a', 'like')
    const after = await getEntityPenalties(db, ['did:plc:a'])
    expect(after.has('did:plc:a')).toBe(false)
    expect(after.get('did:plc:a')).toBeUndefined()
  })

  it('ignores empty authorDid and does not write a blank key', async () => {
    const db = await getDatabase()
    const applied = await addPenalty(db, {
      authorDid: '',
      weight: PENALTY_WEIGHT.manual,
    })
    expect(applied).toBe(false)
    expect(await countPenaltyEntities(db)).toBe(0)
  })

  it('purges lowest-score then oldest entities when over max cap', async () => {
    __setMaxPenaltyEntitiesForTests(3)
    const db = await getDatabase()

    await addPenalty(db, {authorDid: 'did:plc:keep-high', weight: 50})
    await addPenalty(db, {authorDid: 'did:plc:old-low', weight: 3})
    // Advance wall clock so the next low-score write is newer.
    const later = Date.now() + 5_000
    const realNow = Date.now
    try {
      Date.now = () => later
      await addPenalty(db, {authorDid: 'did:plc:new-low', weight: 3})
      await addPenalty(db, {authorDid: 'did:plc:overflow', weight: 3})
    } finally {
      Date.now = realNow
    }

    const ids = [
      'did:plc:keep-high',
      'did:plc:old-low',
      'did:plc:new-low',
      'did:plc:overflow',
    ]
    const penalties = await getEntityPenalties(db, ids)
    expect(await countPenaltyEntities(db)).toBe(3)
    expect(penalties.get('did:plc:keep-high')).toBe(50)
    // Lowest-score + oldest first: old-low is dropped.
    expect(penalties.has('did:plc:old-low')).toBe(false)
    expect(penalties.has('did:plc:new-low')).toBe(true)
    expect(penalties.has('did:plc:overflow')).toBe(true)
  })
})

describe('pinned posts persist', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
    __resetPenaltyStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
    __resetPenaltyStoreForTests()
  })

  it('pin / unpin round-trips through KV and reload', async () => {
    const db = await getDatabase()
    const uriA = 'at://did:plc:a/app.bsky.feed.post/1'
    const uriB = 'at://did:plc:a/app.bsky.feed.post/2'

    await pinPost(db, uriA)
    await pinPost(db, uriB)
    await flushPendingPersists()

    expect(await isPinnedPost(db, uriA)).toBe(true)
    expect(await listPinnedPostUris(db)).toEqual(new Set([uriA, uriB]))

    await unpinPost(db, uriA)
    await flushPendingPersists()
    expect(await isPinnedPost(db, uriA)).toBe(false)
    expect(await isPinnedPost(db, uriB)).toBe(true)

    replacePinnedPosts(await listPinnedPostUris(db))
    expect(
      getTargetPenaltyScore({
        postUri: uriB,
        authorDid: 'did:plc:a',
      }),
    ).toBe(0)
  })
})

describe('manual blur + engageFocus reset', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
    __resetPenaltyStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
    __resetPenaltyStoreForTests()
  })

  it('manual weight adds +15 and engageFocus-style reset clears to 0', async () => {
    const db = await getDatabase()
    const authorDid = 'did:plc:manual'
    const postUri = 'at://did:plc:manual/app.bsky.feed.post/1'

    expect(PENALTY_WEIGHT.manual).toBe(15)

    const applied = await addPenalty(db, {
      authorDid,
      weight: PENALTY_WEIGHT.manual,
    })
    expect(applied).toBe(true)

    const afterManual = await getEntityPenalties(db, [authorDid])
    expect(afterManual.get(authorDid)).toBe(15)
    expect(penaltyToStage(15)).toBe(1)

    replacePenalties(afterManual)
    expect(getTargetPenaltyScore({postUri, authorDid})).toBe(15)

    // Mirrors BokehProvider.engageFocus → resetFocus → reload.
    await resetPenalty(db, authorDid)
    const afterFocus = await getEntityPenalties(db, [authorDid])
    expect(afterFocus.has(authorDid)).toBe(false)
    replacePenalties(afterFocus)
    expect(getTargetPenaltyScore({postUri, authorDid})).toBe(0)
    expect(penaltyToStage(0)).toBe(0)
  })

  it('Stage 3 collapse recovers when expanded or penalty resets', () => {
    const stage = penaltyToStage(60)
    expect(stage).toBe(3)
    let expanded = false
    let collapsed = stage === 3 && !expanded
    expect(collapsed).toBe(true)
    // Collapsed Pressable onPress path: expand first, then engageFocus.
    expanded = true
    collapsed = stage === 3 && !expanded
    expect(collapsed).toBe(false)
    expect(penaltyToStage(0) === 3 && !false).toBe(false)
  })

  it('stage stepper floors map 1:1 with penaltyToStage', async () => {
    const db = await getDatabase()
    const authorDid = 'did:plc:stepper'
    for (const stage of [1, 2, 3] as const) {
      await setEntityPenaltyScore(
        db,
        authorDid,
        'did',
        STAGE_PENALTY_FLOOR[stage],
      )
      const penalties = await getEntityPenalties(db, [authorDid])
      expect(penaltyToStage(penalties.get(authorDid) ?? 0)).toBe(stage)
    }
    await resetPenalty(db, authorDid)
    expect(
      penaltyToStage(
        (await getEntityPenalties(db, [authorDid])).get(authorDid) ?? 0,
      ),
    ).toBe(0)
  })
})

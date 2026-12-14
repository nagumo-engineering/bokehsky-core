import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals'

import {
  itemToSignalTarget,
  penaltyKeysFromTarget,
  sumPenalties,
  type SignalTarget,
} from '@bokehsky/core'

import {
  __resetBokehStoreForTests,
  addPenalty,
  configureBokehKvStore,
  getDatabase,
  getEntityPenalties,
  PENALTY_WEIGHT,
  type BokehKvStore,
} from '@bokehsky/core'
import {
  getPostTarget,
  toBokehTarget,
  type BskyPostViewLike,
} from '@bokehsky/bsky-adapter'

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

configureBokehKvStore(createMemoryKvStore())

/**
 * Mirrors BokehProvider.applyNegative target shaping for thread replies:
 * author-only penalty, no domain/repost spillover.
 */
async function applyNegativeLikeProvider(target: SignalTarget) {
  const db = await getDatabase()
  if (
    target.isThreadReply &&
    target.threadRootAuthorDid &&
    target.authorDid === target.threadRootAuthorDid
  ) {
    return
  }
  await addPenalty(
    db,
    {
      authorDid: target.authorDid,
      repostByDid: target.isThreadReply ? undefined : target.repostByDid,
      domain: target.isThreadReply ? undefined : target.domain,
      weight: PENALTY_WEIGHT.flick,
    },
    {authorOnly: Boolean(target.isThreadReply)},
  )
}

describe('thread reply DID isolation', () => {
  beforeEach(async () => {
    await __resetBokehStoreForTests()
  })

  afterEach(async () => {
    await __resetBokehStoreForTests()
  })

  it('penaltyKeysFromTarget lists author, optional repost, and domain', () => {
    expect(
      penaltyKeysFromTarget({
        postUri: 'at://did:plc:replier/app.bsky.feed.post/1',
        authorDid: 'did:plc:replier',
        threadRootAuthorDid: 'did:plc:root',
        isThreadReply: true,
        repostByDid: 'did:plc:reposter',
        domain: 'example.com',
      }),
    ).toEqual([
      'did:plc:replier',
      'did:plc:reposter',
      'example.com',
    ])
    expect(
      penaltyKeysFromTarget({
        postUri: 'at://did:plc:author/app.bsky.feed.post/1',
        authorDid: 'did:plc:author',
      }),
    ).toEqual(['did:plc:author'])
  })

  it('thread reply penalties author only (no domain/repost spillover)', async () => {
    await applyNegativeLikeProvider({
      postUri: 'at://did:plc:replier/app.bsky.feed.post/1',
      authorDid: 'did:plc:replier',
      threadRootAuthorDid: 'did:plc:root',
      isThreadReply: true,
      repostByDid: 'did:plc:reposter',
      domain: 'example.com',
    })

    const db = await getDatabase()
    const penalties = await getEntityPenalties(db, [
      'did:plc:replier',
      'did:plc:root',
      'did:plc:reposter',
      'example.com',
    ])
    expect(penalties.get('did:plc:replier')).toBe(PENALTY_WEIGHT.flick)
    expect(penalties.get('did:plc:root')).toBeUndefined()
    expect(penalties.get('did:plc:reposter')).toBeUndefined()
    expect(penalties.get('example.com')).toBeUndefined()
  })

  it('feed posts still spill to repost and domain', async () => {
    await applyNegativeLikeProvider({
      postUri: 'at://did:plc:author/app.bsky.feed.post/1',
      authorDid: 'did:plc:author',
      repostByDid: 'did:plc:reposter',
      domain: 'example.com',
    })

    const db = await getDatabase()
    const penalties = await getEntityPenalties(db, [
      'did:plc:author',
      'did:plc:reposter',
      'example.com',
    ])
    expect(penalties.get('did:plc:author')).toBe(PENALTY_WEIGHT.flick * 0.7)
    expect(penalties.get('did:plc:reposter')).toBe(PENALTY_WEIGHT.flick * 0.3)
    expect(penalties.get('example.com')).toBe(PENALTY_WEIGHT.flick * 0.5)
  })

  it('skips penalty when reply author is the thread root author', async () => {
    await applyNegativeLikeProvider({
      postUri: 'at://did:plc:root/app.bsky.feed.post/2',
      authorDid: 'did:plc:root',
      threadRootAuthorDid: 'did:plc:root',
      isThreadReply: true,
    })

    const db = await getDatabase()
    const penalties = await getEntityPenalties(db, ['did:plc:root'])
    expect(penalties.get('did:plc:root')).toBeUndefined()
  })
})

describe('getPostTarget / sumPenalties edge cases', () => {
  it('tolerates missing author/uri and incomplete repost reason', () => {
    const post = {
      uri: undefined,
      author: {},
      record: {$type: 'app.bsky.feed.post', text: 'hi', createdAt: ''},
    } as BskyPostViewLike

    const target = getPostTarget(post, {by: {}} as unknown)
    expect(target.authorDid).toBe('')
    expect(target.postUri).toBe('')
    expect(target.repostByDid).toBeUndefined()
    expect(sumPenalties(new Map([['did:plc:x', 40]]), target)).toBe(0)
  })

  it('sumPenalties never throws after key deletion', () => {
    const map = new Map<string, number>([['did:plc:a', 12]])
    map.delete('did:plc:a')
    expect(
      sumPenalties(map, {
        postUri: 'at://did:plc:a/app.bsky.feed.post/1',
        authorDid: 'did:plc:a',
        domain: 'example.com',
      }),
    ).toBe(0)
  })

  it('sumPenalties zeros a pinned postUri without clearing sibling posts', () => {
    const map = new Map<string, number>([['did:plc:a', 40]])
    const pinned = new Set(['at://did:plc:a/app.bsky.feed.post/pinned'])
    expect(
      sumPenalties(
        map,
        {
          postUri: 'at://did:plc:a/app.bsky.feed.post/pinned',
          authorDid: 'did:plc:a',
        },
        {pinnedPostUris: pinned},
      ),
    ).toBe(0)
    expect(
      sumPenalties(
        map,
        {
          postUri: 'at://did:plc:a/app.bsky.feed.post/other',
          authorDid: 'did:plc:a',
        },
        {pinnedPostUris: pinned},
      ),
    ).toBe(40)
  })

  it('toBokehTarget marks isAuthor when viewerDid matches', () => {
    const post = {
      uri: 'at://did:plc:me/app.bsky.feed.post/1',
      cid: 'bafy',
      author: {did: 'did:plc:me'},
      record: {$type: 'app.bsky.feed.post', text: 'hi', createdAt: ''},
    } as BskyPostViewLike
    const item = toBokehTarget(post, undefined, {viewerDid: 'did:plc:me'})
    expect(item.isAuthor).toBe(true)
    expect(itemToSignalTarget(item).postUri).toBe(post.uri)
  })
})

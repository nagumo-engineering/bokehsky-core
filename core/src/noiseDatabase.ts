import {
  applyScoreDelta,
  decayPenaltyScore,
  DECAY_FLOOR,
  expandPenaltyDeltas,
  POSITIVE_WEIGHT,
  shouldSnapClearPositive,
  type PenaltyTarget,
  type PositiveReason,
} from './stage'
import {
  bokehStorageKey,
  createUnsetScope,
  legacyBokehStorageKey,
  scopeFromViewerDid,
  scopesEqual,
  type BokehScopeMode,
} from './accountScope'
import {
  __resetPenaltyLogForTests,
  bindPenaltyLogKvStore,
  flushPenaltyLogPersists,
  setPenaltyLogAccountScope,
} from './penaltyLog'
import {
  canPruneSanctuary,
  type GraphFetchResult,
} from './sanctuarySync'

const CLEANUP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const SANCTUARY_SYNC_PAGES = 10
/** Hard cap on persisted penalty entities (lowest score, then oldest first). */
const DEFAULT_MAX_PENALTY_ENTITIES = 4000
let maxPenaltyEntities = DEFAULT_MAX_PENALTY_ENTITIES
/** Active account scope for noise / sanctuary / pinned KV keys. */
let accountScope: BokehScopeMode = createUnsetScope()

export type BokehKvStore = {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export type BokehGraphFetcher = (
  kind: 'follows' | 'followers',
  actor: string,
  cursor: string | undefined,
) => Promise<{dids: string[]; cursor?: string}>

let kvStore: BokehKvStore | null = null

/**
 * Inject the host key-value backend (e.g. AsyncStorage). Must be called
 * before `initializeDatabase` / any store read or write.
 */
export function configureBokehKvStore(store: BokehKvStore): void {
  kvStore = store
  bindPenaltyLogKvStore(store)
}

function requireKvStore(): BokehKvStore {
  if (!kvStore) {
    throw new Error(
      'BokehKvStore is not configured. Call configureBokehKvStore() before using the noise database.',
    )
  }
  return kvStore
}

export type NoiseEntity = {
  entity_id: string
  entity_type: 'did' | 'domain'
  penalty_score: number
  last_signal_at: number
  created_at: number
}

export type NoiseDatabase = {kind: 'store'}

export type SanctuaryEntity = {
  did: string
  type: 'mutual' | 'manual'
  created_at: number
}

let initialized = false
let storeReady = false
let entities = new Map<string, NoiseEntity>()
let sanctuary = new Map<string, SanctuaryEntity>()
let sanctuaryCache = new Set<string>()
let sanctuaryHydrated = false
let pinnedPosts = new Set<string>()
let pinnedPostsHydrated = false

function clearInMemoryNoiseState(): void {
  entities = new Map()
  sanctuary = new Map()
  sanctuaryCache = new Set()
  sanctuaryHydrated = false
  pinnedPosts = new Set()
  pinnedPostsHydrated = false
  storeReady = false
  initialized = false
}

/**
 * Bind noise / sanctuary / pinned / penalty-log persistence to a viewer DID.
 * Flushes the previous scope, clears memory, then hydrates the next account
 * (or stays empty for guest / logged-out).
 */
export async function setBokehAccountScope(
  viewerDid: string | undefined | null,
): Promise<void> {
  const next = scopeFromViewerDid(viewerDid)
  if (scopesEqual(accountScope, next) && initialized && storeReady) {
    await setPenaltyLogAccountScope(viewerDid)
    return
  }
  if (accountScope.kind === 'unset' || accountScope.kind === 'account') {
    try {
      await flushPendingPersists()
    } catch {
      /* Best-effort: still switch so the new account is not polluted. */
    }
  } else {
    await cancelPendingPersists()
  }
  clearInMemoryNoiseState()
  accountScope = next
  await setPenaltyLogAccountScope(viewerDid)
  await loadStore()
  initialized = true
}

export function getBokehAccountScope(): BokehScopeMode {
  return accountScope
}

export async function initializeDatabase(): Promise<void> {
  if (initialized) return
  await loadStore()
  initialized = true
}

export async function getDatabase(): Promise<NoiseDatabase> {
  await initializeDatabase()
  return {kind: 'store'}
}

export async function addPenalty(
  db: NoiseDatabase,
  target: PenaltyTarget,
  options?: {viewerDid?: string; authorOnly?: boolean},
): Promise<boolean> {
  if (!target.authorDid) return false
  if (await isSanctuary(db, target.authorDid)) return false
  const deltas = expandPenaltyDeltas(target, options)
  if (deltas.length === 0) return false
  for (const delta of deltas) {
    if (
      delta.entityType === 'did' &&
      (await isSanctuary(db, delta.entityId))
    ) {
      continue
    }
    await addEntityPenalty(
      db,
      delta.entityId,
      delta.entityType,
      delta.delta,
      delta.cap,
    )
  }
  return true
}

export async function reducePenalty(
  db: NoiseDatabase,
  targetDid: string,
  amount: number,
): Promise<number> {
  const now = Date.now()
  const existing = (await readEntities(db, [targetDid]))[0]
  if (!existing) return 0
  const penalty_score = Math.max(0, existing.penalty_score - amount)
  if (penalty_score <= 0) {
    await deleteEntity(db, targetDid)
    return 0
  }
  await writeEntity(db, {
    ...existing,
    penalty_score,
    last_signal_at: now,
  })
  return penalty_score
}

export async function applyPositiveSignal(
  db: NoiseDatabase,
  targetDid: string,
  reason: PositiveReason,
  amount?: number,
): Promise<number> {
  const weight =
    amount !== undefined && Number.isFinite(amount) && amount >= 0
      ? amount
      : POSITIVE_WEIGHT[reason]
  const previous =
    (await getEntityPenalties(db, [targetDid])).get(targetDid) ?? 0
  let newPenalty = await reducePenalty(db, targetDid, weight)
  if (shouldSnapClearPositive(reason, previous, newPenalty)) {
    await resetPenalty(db, targetDid)
    newPenalty = 0
  }
  return newPenalty
}

export async function isSanctuary(
  db: NoiseDatabase,
  did: string,
): Promise<boolean> {
  await hydrateSanctuaryCache(db)
  return sanctuaryCache.has(did)
}

export async function listSanctuaryDids(
  db: NoiseDatabase,
): Promise<Set<string>> {
  await hydrateSanctuaryCache(db)
  return new Set(sanctuaryCache)
}

export async function addToSanctuary(
  db: NoiseDatabase,
  did: string,
  type: SanctuaryEntity['type'] = 'manual',
): Promise<void> {
  const existing = (await readSanctuary(db, [did]))[0]
  if (existing?.type === 'manual' && type === 'mutual') return
  await writeSanctuary(db, {
    did,
    type: existing?.type === 'manual' ? 'manual' : type,
    created_at: existing?.created_at ?? Date.now(),
  })
  sanctuaryCache.add(did)
}

export async function removeFromSanctuary(
  db: NoiseDatabase,
  did: string,
  onlyType?: SanctuaryEntity['type'],
): Promise<void> {
  const existing = (await readSanctuary(db, [did]))[0]
  if (!existing) return
  if (onlyType && existing.type !== onlyType) return
  await deleteSanctuary(db, did)
}

export async function isPinnedPost(
  db: NoiseDatabase,
  postUri: string,
): Promise<boolean> {
  await hydratePinnedPosts(db)
  return Boolean(postUri) && pinnedPosts.has(postUri)
}

export async function listPinnedPostUris(
  db: NoiseDatabase,
): Promise<Set<string>> {
  await hydratePinnedPosts(db)
  return new Set(pinnedPosts)
}

export async function pinPost(
  db: NoiseDatabase,
  postUri: string,
): Promise<void> {
  if (!postUri) return
  await hydratePinnedPosts(db)
  if (pinnedPosts.has(postUri)) return
  pinnedPosts.add(postUri)
  await persistPinnedPosts()
}

export async function unpinPost(
  db: NoiseDatabase,
  postUri: string,
): Promise<void> {
  if (!postUri) return
  await hydratePinnedPosts(db)
  if (!pinnedPosts.delete(postUri)) return
  await persistPinnedPosts()
}

export async function syncSanctuary(
  db: NoiseDatabase,
  currentDid: string,
  fetchGraph: BokehGraphFetcher,
): Promise<void> {
  const [follows, followers] = await Promise.all([
    collectGraphDids(fetchGraph, currentDid, 'follows'),
    collectGraphDids(fetchGraph, currentDid, 'followers'),
  ])
  /*
   * Only prune mutuals when both sides finished a full fetch. Partial sets
   * (API error, page cap) must never delete existing sanctuary rows.
   */
  const canPrune = canPruneSanctuary(follows.complete, followers.complete)

  const mutual = new Set<string>()
  for (const did of follows.dids) {
    if (followers.dids.has(did) && did !== currentDid) mutual.add(did)
  }

  if (canPrune) {
    const existing = await readAllSanctuary(db)
    for (const row of existing) {
      if (row.type === 'mutual' && !mutual.has(row.did)) {
        await deleteSanctuary(db, row.did)
        sanctuaryCache.delete(row.did)
      }
    }
  }

  for (const did of mutual) {
    await addToSanctuary(db, did, 'mutual')
  }
}

export async function getEntityPenalties(
  db: NoiseDatabase,
  dids: string[],
): Promise<Map<string, number>> {
  const penalties = new Map<string, number>()
  const unique = [...new Set(dids.filter(Boolean))]
  if (unique.length === 0) return penalties

  const rows = await readEntities(db, unique)
  for (const row of rows) {
    penalties.set(row.entity_id, row.penalty_score)
  }
  return penalties
}

export async function getAllEntityPenalties(
  db: NoiseDatabase,
): Promise<Map<string, number>> {
  const penalties = new Map<string, number>()
  const rows = await readAllEntities(db)
  for (const row of rows) {
    penalties.set(row.entity_id, row.penalty_score)
  }
  return penalties
}

export async function decayPenalties(db: NoiseDatabase): Promise<void> {
  await loadStore()
  const now = Date.now()
  let changed = false
  /*
   * Batch in memory, then a single persist — never await per-row
   * persistEntities() (300ms debounce each) or cold start stalls for minutes.
   */
  for (const row of [...entities.values()]) {
    const penalty_score = decayPenaltyScore(
      row.penalty_score,
      row.last_signal_at,
      now,
    )
    if (penalty_score <= 0) {
      if (entities.delete(row.entity_id)) changed = true
      continue
    }
    entities.set(row.entity_id, {
      ...row,
      penalty_score,
      last_signal_at: now,
    })
    changed = true
  }
  if (!changed) return
  await enforceEntityCap()
  await persistEntities()
}

export async function cleanupOldEntities(db: NoiseDatabase): Promise<number> {
  await loadStore()
  const cutoff = Date.now() - CLEANUP_MAX_AGE_MS
  let removed = 0
  for (const row of [...entities.values()]) {
    if (row.last_signal_at <= cutoff && row.penalty_score <= DECAY_FLOOR) {
      if (entities.delete(row.entity_id)) removed += 1
    }
  }
  if (removed > 0) {
    await persistEntities()
  }
  return removed
}

export async function resetPenalty(
  db: NoiseDatabase,
  entityId: string,
): Promise<void> {
  await deleteEntity(db, entityId)
}

/**
 * Set an absolute penalty for one entity (used by stage stepper / nudges).
 * Non-positive scores delete the row.
 */
export async function setEntityPenaltyScore(
  db: NoiseDatabase,
  entityId: string,
  entityType: NoiseEntity['entity_type'],
  penalty_score: number,
): Promise<void> {
  if (!entityId) return
  const score = Number.isFinite(penalty_score) ? penalty_score : 0
  if (score <= 0) {
    await deleteEntity(db, entityId)
    return
  }
  const now = Date.now()
  const existing = (await readEntities(db, [entityId]))[0]
  await writeEntity(db, {
    entity_id: entityId,
    entity_type: entityType,
    penalty_score: score,
    last_signal_at: now,
    created_at: existing?.created_at ?? now,
  })
}

export async function countPenaltyEntities(
  db: NoiseDatabase,
): Promise<number> {
  const rows = await readAllEntities(db)
  return rows.filter(row => row.penalty_score > 0).length
}

export async function resetAllPenalties(db: NoiseDatabase): Promise<void> {
  await loadStore()
  entities = new Map()
  if (entitiesPersistTimer) {
    clearTimeout(entitiesPersistTimer)
    entitiesPersistTimer = null
  }
  await flushPersistEntities()
}

async function addEntityPenalty(
  db: NoiseDatabase,
  entityId: string,
  entityType: NoiseEntity['entity_type'],
  delta: number,
  cap?: number,
): Promise<void> {
  if (!entityId) return
  if (!Number.isFinite(delta) || delta === 0) return
  const now = Date.now()
  const existing = (await readEntities(db, [entityId]))[0]
  const penalty_score = applyScoreDelta(existing?.penalty_score, delta, cap)
  if (penalty_score <= 0) {
    if (existing) await deleteEntity(db, entityId)
    return
  }
  if (existing) {
    await writeEntity(db, {
      ...existing,
      penalty_score,
      last_signal_at: now,
    })
    return
  }
  await writeEntity(db, {
    entity_id: entityId,
    entity_type: entityType,
    penalty_score,
    last_signal_at: now,
    created_at: now,
  })
}

async function readEntities(
  _db: NoiseDatabase,
  ids: string[],
): Promise<NoiseEntity[]> {
  await loadStore()
  return ids.flatMap(id => {
    const row = entities.get(id)
    return row ? [row] : []
  })
}

async function readAllEntities(_db: NoiseDatabase): Promise<NoiseEntity[]> {
  await loadStore()
  return [...entities.values()]
}

async function writeEntity(
  _db: NoiseDatabase,
  row: NoiseEntity,
): Promise<void> {
  await loadStore()
  if (row.penalty_score <= 0) {
    if (entities.delete(row.entity_id)) {
      await persistEntities()
    }
    return
  }
  entities.set(row.entity_id, row)
  await enforceEntityCap()
  await persistEntities()
}

/**
 * Drop oldest (by last_signal_at) entities when over the hard cap.
 * Prefer removing fully-decayed rows first, then oldest signals.
 */
async function enforceEntityCap(): Promise<void> {
  if (entities.size <= maxPenaltyEntities) return
  const rows = [...entities.values()].sort((a, b) => {
    if (a.penalty_score !== b.penalty_score) {
      return a.penalty_score - b.penalty_score
    }
    return a.last_signal_at - b.last_signal_at
  })
  const overflow = entities.size - maxPenaltyEntities
  for (let i = 0; i < overflow; i += 1) {
    entities.delete(rows[i].entity_id)
  }
}

async function readLeafOrMigrate(
  store: BokehKvStore,
  leaf: 'noise_entities' | 'sanctuary_entities' | 'pinned_posts',
): Promise<string | null> {
  const key = bokehStorageKey(accountScope, leaf)
  if (!key) return null
  const scoped = await store.getItem(key)
  if (scoped != null) return scoped
  /*
   * One-time claim of pre-scope global data into this account, then drop
   * the legacy key so a later account cannot inherit it.
   */
  if (accountScope.kind !== 'account') return null
  const legacyKey = legacyBokehStorageKey(leaf)
  const legacy = await store.getItem(legacyKey)
  if (legacy == null) return null
  await store.setItem(key, legacy)
  await store.removeItem(legacyKey)
  return legacy
}

async function loadStore(): Promise<void> {
  if (storeReady) return
  if (accountScope.kind === 'guest') {
    entities = new Map()
    sanctuary = new Map()
    sanctuaryCache = new Set()
    sanctuaryHydrated = true
    pinnedPosts = new Set()
    pinnedPostsHydrated = true
    storeReady = true
    return
  }
  const store = requireKvStore()
  const [rawEntities, rawSanctuary, rawPinned] = await Promise.all([
    readLeafOrMigrate(store, 'noise_entities'),
    readLeafOrMigrate(store, 'sanctuary_entities'),
    readLeafOrMigrate(store, 'pinned_posts'),
  ])
  if (rawEntities) {
    try {
      const parsed = JSON.parse(rawEntities) as NoiseEntity[]
      entities = new Map(parsed.map(row => [row.entity_id, row]))
    } catch {
      entities = new Map()
    }
  } else {
    entities = new Map()
  }
  if (rawSanctuary) {
    try {
      const parsed = JSON.parse(rawSanctuary) as SanctuaryEntity[]
      sanctuary = new Map(parsed.map(row => [row.did, row]))
    } catch {
      sanctuary = new Map()
    }
  } else {
    sanctuary = new Map()
  }
  sanctuaryCache = new Set(sanctuary.keys())
  sanctuaryHydrated = true
  pinnedPosts = parsePinnedPosts(rawPinned)
  pinnedPostsHydrated = true
  storeReady = true
}

function parsePinnedPosts(raw: string | null): Set<string> {
  if (!raw) return new Set()
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter((uri): uri is string => typeof uri === 'string' && uri.length > 0),
    )
  } catch {
    return new Set()
  }
}

const PERSIST_DEBOUNCE_MS = 300

let entitiesPersistTimer: ReturnType<typeof setTimeout> | null = null
let entitiesPersistWaiters: Array<{
  resolve: () => void
  reject: (error: unknown) => void
}> = []
let sanctuaryPersistTimer: ReturnType<typeof setTimeout> | null = null
let sanctuaryPersistWaiters: Array<{
  resolve: () => void
  reject: (error: unknown) => void
}> = []
let pinnedPersistTimer: ReturnType<typeof setTimeout> | null = null
let pinnedPersistWaiters: Array<{
  resolve: () => void
  reject: (error: unknown) => void
}> = []

function scheduleDebouncedPersist(
  kind: 'entities' | 'sanctuary' | 'pinned',
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (kind === 'entities') {
      entitiesPersistWaiters.push({resolve, reject})
      if (entitiesPersistTimer) clearTimeout(entitiesPersistTimer)
      entitiesPersistTimer = setTimeout(() => {
        entitiesPersistTimer = null
        void flushPersistEntities()
      }, PERSIST_DEBOUNCE_MS)
      return
    }
    if (kind === 'sanctuary') {
      sanctuaryPersistWaiters.push({resolve, reject})
      if (sanctuaryPersistTimer) clearTimeout(sanctuaryPersistTimer)
      sanctuaryPersistTimer = setTimeout(() => {
        sanctuaryPersistTimer = null
        void flushPersistSanctuary()
      }, PERSIST_DEBOUNCE_MS)
      return
    }
    pinnedPersistWaiters.push({resolve, reject})
    if (pinnedPersistTimer) clearTimeout(pinnedPersistTimer)
    pinnedPersistTimer = setTimeout(() => {
      pinnedPersistTimer = null
      void flushPersistPinnedPosts()
    }, PERSIST_DEBOUNCE_MS)
  })
}

async function flushPersistEntities(): Promise<void> {
  const waiters = entitiesPersistWaiters
  entitiesPersistWaiters = []
  try {
    const key = bokehStorageKey(accountScope, 'noise_entities')
    if (key) {
      await requireKvStore().setItem(
        key,
        JSON.stringify([...entities.values()]),
      )
    }
    for (const waiter of waiters) waiter.resolve()
  } catch (error) {
    for (const waiter of waiters) waiter.reject(error)
    throw error
  }
}

async function flushPersistSanctuary(): Promise<void> {
  const waiters = sanctuaryPersistWaiters
  sanctuaryPersistWaiters = []
  try {
    const key = bokehStorageKey(accountScope, 'sanctuary_entities')
    if (key) {
      await requireKvStore().setItem(
        key,
        JSON.stringify([...sanctuary.values()]),
      )
    }
    for (const waiter of waiters) waiter.resolve()
  } catch (error) {
    for (const waiter of waiters) waiter.reject(error)
    throw error
  }
}

async function flushPersistPinnedPosts(): Promise<void> {
  const waiters = pinnedPersistWaiters
  pinnedPersistWaiters = []
  try {
    const key = bokehStorageKey(accountScope, 'pinned_posts')
    if (key) {
      await requireKvStore().setItem(key, JSON.stringify([...pinnedPosts]))
    }
    for (const waiter of waiters) waiter.resolve()
  } catch (error) {
    for (const waiter of waiters) waiter.reject(error)
    throw error
  }
}

/**
 * Coalesce rapid entity writes into one KV write.
 * In-memory Maps stay authoritative for reads / reload.
 */
async function persistEntities(): Promise<void> {
  return scheduleDebouncedPersist('entities')
}

async function persistSanctuary(): Promise<void> {
  return scheduleDebouncedPersist('sanctuary')
}

async function persistPinnedPosts(): Promise<void> {
  return scheduleDebouncedPersist('pinned')
}

async function cancelPendingPersists(): Promise<void> {
  if (entitiesPersistTimer) {
    clearTimeout(entitiesPersistTimer)
    entitiesPersistTimer = null
  }
  if (sanctuaryPersistTimer) {
    clearTimeout(sanctuaryPersistTimer)
    sanctuaryPersistTimer = null
  }
  if (pinnedPersistTimer) {
    clearTimeout(pinnedPersistTimer)
    pinnedPersistTimer = null
  }
  const entityWaiters = entitiesPersistWaiters
  entitiesPersistWaiters = []
  for (const waiter of entityWaiters) waiter.resolve()
  const sanctuaryWaiters = sanctuaryPersistWaiters
  sanctuaryPersistWaiters = []
  for (const waiter of sanctuaryWaiters) waiter.resolve()
  const pinnedWaiters = pinnedPersistWaiters
  pinnedPersistWaiters = []
  for (const waiter of pinnedWaiters) waiter.resolve()
}

/**
 * Force any pending debounced KV writes. Call on AppState
 * background/inactive so task-kill after a signal does not drop state.
 */
export async function flushPendingPersists(): Promise<void> {
  const tasks: Promise<void>[] = []
  if (entitiesPersistTimer || entitiesPersistWaiters.length > 0) {
    if (entitiesPersistTimer) {
      clearTimeout(entitiesPersistTimer)
      entitiesPersistTimer = null
    }
    tasks.push(flushPersistEntities())
  }
  if (sanctuaryPersistTimer || sanctuaryPersistWaiters.length > 0) {
    if (sanctuaryPersistTimer) {
      clearTimeout(sanctuaryPersistTimer)
      sanctuaryPersistTimer = null
    }
    tasks.push(flushPersistSanctuary())
  }
  if (pinnedPersistTimer || pinnedPersistWaiters.length > 0) {
    if (pinnedPersistTimer) {
      clearTimeout(pinnedPersistTimer)
      pinnedPersistTimer = null
    }
    tasks.push(flushPersistPinnedPosts())
  }
  tasks.push(flushPenaltyLogPersists())
  if (tasks.length === 0) return
  await Promise.all(tasks)
}

async function deleteEntity(
  _db: NoiseDatabase,
  entityId: string,
): Promise<void> {
  await loadStore()
  if (!entities.delete(entityId)) return
  await persistEntities()
}

async function hydrateSanctuaryCache(db: NoiseDatabase): Promise<void> {
  if (sanctuaryHydrated) return
  const rows = await readAllSanctuary(db)
  sanctuaryCache = new Set(rows.map(row => row.did))
  sanctuaryHydrated = true
}

async function hydratePinnedPosts(_db: NoiseDatabase): Promise<void> {
  if (pinnedPostsHydrated) return
  await loadStore()
  pinnedPostsHydrated = true
}

async function readSanctuary(
  _db: NoiseDatabase,
  dids: string[],
): Promise<SanctuaryEntity[]> {
  await loadStore()
  return dids.flatMap(did => {
    const row = sanctuary.get(did)
    return row ? [row] : []
  })
}

async function readAllSanctuary(
  _db: NoiseDatabase,
): Promise<SanctuaryEntity[]> {
  await loadStore()
  return [...sanctuary.values()]
}

async function writeSanctuary(
  _db: NoiseDatabase,
  row: SanctuaryEntity,
): Promise<void> {
  await loadStore()
  sanctuary.set(row.did, row)
  sanctuaryCache.add(row.did)
  await persistSanctuary()
}

async function deleteSanctuary(_db: NoiseDatabase, did: string): Promise<void> {
  await loadStore()
  sanctuary.delete(did)
  sanctuaryCache.delete(did)
  await persistSanctuary()
}

async function collectGraphDids(
  fetchGraph: BokehGraphFetcher,
  actor: string,
  kind: 'follows' | 'followers',
): Promise<GraphFetchResult> {
  const dids = new Set<string>()
  let cursor: string | undefined
  try {
    for (let page = 0; page < SANCTUARY_SYNC_PAGES; page += 1) {
      const pageResult = await fetchGraph(kind, actor, cursor)
      for (const did of pageResult.dids) {
        dids.add(did)
      }
      cursor = pageResult.cursor
      if (!cursor) {
        return {dids, complete: true}
      }
    }
    // Page cap reached while more results remain — treat as incomplete.
    return {dids, complete: false}
  } catch {
    return {dids, complete: false}
  }
}

/**
 * Test-only: clear in-memory + persisted noise/sanctuary state.
 * Guarded so production bundles never rely on this as a public reset API.
 * Prefer `resetAllPenalties()` for user-facing penalty clears.
 */
export async function __resetBokehStoreForTests(): Promise<void> {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetBokehStoreForTests is only available when NODE_ENV=test',
    )
  }
  await cancelPendingPersists()
  clearInMemoryNoiseState()
  maxPenaltyEntities = DEFAULT_MAX_PENALTY_ENTITIES
  const store = requireKvStore()
  const keys = [
    bokehStorageKey(accountScope, 'noise_entities'),
    bokehStorageKey(accountScope, 'sanctuary_entities'),
    bokehStorageKey(accountScope, 'pinned_posts'),
    legacyBokehStorageKey('noise_entities'),
    legacyBokehStorageKey('sanctuary_entities'),
    legacyBokehStorageKey('pinned_posts'),
  ].filter((key): key is string => Boolean(key))
  await Promise.all([...new Set(keys)].map(key => store.removeItem(key)))
  accountScope = createUnsetScope()
  await __resetPenaltyLogForTests()
}

/**
 * Test-only: lower the entity cap so purge behavior can be asserted quickly.
 */
export function __setMaxPenaltyEntitiesForTests(max: number): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__setMaxPenaltyEntitiesForTests is only available when NODE_ENV=test',
    )
  }
  maxPenaltyEntities = Math.max(1, Math.floor(max))
}

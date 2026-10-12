const STORE_KEY = 'bokehsky.penalty_events'
const MAX_EVENTS = 100
const PERSIST_DEBOUNCE_MS = 300
/** Merge successive flicks for the same DID within this window. */
const FLICK_COALESCE_MS = 2000

type PenaltyLogKvStore = {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export type BokehPenaltyAction =
  | 'flick'
  | 'quick_exit'
  | 'manual'
  | 'like'
  | 'repost'
  | 'quote'
  | 'reply'
  | 'deep_read'
  | 'double_take'
  | 'mute'
  | 'block'
  | 'keep'
  | 'pin'
  | 'unpin'
  | 'reset'
  | 'stage_nudge'

export type BokehPenaltyEvent = {
  id: string
  timestamp: number
  did: string
  action: BokehPenaltyAction
  delta: number
  newScore: number
  postUri?: string
}

type AppendInput = {
  did: string
  action: BokehPenaltyAction
  delta: number
  newScore: number
  postUri?: string
  timestamp?: number
}

let kvStore: PenaltyLogKvStore | null = null
let events: BokehPenaltyEvent[] = []
let hydrated = false
let seq = 0
let persistTimer: ReturnType<typeof setTimeout> | null = null
let persistWaiters: Array<{
  resolve: () => void
  reject: (error: unknown) => void
}> = []

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/**
 * Share the host KV backend already configured for the noise database.
 * Call after `configureBokehKvStore`.
 */
export function bindPenaltyLogKvStore(store: PenaltyLogKvStore): void {
  kvStore = store
}

function requireStore(): PenaltyLogKvStore {
  if (!kvStore) {
    throw new Error(
      'Penalty log KV is not bound. Call bindPenaltyLogKvStore() after configureBokehKvStore().',
    )
  }
  return kvStore
}

function nextId(timestamp: number): string {
  seq += 1
  return `${timestamp}-${seq}`
}

async function hydrate(): Promise<void> {
  if (hydrated) return
  const raw = await requireStore().getItem(STORE_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        events = parsed
          .filter(isPenaltyEvent)
          .slice(0, MAX_EVENTS)
      }
    } catch {
      events = []
    }
  }
  hydrated = true
  emit()
}

function isPenaltyEvent(value: unknown): value is BokehPenaltyEvent {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<BokehPenaltyEvent>
  return (
    typeof row.id === 'string' &&
    typeof row.timestamp === 'number' &&
    typeof row.did === 'string' &&
    typeof row.action === 'string' &&
    typeof row.delta === 'number' &&
    typeof row.newScore === 'number'
  )
}

function schedulePersist(): Promise<void> {
  return new Promise((resolve, reject) => {
    persistWaiters.push({resolve, reject})
    if (persistTimer) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => {
      persistTimer = null
      void flushPersist()
    }, PERSIST_DEBOUNCE_MS)
  })
}

async function flushPersist(): Promise<void> {
  const waiters = persistWaiters
  persistWaiters = []
  try {
    await requireStore().setItem(STORE_KEY, JSON.stringify(events))
    for (const waiter of waiters) waiter.resolve()
  } catch (error) {
    for (const waiter of waiters) waiter.reject(error)
    throw error
  }
}

export async function flushPenaltyLogPersists(): Promise<void> {
  if (persistTimer || persistWaiters.length > 0) {
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    await flushPersist()
  }
}

export function subscribePenaltyLog(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange)
  return () => {
    listeners.delete(onStoreChange)
  }
}

export function getPenaltyEventsSnapshot(): BokehPenaltyEvent[] {
  return events
}

export async function listPenaltyEvents(): Promise<BokehPenaltyEvent[]> {
  await hydrate()
  return [...events]
}

/**
 * Newest-first ring buffer. Flicks for the same DID within FLICK_COALESCE_MS
 * merge into the latest flick entry instead of creating another row.
 */
export async function appendPenaltyEvent(
  input: AppendInput,
): Promise<BokehPenaltyEvent | null> {
  if (!input.did) return null
  await hydrate()
  const timestamp = input.timestamp ?? Date.now()

  if (input.action === 'flick' && events.length > 0) {
    const head = events[0]
    if (
      head.action === 'flick' &&
      head.did === input.did &&
      timestamp - head.timestamp <= FLICK_COALESCE_MS
    ) {
      const merged: BokehPenaltyEvent = {
        ...head,
        timestamp,
        delta: head.delta + input.delta,
        newScore: input.newScore,
        postUri: input.postUri ?? head.postUri,
      }
      events = [merged, ...events.slice(1)]
      emit()
      void schedulePersist()
      return merged
    }
  }

  const event: BokehPenaltyEvent = {
    id: nextId(timestamp),
    timestamp,
    did: input.did,
    action: input.action,
    delta: input.delta,
    newScore: Math.max(0, input.newScore),
    ...(input.postUri ? {postUri: input.postUri} : {}),
  }
  events = [event, ...events].slice(0, MAX_EVENTS)
  emit()
  void schedulePersist()
  return event
}

export async function __resetPenaltyLogForTests(): Promise<void> {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetPenaltyLogForTests is only available when NODE_ENV=test',
    )
  }
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  const waiters = persistWaiters
  persistWaiters = []
  for (const waiter of waiters) waiter.resolve()
  events = []
  hydrated = false
  seq = 0
  if (kvStore) {
    await kvStore.removeItem(STORE_KEY)
  }
  emit()
}

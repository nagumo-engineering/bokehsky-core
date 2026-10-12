import {sumPenalties, type SignalTarget} from './targets'

type PenaltyStoreState = {
  penalties: Map<string, number>
  sanctuary: Set<string>
  pinnedPostUris: Set<string>
  pulseUris: Set<string>
  debugDeltas: Map<string, number>
  viewerDid: string | undefined
}

const EMPTY_MAP = new Map<string, number>()
const EMPTY_SET = new Set<string>()

let state: PenaltyStoreState = {
  penalties: EMPTY_MAP,
  sanctuary: EMPTY_SET,
  pinnedPostUris: EMPTY_SET,
  pulseUris: EMPTY_SET,
  debugDeltas: EMPTY_MAP,
  viewerDid: undefined,
}

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribePenaltyStore(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange)
  return () => {
    listeners.delete(onStoreChange)
  }
}

export function getPenaltyStoreState(): PenaltyStoreState {
  return state
}

export function setPenaltyViewerDid(viewerDid: string | undefined) {
  if (state.viewerDid === viewerDid) return
  state = {...state, viewerDid}
  emit()
}

export function replacePenalties(penalties: Map<string, number>) {
  state = {...state, penalties}
  emit()
}

/**
 * Optimistic in-memory score bump so stage dots / blur update before the
 * debounced persistence reload finishes (pass-through feedback).
 */
export function patchPenalties(
  deltas: ReadonlyArray<{entityId: string; delta: number; cap?: number}>,
) {
  if (deltas.length === 0) return
  const next = new Map(state.penalties)
  let changed = false
  for (const {entityId, delta, cap} of deltas) {
    if (!entityId || !Number.isFinite(delta) || delta === 0) continue
    const uncapped = (next.get(entityId) ?? 0) + delta
    const value =
      cap === undefined ? uncapped : Math.min(cap, Math.max(0, uncapped))
    if (value <= 0) {
      if (next.delete(entityId)) changed = true
    } else if (next.get(entityId) !== value) {
      next.set(entityId, value)
      changed = true
    }
  }
  if (!changed) return
  state = {...state, penalties: next}
  emit()
}

export function replaceSanctuary(sanctuary: Set<string>) {
  state = {...state, sanctuary}
  emit()
}

/**
 * Optimistic sanctuary membership so Keep / Remove update badges before reload.
 */
export function patchSanctuaryAdd(did: string) {
  if (!did || state.sanctuary.has(did)) return
  const next = new Set(state.sanctuary)
  next.add(did)
  state = {...state, sanctuary: next}
  emit()
}

export function patchSanctuaryRemove(did: string) {
  if (!did || !state.sanctuary.has(did)) return
  const next = new Set(state.sanctuary)
  next.delete(did)
  state = {...state, sanctuary: next}
  emit()
}

export function replacePinnedPosts(pinnedPostUris: Set<string>) {
  state = {...state, pinnedPostUris}
  emit()
}

/** Optimistic Quick Keep pin so blur clears before coalesced reload. */
export function patchPinnedAdd(postUri: string) {
  if (!postUri || state.pinnedPostUris.has(postUri)) return
  const next = new Set(state.pinnedPostUris)
  next.add(postUri)
  state = {...state, pinnedPostUris: next}
  emit()
}

export function patchPinnedRemove(postUri: string) {
  if (!postUri || !state.pinnedPostUris.has(postUri)) return
  const next = new Set(state.pinnedPostUris)
  next.delete(postUri)
  state = {...state, pinnedPostUris: next}
  emit()
}

export function setPulseUris(pulseUris: Set<string>) {
  state = {...state, pulseUris}
  emit()
}

export function setDebugDeltas(debugDeltas: Map<string, number>) {
  state = {...state, debugDeltas}
  emit()
}

export function patchDebugDelta(did: string, delta: number) {
  if (!did || !Number.isFinite(delta) || delta === 0) return
  const next = new Map(state.debugDeltas)
  const value = Math.max(0, (next.get(did) ?? 0) + delta)
  if (value <= 0) {
    next.delete(did)
  } else {
    next.set(did, value)
  }
  state = {...state, debugDeltas: next}
  emit()
}

export function clearDebugDelta(did: string) {
  if (!state.debugDeltas.has(did)) return
  const next = new Map(state.debugDeltas)
  next.delete(did)
  state = {...state, debugDeltas: next}
  emit()
}

export function clearAllDebugDeltas() {
  if (state.debugDeltas.size === 0) return
  state = {...state, debugDeltas: EMPTY_MAP}
  emit()
}

/**
 * Live penalty score for a feed target. Snapshot is a number so React only
 * re-renders subscribers whose computed score actually changed.
 */
export function getTargetPenaltyScore(target: SignalTarget): number {
  if (!target?.authorDid) return 0
  const s = state
  const base = sumPenalties(s.penalties, target, {
    viewerDid: s.viewerDid,
    sanctuary: s.sanctuary,
    pinnedPostUris: s.pinnedPostUris,
  })
  const extra = s.debugDeltas.get(target.authorDid) ?? 0
  return Math.max(0, base + extra)
}

/** Test-only: wipe the in-memory penalty store without touching AsyncStorage. */
export function __resetPenaltyStoreForTests(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetPenaltyStoreForTests is only available when NODE_ENV=test',
    )
  }
  listeners.clear()
  state = {
    penalties: EMPTY_MAP,
    sanctuary: EMPTY_SET,
    pinnedPostUris: EMPTY_SET,
    pulseUris: EMPTY_SET,
    debugDeltas: EMPTY_MAP,
    viewerDid: undefined,
  }
}

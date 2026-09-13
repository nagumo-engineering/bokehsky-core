import {sumPenalties, type SignalTarget} from './targets'

type PenaltyStoreState = {
  penalties: Map<string, number>
  sanctuary: Set<string>
  pulseUris: Set<string>
  debugDeltas: Map<string, number>
  viewerDid: string | undefined
}

const EMPTY_MAP = new Map<string, number>()
const EMPTY_SET = new Set<string>()

let state: PenaltyStoreState = {
  penalties: EMPTY_MAP,
  sanctuary: EMPTY_SET,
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

export function replaceSanctuary(sanctuary: Set<string>) {
  state = {...state, sanctuary}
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
    pulseUris: EMPTY_SET,
    debugDeltas: EMPTY_MAP,
    viewerDid: undefined,
  }
}

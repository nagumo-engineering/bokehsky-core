import {useRef, useSyncExternalStore} from 'react'
import {
  getMotionHud,
  getPenaltyEventsSnapshot,
  getPenaltyStoreState,
  getTargetPenaltyScore,
  listPenaltyEvents,
  penaltyToStage,
  subscribeMotionHud,
  subscribePenaltyLog,
  subscribePenaltyStore,
  type BokehPenaltyEvent,
  type BokehStage,
  type SignalTarget,
} from '@bokehsky/core'

/** No-op subscribe for Master OFF — avoids penalty-store fanout per cell. */
const subscribeNoop = () => () => {}

export function useTargetPenaltyScore(
  target: SignalTarget,
  active = true,
): number {
  const targetRef = useRef(target)
  targetRef.current = target
  const activeRef = useRef(active)
  activeRef.current = active
  return useSyncExternalStore(
    active ? subscribePenaltyStore : subscribeNoop,
    () =>
      activeRef.current ? getTargetPenaltyScore(targetRef.current) : 0,
    () => 0,
  )
}

export function useTargetStage(
  target: SignalTarget,
  active = true,
): BokehStage {
  return penaltyToStage(useTargetPenaltyScore(target, active))
}

export function useIsPulsing(postUri: string, active = true): boolean {
  const uriRef = useRef(postUri)
  uriRef.current = postUri
  const activeRef = useRef(active)
  activeRef.current = active
  return useSyncExternalStore(
    active ? subscribePenaltyStore : subscribeNoop,
    () => {
      if (!activeRef.current) return false
      const uri = uriRef.current
      if (!uri) return false
      return getPenaltyStoreState().pulseUris.has(uri)
    },
    () => false,
  )
}

export function useIsProtectedDid(did: string, active = true): boolean {
  const didRef = useRef(did)
  didRef.current = did
  const activeRef = useRef(active)
  activeRef.current = active
  return useSyncExternalStore(
    active ? subscribePenaltyStore : subscribeNoop,
    () => {
      if (!activeRef.current) return false
      const id = didRef.current
      if (!id) return false
      return getPenaltyStoreState().sanctuary.has(id)
    },
    () => false,
  )
}

export function useIsPinnedUri(uri: string, active = true): boolean {
  const uriRef = useRef(uri)
  uriRef.current = uri
  const activeRef = useRef(active)
  activeRef.current = active
  return useSyncExternalStore(
    active ? subscribePenaltyStore : subscribeNoop,
    () => {
      if (!activeRef.current) return false
      const id = uriRef.current
      if (!id) return false
      return getPenaltyStoreState().pinnedPostUris.has(id)
    },
    () => false,
  )
}

export function useIsDeepReadPending(postUri: string): boolean {
  const uriRef = useRef(postUri)
  uriRef.current = postUri
  return useSyncExternalStore(
    subscribeMotionHud,
    () => {
      const uri = uriRef.current
      const hud = getMotionHud()
      if (!uri || !hud.centeredUri) return false
      return hud.deepReadPending && hud.centeredUri === uri
    },
    () => false,
  )
}

/**
 * Newest-first activity log. Hydrate via `listPenaltyEvents()` once at boot
 * (Provider) so the snapshot is non-empty when subscribers mount.
 */
export function usePenaltyEventLog(): BokehPenaltyEvent[] {
  return useSyncExternalStore(
    subscribePenaltyLog,
    getPenaltyEventsSnapshot,
    () => [],
  )
}

export {listPenaltyEvents}

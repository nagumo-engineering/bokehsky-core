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

export function useTargetPenaltyScore(target: SignalTarget): number {
  const targetRef = useRef(target)
  targetRef.current = target
  return useSyncExternalStore(
    subscribePenaltyStore,
    () => getTargetPenaltyScore(targetRef.current),
    () => 0,
  )
}

export function useTargetStage(target: SignalTarget): BokehStage {
  return penaltyToStage(useTargetPenaltyScore(target))
}

export function useIsPulsing(postUri: string): boolean {
  const uriRef = useRef(postUri)
  uriRef.current = postUri
  return useSyncExternalStore(
    subscribePenaltyStore,
    () => {
      const uri = uriRef.current
      if (!uri) return false
      return getPenaltyStoreState().pulseUris.has(uri)
    },
    () => false,
  )
}

export function useIsProtectedDid(did: string): boolean {
  const didRef = useRef(did)
  didRef.current = did
  return useSyncExternalStore(
    subscribePenaltyStore,
    () => {
      const id = didRef.current
      if (!id) return false
      return getPenaltyStoreState().sanctuary.has(id)
    },
    () => false,
  )
}

export function useIsPinnedUri(uri: string): boolean {
  const uriRef = useRef(uri)
  uriRef.current = uri
  return useSyncExternalStore(
    subscribePenaltyStore,
    () => {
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

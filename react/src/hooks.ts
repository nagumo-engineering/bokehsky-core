import {useRef, useSyncExternalStore} from 'react'
import {
  getMotionHud,
  getPenaltyStoreState,
  getTargetPenaltyScore,
  penaltyToStage,
  subscribeMotionHud,
  subscribePenaltyStore,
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

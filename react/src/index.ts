export type {
  BokehConfigApi,
  BokehHapticStrength,
  BokehLogger,
  BokehPersistence,
  NegativeSignalReason,
} from './types'
export {
  BokehProvider,
  useBokeh,
  type BokehContextValue,
  type BokehProviderProps,
} from './BokehProvider'
export {
  useIsDeepReadPending,
  useIsProtectedDid,
  useIsPulsing,
  useTargetPenaltyScore,
  useTargetStage,
} from './hooks'
export {
  BokehImageBlurProvider,
  useBokehImageBlurRadius,
} from './BokehVisual'
export {
  BokehMotionActionsProvider,
  useBokehMotionActions,
  type BokehMotionActions,
} from './motionActions'

export {
  useMotionSensor,
  DEEP_READ_MS,
  PENDING_FLICK_MS,
  DOUBLE_TAKE_MS,
  INERTIA_VELOCITY_PX_MS,
  BOUNCE_LOCK_Y,
  STILL_VELOCITY_PX_MS,
  type MotionSensorApi,
  type MotionSensorOptions,
  type BokehStage,
  type MotionHudState,
} from './useMotionSensor'

export {useBokehPersistLifecycle} from './useBokehPersistLifecycle'

/** Portable UI shells — import from `@bokehsky/react/ui` to avoid RN type coupling on hosts. */
export type {}

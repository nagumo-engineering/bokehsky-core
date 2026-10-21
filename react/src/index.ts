export type {
  BokehConfigApi,
  BokehHapticStrength,
  BokehLogger,
  BokehPersistence,
  NegativeSignalReason,
} from './types'
export {
  emitBokehFeedback,
  subscribeBokehFeedback,
  type BokehFeedbackEvent,
  type BokehFeedbackKind,
  type BokehFeedbackPlacement,
} from './feedbackEvents'
export {
  emitBokehLiveStatus,
  subscribeBokehLiveStatus,
  type BokehLiveStatusKind,
} from './liveStatusEvents'
export {
  acknowledgeBokehInterest,
  registerBokehInterestHandler,
} from './interestEvents'
export {
  BokehProvider,
  useBokeh,
  type BokehContextValue,
  type BokehFeedbackOptions,
  type BokehFocusLedgerEntry,
  type BokehKeepOptions,
  type BokehProviderProps,
} from './BokehProvider'
export {
  DEFAULT_BOKEH_UI_COPY,
  resolveBokehUiCopy,
  type BokehUiCopy,
} from './uiCopy'
export {
  useIsDeepReadPending,
  listPenaltyEvents,
  useIsPinnedUri,
  useIsProtectedDid,
  usePenaltyEventLog,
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
  BokehFeedBridge,
  useBokehMotion,
  type BokehFeedBridgeHost,
  type BokehFeedBridgeScrollHandlers,
  type BokehFeedBridgeScrollProviderProps,
  type BokehFeedBridgeErrorBoundaryProps,
} from './BokehFeedBridge'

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

export {
  useBokehPersistLifecycle,
  type BokehPersistLifecycleOptions,
} from './useBokehPersistLifecycle'

/** Portable UI shells — import from `@bokehsky/react/ui` to avoid RN type coupling on hosts. */
export type {}

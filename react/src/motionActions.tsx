import {createContext, useContext} from 'react'
import {type SignalTarget} from '@bokehsky/core'

import {acknowledgeBokehInterest} from './interestEvents'

export type BokehMotionActions = {
  acknowledgeInterest: (target: SignalTarget) => void
}

const MOTION_ACTIONS_UNSET = Symbol('bokeh.motionActions.unset')

type BokehMotionActionsValue = BokehMotionActions & {
  [MOTION_ACTIONS_UNSET]?: true
}

const noopActions: BokehMotionActionsValue = {
  acknowledgeInterest: target => {
    acknowledgeBokehInterest(target)
  },
  [MOTION_ACTIONS_UNSET]: true,
}

const BokehMotionActionsContext =
  createContext<BokehMotionActionsValue>(noopActions)
BokehMotionActionsContext.displayName = 'BokehMotionActionsContext'

export function BokehMotionActionsProvider({
  value,
  children,
}: {
  value: BokehMotionActions
  children: React.ReactNode
}) {
  return (
    <BokehMotionActionsContext.Provider value={value}>
      {children}
    </BokehMotionActionsContext.Provider>
  )
}

let warnedMissingMotionActions = false

export function useBokehMotionActions(): BokehMotionActions {
  const value = useContext(BokehMotionActionsContext)
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    value[MOTION_ACTIONS_UNSET] &&
    !warnedMissingMotionActions
  ) {
    warnedMissingMotionActions = true
    console.error(
      '[bokeh] useBokehMotionActions() outside BokehMotionActionsProvider — acknowledgeInterest is a no-op.',
    )
  }
  return value
}

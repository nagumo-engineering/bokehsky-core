import {createContext, useContext} from 'react'
import {type SignalTarget} from '@bokehsky/core'

export type BokehMotionActions = {
  acknowledgeInterest: (target: SignalTarget) => void
}

const noopActions: BokehMotionActions = {
  acknowledgeInterest: () => {},
}

const BokehMotionActionsContext =
  createContext<BokehMotionActions>(noopActions)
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

export function useBokehMotionActions(): BokehMotionActions {
  return useContext(BokehMotionActionsContext)
}

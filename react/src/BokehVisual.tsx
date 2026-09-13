import {createContext, useContext} from 'react'

const BokehImageBlurContext = createContext(0)
BokehImageBlurContext.displayName = 'BokehImageBlurContext'

export function BokehImageBlurProvider({
  blurRadius,
  children,
}: {
  blurRadius: number
  children: React.ReactNode
}) {
  return (
    <BokehImageBlurContext.Provider value={blurRadius}>
      {children}
    </BokehImageBlurContext.Provider>
  )
}

export function useBokehImageBlurRadius() {
  return useContext(BokehImageBlurContext)
}

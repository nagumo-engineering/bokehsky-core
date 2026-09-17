import {createContext, useContext} from 'react'

type BokehImageBlurValue = {
  radius: number
  /** False only for the createContext default (no Provider). */
  provided: boolean
}

const defaultBlurValue: BokehImageBlurValue = {radius: 0, provided: false}

const BokehImageBlurContext = createContext(defaultBlurValue)
BokehImageBlurContext.displayName = 'BokehImageBlurContext'

export function BokehImageBlurProvider({
  blurRadius,
  children,
}: {
  blurRadius: number
  children: React.ReactNode
}) {
  return (
    <BokehImageBlurContext.Provider
      value={{radius: blurRadius, provided: true}}>
      {children}
    </BokehImageBlurContext.Provider>
  )
}

let warnedMissingBlurProvider = false

export function useBokehImageBlurRadius() {
  const value = useContext(BokehImageBlurContext)
  if (
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    !value.provided &&
    !warnedMissingBlurProvider
  ) {
    warnedMissingBlurProvider = true
    console.warn(
      '[bokeh] useBokehImageBlurRadius() outside BokehImageBlurProvider — blur stays 0. Confirm host re-exports the same Context module as the shell.',
    )
  }
  return value.radius
}

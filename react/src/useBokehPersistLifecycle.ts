import {useEffect} from 'react'
import {AppState, type AppStateStatus, Platform} from 'react-native'

/**
 * Flushes debounced Bokeh persistence when the app backgrounds or the web
 * document hides — so task-kill / tab close does not drop in-memory scores.
 */
export function useBokehPersistLifecycle(flush: () => Promise<void>): void {
  useEffect(() => {
    const runFlush = () => {
      void flush().catch(() => {
        // Best-effort; never crash the shell on flush failure.
      })
    }

    const onAppState = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        runFlush()
      }
    }
    const appSub = AppState.addEventListener('change', onAppState)

    let removeWeb: (() => void) | undefined
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onPageHide = () => runFlush()
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
          runFlush()
        }
      }
      window.addEventListener('pagehide', onPageHide)
      document.addEventListener('visibilitychange', onVisibility)
      removeWeb = () => {
        window.removeEventListener('pagehide', onPageHide)
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }

    return () => {
      appSub.remove()
      removeWeb?.()
    }
  }, [flush])
}

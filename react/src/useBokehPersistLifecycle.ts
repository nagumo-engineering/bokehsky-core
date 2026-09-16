import {useEffect, useRef} from 'react'
import {AppState, type AppStateStatus, Platform} from 'react-native'

const DEFAULT_MAX_RETRIES = 2
const RETRY_DELAY_MS = 40

export type BokehPersistLifecycleOptions = {
  /**
   * Called after each failed flush attempt (including the final failure).
   * Hosts should log here — never throw from this callback.
   */
  onError?: (error: unknown, attempt: number) => void
  /** Extra attempts after the first failure. Default 2 (3 total tries). */
  maxRetries?: number
}

/**
 * Flushes debounced Bokeh persistence when the app backgrounds or the web
 * document hides. Retries on failure and surfaces errors via `onError`
 * instead of silently swallowing them.
 *
 * Prefer a synchronous KV backend (e.g. MMKV) so each flush attempt completes
 * before the process is suspended.
 */
export function useBokehPersistLifecycle(
  flush: () => Promise<void>,
  options?: BokehPersistLifecycleOptions,
): void {
  const flushRef = useRef(flush)
  const optionsRef = useRef(options)
  flushRef.current = flush
  optionsRef.current = options

  useEffect(() => {
    let disposed = false

    const runFlush = async () => {
      const maxRetries = optionsRef.current?.maxRetries ?? DEFAULT_MAX_RETRIES
      let attempt = 0
      while (!disposed) {
        try {
          await flushRef.current()
          return
        } catch (error) {
          attempt += 1
          try {
            optionsRef.current?.onError?.(error, attempt)
          } catch {
            // Host logging must never break the shell.
          }
          if (attempt > maxRetries) {
            if (typeof __DEV__ !== 'undefined' && __DEV__) {
              console.warn(
                '[bokeh] persist flush failed after retries',
                error,
              )
            }
            return
          }
          await new Promise<void>(resolve =>
            setTimeout(resolve, RETRY_DELAY_MS * attempt),
          )
        }
      }
    }

    const onAppState = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        void runFlush()
      }
    }
    const appSub = AppState.addEventListener('change', onAppState)

    let removeWeb: (() => void) | undefined
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onPageHide = () => {
        void runFlush()
      }
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
          void runFlush()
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
      disposed = true
      appSub.remove()
      removeWeb?.()
      void runFlush()
    }
  }, [])
}

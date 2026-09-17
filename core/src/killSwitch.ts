/**
 * Process-lifetime kill switch for Bokeh chrome / motion.
 * Hosts trip this from ErrorBoundaries; until process restart, render plain UI.
 */
let killed = false

type KillLogger = {
  warn?: (message: string, meta?: Record<string, unknown>) => void
  error?: (message: string, meta?: Record<string, unknown>) => void
}

let killLogger: KillLogger = {}

export function configureBokehKillSwitchLogger(logger: KillLogger): void {
  killLogger = logger
}

export function isBokehRuntimeKilled(): boolean {
  return killed
}

export function killBokehRuntime(reason: string): void {
  if (killed) return
  killed = true
  const meta = {reason}
  const message = 'bokeh: runtime kill switch engaged'
  if (killLogger.error) {
    killLogger.error(message, meta)
  } else if (killLogger.warn) {
    killLogger.warn(message, meta)
  }
}

/** Test-only reset so suites can re-enable Bokeh after a kill. */
export function __resetBokehKillSwitchForTests(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetBokehKillSwitchForTests is only available when NODE_ENV=test',
    )
  }
  killed = false
}

/**
 * Brief suppress window so shell-level engage capture ignores intentional
 * chrome (post options menu, stage stepper) without per-leaf hooks.
 */
let suppressUntil = 0

export function suppressBokehEngage(ms = 700): void {
  const until = Date.now() + ms
  if (until > suppressUntil) suppressUntil = until
}

export function isBokehEngageSuppressed(): boolean {
  return Date.now() < suppressUntil
}

/** Test-only: clear the suppress window between suites. */
export function __resetEngageGateForTests(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetEngageGateForTests is only available when NODE_ENV=test',
    )
  }
  suppressUntil = 0
}

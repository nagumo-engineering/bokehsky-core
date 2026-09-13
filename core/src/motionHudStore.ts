export type MotionHudState = {
  centeredUri: string | null
  deepReadPending: boolean
}

const listeners = new Set<() => void>()

let hud: MotionHudState = {
  centeredUri: null,
  deepReadPending: false,
}

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeMotionHud(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange)
  return () => {
    listeners.delete(onStoreChange)
  }
}

export function getMotionHud(): MotionHudState {
  return hud
}

export function setMotionHud(next: MotionHudState) {
  if (
    next.centeredUri === hud.centeredUri &&
    next.deepReadPending === hud.deepReadPending
  ) {
    return
  }
  hud = next
  emit()
}

export function resetMotionHud() {
  setMotionHud({centeredUri: null, deepReadPending: false})
}

/** Test-only: clear HUD listeners/state between suites. */
export function __resetMotionHudForTests(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      '__resetMotionHudForTests is only available when NODE_ENV=test',
    )
  }
  hud = {centeredUri: null, deepReadPending: false}
  listeners.clear()
}

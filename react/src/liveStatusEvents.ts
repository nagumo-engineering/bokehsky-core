/**
 * Lightweight pulse bus for the chrome live-status dot.
 * Independent of score-chip HUD; listeners animate on the UI thread.
 */

export type BokehLiveStatusKind = 'sense' | 'penalty'

type Listener = (kind: BokehLiveStatusKind) => void

const listeners = new Set<Listener>()

export function emitBokehLiveStatus(kind: BokehLiveStatusKind): void {
  for (const listener of listeners) {
    listener(kind)
  }
}

export function subscribeBokehLiveStatus(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

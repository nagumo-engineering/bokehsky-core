/**
 * Single-channel feedback bus for the feed overlay host.
 * One active event at a time (last-write wins) — no per-cell mounts.
 */

export type BokehFeedbackPlacement = 'edge' | 'badge'

export type BokehFeedbackEvent = {
  id: number
  /** +1 deepen / pass-through, -1 focus step down. */
  sign: 1 | -1
  placement: BokehFeedbackPlacement
  /** Optional screen/local coords for badge-adjacent float. */
  x?: number
  y?: number
}

type Listener = (event: BokehFeedbackEvent) => void

let seq = 0
const listeners = new Set<Listener>()

export function emitBokehFeedback(
  partial: Omit<BokehFeedbackEvent, 'id'>,
): BokehFeedbackEvent {
  const event: BokehFeedbackEvent = {
    id: ++seq,
    sign: partial.sign,
    placement: partial.placement,
    x: partial.x,
    y: partial.y,
  }
  for (const listener of listeners) {
    listener(event)
  }
  return event
}

export function subscribeBokehFeedback(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

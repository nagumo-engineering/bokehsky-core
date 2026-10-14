/**
 * Single-channel feedback bus for the feed overlay host.
 * One active event at a time (last-write wins) — no per-cell mounts.
 */

/** `edgeTop` = viewport header boundary; `edge` = legacy top-right; `badge` = badge column. */
export type BokehFeedbackPlacement = 'edge' | 'edgeTop' | 'badge'

export type BokehFeedbackKind = 'step' | 'keep'

export type BokehFeedbackEvent = {
  id: number
  /** -1 = defocus / pass-through, +1 = focus restore. */
  sign: 1 | -1
  placement: BokehFeedbackPlacement
  /** Visual glyph: stage stepper +/- or Keep shield. Defaults to step. */
  kind: BokehFeedbackKind
  /**
   * Ledger delta when this flash confirms a score write.
   * Internal sign: positive = defocus penalty applied.
   */
  delta?: number
  /**
   * Action key for chip copy (`flick`, `fast_skip`, `quick_exit`, …).
   * Plain-string labels are resolved by the host / `formatFeedbackChipLabel`.
   */
  action?: string
  /** Optional screen/local coords for badge-adjacent float. */
  x?: number
  y?: number
}

type Listener = (event: BokehFeedbackEvent) => void

let seq = 0
const listeners = new Set<Listener>()

export function emitBokehFeedback(
  partial: Omit<BokehFeedbackEvent, 'id' | 'kind'> & {
    kind?: BokehFeedbackKind
  },
): BokehFeedbackEvent {
  const event: BokehFeedbackEvent = {
    id: ++seq,
    sign: partial.sign,
    placement: partial.placement,
    kind: partial.kind ?? 'step',
    delta: partial.delta,
    action: partial.action,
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

/**
 * Cross-tree interest acknowledgements for pending flick cancel.
 * Feed Bridge Context is unavailable on PostThread; this bus lets
 * `useBokehQuickExit` reach the live motion sensor anyway.
 */

import {type SignalTarget} from '@bokehsky/core'

type InterestHandler = (target: SignalTarget) => void

const handlers = new Set<InterestHandler>()

export function registerBokehInterestHandler(
  handler: InterestHandler,
): () => void {
  handlers.add(handler)
  return () => {
    handlers.delete(handler)
  }
}

/**
 * Cancel pending flick / double-take for this post across all live sensors.
 * Safe when no feed is mounted (no-op).
 */
export function acknowledgeBokehInterest(target: SignalTarget): void {
  if (!target.postUri) return
  for (const handler of handlers) {
    handler(target)
  }
}

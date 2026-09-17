/**
 * Session-scoped cache of posts the viewer has temporarily revealed.
 * Survives list cell recycle/remount; cleared when penalty increases.
 * Bounded FIFO (insertion order) so long sessions cannot grow unboundedly.
 */

const MAX_REVEALED = 500

const revealedUris = new Set<string>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeRevealedCache(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange)
  return () => {
    listeners.delete(onStoreChange)
  }
}

export function isPostRevealed(uri: string): boolean {
  return Boolean(uri) && revealedUris.has(uri)
}

export function markPostRevealed(uri: string): void {
  if (!uri) return
  if (revealedUris.has(uri)) {
    /*
     * Refresh insertion order: delete + re-add so a re-reveal of an existing
     * URI is treated as most-recent (still FIFO eviction of oldest).
     */
    revealedUris.delete(uri)
    revealedUris.add(uri)
    return
  }
  revealedUris.add(uri)
  while (revealedUris.size > MAX_REVEALED) {
    const oldest = revealedUris.values().next().value
    if (oldest === undefined) break
    revealedUris.delete(oldest)
  }
  emit()
}

export function clearPostRevealed(uri: string): void {
  if (!uri || !revealedUris.delete(uri)) return
  emit()
}

/** Test / kill-switch helper — not used in production UI. */
export function clearAllPostRevealed(): void {
  if (revealedUris.size === 0) return
  revealedUris.clear()
  emit()
}

/**
 * Session-scoped cache of posts the viewer has temporarily revealed.
 * Survives list cell recycle/remount; cleared when penalty increases.
 */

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
  if (!uri || revealedUris.has(uri)) return
  revealedUris.add(uri)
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

/**
 * Account-scoped storage keys for Bokeh persistence.
 *
 * - `unset`: legacy global keys (tests / pre-scope until Provider binds)
 * - `guest`: memory-only — never read/write KV (no cross-account pollution)
 * - `account`: `bokehsky.${did}.${leaf}`
 */

export type BokehScopeMode =
  | {kind: 'unset'}
  | {kind: 'guest'}
  | {kind: 'account'; did: string}

export type BokehStorageLeaf =
  | 'noise_entities'
  | 'sanctuary_entities'
  | 'pinned_posts'
  | 'penalty_events'
  | 'config'

/** Unscoped keys used before per-account scoping shipped. */
export const LEGACY_BOKEH_KEYS: Record<BokehStorageLeaf, string> = {
  noise_entities: 'bokehsky.noise_entities',
  sanctuary_entities: 'bokehsky.sanctuary_entities',
  pinned_posts: 'bokehsky.pinned_posts',
  penalty_events: 'bokehsky.penalty_events',
  config: 'bokehsky.config',
}

export function createGuestScope(): BokehScopeMode {
  return {kind: 'guest'}
}

export function createUnsetScope(): BokehScopeMode {
  return {kind: 'unset'}
}

export function createAccountScope(did: string): BokehScopeMode {
  return {kind: 'account', did}
}

export function scopesEqual(a: BokehScopeMode, b: BokehScopeMode): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'account' && b.kind === 'account') return a.did === b.did
  return true
}

export function scopeFromViewerDid(
  viewerDid: string | undefined | null,
): BokehScopeMode {
  if (typeof viewerDid === 'string' && viewerDid.length > 0) {
    return createAccountScope(viewerDid)
  }
  return createGuestScope()
}

/**
 * Resolve the KV key for a leaf under the active scope.
 * `null` means memory-only (do not read or write).
 */
export function bokehStorageKey(
  scope: BokehScopeMode,
  leaf: BokehStorageLeaf,
): string | null {
  if (scope.kind === 'guest') return null
  if (scope.kind === 'unset') return LEGACY_BOKEH_KEYS[leaf]
  return `bokehsky.${scope.did}.${leaf}`
}

export function legacyBokehStorageKey(leaf: BokehStorageLeaf): string {
  return LEGACY_BOKEH_KEYS[leaf]
}

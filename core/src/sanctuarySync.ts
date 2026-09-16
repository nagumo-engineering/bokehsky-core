/**
 * Sanctuary mutual prune is only safe when both follow and follower graphs
 * were fetched to completion (no API error, no remaining pagination cursor).
 */
export function canPruneSanctuary(
  followsComplete: boolean,
  followersComplete: boolean,
): boolean {
  return followsComplete && followersComplete
}

export type GraphFetchResult = {
  dids: Set<string>
  /** False when an API error occurred or the page cap left a remaining cursor. */
  complete: boolean
}

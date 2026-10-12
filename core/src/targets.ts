import {DOMAIN_PENALTY_CAP} from './stage'

export type SignalTarget = {
  postUri: string
  authorDid: string
  repostByDid?: string
  domain?: string
  threadRootAuthorDid?: string
  isThreadReply?: boolean
}

export type SignalTargetExtras = {
  threadRootAuthorDid?: string
  isThreadReply?: boolean
}

export function penaltyKeysFromTarget(target: SignalTarget): string[] {
  const keys = [target.authorDid]
  if (target.repostByDid) keys.push(target.repostByDid)
  if (target.domain) keys.push(target.domain)
  return keys
}

export function sumPenalties(
  penalties: Map<string, number>,
  target: SignalTarget,
  options?: {
    viewerDid?: string
    sanctuary?: Set<string>
    /** Per-post Quick Keep pins — zeros display score without clearing DID penalty. */
    pinnedPostUris?: Set<string>
  },
): number {
  if (!target.authorDid) return 0
  if (options?.viewerDid && target.authorDid === options.viewerDid) return 0
  if (target.postUri && options?.pinnedPostUris?.has(target.postUri)) return 0
  if (options?.sanctuary?.has(target.authorDid)) return 0
  const author = penalties.get(target.authorDid) ?? 0
  const repost =
    target.repostByDid && !options?.sanctuary?.has(target.repostByDid)
      ? (penalties.get(target.repostByDid) ?? 0)
      : 0
  const domain = target.domain
    ? Math.min(penalties.get(target.domain) ?? 0, DOMAIN_PENALTY_CAP)
    : 0
  /*
   * Deleted / missing map entries resolve to 0 via `??`. Never throw on
   * absent keys after reduce/delete races.
   */
  return Math.max(0, author + repost + domain)
}

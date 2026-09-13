import {type SignalTarget} from './targets'

/**
 * Host-agnostic post identity for Bokeh UI / actions.
 * Adapters map client-specific post records into this shape.
 */
export type BokehItemTarget = {
  uri: string
  cid?: string
  authorDid: string
  /** True when the signed-in viewer authored this item. */
  isAuthor?: boolean
  repostByDid?: string
  domain?: string
  threadRootAuthorDid?: string
  isThreadReply?: boolean
}

/**
 * Convert a portable item target into the penalty/motion SignalTarget.
 */
export function itemToSignalTarget(item: BokehItemTarget): SignalTarget {
  return {
    postUri: item.uri,
    authorDid: item.authorDid,
    ...(item.repostByDid ? {repostByDid: item.repostByDid} : {}),
    ...(item.domain ? {domain: item.domain} : {}),
    ...(item.threadRootAuthorDid
      ? {threadRootAuthorDid: item.threadRootAuthorDid}
      : {}),
    ...(item.isThreadReply ? {isThreadReply: true} : {}),
  }
}

/**
 * Original BokehSky adapter. Maps Bluesky-shaped post objects into engine
 * targets using public AT Protocol lexicon type names. No Bluesky Social App
 * source is vendored in this file.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2025-2026 BokehSky contributors
 */

import {
  itemToSignalTarget,
  type BokehItemTarget,
  type SignalTarget,
  type SignalTargetExtras,
} from '@bokehsky/core'

/**
 * Minimal Bluesky PostView shape. Avoids coupling to host lexicon codegen.
 */
export type BskyPostViewLike = {
  uri?: string
  cid?: string
  author?: {did?: string}
  record?: unknown
  embed?: unknown
}

type Typed = {$type?: string}

function isTyped(value: unknown): value is Typed {
  return Boolean(value) && typeof value === 'object'
}

function hasType(value: unknown, type: string): boolean {
  return isTyped(value) && value.$type === type
}

/**
 * Map a Bluesky PostView (+ optional feed reason) into a portable Bokeh target.
 */
export function toBokehTarget(
  post: BskyPostViewLike,
  reason?: unknown,
  extras?: SignalTargetExtras & {viewerDid?: string},
): BokehItemTarget {
  const repostByDid =
    hasType(reason, 'app.bsky.feed.defs#reasonRepost') &&
    isTyped(reason) &&
    typeof (reason as {by?: {did?: string}}).by?.did === 'string'
      ? (reason as {by: {did: string}}).by.did
      : undefined
  const domain = getPostDomain(post)
  const record = post.record
  const reply =
    hasType(record, 'app.bsky.feed.post') && isTyped(record)
      ? (record as {reply?: {root?: {uri?: string}}}).reply
      : undefined
  const threadRootAuthorDid =
    extras?.threadRootAuthorDid ?? didFromAtUri(reply?.root?.uri)
  const isThreadReply = extras?.isThreadReply ?? Boolean(reply)
  const authorDid = post.author?.did ?? ''
  const viewerDid = extras?.viewerDid
  return {
    uri: post.uri ?? '',
    cid: post.cid,
    authorDid,
    ...(viewerDid ? {isAuthor: authorDid === viewerDid} : {}),
    ...(repostByDid ? {repostByDid} : {}),
    ...(domain ? {domain} : {}),
    ...(threadRootAuthorDid ? {threadRootAuthorDid} : {}),
    ...(isThreadReply ? {isThreadReply: true} : {}),
  }
}

/**
 * Bluesky adapter → SignalTarget (motion / penalties). Prefer `toBokehTarget`
 * at UI boundaries; this remains for feed-bridge helpers.
 */
export function getPostTarget(
  post: BskyPostViewLike,
  reason?: unknown,
  extras?: SignalTargetExtras,
): SignalTarget {
  return itemToSignalTarget(toBokehTarget(post, reason, extras))
}

export function getPostDomain(post: BskyPostViewLike): string | undefined {
  const embed = post.embed
  if (
    hasType(embed, 'app.bsky.embed.external#view') &&
    isTyped(embed) &&
    typeof (embed as {external?: {uri?: string}}).external?.uri === 'string'
  ) {
    return hostnameFromUri((embed as {external: {uri: string}}).external.uri)
  }
  if (hasType(embed, 'app.bsky.embed.recordWithMedia#view') && isTyped(embed)) {
    const media = (embed as {media?: unknown}).media
    if (
      hasType(media, 'app.bsky.embed.external#view') &&
      isTyped(media) &&
      typeof (media as {external?: {uri?: string}}).external?.uri === 'string'
    ) {
      return hostnameFromUri((media as {external: {uri: string}}).external.uri)
    }
  }
  if (hasType(post.record, 'app.bsky.feed.post') && isTyped(post.record)) {
    const facets = (post.record as {facets?: Array<{features?: unknown[]}>})
      .facets
    for (const facet of facets ?? []) {
      for (const feature of facet.features ?? []) {
        if (
          hasType(feature, 'app.bsky.richtext.facet#link') &&
          isTyped(feature) &&
          typeof (feature as {uri?: string}).uri === 'string'
        ) {
          const host = hostnameFromUri((feature as {uri: string}).uri)
          if (host) return host
        }
      }
    }
  }
  return undefined
}

/** Extract DID / host from `at://` URIs without @atproto/syntax. */
function didFromAtUri(uri?: string): string | undefined {
  if (!uri || !uri.startsWith('at://')) return undefined
  const host = uri.slice('at://'.length).split('/')[0]
  return host || undefined
}

function hostnameFromUri(uri: string): string | undefined {
  try {
    const hostname = new URL(uri).hostname.replace(/^www\./, '')
    return hostname || undefined
  } catch {
    return undefined
  }
}

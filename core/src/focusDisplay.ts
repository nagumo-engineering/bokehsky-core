/**
 * UI-only focus score formatting.
 * Internal storage stays non-negative penalty; display maps attenuation to −.
 */

function formatScore(score: number): string {
  const rounded = Math.round(score * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

/**
 * Current focus score for badges / menus / ledgers.
 * 0 → `0 pts`; positive penalty → `−N pts`.
 */
export function formatFocusPts(score: number): string {
  const value = Math.max(0, score)
  if (Math.round(value * 10) / 10 === 0) return '0 pts'
  return `−${formatScore(value)} pts`
}

/**
 * Activity delta: internal penalty↑ → display − (defocus);
 * internal penalty↓ → display + (restore).
 */
export function formatFocusDelta(delta: number): {
  text: string
  isDefocus: boolean
} {
  if (delta > 0) {
    return {text: `−${formatScore(delta)}`, isDefocus: true}
  }
  if (delta < 0) {
    return {text: `+${formatScore(Math.abs(delta))}`, isDefocus: false}
  }
  return {text: '0', isDefocus: false}
}

/** Plain-string action labels for feed float chips (no i18n macros). */
const FEEDBACK_ACTION_LABELS: Record<string, string> = {
  flick: 'Flick',
  fast_skip: 'Fast Skip',
  quick_exit: 'Quick exit',
  manual: 'Blur more',
  stage_nudge: 'Stage',
}

/**
 * Feed float chip copy when a ledger write is confirmed.
 * Falls back to a bare +/− when delta/action are absent (Keep / legacy).
 */
export function formatFeedbackChipLabel(options: {
  sign: 1 | -1
  delta?: number
  action?: string
  kind?: 'step' | 'keep'
}): string {
  if (options.kind === 'keep') return ''
  if (
    typeof options.delta === 'number' &&
    options.action &&
    Number.isFinite(options.delta)
  ) {
    const {text} = formatFocusDelta(options.delta)
    if (options.action === 'fast_skip') {
      return `⚡ Fast Skip ${text}`
    }
    const name =
      FEEDBACK_ACTION_LABELS[options.action] ?? options.action
    return `${text} · ${name}`
  }
  return options.sign < 0 ? '−' : '+'
}

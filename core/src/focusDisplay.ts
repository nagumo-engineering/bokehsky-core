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

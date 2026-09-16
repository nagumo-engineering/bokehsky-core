/**
 * Passive children wrapper — no capture-phase listeners, no engage side effects.
 * Kept as a named export so host re-exports and older call sites stay stable.
 * Engagement must go through explicit UI (e.g. focus badge), never post taps.
 */
export function BokehEngageCapture({
  children,
}: {
  onEngage?: () => void
  children: React.ReactNode
}) {
  return children
}

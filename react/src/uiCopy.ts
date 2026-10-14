/**
 * Host-injected UI copy for portable shells (no Lingui in this package).
 * Defaults are English; the app host overrides via BokehProvider `uiCopy`.
 */
export type BokehUiCopy = {
  reducedPost: string
  reducedPostA11y: string
  blurredPostA11y: string
}

export const DEFAULT_BOKEH_UI_COPY: BokehUiCopy = {
  reducedPost: 'Reduced post (tap to expand)',
  reducedPostA11y: 'Reduced post, tap to expand',
  blurredPostA11y: 'Blurred post, tap to reveal',
}

export function resolveBokehUiCopy(
  partial?: Partial<BokehUiCopy> | null,
): BokehUiCopy {
  return {
    ...DEFAULT_BOKEH_UI_COPY,
    ...partial,
  }
}

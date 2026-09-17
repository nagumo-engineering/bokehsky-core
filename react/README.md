# `@bokehsky/react`

DI-friendly React bindings for the Bokeh focus engine.

## Main entry (`@bokehsky/react`)

- `BokehProvider`  Einject `viewerDid`, `playHaptic`, `configApi`, `persistence`, optional `syncSanctuary`
- Hooks: `useBokeh`, `useTargetPenaltyScore`, `useTargetStage`, `useIsPulsing`, `useIsProtectedDid`, `useIsDeepReadPending`
- `BokehMotionActionsProvider`  Efeed bridge supplies `acknowledgeInterest` for portable shells
- `BokehImageBlurProvider` / `useBokehImageBlurRadius`

## UI entry (`@bokehsky/react/ui`)

Portable `BokehPostShell` (StyleSheet, no ALF/Lingui).

The Bluesky host app keeps ALF-themed shells under `official-social-app/src/lib/bokeh/` and wires DI via `hostServices.ts`.

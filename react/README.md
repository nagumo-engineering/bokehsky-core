# `@bokehsky/react`

DI-friendly React bindings for the Bokeh focus engine.

## Main entry (`@bokehsky/react`)

- `BokehProvider` — inject `viewerDid`, `playHaptic`, `configApi`, `persistence`, optional `syncSanctuary`
- Hooks: `useBokeh`, `useTargetPenaltyScore`, `useTargetStage`, `useIsPulsing`, `useIsProtectedDid`, `useIsDeepReadPending`
- `BokehMotionActionsProvider` — feed bridge supplies `acknowledgeInterest` for portable shells
- `BokehImageBlurProvider` / `useBokehImageBlurRadius`

## UI entry (`@bokehsky/react/ui`)

Portable `BokehPostShell` + `BokehEngageCapture` (StyleSheet, no ALF/Lingui).

The Bluesky host app keeps ALF-themed shells under `official-social-app/src/lib/bokeh/` and wires DI via `hostServices.ts`.

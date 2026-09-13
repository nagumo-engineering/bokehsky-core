# `@bokehsky/core`

Pure Bokeh focus-engine primitives: config presets, penalty / stage math, engage
gate, and in-memory stores (`penaltyStore`, `motionHudStore`).

No React Native, React DOM, or Bluesky lexicon types.

Host wiring (AsyncStorage `db`, `useMotionSensor`, Bluesky adapter) lives in
`official-social-app/src/lib/bokeh` and re-exports these APIs for Step 1.

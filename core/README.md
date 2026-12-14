# `@bokehsky/core`

Pure Bokeh focus-engine primitives: config presets, penalty / stage math, engage
gate, and in-memory stores (`penaltyStore`, `motionHudStore`).

No React Native, React DOM, or Bluesky lexicon types.

Host applications inject a key-value store with `configureBokehKvStore()` and
map their own post records into `SignalTarget`. A Bluesky-shaped mapper lives
in `@bokehsky/bsky-adapter`.

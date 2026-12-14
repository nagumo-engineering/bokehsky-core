# BokehSky Core

Open-source focus engine for client-side, on-device attention protection.

This repository contains three packages extracted from the BokehSky client:

| Package | Role |
| --- | --- |
| [`core/`](./core) (`@bokehsky/core`) | Pure TypeScript scoring, decay, stage mapping, and in-memory stores. No React Native and no Bluesky lexicon imports. |
| [`react/`](./react) (`@bokehsky/react`) | React / React Native bindings: provider, motion sensor, feed bridge, and a portable post shell. |
| [`bsky-adapter/`](./bsky-adapter) (`@bokehsky/bsky-adapter`) | Maps Bluesky-shaped post objects into host-agnostic engine targets. |

The engine watches passive browsing motion (scroll velocity, short dwell, quick exit from a detail view, re-entry / double-take) and lowers the visual focus of repeatedly avoided authors. It does not rank feeds on a server, and it does not require a Bokeh-specific backend.

## Production use

This core engine already runs in production inside **BokehSky**, a paid Android client sold on Google Play (`com.bokehsky.app`). This repository extracts that core as a free, open-source, general-purpose foundation that anyone can reuse, inspect, and adapt. The Play Store application remains a separate commercial client; this repository is the reusable engine, not the full store build.

## Development process

This software was developed with AI coding assistants under the designer's own architecture design, review, and on-device verification.

## What the engine does

1. **Sense.** A host feed reports scroll offset and per-row visibility. The motion sensor derives velocity, dwell, bounce lock, inertial pass-through, deep-read dwell, and double-take.
2. **Score.** Negative signals raise a local penalty on author DIDs, optional repost authors, and optional link domains. Positive signals (likes, reposts, quotes, replies, deep reads, double-takes) reduce that penalty.
3. **Present.** Penalty maps to stages 0–3: clear, light smoke, deep blur, then a collapsed “reduced post” bar. A tap can reveal content temporarily without erasing the score.
4. **Forget.** Scores decay with a 12-hour half-life. Mutual-follow and manual “keep in focus” accounts are protected from further penalties.
5. **Stay local.** Persistence is a host-injected key-value store, scoped per signed-in account. The engine has no network client.

Default stage floors: `10` / `30` / `60`. Default flick weight: `5`. See `core/src/stage.ts` and `core/src/config.ts`.

## Design constraints

- Host applications inject persistence, configuration, haptics, and optional graph sync. The packages do not import a specific storage library.
- `@bokehsky/core` has no React Native, React DOM, or Bluesky lexicon dependency.
- `@bokehsky/bsky-adapter` depends only on public `$type` strings and plain object shapes. It does not import generated Bluesky lexicon modules.
- A runtime kill switch can disable Bokeh chrome and fall back to the host's plain UI if the feed bridge throws.

## Install and use

These packages are currently source-exported. A host can depend on them as local packages:

```json
{
  "dependencies": {
    "@bokehsky/core": "file:../bokehsky-core/core",
    "@bokehsky/react": "file:../bokehsky-core/react",
    "@bokehsky/bsky-adapter": "file:../bokehsky-core/bsky-adapter"
  }
}
```

Minimal host wiring:

1. Call `configureBokehKvStore()` with `getItem` / `setItem` / `removeItem`.
2. Mount `<BokehProvider>` with `viewerDid`, `configApi`, `persistence`, and optional `playHaptic` / `syncSanctuary`.
3. Wrap the feed in `<BokehFeedBridge>` and forward row visibility plus scroll offset.
4. Wrap each post in the portable shell, or a host-themed equivalent.
5. Convert Bluesky posts with `toBokehTarget()` when the host is a Bluesky / AT Protocol client.

Peer dependencies for `@bokehsky/react` include React, React Native, Reanimated, and Worklets. `expo-blur` is optional.

## Repository layout after extraction

This tree was produced with `git subtree split --prefix=packages`, so the original `packages/` directory is now the repository root:

```
core/
react/
bsky-adapter/
LICENSE
NOTICE.md
README.md
```

Commit history for the engine packages is preserved on this branch. Later commits add the public license, notice, reviewer README, and host-decoupled tests.

## Tests

From a checkout of this repository, after installing Jest and React Native test dependencies:

```bash
pnpm install
pnpm test
```

The public test suite imports only `@bokehsky/core`, `@bokehsky/react`, and `@bokehsky/bsky-adapter`. It does not import the commercial client's application modules. Hook tests import `@bokehsky/react/hooks` and `@bokehsky/react/useMotionSensor` so they do not load the feed-bridge Reanimated entrypoint.

## Privacy notes for reviewers

The engine source contains no API keys, tokens, `.env` files, or private service endpoints. Account identifiers in tests are synthetic (`did:plc:author`, `did:plc:alice`, and similar). Persistence keys are local names such as `bokehsky.<did>.noise_entities`.

Git history on this branch retains author metadata from the development repository, which is normal for a history-preserving extract.

## License

MIT. See [`LICENSE`](./LICENSE) and [`NOTICE.md`](./NOTICE.md).

Bluesky Social PBC copyright is retained because the production client is a Bluesky Social App derivative. The engine packages themselves are original BokehSky work released under the same MIT terms.

## Trademark

Bluesky is a trademark of Bluesky Social PBC. This repository is not an official Bluesky product.

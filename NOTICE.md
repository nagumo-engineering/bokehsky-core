# NOTICE

This repository publishes the Bokeh focus-engine packages extracted from the
BokehSky client.

## License

The software in this repository is licensed under the MIT License. See
[`LICENSE`](./LICENSE).

Original BokehSky engine code (`core/`, `react/`, and `bsky-adapter/`) is
copyright BokehSky contributors and is released under MIT.

## Relationship to Bluesky Social PBC

The BokehSky Android/iOS/web client is a fork of the Bluesky Social App
(`bluesky-social/social-app`), which Bluesky Social PBC licenses under MIT.

This extracted core repository does **not** vendor Bluesky Social App source
files, brand assets, or generated lexicon modules. The packages implement an
original focus engine.

`bsky-adapter/` is original adapter code. It reads public AT Protocol / Bluesky
lexicon type names (for example `app.bsky.feed.post` and
`app.bsky.embed.external#view`) so a host can map a Bluesky-shaped post into
the engine's target types. Those identifiers are protocol schema names, not
copied Bluesky application source.

Because this extract comes from a Bluesky-derived product line, the MIT
copyright notice for Bluesky Social PBC is retained in [`LICENSE`](./LICENSE)
alongside the BokehSky contributors notice.

## Trademarks

Bluesky names, logos, and related brand assets are trademarks of Bluesky
Social PBC or their respective owners and are not licensed under MIT.

BokehSky is a separate client identity. Use of the BokehSky name in this
repository describes the production host of the engine; it does not grant
trademark rights beyond ordinary nominative reference.

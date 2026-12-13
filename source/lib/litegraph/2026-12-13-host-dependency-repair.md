# Host dependency repair after RC2

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `365d92c8a`

Resolve the 13 production package findings recorded by [RC2](RC2-DEPENDENCY-REVIEW.json), without changing graph data, accepted compatibility policies, vendored LiteGraph, runtime/editor source or the release tags. [HOST-DEPENDENCY-REPAIR.json](HOST-DEPENDENCY-REPAIR.json) maps every original finding to its resolution, original advisory and processed checks.

## Changes and compatibility

- JSHint 2.12.0 → 2.13.6 removes its obsolete ShellJS dependency. Scoped Lodash 4.18.1 and Minimatch 3.1.5 repairs close the remaining high findings. The browser build now compiles the installed JSHint entry into the same `jshint.js` / global `JSHINT` API. Copying JSHint's published dist would retain its embedded vulnerable Lodash despite an override. The new separate webpack entry preserves minifier notices for JSHint, Lodash and the explicit Events browser dependency; the host's existing browser console supplies JSHint's console API. Development and production configurations both include that entry.
- JSZip 3.7.1 → 3.10.2 keeps the web exporter API while fixing [archive traversal](https://github.com/advisories/GHSA-36fh-84j7-cv5h). Compressed ZIP round-trip and required notice entries are checked.
- CLI and Tern use scoped Glob 14.0.6, the [absolute-ignore/braced-root repair](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Tern keeps its callable Minimatch 3 API (3.1.5) and synchronous `glob.sync` usage. The host does not expose the transitive CLI plugin as a public callable Glob API. Node 22 remains supported. Browser Tern source/version is unchanged.
- GLSL editor 1.0.0 keeps its exact existing mode function, with its nested CodeMirror overridden to the already-used root 5.64.0. No syntax mode replacement or editor flavor change is introduced.
- three-bmfont-text stays 3.0.1. Its unused palette downloader chain is replaced with nice-color-palettes 4.0.0, whose `100.json` is byte-identical to 3.0.0. Got leaves that production chain; bitmap layout/rendering code is unchanged.
- Track the root dependency lock and document `npm ci --ignore-scripts`. Existing legacy-peer configuration is preserved. Nested/Angular lockfiles remain ignored. The clean-install check now reproduces a committed resolution rather than depending on an ignored workstation lock.

All selected fix releases predate the normal 14-day update grace period. No blind `npm audit fix`, suggested JSHint downgrade, renderer upgrade or dependency-wide modernization is applied.

## Verification

The isolated candidate installs cleanly with `npm ci --ignore-scripts`; `npm audit --omit=dev --json` reports zero findings (previously four high and nine moderate package entries). Existing static validation passes for 481 files; all changed build/test JavaScript passes syntax checks. The new JSHint compiler reports zero errors/warnings and its module graph uses installed source rather than `dist/jshint.js`.

Compatibility/security probes pass for Lodash import-key rejection and prototype protection, Glob absolute-ignore behavior under a literal braced directory, synchronous Glob/callable Minimatch use, ZIP compression/reopen, unchanged palette and GLSL sources, JSHint browser global/errors/data and complete notices. A native browser check passes valid/invalid JavaScript lint markers, GLSL tokenization and a Tern number-type query. The remaining example and production save/reopen/export acceptance is recorded in the later host-gap closure.

This closes the original production audit findings; it is not an audit-zero claim for legacy development/desktop tooling or the separate Angular website. The root lock now makes the checked dependency resolution reproducible. RC0, RC1 and RC2 objects/targets remain fixed; independent parallel source work is preserved. Historical RC2 records/manifests are not rewritten.

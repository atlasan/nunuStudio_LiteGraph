# 0.18.3-rc.0 compatibility integration

> **Date** 2026-12-11 · **Kind** execution · **Status** host verified · **Base** `nunu_litegraph` @ `92f484ed1`

This integration vendors [LiteGraph 0.18.3-rc.0 source `d1fdc9ee`](https://github.com/atlasan/litegraph.js/commit/d1fdc9ee1683088030e1eeb98e85dff7671c2d51). The upstream [session decision](https://github.com/atlasan/litegraph.js/blob/d1fdc9ee1683088030e1eeb98e85dff7671c2d51/agents/memories/decisions/0011-session-lifetime-compatibility.md), [retention decision](https://github.com/atlasan/litegraph.js/blob/d1fdc9ee1683088030e1eeb98e85dff7671c2d51/agents/memories/decisions/0012-output-retention-compatibility.md) and [policy guide](https://github.com/atlasan/litegraph.js/blob/d1fdc9ee1683088030e1eeb98e85dff7671c2d51/docs/guide.md#versioned-session-and-retention-policies-0183-rc0) define the saved contracts.

## Import and ownership

New graphs use current policies. A saved `config.litegraph_compatibility` marker and explicit node markers take precedence over a host import default. Unmarked affected documents require a deliberate legacy/current choice; 0.18.1 alone cannot classify their semantics. Unknown markers refuse. The editor asks once per project parse and cancel leaves the active project unchanged. A later project asks again. `ObjectLoader.compatibilityProfile` and `compatibilityResolver` are runtime import options, never serialized callbacks. Runtime-only consumers can provide them without loading the editor.

Ordinary graph Stop follows its explicit policy. `LiteGraphScript.dispose`, failure cleanup, restart and behavior replacement release graph-owned resources through `releaseResources()` even for legacy sessions. Saved nodes/interfaces remain intact. Independently shared persistent services belong to their host owner.

The Proving Ground JSON and paired binary and texture-upload fixture are explicitly curated as current because their published checkpoint was verified with current semantics. [Provenance](RC0-POLICY-PROVENANCE.json) captures the prior revision, byte hashes and inserted fragments. Removing the JSON metadata exactly recovers the prior documents; both binary project versions decode to their paired JSON. No graph IDs, slots, positions or wiring are migrated. This curation is not a default for arbitrary user files.

## Verification

The exact ESM bundle SHA-256 is `505d444226af79f6ccda1cd116dd958495d9b91de224866dbb423b35a6916b27`, identical to the upstream RC0 milestone and local package builds. The explicitly requested historical tests cover metadata provenance, atomic cancel, one import choice across several scripts, mixed saved policies through reopen, and legacy Stop versus owner disposal. The focused run passes all three cases.

Changed-file ESLint with the repository's configured ES2015 parser encounters existing unsupported syntax. Comparing published/current files with the supported ES2020 parser finds no added diagnostics (ObjectLoader 4/4, LiteGraphScript 39/38, Editor 7/7, LocaleEN 0/0). Existing unrelated lint debt is preserved.

The combined host run verified 93 cases and failed 52 during final asset/vendor rebuilds and heavy machine contention (full swap). A fresh server with one worker then passed all 52 failed cases at unchanged limits. This verifies 145 distinct cases across the two runs; it is not a single uninterrupted 145/145 run. Runtime, asset and test fingerprints were unchanged for the isolated retry. No assertions or timeouts were relaxed.

Final host suite and upstream clean-clone proof are recorded in the upstream RC0 acceptance ledger and both annotated RC0 tags. The earlier node-base checkpoint and its tags remain immutable historical records. Manual native-prompt interaction was inconclusive; automated editor import/save/reopen coverage is the acceptance evidence. No claim is made for physical XR/controllers or remote service acceptance.

```sh
npm run sync-litegraph -- --local --source "$LITEGRAPH_CHECKOUT"
NUNU_TEST_PORT=8142 npm run test:e2e -- --workers=2 'test/e2e/(litegraph|shader)'
```

The upstream [RC0 publication ledger](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/executions/2026-12-11-rc0-publication.md) links the exact host/source revisions and final full release proof. The source revision includes the separate optional Engine.IO security and Bun Node-logger fixes; the browser vendor hash remains unchanged.

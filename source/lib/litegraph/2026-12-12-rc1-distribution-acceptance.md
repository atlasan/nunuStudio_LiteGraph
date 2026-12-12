# RC1 production distribution acceptance (R2)

> **Date** 2026-12-12 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `6b1242f1e`

A clean clone of host source `6b1242f1ec35e69e4064f5552c647937533c4819` produced the runtime and editor using `webpack --config webpack.runtime.js` and `webpack --config webpack.prod.js`. Both multi-compiler builds report zero errors. All 277 emitted publication files are listed in [RC1-ARTIFACTS.json](RC1-ARTIFACTS.json), with byte lengths and SHA-256 values. Three obsolete hashed chunks were removed; unrelated files and parallel work were preserved. `docs/editor` is the production distribution, with no editor debug global. The host version remains 0.98.48.

The vendored LiteGraph 0.18.3-rc.1 comes from upstream [`1f8877b045d1ddfbcfab5eda984f3602f712e864`](https://github.com/atlasan/litegraph.js/commit/1f8877b045d1ddfbcfab5eda984f3602f712e864); its ESM hash is `c28f3f7c32ff8130bd2a867ff6ebb01ec6ca0be8f8c4e4b78c849651147baf69`. Source adoption is separately recorded in [canonical behavior compatibility](2026-12-11-canonical-behavior-compatibility.md) and [the source bridge](2026-12-12-rc1-source-integration.md). The exporter now includes its referenced runtime license sidecar in web ZIP/directory and Cordova output.

## Production save, reopen and exported playback

Serve `docs/editor` statically, with no development middleware. Open its File → Load chooser with a historical Spin project containing a shared behavior, an unused behavior, a local definition and an explicit current instance preview. Choose legacy once in the native compatibility dialog. Use File → Save as before Play and reopen that actual binary NSP through File → Load. The saved shared, unused and local definitions all retain legacy; the explicit preview remains current. Canonical graph IDs, slots, positions and properties remain unchanged after stripping only policy metadata. Reopening asks for no further profile. Run/Stop works through the production UI.

Use File → Publish → Web and extract the downloaded ZIP under a static server. The exported `app.nsp` retains the saved policies. Its real template loads and starts playback without the editor; the Rotor rotation changes over elapsed frames and the initialized script uses its canonical legacy profile. No page or console errors were observed. The ZIP runtime and referenced notice sidecar exactly match the published files. Full LiteGraph and Spine notices remain embedded.

The dialog-driven checks use a temporary Playwright browser, explicitly approved for this verification because the in-app browser does not implement native prompt(). No debug globals, production instrumentation or replacement prompt implementations were added. Two screenshots were reviewed locally; temporary projects, ZIPs and raw logs are not repository inputs.

## Checks and boundaries

Host static checks pass for 481 source files. The existing three historical compatibility cases pass against the source integration. Separately, 23 existing runtime cases pass with one worker against these actual static production files: input/actions, scene/media/save adapters, controllers, shared behavior reopen, Graph Proving Ground, lifetime/phase/event/physics contracts and prototype/Escher loading. This is production artifact acceptance; it does not claim that every editor automation case runs against the production bundle, which intentionally omits the development API.

Upstream full clean-clone release proof:

`Local-CI: pass 1f8877b node22.23.4 jest 1649/1649 int 224/224 browser 38/38 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 224/224`

## Artifact fingerprints

- Export runtime SHA-256: `43b897366a76e9f10bef1a564dbf1a75e4c989f485c57e8e9848ddad5061819c`
- Runtime sidecar SHA-256: `334883dd103b85d9e059a3b2a02c92f4938380ff3e66576dca538254dd68916c`
- Verification ZIP SHA-256: `6f60b45bb1a8f63fcd5a867c9f52a12127125aba6f30f6b3e5f76da47f84fa31`

The verification ZIP hash identifies the inspected download, not a reproducible ZIP promise (archive timestamps vary). The committed publication manifest identifies shipped bytes. Existing RC0 tags remain unchanged. No npm publication, GitHub release or CI activation was performed. The [upstream closure ledger](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/executions/2026-12-12-rc1-closure.md) links all three review parts and final repository commits.

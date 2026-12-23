# LiteGraph working-tree compatibility verification

This report accompanies the `node-base-compat-2026-12-11` checkpoint. Vendored source: LiteGraph [`40e2ac96654ef99760af1a4446a7534e3684c326`](https://github.com/atlasan/litegraph.js/commit/40e2ac96654ef99760af1a4446a7534e3684c326), the five documented compatibility parts on `LG/dev`. This host integration extends `nunu_litegraph` base `95cfdb41618156f73a3a515e7be9cdd7704c408d` with the coupled N18 material adapter and exact bundle below. The same annotated checkpoint tag in both repositories identifies their final linked commits. Earlier working-tree checks remain valid for the unchanged runtime hashes; their historical records retain the original dirty-source descriptions.

Final bundle `litegraph.mini.js` SHA-256:

```text
5351ec0c08f211a3b0448de7b0fd19526c45e29e10fb08b4bdce9fc1b454c258
```

This exact final bundle passed all **52 existing LiteGraph host browser cases** on the actual checkout, including legacy graph edits, Play/Stop, save/reopen, host lifetimes, templates, the proving ground and standalone runtime paths. The preceding candidate, SHA-256 `e3f6a5fde8b5211aea6298b7a9dfb0a6f8be92c67f9208aad112df2c75bac405`, passed all **142 existing LiteGraph/shader cases**, including material/texture rendering, cubemaps, reopen and exported player paths. Only the nested cleanup failure path changed afterward: a synchronous failing owner can no longer hide another descendant's pending cleanup. The material adapter and shader generator source remain unchanged from that full run. The 142-case result is historical candidate evidence, not relabeled as a full final-bundle run. Counts overlap and must not be added as distinct coverage. No timeout was increased or case skipped; no host tests were added or modified.

N18 is implemented in this checkpoint: core owns function signatures/code generation, samplerCube uniforms, round and stage helper deduplication. The host forwards its stage helper and preserves its argument labels through public configure/add/property-change hooks. Redundant function-node/cubemap implementations and the MaterialShaderContext.addFunction override were removed. Scene lighting, material masks, three.js texture/renderer adapters and other host-only nodes stay here.

The final upstream stable-source gate passed **95 Jest suites, 1,609 tests, 46 snapshots, 221 integration tests, 38 Firefox scenarios and five browser/Node parity cases**, plus all 12 builds and strict types/package/classic checks. `npm run check:shaders` separately passed native Firefox WebGL 1/2 codegen/pixels, feedback (also after restoration), repeated same-context restoration, resize/removal, original-context ownership and containing-subgraph detach/reinsert. The final nested cleanup failure paths also have deterministic source fixtures. The remaining-family pass preserves saved ports/defaults/modes and repairs Libraries ownership/adapters, graph introspection and Node Sys lifecycle/discovery. Native same-browser WebRTC loopback passed in the preceding compatibility slice; no production signaling/service acceptance is implied.

A manual browser check on the earlier December 10 shader bundle (`d76bc034c82a5d0dae7c27d0f98c3f5a71729208114c76d1266fb722b49ba631`) created a Shader Graph material, changed x from 0.25 to 0.75 with a visible preview update, verified Undo/Redo values, assigned the material, entered Run and returned to stopped editing; no captured console errors. This is retained historical manual evidence, not a new final-bundle manual check. Save/export/reopen claims above belong to the existing automated suites.

Native recovery belongs to upstream `vendor/litegl.js` and its `GL.create` owner. The catalog accepts older host-provided LiteGL and disposes its own programs through a compatibility path when Shader.delete is absent. Older external LiteGL does not automatically gain the new restoration machinery. Codegen-only three.js materials do not own those native LiteGL programs.

The original shader topic remains preserved separately; reviewed changes are composed into the dev working tree with GPU fixes. The initial stabilization made no Git merge or commit; this checkpoint commits the reviewed work in parts. Default result/session policies are unchanged; optional policy changes remain proposed upstream. External STUN/TURN, physical controllers/MIDI, native disk metrics, real service adapters and the unavailable separate WebGLStudio verifier are not established by these checks.

Upstream contracts: [compatibility charter](https://github.com/atlasan/litegraph.js/blob/LG/dev/docs/compatibility.md), [public guide](https://github.com/atlasan/litegraph.js/blob/LG/dev/docs/guide.md) and [host runtime plan](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/plans/2026-12-07-host-runtime-contract.md). Current [closure audit](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/audits/2026-12-11-node-base-closure.md) and [verification](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/executions/2026-12-11-node-base-closure.md) identify exact hashes and boundaries in the working checkout; branch links can lag uncommitted files. This host's [integration audit](INTEGRATION-AUDIT.md) retains the broader architectural work.

Reproduce from matching checkouts:

```sh
# In LiteGraph:
npm run check
npm run check:shaders
# In nunuStudio:
npm run sync-litegraph -- --local --source "$LITEGRAPH_CHECKOUT"
# Final affected graph suite:
npm run test:e2e -- --workers=3 'test/e2e/litegraph'
# Full host/material acceptance when needed:
npm run test:e2e -- --workers=3 'test/e2e/(litegraph|shader)'
```

A different source/bundle hash needs proportionate fresh acceptance. This is a source/host integration checkpoint, not a package version release. No tracked main milestone output or dependency was changed. The upstream [publication ledger](https://github.com/atlasan/litegraph.js/blob/node-base-compat-2026-12-11/agents/executions/2026-12-11-node-base-publication.md) links the component commits, host commit and clean-clone proof.


## Committed checkpoint relationship

The host runtime/vendor integration is [`a7cdbcb247e6e17066d099257a15c10fb012ae7c`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/a7cdbcb247e6e17066d099257a15c10fb012ae7c). The upstream publication commit is [`fed4f71df540b909949b7a7a193ce369c214155a`](https://github.com/atlasan/litegraph.js/commit/fed4f71df540b909949b7a7a193ce369c214155a), with all five independent component clean-clone pass summaries in its [publication ledger](https://github.com/atlasan/litegraph.js/blob/fed4f71df540b909949b7a7a193ce369c214155a/agents/executions/2026-12-11-node-base-publication.md). That publication commit changes documents only; vendored implementation source remains `40e2ac96` and the bundle hash above is unchanged.

The annotated `node-base-compat-2026-12-11` tags in both repositories carry both final commit IDs and the final exact-upstream-target CI summary. This avoids circular commit-hash references. The existing affected host suite is rerun on this committed checkout before pushing; its 52-case final result is recorded in both annotations. Tags identify a development integration checkpoint, not a package version release.


## Successor: 0.18.3-rc.0

The [RC0 integration record](RC0-COMPATIBILITY.md) supersedes this checkpoint for the current vendored bundle. Its explicit saved policies and import boundary implement NBC-4/5. This record retains the earlier checkpoint hashes and verification scope.

## Successor: 0.18.3-rc.4 (2026-12-22)

The LiteGraph **0.18.3-rc.4** milestone build (`c7a4b31b` on `LG/dev_release_rc4`, which is `LG/dev` @ `25d5b6e4` plus the version and milestone bundles; upstream record `agents/executions/2026-12-22-release-rc4.md`) is vendored with `npm run sync-litegraph`, without `--local`. It adds reroute editing, Link tools named outputs and wire selection, drag pan and the pan key, keyboard shortcuts and the drawing performance fixes with quality levels to the vendored host seams; no nunuStudio source changes. Vendored `litegraph.mini.js` SHA-256 `551a836125407b2dcfd6b9160fc9e237ddc073fb9b24950d5a6814c4b3d5ec5d`, `litegraph.extensions.mini.js` SHA-256 `47e6cab4176a74f97802c993e0365f3adf3683cf82b4a7bd4d683f3fa620ecdd`, `litegraph.css` unchanged. The existing LiteGraph and shader Playwright suites (145 cases, three workers) passed 141; three shader cases that timed out at 60 s under machine load passed alone with one worker. `shadertexture.spec.mjs` "imports, edits and exports a WebGLStudio texture graph from the LiteGraph tab" fails because a `<div>` intercepts the click on **Import Graph**; it fails the same way with the previous `78c9ac6c` vendor, so it predates rc.4 and is left open. The Graph Proving Ground reaches 33/33, stops cleanly and reopens, and the published runtime runs it. Upstream full local CI: `Local-CI: pass c7a4b31 node22.23.4 jest 1913/1915 int 247/247 browser 46/46 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 247/247`.

LiteGraph `LG/dev` @ `6453dd20` (0.18.3-rc.4 with the settings editors Q1+Q2, host runtime contract stage 1 M3 and the activity link style and menu ids M4) is vendored with `npm run sync-litegraph -- --local` after merging `nunu_litegraph_rc4`, `nunu_host_stage1` and `nunu_link_activity_menu_ids` (audit rows N20, N21). Vendored `litegraph.mini.js` SHA-256 `4b73b6f295de35c710d73555202252b592fa495ff805b329600a5bc9ed0f3dba`, `litegraph.extensions.mini.js` SHA-256 `a47f8ffc71973b3485fa72ae2e80d2c2d3f9439ac7903493b82b2c34cd816bc5`. LiteGraph, shader and Proving Ground Playwright (`--project=current`, two workers): 144/145; only the known `shadertexture.spec.mjs:819` Import Graph case fails. Upstream merged-tree `npm run check` passed (Jest 1971, node:test 250/250, browser smoke 46/46, execution parity 5/5).

LiteGraph `LG/dev` @ `d03d7e62` (adds the headless entry M6 and the diagnostics store M8) is vendored with `npm run sync-litegraph -- --local` after merging `nunu_diagnostics_store` (audit row N22). Vendored `litegraph.mini.js` SHA-256 `b34c6052a06ea68f91eb68962f35399f40459c2c99957b2ab5261f0ee98241c5`, `litegraph.extensions.mini.js` unchanged (`a47f8ffc…`). LiteGraph, shader and Proving Ground Playwright (`--project=current`, two workers): 144/145; only the known `shadertexture.spec.mjs:819` Import Graph case fails. Upstream merged-tree `npm run check` passed (Jest 1987, node:test 255/255, browser smoke 46/46, execution parity 5/5).

The `shadertexture.spec.mjs:819` Import Graph case was a test fault, not a host or library one: Playwright's pointer starts at (0, 0), over the File menu, which opens on hover and covers the LiteGraph tab's toolbar, so the click on **Import Graph** never landed. The test now moves the pointer off the menu bar after opening the tab, as `litegraph-behaviors.spec.mjs` already does. Shader suite (`--project=current`, two workers): 36/38, with the two other failures being 60 s timeouts under machine load; each passes alone, and 819 passes alone and in the full run.

LiteGraph `LG/dev` @ `214eaa1e` (adds the node baseline phases 1 to 8, compiled execution, the text and number editors, and more import/export formats) is vendored with `npm run sync-litegraph -- --local`. Vendored `litegraph.mini.js` SHA-256 `241284e112b5f8af89e51e2149f2260b86280a0b90996384644a05684dde31d6`, `litegraph.extensions.mini.js` SHA-256 `93e0d65ffe0d36b982b5a75c505949adaab56dc5e5d3fa60cbffec27952225c5`. No registered node type was lost, but some moved to new packs. The `nunu/game` flavour now lists `litegraph/math-tools`, `litegraph/object-tools`, `litegraph/scripting` and `litegraph/browser`, so it still offers the types that moved (such as Noise, Formula, Script, Evaluate and JSON Editor), and the new `litegraph/lists`. LiteGraph, shader and Proving Ground Playwright (`--project=current`, three workers), before the flavour change: 144/145; `painted-tiles` hit its 60 s timeout under machine load and passes when rerun. After the flavour change: 18/18 in the `litegraph`, `litegraph-authoring`, `litegraph-controls` and `litegraph-runtime` specs. Upstream local CI passed on `cdcf22f9`, the branch merged as `214eaa1e` (Jest 2264, node:test 311/311, browser smoke 53/53, execution parity 5/5).

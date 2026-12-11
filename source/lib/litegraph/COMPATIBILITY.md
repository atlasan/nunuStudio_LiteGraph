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

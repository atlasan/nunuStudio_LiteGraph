# 0.18.3-rc.2 linked compatibility and publication closure

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `e7850026d`

This checkpoint vendors the exact [LiteGraph source milestone `ca6dd1c0`](https://github.com/atlasan/litegraph.js/commit/ca6dd1c0a0bf4f52d6ce1ba44cdde67443c884fd), rebuilds the production editor/runtime from clean host source `e7850026deb86e1e2f139fbefbd8a6ded78e18d6`, and verifies actual binary save/reopen and exported web playback. The paired `v0.18.3-rc.2` tags identify the final documentation targets. Host package version remains 0.98.48. The [source integration](2026-12-13-rc2-source-integration.md) and [ZIP inventory correction](2026-12-13-rc2-export-inventory.md) are separate commits.

## Compatibility

Public `ObjectLoader.parseObject()` dispatch remains intact for subclass and instance overrides, descendants and custom factories. Canonical preflight runs before resource construction, adopts shared, unused and local behavior definitions with one deliberate choice, preserves explicit graph/node policies and caller data, and isolates reentrant imports. Nested refusal/throw paths restore the outer scope and permit later loader reuse. Version-1 legacy/current session and output retention policies, node ports, graph positions, wiring and mode numbering are unchanged. Required decoder, permission and owner/resource fixes remain.

Both rebuilt UMD runtime outputs pass the same 12-scenario loader probe. The exact publication also passes 23 existing standalone compatibility cases: input actions/gamepad/touch/XR simulations, scene queries and save slots, media adapters, independent behaviors, controllers, physics/tick/lifetime cleanup, events/interfaces, templates, parameters, breakpoints, the proving ground and historical NodeScript loading.

## Deep browser verification

All 163 existing current-project cases were attempted with the normal minified source runtime, one worker, zero retries, the existing 60-second timeout and unchanged screenshot baselines. The first run passed 158 and failed five: four example timeouts (AR, PBR, Portal, Star Wars) plus an expected ZIP list missing the already-required notice sidecar. A one-string expectation correction keeps that notice and all rendering/round-trip assertions.

An isolated invocation selected 21 cases: all 13 examples, seven shader-example cases matched by the example selector, and the complete textured ZIP playback case. Nineteen passed, including AR, PBR, all seven shader examples and textured standalone playback; Portal and Star Wars still hit the 60-second case limit at frame capture. Across those runs, 161 distinct cases pass under standard limits. The initial combined run is not described as an all-green gate.

The two remaining examples were then compared using their unchanged rendering, serialize/parse, screenshot and strict-console assertions against the previous post-RC1 publication (`07a83144a`) and the exact RC2 publication, with an explicit **180-second diagnostic allowance**. Portal passed in 77.669 s before / 74.197 s on RC2; Star Wars passed in 82.118 s before / 88.215 s on RC2. Both prior and new runtime exceed the stock 60-second budget in this software-rendering environment. No functional assertion regression was reproduced. These single samples are not a performance benchmark, and the stock suite is **not fully green under its original timeout**. Its timeout, retries and baselines remain unchanged in the repository.

Thus all 163 distinct cases have completed functional assertions: 161 within standard limits plus these two diagnostic completions. Reproduce the diagnostic selection with `npm run test:e2e -- --project=current --workers=1 test/e2e/examples.spec.mjs --grep "example (portal|starwars)$" --timeout=180000`; the publication comparison serves the old/new runtime files in turn at the same harness URL. The maintained host runtime/editor/build configuration and dependency manifest are unchanged from `07a83144a`; the vendored library is byte-identical after substituting only `0.18.3-rc.2` with `0.18.3-rc.1`. Source static checks pass for 481 files and focused loader/preflight ESLint passes.

## Actual production workflow

1. Load a representative historical project through the production File/Load dialog. Choose legacy once for unmarked canonical shared, unused and local definitions; retain the explicit current instance preview. No editor debug global is installed.
2. Save an actual binary NSP before Play and decode the downloaded bytes. Canonical graph topology/positions remain unchanged apart from policy metadata; policies are legacy/legacy/legacy with explicit current preview, and the live graph serializes LiteGraph 0.18.3-rc.2.
3. Reopen that downloaded NSP through File/Load. No additional compatibility choice is requested. Run/Stop works and the rendered scene is inspected.
4. Publish Web through the production menu. Extract the actual downloaded ZIP, verify its project data and byte-identical runtime/notice, then open its original standalone template over static HTTP. The rotor animates, canonical execution uses legacy and the graph version is 0.18.3-rc.2, with no console or page errors. Both editor and standalone screenshots were visually inspected.

The runtime SHA-256 is `7416b6658b2ab9989029a1a8cd0c0df0c71e7f346a512009f5b9eac2eb917abc`; its notice sidecar is `334883dd103b85d9e059a3b2a02c92f4938380ff3e66576dca538254dd68916c`. The exported ZIP from this acceptance run is `b10a6681e96afe9228b3c4d4490e2e0a8b6a1e4a858e40a9f4c8bbfe989784b9`. Complete LiteGraph MIT and installed Spine notice texts are verified in the editor, both runtime outputs and exported script; the ZIP sidecar matches the publication.

## Publication provenance and reproduction

[RC2-ARTIFACTS.json](RC2-ARTIFACTS.json) records the source checkpoints and SHA-256/size of every one of the 277 emitted files. The clean runtime and editor compilers report zero errors and zero webpack warnings. Only `docs/editor/bundle.js`, `docs/editor/files/runtime/nunu.min.js` and `docs/editor/index.html` differ from the prior publication. Every emitted working-tree file matches the clean build, and the named UMD dist output equals the player copied into editor/export. Prior RC0/RC1/loader manifests remain historical and unchanged.

Portable build commands are `npm run build-runtime` followed by `npm run build-editor` at the source checkpoint. Use the existing `npm run test:e2e -- --project=current --workers=1` suite after its cold compiler is ready; readiness allowance does not alter case timeout. The standalone acceptance runs the selected existing runtime cases against a static server serving the emitted editor files, harness and examples rather than the development compiler. [RC2-VERIFICATION.json](RC2-VERIFICATION.json) preserves processed outcomes and acceptance hashes; raw local logs and temporary automation stay outside the repository. No new test, fixture, framework or screenshot baseline is added.

Upstream full clean-clone release proof is:

```text
Local-CI: pass ca6dd1c node22.23.4 jest 1649/1649 int 224/224 browser 38/38 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 224/224
```

## Qualified limits and preserved work

The host production dependency audit is **not clean**: 13 existing flagged package entries, four high and nine moderate, zero critical. [RC2-DEPENDENCY-REVIEW.json](RC2-DEPENDENCY-REVIEW.json) identifies installed affected versions and advisories; the [upstream audit-scope review](https://github.com/atlasan/litegraph.js/blob/fbe35521d0980c81127454085ce8c5de2b77105a/agents/audits/2026-12-13-host-dependency-security-scope.md) records bounded entry-point triage and separate remediation work. No dependency was changed. The host ignores its local lockfile; copied installed dependencies plus exact emitted hashes identify these shipped bytes, not a fully locked clean-install reproduction. The library's independent audit-zero result does not clear the host or every development tool.

The optional paired WebGLStudio verifier is absent from the sibling checkout, so that external comparison cannot start and is not counted as passed. Existing host shader import/export/render cases and upstream native WebGL 1/2 restoration/ownership checks pass separately. Physical devices, real external network services, headset/haptics and native/mobile packaging are not certified by these software checks.

Both prior RC0/RC1 tag objects and targets remain unchanged. Parallel work is preserved, including the independent shader worktree HEAD and all ten dirty-file content hashes captured before this task. The [upstream paired tag](https://github.com/atlasan/litegraph.js/tree/v0.18.3-rc.2) and the immutable backlink in the integration README identify the final reciprocal closure record. No npm publication, GitHub Release, CI switch, note push or deployment is part of this checkpoint.

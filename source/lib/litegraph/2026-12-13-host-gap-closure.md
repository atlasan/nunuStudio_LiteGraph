# Host dependency and render-check closure after RC2

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `2088caa01`

Close the 13 production dependency findings and two verification timeout cases recorded by RC2, while preserving historical project loading, graph policies, public loader dispatch and independent parallel work. This is a branch follow-up, not a new release: RC0, RC1 and RC2 tag objects/targets remain fixed. The host remains 0.98.48 and the vendored library remains 0.18.3-rc.2.

## Separate parts

- Dependency repair `9a8569f7b`: [record](2026-12-13-host-dependency-repair.md), [all 13 resolutions and processed probes](HOST-DEPENDENCY-REPAIR.json), committed root lock, and JSHint browser compilation from patched source.
- Case-budget correction `5b48c45bc`: [record](2026-12-13-render-case-budgets.md), only Portal/Star Wars declared slow, no change to rendering or compatibility assertions.
- Upstream review `2088caa01`: [Tentone integration candidates](2026-12-13-tentone-upstream-review.md), fresh Git inventory of 11 commits through December 10, with selective integration recommendations and explicit ISP/NodeScript constraints. No upstream source merge is applied by that review.
- This publication rebuilds from committed source `2088caa01464060d0d11831a5336975b2f756c8e` using a fresh `npm ci --ignore-scripts`, followed by the normal runtime/editor compilers. Both compilers report zero errors and zero webpack warnings.

## Dependency findings and reproducibility

All 13 originally flagged production package entries are resolved in the checked tree. `npm audit --omit=dev --json` reports **zero** findings after an isolated candidate install, a clean install in the publication clone, and installation into the primary checkout. The root lock SHA-256 is `29e3f20769e4ee52ffa1ead28b80fbee991e615f3bd9268b7ffbc1e368ba8dd1`. The primary install leaves that committed lock unchanged. Root setup now uses `npm ci --ignore-scripts`; legacy peer resolution and nested/Angular lockfile ignore policy are preserved.

JSHint 2.13.6 is built from its installed source with Lodash 4.18.1; its published stale dist is no longer copied. Source module inspection and actual browser checks confirm the global function/errors/data API, lint markers and patched bundled Lodash. Complete JSHint/Lodash/Events notices are retained in the helper sidecar. JSZip 3.10.2 keeps archive export/reopen behavior. Scoped Glob/Minimatch repairs preserve the synchronous/callable operations used by Tern/JSHint; the literal braced-root absolute-ignore scenario passes, and actual Tern eager-file loading/type inference and JSHint valid/invalid CLI diagnostics pass. Lodash rejects unsafe template import keys and protects prototype properties.

The GLSL plugin is the exact previous source and continues to use CodeMirror 5.64.0; only its vulnerable unused nested dependency is replaced. Palette 4.0.0 drops the old downloader chain while retaining byte-identical `100.json`; bitmap geometry code is unchanged in this repair. No broad dependency modernization, downgrade or blind audit fix is applied.

This audit scope is root **production dependencies**. It does not declare the legacy development/desktop tools, separate Angular site or every third-party entry point security-clean.

## Complete source browser gate

The **complete 163-case current-project suite passes (163/163, 19.3 minutes)** with one worker, zero retries and snapshot updates disabled. The maintained runner is used without a command-line timeout override. Both formerly timing-out cases pass within their declared budgets, and the textured standalone ZIP case passes. No case is skipped or reported as expected failure. The previous mixed/diagnostic-only acceptance is superseded by this single all-green source run.

The tested candidate's changed package, lock, webpack and test inputs are byte-identical to the committed publication source. The clean production build is checked separately below. The earlier focused run also passes all 13 example render/round-trip cases and textured standalone ZIP playback (14/14). Browser tool checks pass JavaScript diagnostics and CodeMirror lint markers, GLSL tokenization and Tern type inference.

Portal and Star Wars now have the supported Playwright slow annotation, giving those two cases 180 seconds while the global budget remains 60. Previous identical-assertion RC2 comparisons exceeded 60 seconds on both old/new runtimes; the correction calibrates a software-rendering verification budget. It does not claim an engine performance improvement. No expected failure, skip, retry or baseline relaxation is used to close these cases.

## Exact production compatibility and publication

The clean production build passes native file dialogs, one deliberate legacy import choice for canonical shared/unused/local definitions, binary NSP save **before Play**, decoding and actual binary reopen without another choice, Run/Stop, actual Web ZIP export and playback of its extracted original template. Explicit current preview policy and canonical graph topology/positions are retained. The standalone rotor animates with legacy semantics and library serialization version 0.18.3-rc.2. No page/console errors occur. Editor and player screenshots were visually inspected.

Both rebuilt UMD outputs pass all 12 public-loader/canonical-preflight/reentry/cancellation/reuse scenarios. The exact publication passes 23 existing standalone cases covering input/gamepad/touch/XR simulations, behavior reopen, controllers, tick/lifetime/physics cleanup, events/interfaces, templates, parameters, breakpoints, proving ground and historical NodeScript loading.

The standalone runtime is **byte-identical to RC2**, SHA-256 `7416b6658b2ab9989029a1a8cd0c0df0c71e7f346a512009f5b9eac2eb917abc`. Its required sidecar remains `334883dd103b85d9e059a3b2a02c92f4938380ff3e66576dca538254dd68916c`. Complete LiteGraph MIT and installed Spine license texts are verified in the editor, both runtime outputs and exported script. The downloaded ZIP runtime/notice match the publication exactly. The acceptance ZIP SHA-256 is `ad30a38f340e34dbeb3d112883209d48c56e6493e3ab8f28cc649dfab4393a42`.

[HOST-GAP-ARTIFACTS.json](HOST-GAP-ARTIFACTS.json) records all 277 emitted paths, sizes and hashes, source provenance and locked-install hash. No old emitted asset is removed or new path introduced. Every copied file matches the clean build; committed-blob verification is recorded by the reciprocal source closure. [HOST-GAP-VERIFICATION.json](HOST-GAP-VERIFICATION.json) preserves processed checks. Historical RC0/RC1/RC2/loader manifests and dated acceptance records remain unchanged.

## Preserved scope and links

Maintained runtime/editor source, vendored LiteGraph, graph slots/wiring, accepted version-1 policies and the restored loader/preflight contract are unchanged. The source branch follow-up links this publication through an immutable closure record, with its reciprocal link in the integration README. Both repositories' three release tags remain unchanged. The independent parallel worktree HEAD and all ten captured dirty-file hashes are preserved.

The Tentone review recommends bitmap-text compatibility repair first, per-pass postprocessing review next and separate animation/console/measurement feature work. ISP removal, NodeScript retirement, worker migration and publishing workflows are not silently imported. Those candidates are not counted as integrated functionality in this closure.

Optional paired WebGLStudio verification remains unavailable because the sibling verifier is absent. Physical devices, real external services, headset/haptics and native/mobile packaging remain outside these software checks. No new release tag, npm publication, GitHub Release, CI switch, note push or deployment is performed.

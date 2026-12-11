# Independent RC0 host completion review

> **Date** 2026-12-11 · **Kind** audit · **Status** final · **Base** `nunu_litegraph` @ `d9dc5d645`; upstream `LG/dev` @ `ffc8b58c`

A fresh source-first assessment qualifies the earlier [source integration acceptance](RC0-COMPATIBILITY.md). The implementation's covered direct-script paths are verified; complete historical behavior-definition support and current tracked distribution output are not yet closed. The [upstream review](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/audits/2026-12-11-rc0-independent-review.md) records the source evidence, counterexamples and artifact hashes; the [closure proposal](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/plans/2026-12-11-rc0-review-closure.md) separates the work.

## Findings and recommendations

| ID | Priority | Finding | Recommendation |
|---|---|---|---|
| R1 | P1, required compatibility fix | `ObjectLoader.parseObject` copies `Program.behaviors` without adoption. `Program.toJSON` and `LiteGraphScript.toJSON` preserve the unmarked shared/local definition, while `instantiateBehavior` later clones that definition rather than the marked instance graph. A previously selected profile can therefore be missing when the behavior is recreated. | Adopt canonical definition graphs at the project import boundary using the same deliberate choice and saved-marker precedence as direct scripts. Persist the adopted copy. Include unused and local definitions; do not make a temporary runtime graph the only place that remembers the decision. |
| R2 | Host publication gate, pre-existing | Tracked `docs/editor/bundle.js` and `docs/editor/files/runtime/nunu.min.js` do not contain the tested LiteGraphScript/profile integration. Existing browser checks build fresh editor/runtime payloads in memory. ZIP export copies the runtime at `Global.RUNTIME_PATH`, so source acceptance does not prove a tracked-output deployment. | Rebuild at an agreed host publication milestone after R1, review generated output separately and verify a static served editor and its actual exported ZIP/runtime. The host version remains independent of embedded LiteGraph. |
| R3 | P2, pre-existing upstream debt | Core `configure(data, true)` skips teardown but resets its node list, leaving old IDs/owners unreachable by `releaseResources()`. Normal replacement correctly releases them. | Resolve the intended public option semantics and repair owner/list/lookup coherence as a separate narrow core part. |

Source evidence: [loader](../../core/loaders/ObjectLoader.js), [behavior creation](../../core/objects/script/BehaviorGraph.js), [script save/initialization](../../core/objects/script/LiteGraphScript.js), [project save](../../core/objects/Program.js), [ZIP exporter](../../editor/ProjectExporters.js), and `test/webpack.test.js`. The upstream review supplies exact lines at the reviewed revisions.

## Verification and state

An API-level probe used the actual host `instantiateBehavior` and vendored `LGraph`: after choosing legacy, the instance saved `{version:1,profile:"legacy"}` but the shared definition saved no marker. Reopening the marked instance worked; recreating its canonical behavior without a runtime default threw `compatibility-required`. This is a direct persistence counterexample, not a newly performed full editor/export UI check.

Fresh host `node test/static/check.mjs` passed without baseline changes. Upstream fresh focused checks passed 60 cases covering policy, session/retention, Gamepad and safe helper contracts. Prior broad evidence still covers 145 distinct host cases (93 initial plus 52 isolated reruns); it is not claimed as a new uninterrupted run and does not cover the R1 counterexample or validate stale tracked outputs.

The committed browser vendor remains SHA-256 `505d444226af79f6ccda1cd116dd958495d9b91de224866dbb423b35a6916b27`. The tracked export runtime is `9abf16b4d0b4f966273b34b934b730b13fef3ac3788214322c690ba18bfbf708` and the tracked editor bundle is `317245b747fa0a74e5862c177013a6a9aeb3278dde83e42d388cdba03a3c480a`; neither contains the integration identifiers. The local ignored `dist` runtime contains an older integration without the RC0 policy/owner-disposal implementation. No browser execution of these old generated artifacts is claimed by this review.

Keep the accepted current/legacy semantics, safe decoders, routing and native-resource fixes. Existing `v0.18.3-rc.0` and checkpoint tags remain immutable. Fix R1 in a successor candidate, publish host artifacts deliberately under R2, and handle R3 without silently changing kept-configuration semantics. Hardware and remote-service acceptance remain outside the bounded source checks.

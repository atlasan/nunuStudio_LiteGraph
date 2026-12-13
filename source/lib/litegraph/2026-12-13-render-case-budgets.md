# Portal and Star Wars render-case budgets

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `9a8569f7b`

Close the two stock-runner timeout cases identified by [RC2 acceptance](2026-12-13-rc2-publication.md). Previous identical-assertion comparisons measured Portal at 77.669 s before / 74.197 s on RC2 and Star Wars at 82.118 s before / 88.215 s on RC2 under software WebGL. These exceed the generic 60-second case budget on both publications. They did not demonstrate a new runtime assertion regression.

Use the existing per-project quirks table to declare only Portal and Star Wars as Playwright slow cases, with an explicit reason. [Playwright slow annotations](https://playwright.dev/docs/api/class-test#test-slow) give those cases three times the configured budget (180 seconds). The global timeout remains 60 seconds. Frame count, virtual time, screenshot baselines/tolerances, serialize/parse assertions, strict console checks and every other case remain unchanged. No case is skipped, marked expected-failure or retried to hide a failure. No runtime, graph semantics or project data is changed; this closes an insufficient verification budget and does not claim an engine performance improvement.

## Verification

An isolated clean-installed candidate ran the stock current-project runner with one worker, zero retries and snapshot updates disabled, **without any command-line timeout override**. All 13 example render/round-trip cases plus the textured ZIP standalone playback case pass (14/14). Portal completed in 35.5 s and Star Wars in 30.3 s in this run; the declared budgets retain headroom for the heavier load observed in RC2. Both the earlier slower measurements and these faster samples are evidence of environment-sensitive cost, not a performance benchmark.

Reproduce with `npm ci --ignore-scripts` and `npm run test:e2e -- --workers=1 --retries=0 --update-snapshots=none test/e2e/examples.spec.mjs`. The normal source compiler must be ready before starting case timers. Separate dependency/browser-tool checks and final production publication acceptance are linked from the newer host-gap closure. No new test, fixture, framework or screenshot baseline is added. RC0, RC1 and RC2 objects/targets remain unchanged; parallel work is preserved.

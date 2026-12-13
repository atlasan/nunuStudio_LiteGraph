# RC2 export inventory verification correction

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `3db87fd25`

The complete existing 163-case current-project browser suite detected an outdated expected ZIP inventory. The approved exporter fix `6b1242f1e` includes the minifier notice sidecar `nunu.min.js.LICENSE.txt`; the sampling/export check still expected the earlier seven entries. Correct that one expected filename. Keep the required notice, runtime/exporter source, pixel assertions, screenshots and timeouts unchanged. No new test, fixture, framework or baseline is introduced.

The initial complete run passed 158 cases and failed five: four 60-second example timeouts (AR, PBR, Portal, Star Wars) and this stale inventory assertion. No product regression is inferred from those timeouts without an isolated repeat. The final closure record records the isolated outcomes, subsequent production build and exact release acceptance.

Reproduce the existing affected browser case with `npm run test:e2e -- --project=current --workers=1 test/e2e/shadergraph.spec.mjs:2906`; examples use `test/e2e/examples.spec.mjs`. Start the normal source test server and wait for its minified runtime to be ready before starting the case timers. Case timeout remains 60 seconds and retries remain zero. RC2 keeps the source milestone and accepted versioned compatibility policies; RC0/RC1 tags remain unchanged.

The isolated invocation selected 21 existing cases (13 examples, seven shader-example cases matched by the example selector, and the affected export case). Nineteen passed, including complete textured standalone ZIP playback with the corrected inventory. AR and PBR passed under the original 60-second limit; Portal and Star Wars still timed out during frame capture. Their prior-runtime comparison and final production acceptance remain distinct verification work, not a counted pass here.

# RC3 exact source integration

> **Date** 2026-12-14 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `2321a299d`

Vendor the tracked LiteGraph **0.18.3-rc.3 browser ESM milestone** from [source `19c47ec846dac33a638a6819c40c2cb4da664556`](https://github.com/atlasan/litegraph.js/commit/19c47ec846dac33a638a6819c40c2cb4da664556) using the official sync command, without `--local`. Its SHA-256 is `ccff67c0d295845f6dccaad7f1b42718a977a18a1e778bf62d7daa931865f52e`, matching both the committed upstream blob and completed local package build. After replacing only the release version string, it is byte-identical to the preceding verified RC2 vendor. All editor/runtime imports and the webpack include rule resolve to this one file; no alternate local or parallel worktree build is selected.

The host package remains 0.98.48 and its committed dependency lock is unchanged. This source bridge retains the production dependency repairs, source-built JSHint and scoped render budgets from the [host-gap closure](2026-12-13-host-gap-closure.md). Its complete 163-case host gate remains identified by that earlier source; RC3's change is version-only, with fresh production version/save/reopen/export acceptance recorded separately after rebuilding.

Source static validation passes for 481 files. The upstream pre-commit gate phases pass 99 Jest suites / 1,649 tests / 46 snapshots, 224 integrations, strict consumers/package/classic checks, all 12 builds, required Firefox 38/38 and execution parity 5/5, plus snapshot freshness. Full clean-clone release CI follows on the committed upstream source. Graph semantics, slots, policy-marker version 1, canonical preflight/public loader adapters, ISP and historical NodeScript support are unchanged. RC0–RC2 tag objects/targets and parallel source work remain fixed.

This records source provenance, not acceptance of the older tracked host distribution. The new production publication and reciprocal final closure links are separate commits. No Tentone feature candidate or retirement is imported.

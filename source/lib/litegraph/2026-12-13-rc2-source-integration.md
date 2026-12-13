# RC2 source integration checkpoint

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `07a83144a`

The host vendors the exact LiteGraph 0.18.3-rc.2 milestone from upstream [`ca6dd1c0a0bf4f52d6ce1ba44cdde67443c884fd`](https://github.com/atlasan/litegraph.js/commit/ca6dd1c0a0bf4f52d6ce1ba44cdde67443c884fd). Its browser ESM SHA-256 is `5d9c260755d02ae9397902748f3b0df09fc0657c8e3bcec19764b743076f46c2`, identical to upstream tracked and local package builds. The host package remains 0.98.48.

The restored public loader dispatch, canonical preflight, per-import policy choices and exception-safe nested scopes from `aff61795f` remain. No graph ports, positions, mode numbering, marker version or accepted legacy/current semantics are changed. Required decoder, permission and resource fixes are retained. The source check passes for 481 files; targeted loader/preflight ESLint passes.

Upstream pre-commit verification passes 99 Jest suites, 1,649 tests, 46 snapshots, 224 integrations, strict consumers/package contracts, all 12 builds, 38 Firefox cases, five parity cases and native WebGL 1/2 restoration/ownership checks. The milestone matches the completed local build. Full clean-clone release proof and the complete 163-case host suite plus clean production save/reopen/export acceptance follow in the linked RC2 closure records.

This is source provenance, not acceptance of the older tracked host distribution. The publication build is a separate commit. Existing RC0/RC1 tag objects and targets remain unchanged; parallel work is preserved. The optional cross-application WebGLStudio verifier is absent from the sibling checkout, so that external parity is not claimed. Physical devices, real external network services and native/mobile packaging retain explicit limits.

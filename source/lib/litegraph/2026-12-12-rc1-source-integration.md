# RC1 source bridge

> **Date** 2026-12-12 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `75cb27cba`

The host now vendors LiteGraph 0.18.3-rc.1 from upstream [`1f8877b045d1ddfbcfab5eda984f3602f712e864`](https://github.com/atlasan/litegraph.js/commit/1f8877b045d1ddfbcfab5eda984f3602f712e864). The browser ESM SHA-256 is `c28f3f7c32ff8130bd2a867ff6ebb01ec6ca0be8f8c4e4b78c849651147baf69`, identical to the upstream local package and tracked milestone. This source bridge includes the R3 kept-owner repair without changing the accepted semantic profiles or graph topology. The host package version remains 0.98.48.

Canonical adoption is separately committed in `e328fd3ec`, with own-field copy coherence in `75cb27cba`. The three historical compatibility cases pass, including save-before-Play, shared/unused/local definitions, reopen and fresh behavior initialization without another prompt. The import-copy probe preserves an own `__proto__` metadata field without installing a prototype. Targeted helper lint passes; host static checks pass (481 source files).

Upstream pre-commit verification passes 1,649 Jest tests, 224 integrations, 38 Firefox cases, five parity cases, strict consumers/package contracts, a fresh 12-bundle milestone and native WebGL 1/2 cleanup/context ownership. Final clean-clone proof and the actual production editor/runtime plus exported ZIP acceptance follow in the linked closure ledger. This bridge record is provenance; it does not claim that the older tracked host output has already been refreshed.

The build-command note in AGENTS now agrees with package.json: `build` does not bump the version; `release` does. Existing RC0 tags remain unchanged. The [upstream R3 record](https://github.com/atlasan/litegraph.js/blob/1f8877b045d1ddfbcfab5eda984f3602f712e864/agents/executions/2026-12-12-kept-configuration-retirement.md) explains the retained-state contract.

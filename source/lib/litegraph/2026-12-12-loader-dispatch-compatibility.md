# Public loader dispatch compatibility after RC1

> **Date** 2026-12-12 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `f43c8d3a0`

This repairs RC1-1 in the [independent final review](https://github.com/atlasan/litegraph.js/blob/2745ff6169ba6a75b48f97baedf8ea18a209d9c5/agents/audits/2026-12-12-rc1-independent-final-review.md). Both project entry and child recursion again dispatch through the public `ObjectLoader.parseObject()` method. Subclass and instance overrides receive the root and every nested object, including custom object factories. Direct subtree entry remains supported.

Canonical preflight still precedes resources and public object construction for a project. A scoped WeakSet identifies the exact prepared object tree, so ordinary recursion does not repeat preparation or reset the chosen policy. A new or unrelated document gets its own preflight even when imported reentrantly by an override. Previous prepared objects and resolver state are restored in `finally`, including on refusal or thrown overrides. There is no global default and no serialized runtime context. The existing all-marker validation and input-copy behavior remain intact.

## Verification

The candidate runtime builds successfully with `npm run build-runtime`. Static checks pass for 481 source files. Targeted ESLint on `source/core/loaders/ObjectLoader.js` with the source's ES2020 syntax passes; local pre-existing style violations in that already-changed file were corrected without rewriting other files.

Probes against the actual candidate runtime verify 12 scenarios:

- Project and direct subtree subclass hooks run for root, child and grandchild with one preflight each.
- An instance override receives all three objects; a custom child-object adapter is honored.
- Shared, unused and local definitions adopt legacy once; explicit current graph and legacy node overrides remain authoritative. Binary-independent serialization/reopen needs no new choice, preserves saved positions and does not mutate caller data.
- Cancellation occurs before resources or object overrides. A later future marker refuses before prompting or constructing resources.
- Both project and subtree imports invoked by a hook have independent choices; the outer legacy scope resumes after an inner current scope.
- A rejected nested import restores its outer scope. A thrown hook clears its boundary, and reuse of the loader makes a fresh choice for the next document.

The probes use the existing runtime with minimal DOM support. No repository test suite, fixtures or framework was added or expanded. The final clean publication build, actual production editor save/reopen/ZIP playback and static-runtime acceptance follow separately; this record does not claim that the older tracked RC1 distribution already contains the repair.

## Compatibility and publication

This is a post-RC1 branch fix. The vendored LiteGraph remains exactly upstream `v0.18.3-rc.1` (`1f8877b0` executable source), and host version 0.98.48 is unchanged. No graph ports, positions or semantics policies are migrated. Keep the approved canonical adoption and security/resource fixes. Existing RC0 and RC1 tags remain immutable. The [upstream roadmap](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/plans/roadmap.md) tracks the separately committed documentation cleanup and final linked acceptance.

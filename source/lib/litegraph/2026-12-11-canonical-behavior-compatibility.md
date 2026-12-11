# Canonical behavior compatibility closure (R1)

> **Date** 2026-12-11 · **Kind** execution · **Status** final · **Base** `nunu_litegraph` @ `92b05c54d`

Project import now preflights every known canonical graph before loading project resources: script instances, shared definitions (including unused definitions), and script local definitions. The loader uses the existing pure upstream graph preparation helper, validates every marker before asking a question, asks once for all ambiguous paths, and persists the resulting copied documents. Explicit saved graph/node policies win. No version guessing, serialized callbacks, port/geometry changes or caller-data mutation is introduced.

The direct `parseObject()` subtree entry used by templates has the same preflight; private recursive construction consumes the prepared subtree without repeating the boundary. Runtime behavior instantiation and program save/clone can therefore use marked canonical definitions independently of the original import resolver.

Verification: the authorized historical editor case covers cancellation, shared/unused/local definitions, mixed explicit profiles, save before Play, reopen and fresh program initialization without another prompt. All three existing compatibility cases pass with one worker and the normal minified runtime. Static checks pass for 481 source files; the new helper passes targeted lint. A pure probe confirms source immutability and one choice across shared/local graphs; an unsupported later definition refuses before prompting (`compatibility-invalid`, zero prompts). The first browser-server attempt exceeded its existing 180s startup limit before cases began; the unchanged retry passed all three cases. No limits or baselines were changed.

This closes the source persistence counterexample in [the host review](RC0-REVIEW.md). Actual tracked-output import/export acceptance belongs to the separate R2 publication part. The upstream [closure work](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/plans/2026-12-11-rc0-review-closure.md) tracks R3 and the final linked proof. Existing RC0 tags remain fixed.

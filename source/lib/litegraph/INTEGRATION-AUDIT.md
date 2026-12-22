# LiteGraph integration audit

> **Date** 2026-12-07 · **Base** `nunu_litegraph` @ `81752030`, vendoring LiteGraph `LG/dev` @ `2405b437`

**Vendored (2026-12-22):** LiteGraph 0.18.3-rc.4 milestone `c7a4b31b` (`LG/dev` @ `25d5b6e4` plus version and bundles); LiteGraph/shader suites 141/145 with three load timeouts passing alone and one older Import Graph failure, Proving Ground 33/33. [Details](COMPATIBILITY.md#successor-0183-rc4-2026-12-22).

**State (2026-12-11):** N1–N17 and N19 are done. N18 is implemented in the `node-base-compat-2026-12-11` checkpoint. The full candidate passed 142 existing LiteGraph/shader cases; after the final nested cleanup error-path fix, the exact final bundle passed all 52 affected LiteGraph host cases and upstream native WebGL 1/2 checks. [Exact hashes, acceptance boundaries and reciprocal upstream closure links](COMPATIBILITY.md). Vendored source: LiteGraph `LG/dev` `40e2ac96`, with exact hash and component commits in the linked provenance. Host shader adapter source is unchanged from the full run. The original shader topic is preserved separately; the initial working-tree verification is now followed by documented component commits.

This is a read-only review of how nunuStudio hosts LiteGraph: what is done, what nunuStudio works around, and what to do next. It has two counterparts in the LiteGraph repository (sibling checkout `../litegraph.js`), covering the LiteGraph side:

- the [nunuStudio host integration audit](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/audits/2026-12-07-nunustudio-host-integration.md) (findings **A1–A16**);
- the [host runtime contract](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/plans/2026-12-07-host-runtime-contract.md) plan (workstreams **A–H**).

## Where the integration stands

**What works:**
- Script graphs run on the engine frame loop, in fixed-step phases (`ready`, `beforePhysics`, `afterPhysics`, `frame`, `late`).
- The behavior layer ([GAMEPLAY.md](GAMEPLAY.md)) provides shared definitions with parameters and overrides, scoped variables, typed events, interfaces, state machine, tween, templates, input actions and contexts, and save slots.
- Graph Debug, Shader Graph materials ([SHADER-INVENTORY.md](SHADER-INVENTORY.md)) and WebGLStudio `.GRAPH.json` import and export are in place.

**Evidence that it works:**
- 14 LiteGraph Starters and the Graph Proving Ground (33/33);
- about 40 LiteGraph and about 68 shader Playwright tests.

**What nunuStudio uses from LiteGraph:**
- **Document APIs:** `validateGraphData`, `configureValidated`, `transact`, typed `events`, `getMissingNodes`, `getExecutionBlockReason`, `start(0, {manual: true})`, `onHook`, `menus.register`, subgraph definitions.
- **Extension seams:** packs and flavours (N12). Not yet: `static def`, `declareCapabilities`, link styles, search providers, value types.

## Workarounds that wait on LiteGraph

Each of these needs a LiteGraph core change first; the right column names the plan workstream. Keep them as they are until the matching LiteGraph change lands, then delete them in the same pair of changes.

| Workaround | Where | LiteGraph plan |
|---|---|---|
| Reads `graph.ancestorsCall` so a nested graph samples input once per frame | `core/objects/script/LiteGraphContext.js` (`firstInputFrame`) | not covered by stage 1 (A3 removed the rest of this row) |
| JSON walk over `properties.nunu_uuid` on paste and instancing | `BehaviorGraph.remapGraphNodes`, `LiteGraphScript.remapReferences` | C1 reference kinds |
| A full `localBehavior` copy in every instance; definitions, parameters and overrides implemented here | `BehaviorGraph.js`, `LiteGraphScript.toJSON` | C2 definition library |
| Whole-graph snapshots into project history; reads `_graph_stack`, `_view_stack`, `_subgraph_node` | `editor/gui/tab/litegraph/GraphHistory.js` | D1 history adapter |
| Fakes `_subgraph_node` to open a shader graph from a texture node | `litegraph_nodes/LiteGraphShaderTextureNodes.js` | D3 |
| Breakpoints on `onHook`; own trace | `BehaviorRuntime.js` | E2 debugger |
| Re-registers about 46 vendored texture, fx and `math3d` ids; reads private GLSL fields | `litegraph_nodes/LiteGraphTexture*.js` | B4 |
| Host argument labels, fragment/material masks and host-specific shader nodes | `core/materials/shader-material-nodes.js`, `ShaderGraphMaterial.js` | G typed material codegen; portable N18 generators now upstream |
| Event bus, scoped variables, state machine, tween, delay, interfaces | `BehaviorRuntime.js`, `BehaviorGraph.js`, `LiteGraphBehaviorNodes.js` | F behavior pack (moves upstream) |

## Tasks that do not wait on LiteGraph

| # | Task | Status |
|---|---|---|
| N1 | One cleanup path when a graph fails. Phase errors leaked spawns and owned materials and logged nothing; `node-error` cleaned up and logged. | done |
| N2 | Two different nodes were titled **Set Material Uniform**. The action node `nunu/materials/uniform_set`, which writes to an owned copy, is now **Apply Material Uniform**. The continuous `nunu/material/uniform_set` keeps the name. | done |
| N3 | `shader-material-nodes.js` claimed a shared copy in LiteGraph (none exists), was a CommonJS/UMD wrapper, and failed lint with 680 errors | done: an ES module that passes lint |
| N4 | Node menu entries found editor panels by CSS class and by matching summary text | done: they call `ProgramInspector.showInputMapping` and `LiteGraphScriptInspector.showDefinition` |
| N5 | Hard-coded English in the LiteGraph and Shader Graph tabs, Graph Debug and the behavior inspector | done: the tab toolbars, status bar, node menus, Graph Debug, the behavior inspector and the behavior declarations read `Locale` keys (`behavior*`) |
| N6 | The LiteGraph and Shader Graph tabs duplicate canvas setup, export and resize code | done: shared `GraphCanvasTab` helpers |
| N7 | Refreshing the vendored LiteGraph is a manual `cp` with no recorded revision | done: `scripts/sync-litegraph.mjs` copies the bundle and stylesheet and updates the revision |
| N8 | Graph Debug showed only the root graph | done: double-click a subgraph or function node to open it; **Up** and a breadcrumb lead back. Breakpoints and values work on inner nodes |
| N9 | The script graph tab had no node palette (the ES5 editor had one) | done: **Nodes** in the toolbar opens `GraphNodePalette`, built on `LiteGraph.palette`. It lists Recent, nunuStudio nodes by catalog category and the LiteGraph library by pack, with search and favourites. Drag or double-click adds a node as one undoable edit; shader-only types are left out |
| N10 | Node ids mixed namespaces: `nunu/material` vs `nunu/materials`, `nunu/object` vs `nunu/objects`, `objects/proximity` vs `query/proximity`, and top-level ids such as `nunu/keyboard` | done: every type follows `nunu/<domain>/<name>`. 24 renames in `LiteGraphNodeRenames.js` load old types as new ones through automatic LiteGraph replacements; `scripts/migrate-litegraph-node-types.mjs` migrated the examples and catalogs. The Material/Materials and Transform/Transforms categories were merged |
| N11 | Older nodes overlapped newer ones: Scene Events vs phases, Keyboard/Mouse vs Input Action, Set Position vs Set Transform | done, by sharing code instead of deprecating. Each node keeps what only it offers (Scene Events: stopped, resized, app data; Keyboard and Mouse: direct keys, pointer position, wheel). Set Position, the new Set Rotation and Set Scale, and Set Transform write through one `writeTransform`. Keyboard, Mouse and Input Action fire transitions through `emitInputTransitions`, and `validObject` uses `canBindObject`. Descriptions point between the overlapping nodes. The Proving Ground beacons now also turn and pulse, and its generator gives build-generated ids stable values, so rebuilding is byte-identical |
| N12 | About 200 vendored node types (html, midi, network…) appear in script graphs unfiltered | done with LiteGraph pack flavours (plan B5, merged into `LG/dev` in `ec7212ad`; [record](https://github.com/atlasan/litegraph.js/blob/LG/dev/agents/executions/2026-12-09-pack-flavors.md)). `LiteGraphNodePacks.js` groups the nunuStudio types into built-in packs, one per domain (`nunu/<domain>`, plus `nunu/texture`), and makes the *nunuStudio game* flavour the default. A script graph's palette offers 243 types instead of 311. The palette's Packs view picks the flavour and turns packs on or off, and the search box and canvas menu follow. Packs outside the flavour still load; `is:all` lists them. The editor now persists LiteGraph settings, including favourites, search history and tunings |
| N13 | Capability notes repeat for every tagged node | done: `getDiagnostics` gives one note per capability per graph, naming up to four nodes ("Uses audio: Chime at half volume, Chime state."). Clicking it selects those nodes. The Proving Ground and texture import specs pin the new notes. The regex that guesses capabilities stays until LiteGraph's capability probes (B2) |
| N14 | `BehaviorTemplates` wraps `dispose`, `update` and `setBuffer` on instance objects and repeats `Scene.initialize`'s start sequence | done. Scenes and templates start scripts through one `startScripts` (`BehaviorRuntime.js`). A template root carries a `lifecycleOwner` instead of the wrappers: the scene's update, phase and dispose walks skip it until its scripts are ready, and dispose it through the template. `AudioEmitter` ignores a buffer that arrives after dispose, for every emitter. The template's per-object cleanup and the Ready dispatch stay until A2 and A4 |
| N15 | `BehaviorEdit` snapshots every LiteGraph script in the project on each inspector edit | done: an edit snapshots the script and the definitions; only Update Definition adds the graphs of the definition's other instances |
| N16 | Untested editor paths need a manual checklist (see below) | done |
| N17 | LiteGraph `LG/dev` merged the node base series (`b6e7a37`). It changes no API nunuStudio calls, but Events Delay, Counter and Timer now order their outputs differently | done: `46e86409` is vendored, and 141 of 142 LiteGraph and shader tests passed. The Proving Ground gate step timed out once under load and passed twice alone; its 5 s poll is tight on a busy machine |
| N18 | Use upstream GLSL signatures, cubemap uniforms, stage functions and round; preserve this host’s saved argument labels | implemented at the compatibility checkpoint: redundant generators/override removed, narrow label adapter retained; [candidate/full and final/affected acceptance](COMPATIBILITY.md) |
| N19 | LiteGraph `LG/dev_host_seams` (`6df2f8f5`, merged into `LG/dev` in `2263dcc3` after clean-clone CI) adds three host seams: the palette `graph` option (plan D4), `LiteGraph.setIdSource` (C6), and load warnings for links an automatic replacement drops (C5) | done: `GraphNodePalette` asks the palette with `{graph}` instead of its own filter. The Proving Ground generator seeds `setIdSource` instead of rewriting ids, and rebuilds stay byte-identical. `LiteGraphScript` lists dropped links from `configured {replaced}` as warnings in the diagnostics bar. `LG/dev` `34f49651` is vendored; its bundle is byte-identical to the tested `6df2f8f5` build |
| N20 | LiteGraph host runtime contract stage 1 (`LG/dev_host_stage1`) removes five workarounds | done, on `nunu_host_stage1`. **A1:** each script graph has `graph.setClock` on engine time and steps with `graph.step({dt, time})`; the `LiteGraph.getTime` swap and `setGraphFrame` are gone. **A2:** the engine phases are registered LiteGraph phases (`LiteGraphContext.behaviorPhases`); nodes implement `onPhase(name, {dt})`, `registerNunuNode` declares the phases, `dispatchPhase` calls `graph.runPhase` (BYPASS nodes now sit out phases too), and `Scene.updatePhased` uses `LiteGraph.FixedStepper` (`behaviorRuntime.stepper`). **A3:** `graph.host` is the script; the `owners` map is gone and `scriptContext` reads `node.getHost()`. **A4:** `graph-stopped {reason: "error"}` is the one cleanup point; under the default `stop` policy a node error outside a step also stops the script. **A6:** `graph.visitNodes` replaces the `_nodes` walks in `LiteGraphScript`; `outputCarries` reads `node.getOutputValue`. **B1/B2:** the catalog lives in `def.meta.nunu`, ports come from `LiteGraph.getNodeSlots`, capabilities are LiteGraph capabilities (`registerCapability` for `scene`, `gpu`, `code`, `storage`; vendored types through `declareCapabilities`) instead of the regex. `xr` and `webcam` stay unregistered, so the palette never hides them. `BehaviorTemplates`' remaining cleanup is engine work (meshes, bodies, cameras, audio), not a LiteGraph workaround |
| N21 | LiteGraph `LG/dev_link_activity_menu_ids` (plan M4) adds the built-in `activity` link style (E1) and stable menu item ids with `LiteGraph.menus.hide` (D2) | done: Graph Debug's `LiveGraphCanvas` sets `link_styles = ["activity"]` and drops its `renderLinkPath` override, its `link._last_time` sampling and the white-pulse suppression; `getLinkActivityValue` compares the shown value, so a new vector with the same components does not pulse. A link carrying `true` stays lit while the graph steps; paused for over a second it no longer does. The Shader Graph hides Search, Insert subgraph and Convert selection to subgraph with `LiteGraph.menus.hide(ids, {canvas})` and replaces **Add Node** by `id === "canvas.add-node"`, so translated labels no longer break it. The style compares the graph's stamps only with their previous values, so it works with this host's `LiteGraph.getTime` swap during `runStep` and with a per-graph clock later. Checked: `test/e2e/litegraph` 55/55; shader suites all pass alone except the known `shadertexture.spec.mjs:819`; by hand, Input monitor in Graph Debug pulses and the Shader Graph canvas menu shows Add Shader Node without the hidden items |
| N22 | LiteGraph `LG/dev_diagnostics_store` (plan M8, contract C4) adds the diagnostics store `graph.diagnostics` | done, on `nunu_diagnostics_store`. The diagnostics bar renders the store alone and follows `diagnostics-changed`, so runtime node errors (phase errors included) show while the graph runs. `getDiagnostics` no longer merges seven sources: it reruns this host's provider and returns `graph.diagnostics.list()`. What only nunuStudio knows (behavior bindings, Scene Object bindings, `operationError`, legacy execution metadata, one "Uses X" note per capability) is the `nunu` provider, `LiteGraphScript.hostDiagnostics`; LiteGraph supplies missing nodes, the execution block, dropped links (C5), node errors and dropped events. The `loadIssues` map, the `configured` dropped-link listener and the phase-error `operationError` write are gone; validation repairs are reported into the store's `load` source. Each entry's `fix` is a button; the legacy execution model button is now that fix (label still localized). Fixing a cause clears its entry: checked by hand in the editor (an unbound Scene Object warning goes when the node is bound; an isolated node's error goes with its Clear fault button; removing and restoring a bound scene object adds and clears its warning) |

## Manual checklist for untested paths

Run `npm start`, open **File → Examples → LiteGraph Starters → Graph Proving Ground**, and check the console stays clean throughout.

1. **Toolbar:**
   - Select two connected nodes, then **Extract Subgraph**.
   - Undo, then redo.
   - Select a subgraph definition, then **Add Function Call**.
   - On a behavior instance, **Compare Definition**.
2. **Diagnostics bar:**
   - Load a project with an unknown node type: "Unavailable node type" appears.
   - Load one the loader repaired: "Repaired when loaded" appears.
   - Load a graph with legacy execution metadata, then click the fix.
3. **Graph Debug:**
   - Pause, Step frame, toggle a breakpoint, Apply runtime values.
   - Double-click a **Proof row** on the Proof board, select an inner node, then **Up**.
   - Switch scripts with the picker, then **Focus preview**.
4. **Node palette:**
   - Click **Nodes**, search, star a node, double-click one and drag another onto the graph, then undo and redo.
   - Click **▤**, turn on LiteGraph **Audio**: audio nodes appear in the palette and the canvas menu. **Reset to the flavour** hides them again. Reload: favourites and tunings persist.
5. **Script inspector:** change Tick interval and toggle Tick enabled; the graph's rate follows. **Make local** on a behavior instance.
6. **Phase errors:** a node that throws in a phase stops only its script. Its spawns and owned material copies are released, and the console names the script and node.
7. **Save and reopen:** the project reopens with the same graphs, and Play runs them.

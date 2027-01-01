# LiteGraph integration

For reusable behavior definitions, input actions, explicit tick phases, controllers
and the interaction playground, see the [gameplay integration guide](GAMEPLAY.md).

The maintained editor and standalone runtime source import the same vendored LiteGraph ESM build. The build is the Atlasan LiteGraph 0.18.3-rc.6 development build (`b813b2d0` on `LG/dev`). Its MIT license is included here.

The [0.18.3-rc.0 integration](RC0-COMPATIBILITY.md) records the versioned session/output policies, import choice, owner disposal and exact bundle provenance. The [independent completion review](RC0-REVIEW.md) identifies the remaining canonical behavior-definition adoption and host generated-output publication work; source acceptance does not certify the older tracked editor/runtime payloads.

The [canonical behavior adoption repair](2026-12-11-canonical-behavior-compatibility.md) closes R1 for shared, unused and local definitions; tracked-output publication remains a separate acceptance step. The canonical import copier preserves own serialized foreign keys without installing them as object prototypes.

The [RC1 source bridge](2026-12-12-rc1-source-integration.md) identifies the repaired kept-owner runtime and canonical import fixes. Production output and exported playback are verified separately. Runtime exports also retain the minifier notice sidecar referenced by the generated script.

The earlier `node-base-compat-2026-12-11` compatibility checkpoint is identified by its exact bundle hash in [compatibility verification](COMPATIBILITY.md); the source revision above identifies the committed upstream implementation. That record cross-links the upstream contracts and identifies the completed node-base source stabilization, N18 integration and preserved parallel source.

The build embeds the full [LiteGraph MIT notice](LICENSE) in the editor and standalone runtime JavaScript. Project exports carry the notice in the runtime script they copy.

To refresh the bundle and stylesheet, run `npm run sync-litegraph`. It copies the milestone bundle from the LiteGraph checkout's `build/` directory and its stylesheet into this directory, and records the version and revision above. To try unreleased LiteGraph changes, run `npm run build` in the LiteGraph checkout, then `npm run sync-litegraph -- --local` here. Pass `--source <path>` when the checkout is not `../litegraph.js`. Then check the editor, Play and Stop, and exported playback.

```sh
npm run sync-litegraph -- --local
npm run test:e2e -- test/e2e/litegraph
```

The [integration audit](INTEGRATION-AUDIT.md) lists what nunuStudio works around in LiteGraph, what moves upstream, and the open integration tasks.

In nunuStudio, add a **LiteGraph Script** from the scene editor’s script drawer. Double-click it in the project tree to open the graph. Click **Nodes** in the graph toolbar for the node palette: search it, star favourites, and drag a node onto the graph or double-click it to add it. The palette's **▤** button opens the Packs view. Pick a flavour there and turn single packs on or off; the search box and the canvas menu follow the same choice. The default flavour, *nunuStudio game*, offers the nunuStudio packs and LiteGraph's events, logic, math, strings, objects, widgets and WebGL textures. Audio, MIDI, graphics, geometry, gamepad, HTML, network and library packs are off by default. Graphs that use them still load and run, and typing `is:all` in a search lists them. Drag an object from the project tree onto the graph to add a **Scene Object** node bound to it. Drop it on an existing Scene Object node to rebind that node, or on an object input to add a bound node already connected to it. You can also select the target in the project tree, right-click a Scene Object node, and choose **Bind selected scene object**. A **Set Position** node accepts that object and a three-component vector. The binding stores the object UUID and resolves it inside the script’s scene, including when Play runs a clone of the project.

The graph editors also load LiteGraph's editor extensions from `litegraph.extensions.mini.js`, which the sync script copies next to the bundle. It imports `litegraph.mini.js` and registers nothing on load; the editor picks the extensions with `registerBundledExtensions`, so the runtime does not load them. They add reroutes (double-click a wire, or press R while dragging a link), Link tools (name outputs, Ctrl-click wires to select them, Alt+L reveals hidden wires), keyboard editing (arrows move the selection, Tab follows connections, F centers, Ctrl+G groups), Auto connect (A), the minimap (Alt+M), Jump (Alt+J), Ctrl+B bypass and Ctrl+M mute. Hold Space to pan. Hold a number key and click empty canvas to place a node: 1 number, 2 boolean, 3 string, 4 watch, 5 console, 6 Scene Object, 7 Scene Events, 8 Keyboard, 9 Get Transform. The **Options** button opens LiteGraph's options and settings, including which extensions are on; **Keys** lists the shortcuts and lets you rebind them. Both are kept between sessions. nunuStudio sets a few defaults of its own in [GraphCanvasTab.js](../../editor/gui/tab/litegraph/GraphCanvasTab.js): mode-and-run pins, link spotlight and dim-by-type, dropping a node on a wire inserts it, and dropping a link on a widget adds its input and connects it. The Graph Status chip and the subgraph commands are left out, because Play and Stop run the graph and shared behavior definitions must not be removed as unused. Quick node keys place only types the graph accepts, so they do nothing in a Shader Graph.

Graph edits are steps in the project history, so **Edit → Undo**, Ctrl+Z and Ctrl+Y undo and redo graph and scene changes in the order they were made. The bar at the bottom of the graph lists Scene Object nodes that are unbound or point at an object outside the scene, unavailable node types, and fixes the loader made when the project was opened. Copy and paste a script together with the objects it references, and the copy refers to the pasted objects. References to objects outside the pasted selection are kept.

When a running graph fails, it stops and nunuStudio reports the script and node in the console. A graph saved with an execution model this build does not provide stays editable and does not run.

Earlier projects with `LiteGraphScript` data and the `nunu/object` and `nunu/position_set` nodes open through the normal project loader. Node types follow `nunu/<domain>/<name>`. Types renamed since a project was saved, such as `nunu/object` (now `nunu/object/binding`) and `nunu/position_set` (now `nunu/transform/position_set`), load as their new types; the table is in [LiteGraphNodeRenames.js](../../core/objects/script/LiteGraphNodeRenames.js), and `node scripts/migrate-litegraph-node-types.mjs` rewrites stored projects with it. The integration uses nunuStudio’s frame loop and saves graph data with the owning project. The prototype-format fixture is in [the browser harness](../../../test/harness/legacy-litegraph.isp).

Invalid graph data fails project loading with a validation error. Missing node types are preserved as placeholders so their saved configuration remains available.

Open the visual scripting projects through **File → Examples → LiteGraph Starters**. The menu uses the bundled binary project when available and falls back to its JSON counterpart. Press **Run** to focus the preview and see the scene’s controls. In **Rover test track**, tap **W** or **S** to take a step, hold either key to keep driving, and press **R** to return to the start.

Open **Graph Debug** to inspect a running script in the **Live Graph** tab. Select a script, click a node to see its outputs, and watch for highlighted connections as values change or events pass through. Opening the tab keeps the visible Run preview ready for keyboard input. After using the picker, press **Focus preview** to send keys to the project again.

**Input monitor** shows what two independent scripts receive when you press keys and mouse buttons, move the pointer, or scroll. The second script also contains a nested listener. All listeners read the same frame of input.

**Graph Proving Ground** puts every scene and gameplay node to work in one phased scene. The **core arena** in front proves the scene nodes; the **gameplay wing** behind its two gates proves the behavior layer from [the gameplay guide](GAMEPLAY.md). Each script marks its row on the camera-mounted **Proof board** once its part has run, and the tally counts to 33.

Core arena:

| Script | Nodes | What to try |
| --- | --- | --- |
| Self test | Scene Events, Sequence, Spawn Primitive, Delay, Delete Spawned Object, Camera Projection, Script Context, Find Object, Object Info, Compare | Nothing: on start it spawns a probe and deletes it 0.6 s later, sets a 45° lens, and checks that finding "Rover" by name returns the object its Scene Object node is bound to. |
| Rover drive | Keyboard, Branch, Translate, Set Transform, World Transform, Set Position, Get Transform, and the **Format position** subgraph | Hold W, A, S or D to drive; R returns to the start. The ring follows the rover and the readout prints its position. |
| Beacon collector | Proximity, Once, Visibility, Time, Trigonometry, Set Position, Set Rotation, Set Scale, Counter, Set Object Data, Audio Playback | The beacons bob, turn and pulse. Drive into one to collect it once and hear the chime. |
| Sentinel watch | Look At, Proximity, Light Settings | The sentinel turns to face the rover; its light turns red when the rover comes close. |
| Sentinel sight | Frame Tick, Scene Raycast, vector **Operation** (add, subtract, dot) | Drive behind the crate: the ray from the sentinel's eye toward the rover hits it, and the sight line says the rover hides. |
| Bouncer jump | Collision, Branch, Physics Body, Counter | Press Space while the ball rests on its pad. |
| Crystal pointer | Rotate, Pointer, Mesh Color, Spawn Copy, Delete Spawned Object | Hover the crystal to tint it, click to copy it, press X to remove the latest copy. |
| Windmill control | Animation Playback | Press P to pause or resume the windmill. |
| Camera zoom | Mouse, Camera Projection | Hold the right mouse button to zoom. |
| Media monitor | Ready, Audio Settings, Audio State, Animation State | Nothing: the chime is set to half volume at Ready, and every windmill loop is counted. |
| Proof board | Get Object Data, Keyboard and Mouse Monitor, Timer, Display Text, and 33 linked instances of the **Proof row** subgraph | Read the board: each row reads its own `proven` flag, and the rows chain a running count into the tally. |

Gameplay wing:

| Script | Nodes | What to try |
| --- | --- | --- |
| Phase clock | Ready, Before Physics, After Physics, Frame Tick, Late Tick | Watch the clock: fixed steps run at 60 Hz, independent of the frame rate. |
| Scout operator (**Scout controller** behavior) | Get Parameter, Possess Object, Input Action, Drive Possessed Object, Set Runtime Parameter, Call Behavior Interface | Fly the scout with the arrow keys or the left stick. Hold Shift to raise its runtime-editable speed. Press F to call Pylon A's **Amplify** interface. |
| Input lock | Set Input Context | Hold L: the Scout context is disabled, so the arrows stop flying the scout. |
| Gate west / Gate east (**Slide gate** behavior) | Get Parameter, Input Action, Toggle Slide | Press G or H, or click a gate, to sink or raise it. Both gates run one definition with their own action and timing. |
| Pylon A / Pylon B (**Signal pylon** behavior) | On Proximity, Behavior State Machine, Behavior Tween, Get Behavior Owner, Apply Material Uniform, Get Variable, Set Variable, Emit Behavior Event, Expose Function Interface and its **Amplify** function | Fly the scout to a pylon: it enters its Charged state once, tweens the glow uniform of its own material copy, counts itself in a scene variable and announces itself. |
| Wing display | On Behavior Event, Behavior Delay, Save Slot, Condition, Object properties | Read the event line; it returns to a hint after 3 s. Once both pylons are charged the run time is saved, and the next Ready shows it. |
| Drone bay, Helper drone | Instantiate Template, Destroy Template, Overlap Sphere, Get Behavior Owner | Press E to instantiate up to four helpers, each with its own spinning script; Q destroys the latest. The scanner counts helpers in range. |
| Camera director | Behavior State, Activate Camera | Press C to switch to the wing camera and back. |
| Vault door, Vault keeper | Change Scene Safely, Get Variable and Set Variable in **Play Session** scope | Press V to visit the second scene and V again to return; the session variable proves the trip. |
| XR probe | XR Input Pose, XR Haptic Pulse | With a headset, F pulses the right controller. Without one, the XR line says so and nothing fails. |

The core scripts talk through object data on the **Arena stats** group. The wing uses the behavior layer: shared definitions with parameters, scene events, variables and an interface, and the **Scout** and **Wing** input contexts under the project's input mappings. Capability notes in the diagnostics bar (audio, gpu, storage, xr) are expected. Open **Graph Debug** to follow any running graph while you play. The project is built by `test/tools/build-proving-ground.mjs`, which composes both scenes and builds every graph and behavior definition with the editor's LiteGraph. Rebuild it after changing a node's ports or the layout, and run `test/e2e/litegraph-proving-ground.spec.mjs` to check that the board reaches 33 of 33.

## Preview input

The runtime samples keyboard and mouse state before updating the scene. A key or mouse button pressed and released between frames exposes both transitions in the next sample. Each listening node sees those transitions once per sample, including when a nested graph runs twice. Switching the graph shown in Graph Debug changes only the view.

The Run canvas owns preview input. Opening Graph Debug focuses the visible preview, and using the picker gives the picker keyboard focus. Click **Focus preview** to resume keyboard control. Losing preview focus clears held keys and buttons.

## Shader graph materials

See the [shader implementation inventory](SHADER-INVENTORY.md) for the supported material, ShaderCode, and texture workflows and their verified compatibility scope.

Choose **Assets → Material → Shader Graph** to create a material with a connected Constant and Fragment Color. Double-click the new asset to open the live preview. Select meshes in the scene tree and use **Apply to Selection** in the graph tab, or drag the material asset onto a mesh. Assignment from the graph tab can be undone or redone as one action.

For a mesh with more than one material, select the mesh and use **Material slot** to choose a single slot or apply to all slots. A viewport drop targets the slot under the pointer. A scene-tree drop applies the graph material to every slot in the target mesh or group.

Deleting a material replaces its scene assignments with the default material, including individual slots. Undo restores the asset and its original assignments.

Right-click a material asset and choose **Duplicate** to make a variant with its own graph and uniform values. The variant starts with the same texture assets. **Select Objects** locates every mesh that uses the material, including through a single slot.

Copy textured meshes and paste them into another nunuStudio project to bring their graph materials and bound images or videos into the destination’s asset library. Meshes that share an asset stay linked to one copy. If an asset UUID already exists in the destination, pasted meshes use the destination asset’s current settings.

Deleting a texture clears its shader uniform bindings. Undo restores the texture and every binding cleared by that deletion. GIF textures resume updating, and video textures return to their previous play or pause state and time.

An `.isp` save includes imported video files used as shader textures. Reopening reconnects the material to its video asset and uses the texture’s saved autoplay, loop, speed, and volume settings.

Set **Color space** in the Texture Editor to **sRGB** for authored sRGB color images or **Data (no conversion)** for normal maps and masks. Project saves and copied meshes retain the texture’s color space, mipmap setting, and UV channel.

Use **File → Publish → Web** to bundle the standalone player and its project. The exported Painted Tiles example renders with the same shader and texture settings in the standalone player.

Use **Export Graph** to download a WebGLStudio-compatible `.GRAPH.json` file with the nodes, links, and declared uniform defaults. Save the `.isp` project to keep scene assignments, texture assets, and per-material uniform overrides.

Choose **Export Tuned Graph** to use the current material values as the defaults in a separate `-tuned.GRAPH.json` file. Copy the referenced image files with the graph. Import those images before opening the tuned graph in nunuStudio, or place them at the graph’s resource paths in WebGLStudio.

In the **Material** tab, **Reset** copies a uniform’s graph default into its current material value. Resetting a vector restores all its components in one undoable action. For a texture uniform, import the default texture into the project before resetting to it. **Rename** updates the graph’s Uniform nodes and matching GLSL Snippet references together, and keeps the default and material value.

Use **Find References** to open the shader graph and select the Uniform and GLSL Snippet nodes that reference a uniform. **Remove** becomes available when the uniform has no graph references. Undo restores both its graph default and its material value.

In **Assets → Import → Shader Graph (.GRAPH.json)**, choose the [WebGLStudio material fixture](../../../test/harness/legacy-material.GRAPH.json), then double-click the imported material. The **Shader Graph** tab opens beside the Three.js preview. Edit the constant’s four components to change the material color. Drag the material onto a scene mesh to use it in a project.

Use **Find Node** to search by shader node name, mesh attribute, or a uniform declared on this material. Press Enter to add the first result at the center of the graph view. Right-click the graph to place a node at the pointer. Connect a `vec4` to Fragment Color. The material uses Atlasan LiteGraph’s shader compiler with a Three.js `ShaderMaterial`. A saved `.isp` keeps the graph and mesh binding. Reopening the project regenerates GLSL from the saved graph.

Drag from an unconnected input and release over empty canvas to find compatible uniforms, mesh attributes, and shader outputs. For nodes with multiple outputs, pick the port you want, such as Sample Texture 2D’s **rgb** or **rgba**. Select **New Uniform…** to open the Material form with the compatible types. **Add and Connect** declares the uniform, wires it to the original input, and returns to the graph in one undoable action. Press **Esc** to dismiss the picker or cancel the form.

Drag from an output onto empty canvas to add a downstream node. The picker uses the declared type or resolves it from the connected branch, so an Operation on a `vec4` can offer Fragment Color even before the graph has a material output. Attaching another node keeps existing connections from that output.

Shader graph edits share the project’s undo history. Press **Ctrl+Z** to undo and **Ctrl+Shift+Z** or **Ctrl+Y** to redo. When an edit fails to compile, **Restore Working Graph** returns to the last graph that rendered successfully in that editor tab. The restore is an undoable action.

Import [UV heat tint](../../../test/harness/uv-heat-tint.GRAPH.json) to see a gradient follow the mesh’s UV coordinates. Change Remap’s **max2** from `0.9` to `0.35` to reduce the red channel across the surface. The green and blue channels come from the compose node.

### Painted tiles

Import [painted-tiles.png](../../../test/harness/painted-tiles.png) through **Assets → Texture → Texture**, then import the [Painted Tiles graph](../../../test/harness/painted-tiles.GRAPH.json) through **Assets → Import → Shader Graph**. Double-click the material asset. In its **Material** tab, **Uniforms** lists the texture binding and `red_level`. Change `red_level` from `0.22` to `0.74` to adjust the red glaze while keeping the green and blue channels sampled from the PNG. The `.isp` stores the texture asset, its binding, and the edited value. The graph retains the original uniform defaults.

In the **Material** tab, use **Add Uniform** to declare a `float`, `vec2`, `vec3`, `vec4`, or **Texture 2D**. In the graph, right-click and choose **Add Shader Node → Uniform**, then select the declaration to place a matching input. Connect a texture uniform to **Sample Texture 2D** and choose an imported texture in the Material tab.

Each **Default** field sets the value written to the portable graph. The corresponding field without **Default** controls the current material, and the `.isp` project saves it as an override. For textures, enter the portable resource path in the Default field and choose the actual asset from the texture picker.

### Environment Swatch

Choose **Assets → Texture → Import Cubemap Cross** to import the [compass image](../../../test/harness/compass-cross.png) as a cubemap. Name the file `compass-cross-CUBECROSSL.png` to match the default resource path in [Environment Swatch](../../../test/harness/environment-swatch.GRAPH.json). The material’s **Cubemap** uniform can bind cube assets from the project. **Sample Cubemap** uses the connected direction to select a face. Change `look_direction` from `[-1, 0, 0]` to `[0, 1, 0]` to sample the top face, or connect a mesh normal to vary the direction across the surface. The `.isp` project stores the source image and material binding.

### Ridged Ceramic

Import the [normal-map PNG](../../../test/harness/ceramic-ridges-normal.png) through **Assets → Texture → Texture** and the [Ridged Ceramic graph](../../../test/harness/ridged-ceramic.GRAPH.json) through **Assets → Import → Shader Graph**. The **Normal Map** node samples the mesh UVs and perturbs the surface normal. **Lambert Lighting** combines that normal with the ceramic color, a graph-controlled view-space directional light, and an ambient term.

In the material’s **Uniforms**, set `normal_strength` to `0` to flatten the ridges. Set `light_direction.z` to `-0.76` to turn the light away and see the ambient term. The project saves the normal texture and the edited values with the scene material.

### Copper Finish

Import [Copper Finish](../../../test/harness/copper-finish.GRAPH.json) and open the material’s **Uniforms**. Set `surface_metallic` from `0` to `1` to switch from dielectric shading to a copper-tinted reflection. Set `surface_roughness` from `0.6` to `0.9` to broaden the highlight and soften its peak. Save the project to keep both overrides.

Use **Export Graph** to share the authored defaults with WebGLStudio. Use **Export Tuned Graph** to share the finish with your metallic and roughness settings as its new defaults.

The **PBR Metallic/Roughness** node uses a GGX BRDF with a single graph-controlled directional light in view space. It takes linear base color and can use the mesh normal or the output of **Normal Map**. Metallic is clamped to `0–1` and roughness to `0.12–1` to keep the direct highlight finite.

### Scene lights, shadows and fog

**Scene Lighting** shades a surface with the lights of the scene the mesh is drawn in. It uses ambient, hemisphere, directional, point and spot lights, and their shadows when the mesh has **Receive Shadow** on. It takes the same base color, metallic, roughness and view-space normal as **PBR Metallic/Roughness**, plus emissive and occlusion inputs. In **sRGB** mode, the default, base and emissive colors are decoded before lighting and the result is encoded for display, matching the scene's standard materials. Choose **Linear** to pass colors through unchanged.

**Scene Fog** blends a color toward the scene's linear or exponential fog by camera depth. Its **factor** output is `0` when the scene has no fog. Place it after lighting, just before **Fragment Color**.

Both nodes feed Fragment Color only. They cannot drive Vertex Offset, Discard or the shadow pass, and the editor reports where one is connected.

### Surface helper nodes

| Node | Use |
| --- | --- |
| **Fresnel** | `0` where the surface faces the camera, rising to `1` at grazing angles. Raise **power** for a thinner rim. |
| **UV Transform** | Rotates UVs in degrees around their center, then tiles and offsets them. Without an input it uses the mesh UVs. |
| **Triplanar Sample** | Projects a texture along the world axes and blends by the normal, for meshes without usable UVs. **Sharpness** narrows the blend. |
| **Voronoi** | Distance to the nearest cell point and a random `0–1` value per cell. **Jitter** `0` gives a regular grid. 3D for vec3 and vec4 coordinates. |
| **Fractal Noise** | Sums up to 8 octaves of simplex noise, normalized to the `-1–1` range of **Noise**. |
| **HSV Adjust** | Shifts hue in turns and scales saturation and value. Keeps the alpha of a vec4 color. |

In a LiteGraph script, **Set Material Uniform** drives a float or vector uniform of a mesh's Shader Graph material from numbers, arrays, vectors or colors. The material's own value returns when the script stops, the same as **Set Material Texture** for texture uniforms.

### Runnable shader examples

Open **File → Examples → Shader Examples** in nunuStudio to load an editable copy of one of these projects.

| Project | What to try |
| --- | --- |
| [Shader Material Lab](../../files/examples/shader-material-lab.isp) | Tune the copper roughness, change **Flute count** on the ceramic, and rotate the glaze colors with `film_shift`. The backdrop has its own editable graph. |
| [ShaderCode Gallery](../../files/examples/shadercode-gallery.isp) | Compare two fog depths, a probe-lit sphere, and a ribbon of perspective point sprites. In the scene editor, select the mint region of the Picking Marker and lower its **Signal** to widen the selectable area. |
| [Shadow Filter Studio](../../files/examples/shader-shadow-studio.isp) | Move the blue spheres to compare the coral hard filter and cyan soft filter along curved edges. Adjust **Signal** on the receiver to change the fill level. |
| [Depth Effects Workbench](../../files/examples/shader-depth-workbench.isp) | Run the scene to see the skyline and the curved depth boundary. In the **Depth of field** graph, change focus distance from `4` to `12`. In **Depth-aware upscale**, set depth sharpness to `0` to see bilinear blending at the edge. |
| [Scene Lighting Lab](../../files/examples/shader-scene-lighting.isp) | Run the scene. The floor and four featured materials use **Scene Lighting** and **Scene Fog**, so the sun casts shadows on the Voronoi floor, the warm point light pools in front, and the back fades into fog. The **Pulse the beacon** logic graph drives the beacon's `glow` uniform with **Set Material Uniform**. Set the pillar's `occlusion` to `0.3` to darken its diffuse light, or the marble's `veins` to move its Fractal Noise veins. Move the **Sun** to swing the shadows. |

#### Change the glaze and keep a copy

1. Open **Shader Material Lab** and press **Run** to see the starting colors. Press **Stop** before editing.
2. In **Assets**, double-click **view-angle-glaze**. On the **Material** tab, change the current value of `film_shift` from `0` to `3.14` and press **Enter**. Leave the default at `0` so **Reset** can restore the original colors.
3. Switch to **Shader Graph**. Follow the float from **Uniform** to input **A** on the snippet. **Scene Camera** supplies the view direction on **B**. The snippet adds the shift in radians to the cosine palette. A half turn swaps the colors, while a full turn (about `6.28`) brings them back. The white highlight stays in place.
4. Choose **File → Save as** and give the project a new name. Use **File → Load** to reopen your saved copy, then **Run** to compare the result. Opening the example from the menu again loads the bundled defaults.

#### Compare the other controls

- **Copper and ceramic** — Hold `surface_metallic` at `0.75` and compare `surface_roughness` at `0.15` and `0.65`. The PBR highlight changes independently of the studio reflection added downstream. On **ridged-ceramic**, halve the horizontal tiling from `24` to `12` for wider flutes, or set `normal_strength` to `0` to remove their relief.
- **Picking and shadows** — On **Picking marker**, compare **Signal** at `0.75` and `0.3`. Try selecting the center in the scene editor after each change. The mint area expands to include it at the lower setting. On **Shadow panel**, **Signal** controls shadow fill instead. Look at the colored fringes around the silhouette to compare the filters.
- **Depth and lighting** — Run the project to activate the logic graphs. The skyline repeats the same buildings at two depths, so compare the windows on each side. In **Scene Lighting Lab**, change the Scale factor in **Pulse the beacon** from `2.5` to `1.25` to halve the pulse speed. The graph writes `glow` every frame, so a manual change to that uniform will only last until the next update.

### Standalone WebGLStudio shaders

Import [Painted Tiles](../../../test/harness/painted-tiles.png) as a texture, then choose **Import → WebGLStudio Shader (.glsl)** and select [Canvas Weave](../../../test/harness/canvas-weave.glsl). Open the material, choose **Cube** in its preview, and change **Glaze red** from `0.22` to `0.74`. The **Weave** picker can bind another texture. Drag the material onto a scene mesh and save the project to keep the binding and edits.

The importer reads `color.vs` and `color.fs`, with `default.vs` and `default.fs` as fallbacks. If the file supplies one color stage, the importer fills in its missing partner. It translates common mesh, camera and viewport inputs and maps the WebGLStudio `morphing` and `skinning` vertex blocks to Three.js. The `js` section supplies control names and defaults through `createUniform`, `createSampler`, and supported render settings. Initializers can use local variables, arithmetic, arrays, and conditional expressions. The importer evaluates this subset when it creates the material. The **Vertex** and **Fragment** tabs show the translated GLSL for editing. The parity suite compares the editor’s rendered samples with both WebGLStudio runtimes and their offline ZIP playback.

For a shader that uses `#pragma include "lib/demo.glsl"` or `#pragma include "lib/demo.glsl:section"`, select the main file and its local include files together. The browser file picker matches includes by filename. If two paths use the same filename, as in `lighting/demo.glsl` and `post/demo.glsl`, rename one dependency and update its include directive. This works in the material importer and in the GLSL Texture Shader file chooser. The project saves the expanded stages. [Picking Marker](../../../test/harness/legacy-picking-marker.glsl) uses the [marker include](../../../test/harness/legacy-marker-utils.glsl) for its visible color and supplies its own `picking.vs` and `picking.fs`. In the scene editor, the picking pass writes the supplied `u_material_color.rgb` as the selection ID. Moving **Signal** from `0.75` to `0.3` makes the marker’s center selectable and changes its visible tint.

The [Distance Fog shader](../../../test/harness/legacy-distance-fog.glsl) uses the legacy fragment events to blend with scene fog at camera distance. Set linear fog to start at `2` and end at `6` to see the blend on a plane four units from the camera. For the original exponential curve, choose **WebGLStudio exponential** in the scene inspector and set **Fog start** and **Density**. Imported ShaderCode uses that curve. Native Three.js materials use their built-in exponential-squared curve. The [Point Particles shader](../../../test/harness/legacy-point-particles.glsl) uses the legacy vertex event to size point sprites by camera depth and viewport height. Assign it to a Points object and adjust **Point size**. An optional `a_extra2` vertex attribute scales individual points.

The [Probe Light shader](../../../test/harness/legacy-probe-light.glsl) uses `applyIrradiance` with scene light probes. The [Shadow Variants shader](../../../test/harness/legacy-shadow-variants.glsl) shows `testShadow2D_hard` in red and `testShadow2D_soft` in green. Enable the receiver and a shadow-casting directional or spot light to see both filters on the same render.

The stock [Flat](../../../test/harness/stock-flat.glsl), [Textured](../../../test/harness/stock-textured.glsl), [Fake Light](../../../test/harness/stock-fake-light.glsl), and [FX](../../../test/harness/stock-fx.glsl) files are shared with WebGLStudio. [Duotone FX](../../../test/harness/duotone-fx.glsl) supplies a surface pass and a full-screen pass in the same file. Import it as a material to use **Ink** on a mesh, or open it in **GLSL Texture Shader** to process a texture. Each editor presents the uniforms used by its pass.

The [WebGLStudio Skybox template](../../../test/harness/legacy-skybox.glsl) imports with double-sided rendering, depth testing disabled, and frustum culling disabled. Tune `ground_color` and the rendering settings in the material editor. **Ignore frustum culling** applies whenever a mesh uses that material and is saved with the material.

The [Light and Deformers template](../../../test/harness/legacy-light-and-deformers.glsl) binds the legacy light and reflection blocks to the nunuStudio scene. Ambient, directional, point, and spot lights contribute to the original diffuse and specular terms. Point and spot lights use Three.js attenuation. A script can assign a texture to `SpotLight.map` to project it through a spotlight. Newly imported lit shaders receive Three.js shadows. Enable shadows in the renderer, turn on Cast Shadow for the light and blocker, and turn on Receive Shadow for the mesh using the material. Assign a cubemap or equirectangular scene environment for reflections. The template’s color, specular, and normal samplers use the authored fallback colors until you bind textures.

[Shadow Stencil](../../../test/harness/shadow-stencil.glsl) uses `shadow.vs` to move the caster during the shadow pass and `shadow.fs` to cut holes with `discard`. Import it as a material and assign it to a mesh with Cast Shadow enabled. Use **Shadow shift** to slide the shadow and **Cutout** to open the stencil. Both controls work independently of the visible surface and are saved with the project. Three.js uses the authored geometry and cutout to produce its native depth map.

[Direct Shadow Tint](../../../test/harness/direct-shadow-tint.glsl) uses the `testShadow` block in the color shader. Assign it to a mesh with Receive Shadow enabled. **Shadow floor** sets the brightness under a shadow, and **Shadow offset** changes where the material samples the shadow in world space. The imported block combines the scene's active shadow maps into one mask. The mask is `1.0` with shadows disabled.

[Planar Foil](../../../test/harness/planar-foil.glsl) uses the legacy `applyReflection` block. Assign it to a flat mesh, then choose **Planar reflection (local Z)** for a plane whose normal points along local +Z, or **Planar reflection (local Y)** for a plane whose normal points along local +Y. The reflection plane passes through the mesh origin. **Reflectivity** blends the live capture with the material color. **Reflection resolution** sets the capture size, and **Scene environment** returns to the cubemap or equirectangular environment. The project saves these settings and rebuilds the capture on reopen.

In Shader Graph, add **Planar Reflection** from **Find Node** or import the [shared reflection graph](../../../test/harness/planar-reflection.GRAPH.json). Connect its RGBA output to **Fragment Color** or blend it with another color. **Local normal** and **Resolution** control the scene capture. When a material uses several reflection samples, set them to the same normal and resolution so they share one capture. Connect a vec2 to **distortion** to offset the sample in UV units. **Fallback** supplies a color when the capture is unavailable or the sample leaves the reflection image. Use **Export Graph** to share it with WebGLStudio, then assign it as a GraphMaterial and attach a **Realtime Reflector** component to the same mesh node. The graph controls its capture axis and resolution in both studios.

### Procedural Glaze

Import [Procedural Glaze](../../../test/harness/procedural-glaze.GRAPH.json). Change the **GLSL Function** from `cos` to `sin` to change the red and blue channels. In the **GLSL Snippet**, replace `0.24` with `0.62` to raise the green channel. Snippets receive `A` and `B` from their inputs and write the output to `C`. The graph tab shows GPU compile errors while you edit and clears them once the shader compiles.

### Band Finish

Import [Band Finish](../../../test/harness/band-finish.GRAPH.json). Its **GLSL Function** nodes use a scalar threshold with a vector input for `step`, scalar bounds for `smoothstep`, and a scalar refractive index for `refract`. Raise **Band start** from `0.3` to `0.65` to move the red and green bands. Change **Refraction ratio** from `0.5` to `1` to change the blue accent. Older graphs with a wired third `step` input keep that link as the value input.

### View Angle Glaze

Import [View Angle Glaze](../../../test/harness/view-angle-glaze.GRAPH.json) and choose **Cube** in the material preview. Under **Preview drag**, choose **Orbit camera** and drag the preview to see the glaze respond to camera movement. **Rotate model** turns the cube in place. Scroll to zoom and choose **Reset view** to return to the front. The **Scene Camera** node gives the graph the active camera’s world position and a world-space direction from the shaded surface toward the camera. WebGLStudio GLSL snippets can also read `u_camera_eye`, `u_view`, and `u_viewprojection` directly.

### Screen-Printed Enamel

Import [Screen-Printed Enamel](../../../test/harness/screen-printed-enamel.GRAPH.json). **Operation** scales **Time** to animate green. **Random** varies blue each draw, and **Noise** gives the red channel spatial grain. Set **Screen coverage** from `0.5` to `0.25` to reduce the ordered mask from half coverage to a quarter. Connect **Dither** to **Discard** to apply the mask in the color pass. The authored mask and noise settings travel with the graph.

### Perforated and Animated Screens

Import [Perforated Screen](../../../test/harness/perforated-screen.GRAPH.json) for a UV-based cutout with a matching shadow. Set `opening` to `0.75` to increase the opening. [Animated Screen](../../../test/harness/animated-screen.GRAPH.json) uses **Time** to sweep the opening once per second and **Random** to add jitter. Its surface and shadow use the same animation sample for each render. Enable shadows on the mesh, the light, and the scene renderer to see the effect on a receiver.

### Viewport Grid and Viewport Mask

**Screen Coordinates** gives a material the current fragment position measured from the active viewport’s bottom-left corner. Use **normalized** for coordinates from 0 to 1 across the viewport or **pixels** for drawing-buffer pixels. GLSL Snippets can read `u_viewport` as the pixel rectangle `(x, y, width, height)`. [Viewport Grid](../../../test/harness/viewport-grid.GRAPH.json) marks the center of the active viewport and tints the grid based on the viewport origin. [Viewport Mask](../../../test/harness/viewport-mask.GRAPH.json) uses the same node to cut the surface and its shadow.

### Clockwork Panel

Apply [Clockwork Panel](../../../test/harness/clockwork-panel.GRAPH.json) to a plane with a shadow receiver behind it. **Scene Time** measures the scene’s elapsed playback in seconds. The graph uses it to move the panel every half-second. The legacy `u_time` input also controls the green tint and a cutout in the shadow. Scene Time uses browser time in material previews and in scenes with zero playback time. The existing **Time** node uses the browser clock throughout.

### Shifted Panel

Import [Shifted Panel](../../../test/harness/shifted-panel.GRAPH.json) and apply it to a plane. **Vertex Offset** accepts a local-space `vec3` before morphing and skinning. This graph uses UV height to skew the plane and `offset_x` to move it sideways. Set `offset_x` from `0.9` to `-0.9` to move the panel and its cast shadow to the other side. Use local attributes, textures, and uniforms for the offset. Lighting, camera, and world-space attribute nodes are evaluated in the fragment stage. If a large displacement moves a mesh into view from outside its original bounds, disable culling in the mesh inspector.

### Geometry Tint

Use **Add Shader Node → Mesh Attribute** for primary and secondary UV coordinates, local and world position and normals, or vertex color. Local values come from the mesh before deformation. World position and normals reflect the rendered transform. The secondary UV defaults to `[0, 0]` and vertex color defaults to white when the mesh has no matching data.

Import [Geometry Tint](../../../test/harness/geometry-tint.GRAPH.json) to color the surface by its local normal. Vertex color tints that result and the secondary UV adds a green accent. Change `abs(A)` to `abs(A).bgr` in the Normal Tint snippet to swap the red and blue channels.

### Transform Finish

Import [Transform Finish](../../../test/harness/transform-finish.GRAPH.json) and apply it to a mesh. Move the mesh along X to change its red tint. Scale X and Z independently to change its normal tint. The **Object Transform** node converts local points and normals to world space. Its point defaults to the object origin, and its normal defaults to the local mesh normal. GLSL Snippet nodes can read WebGLStudio’s `u_model` and `u_normal_model` matrices directly. Each instance uses its own transform.

Run `npm run test:e2e -- shadergraph.spec.mjs` to exercise material import, render, edit, save, and reopen. The shared graphs and PNGs are byte-for-byte copies of the fixtures in WebGLStudio’s compatibility suite.

### Render a shader graph to a texture

Open a **LiteGraph Script** and use **Import Graph** to load a WebGLStudio texture or logic graph saved as `.GRAPH.json`. Import replaces the open script’s graph and can be reversed with the editor’s Undo command. **Export Graph** downloads a standalone graph JSON file. Scene objects and project textures remain project assets, so bind them in the destination scene when moving a graph between projects.

In a **LiteGraph Script**, add **Texture Asset**, **Shader Graph Texture**, and **Set Material Texture**. Enter a project texture’s name or UUID in Texture Asset and connect it to Shader Graph Texture. Right-click the latter and choose **Edit Shader Graph** to modify the embedded shader. Connect its output and a bound **Scene Object** to Set Material Texture. Leave the texture-uniform field blank to update the mesh’s map, or enter the name of a Texture 2D uniform on a shader graph material.

Play the project to render the graph to a Three.js texture. By default the output follows the source texture’s dimensions. Set an explicit width or height to override it and enable **alpha** when the graph’s output alpha should be preserved. The project saves the graph and the bindings. The render target is created during Play and released when Play stops.

Run `npm run test:e2e -- shadertexture.spec.mjs` to check a legacy-format nested shader graph with a real texture, material assignment, and save and reopen.

Use **GLSL Texture Shader** when you have fragment code from WebGLStudio’s `texture/shader` node. Choose **Edit GLSL**, paste the fragment shader, and select **Apply GLSL**. Individual 2D samplers and scalar, vector, and matrix uniforms create typed ports. The host supplies `time` in seconds and `texSize` as width, height, inverse width, and inverse height. Set both dimensions to **0** to use the input texture’s size. Wire the output to **Set Material Texture** in the same way as an embedded shader graph. The [raw texture shader example](../../../test/harness/raw-shader-texture.frag) shows a sampler, a linked amount, and the size and color defaults.

Use **Open shader file** in the same dialog to load a WebGLStudio `fx.fs` pass, such as [Duotone FX](../../../test/harness/duotone-fx.glsl). Connect a **Texture Asset** to `u_texture`. Connect a number to **Tint mix** to tune the effect from the graph, or change its default in **Edit GLSL**. The pass receives scene time in `u_time` and the target rectangle in `u_viewport`. The project saves the shader source and its connections with the graph.

Use **Texture Operation** to composite two texture assets or shader outputs. Choose a LiteGraph preset such as **multiply**, **invert**, or **mate** (mix by the second texture’s alpha), and connect a number to control its amount. **Edit Texture Operation** accepts a UV expression and a color expression, or GLSL statements that write `uv`, `result`, and `alpha`. **Pass through** forwards the first texture directly to the downstream node.

**Texture Copy** keeps the original dimensions when square size is **0**. **Texture Resize** sets width and height independently, with **0** keeping the corresponding input dimension. Both can generate mipmaps. **Texture Scale / Offset** adjusts the UVs and keeps the input dimensions. Use scale X **−1** and offset X **−1** for a horizontal flip. These nodes accept both project textures and live shader outputs.

**Texture Downsample** halves both dimensions with a four-tap filter. Each axis stays at least one pixel wide. Set **iterations** to **0** to forward the input texture, or enable **mipmaps** to generate them on the final target. The [Downsample Ramp graph](../../../test/harness/downsample-ramp.GRAPH.json) starts at 64×16 and produces 8×2 after three iterations.

**Texture from Data** packs a numeric array into grayscale, RGB, or RGBA. Byte precision uses values from **0–255**. Leave either dimension at **0** to make a single row. **Image to Texture** uploads an image, canvas, or video frame. Use the [Texture Upload graph](../../../test/harness/texture-upload.GRAPH.json) to see a data texture combined with an embedded PNG. **Graph Debug** shows the combined color and transparency.

**Texture Curve** remaps RGB while preserving alpha. Click in the curve area to add a point and drag points to adjust the mapping. Enable **split channels** to edit red, green, and blue separately. With no input, the node produces a 256×1 lookup texture. The [Texture Curves graph](../../../test/harness/texture-curves.GRAPH.json) includes a shared curve and separate channel curves, so you can toggle between them and inspect the difference in **Graph Debug**.

**Lens FX** applies barrel distortion and chromatic aberration. Adjust **factor** to change the distortion or turn **enabled** off to forward the source. **Kuwahara Filter** smooths color inside regions while retaining edges. **Radius** sets the neighborhood size, and **intensity** blends between the original and filtered colors. The active filter produces opaque output, matching WebGLStudio, and radius **0** forwards the original texture with its alpha intact. [Lens and Paint graph](../../../test/harness/lens-and-paint.GRAPH.json)

**XDoG Ink Filter** turns the red channel into an opaque grayscale line drawing. Adjust **sigma** and **scale ratio** to change the Gaussian neighborhoods, then tune **edge strength**, **threshold**, and **steepness**. The shader limits the neighborhood radius to 10 texels. The [Ink Filter graph](../../../test/harness/ink-filter.GRAPH.json) shows how the filter darkens a boundary between two color regions.

**Perlin Noise** generates the legacy seeded noise pattern without an image. Adjust **scale** and the **X/Y offsets** to position the pattern, and use **persistence** and **octaves** to control detail. Setting a dimension to **0** uses the corresponding viewport dimension. Seed, scale, offset, persistence, octaves, and amplitude can also come from linked inputs. The [Seeded Noise graph](../../../test/harness/seeded-noise.GRAPH.json) uses a Number node for the seed.

**Cubemap to Texture 2D** projects a cube texture into a 2:1 equirectangular texture. **Yaw** rotates the view in radians and can come from a linked Number node. For the example, create a **Cube Texture** named `compass-cross`, set its mode to **Cross** and size to **16×16**, and select the [six-color cross PNG](../../../test/harness/compass-cross.png). Import the [Cubemap Compass graph](../../../test/harness/cubemap-compass.GRAPH.json) into a LiteGraph Script and view the projection in **Graph Debug**.

**Camera Depth Texture** renders an additional scene pass from the connected camera or the scene’s active camera. Set width and height to reduce the capture resolution, or leave them at **0** to follow the viewport. **Linear Depth** converts the capture into grayscale and can invert near and far. **Depth Range** builds a focus mask or outputs depth directly with **only depth**. It uses WebGLStudio’s distance scale, which multiplies normalized depth by the far plane. In the shared [Depth Focus graph](../../../test/harness/depth-focus.GRAPH.json), replace the named depth asset with **Camera Depth Texture** to connect the filters to a nunuStudio scene.

**Depth of Field** takes a color texture and a non-inverted **Linear Depth** texture from the same view. **Focus distance** is in scene units and **maximum blur** is in output pixels. Set maximum blur to **0** to pass the source through. The node reads the depth texture’s camera planes, then tries the connected or active camera. For authored depth scaled from zero, set **far override** to the distance represented by white. Import [Tilt-Shift Signals](../../../test/harness/tilt-shift-signals.GRAPH.json) and move focus from **4** to **12** to switch which set of stripes is sharp.

**Depth-Aware Upscale** takes low-resolution color, a matching low-resolution depth texture, and a high-resolution depth guide. The guides should cover the same view and use the same depth encoding. The result takes the high-resolution guide’s dimensions. Increase **depth sharpness** to reduce color and alpha bleeding across depth edges. Set it to **0** for bilinear filtering, or turn **enabled** off to pass through the source. Import [Depth Edge Upscale](../../../test/harness/depth-edge-upscale.GRAPH.json) to see how both settings handle a color edge offset from the high-resolution guide.

**Glow** spreads bright pixels across progressively smaller textures, then composites the result over the source. **Threshold** selects bright pixels, **iterations** controls spread, and **intensity** scales the final glow. Connect an optional **dirt** texture to tint the light. The **glow** output carries the isolated effect, and the optional **average** output is a 1×1 texture. The [Emissive Glow graph](../../../test/harness/emissive-glow.GRAPH.json) previews all three outputs.

**Texture Encode** divides the source into blocks and uses each block’s brightness to pick a tile from a square atlas. Set **symbols per row** to match the atlas grid and **symbol size** to set the block size in output pixels. Connect the atlas or enter its project asset name. **Colorize** multiplies the tile by the source color and alpha. **Filter atlas** switches between nearest and linear sampling. Import the [sample atlas](../../../test/harness/encode-symbols.png) as `encode-symbols` to run the [Texture Encode graph](../../../test/harness/texture-encode.GRAPH.json).

**Save Texture** publishes a live texture under a name. Set **Texture Asset** to that name to reuse the texture anywhere in the running program. Enable **mipmaps** when the receiving material needs them. The node builds a mipmapped copy and keeps the input texture’s sampler settings intact. The saved project stores the graph and rebuilds the publication on playback. In the [Studio Banner graph](../../../test/harness/studio-banner.GRAPH.json), a shader draws the banner and publishes it as `:studio-banner`.

The [Retro Lens graph](../../../test/harness/retro-lens.GRAPH.json) pairs **Camera Lens** with **Vignette**. Adjust **distortion** to bend the image and **aberration** to separate its red and blue channels. **Blur** uses the input mipmaps to soften the edges. Use **Vignette** to darken the corners or turn on **Invert** to darken the center. Numeric links override the corresponding controls while preserving their saved defaults.

The [Film Lab graph](../../../test/harness/film-lab.GRAPH.json) uses **Texture Effects**. Choose **Halftone** for a rotated dot pattern, **Pixelate** for a grid of color blocks, **Reduce Palette** to quantize each channel, **Film Grain** for animated noise, or **Gamma** to adjust midtones. The controls follow the selected effect. Linked values apply during playback and the graph retains the widget defaults.

In [Night Aperture](../../../test/harness/night-aperture.GRAPH.json), **Bokeh** blends a blurred image by its mask and adds shaped highlights over bright areas. Import the [aperture image](../../../test/harness/hex-aperture.png) as `hex-aperture`, or wire an aperture texture into the optional **Shape** input. Use linear minification and magnification to match the WebGLStudio example. Lower **threshold** to include more highlights. **Highlight size** is measured in pixels, and **highlight amount** sets the strength of the additive pass. **High precision** uses a half-float render target when supported.

The [Signal Canvas graph](../../../test/harness/signal-canvas.GRAPH.json) draws a color signal with **Canvas2D Texture**. Use **Edit Canvas2D JavaScript** from the node menu. The script receives the canvas, 2D context, graph time, script function, and the linked value `v`. Scripts run during project playback. Set a dimension to zero to match the viewport, and turn off **Clear each frame** to accumulate paint on a canvas of the same size. Connect the output to **Set Material Texture** to use the drawing on a mesh.

Use **Canvas2D from Script** to share one drawing script across graphs. Import [signboard.js](../../../test/harness/signboard.js) as a text asset and use the [Service Sign graph](../../../test/harness/service-sign.GRAPH.json). Enter the asset’s name or UUID in the node and double-click the text asset to edit its JavaScript. Use the name for graphs shared with WebGLStudio. A saved project keeps the file as an asset and the node keeps its reference.

Use **Texture to Viewport** to draw a texture over the rendered scene during WebGL playback. The [Signal Overlay graph](../../../test/harness/signal-overlay.GRAPH.json) shows how to set its rectangle using normalized **left**, **bottom**, **width**, and **height** values. The node supports alpha, additive, or direct drawing, plus linked gamma, a magnification filter, and FXAA. Overlay drawing leaves the source texture’s own sampler settings intact.

Use **Webcam Texture** as a video-only source for shader graphs. The [Camera Feed graph](../../../test/harness/camera-feed.GRAPH.json) copies the stream to a texture and publishes it as `:camera-feed` for **Texture Asset**. Capture starts during playback when the node is connected or has a publication name. Select **Front** or **Back** to change cameras. Stopping playback releases the stream. Use **Retry camera** if permission was denied or the stream ended.

Use **Texture Histogram** to measure an image’s red, green, and blue distribution. In the [Exposure Histogram graph](../../../test/harness/exposure-histogram.GRAPH.json), a second shader reads the 256×1 float texture of bins. Each channel sums to 256, so divide a bin by 256 to get its fraction of the samples. **Show overlay** toggles the viewport chart. Its **Height scale** and rectangle controls affect the chart, while the output texture keeps the same bin values.

Use **Camera Motion Blur** with a color image and its camera depth. Connect a camera or use the active camera. The [Camera Tracking graph](../../../test/harness/camera-tracking.GRAPH.json) isolates camera movement with an edge and a depth discontinuity. **Depth rejection** limits bleeding across that edge. **Four samples** reduces the number of samples from sixteen to four. **Freeze camera history** keeps the reference frame fixed while you move a camera. A newly opened graph starts with a fresh reference frame.

Use **Depth Reprojection** to reconstruct points or a mesh from a depth texture. Connect the camera that generated the depth when viewing it from another camera. Connect the matching color texture for colored geometry, or leave color empty to see grayscale depth. The [Depth Parallax graph](../../../test/harness/depth-parallax.GRAPH.json) provides two depth planes. Enable **triangles** to fill the spaces between samples, and enable **linear depth** when the input stores normalized camera distances.

Use **SSAO** with the scene depth texture and the camera that generated it. Its grayscale output is an occlusion mask that you can multiply with the scene color. The [Recessed Panel graph](../../../test/harness/recessed-panel.GRAPH.json) shows how **radius** changes the distance the shadow reaches from an edge and **intensity** changes how dark it gets. Disabling the node produces a white mask.

Use **Volumetric Light** with color, camera depth, and an object reference to a shadow-casting **Directional Light** or **Spot Light**. Connect the camera that generated the depth, or use the active camera. The node uses the light’s most recent rendered shadow map and preserves the color input’s alpha. Use **intensity** to change the strength of the fog and **attenuation** to shape how quickly it fades in darker areas. The [Hangar Light graph](../../../test/harness/hangar-light.GRAPH.json) provides color and depth inputs. Connect a light to see its shadows affect the fog.

Open **Edit FX Stack** to add, remove, or reorder effects and edit their settings. The [Film Grade Stack graph](../../../test/harness/film-grade-stack.GRAPH.json) combines brightness, gamma, lens distortion, an image overlay, and inversion. Import [Painted Tiles](../../../test/harness/painted-tiles.png) as a texture named `painted-tiles` for the overlay. Connect depth for **Fog** or **Depth**, and link **Intensity** if another node should control the blend with the original color. The graph saves effect order, asset names, settings, and optional FXAA together.

Use **Texture Min/Max** to measure the minimum, maximum, and average of each RGBA channel. The [Calibration Swatches graph](../../../test/harness/calibration-swatches.GRAPH.json) turns the three output vectors into a texture you can apply to a material. The reduction counts every texel, including the partial tiles of odd-sized textures. Float render targets preserve HDR values and retain fractional averages when the renderer supports them.

**Texture Warp** uses the red and green channels of its second texture to displace the source UVs. Set the factor, scale, or offset to tune the distortion. The source texture’s wrap settings control what happens beyond its edges. Set the source’s **Wrap S** and **Wrap T** to match the settings in your WebGLStudio project. **Texture to Channels** exposes grayscale R, G, B, and A outputs, and allocates textures for the connected ports. **Channels to Texture** reads each input’s red channel and packs them into RGBA. Each channel has its own multiplier, and an empty input defaults to white.

Use **Color Texture** for a one-pixel RGBA tint and **Gradient Texture** for an angled two-color ramp. **Texture Mix** blends with a scalar factor or an RGBA mask. **Texture Exposure** multiplies RGB while preserving alpha. **Texture LUT** accepts a 512×512 lookup atlas through its input or by project asset name. **Texture Tone Mapping** takes a scalar average luminance or reads it from a texture. The [LUT example](../../../test/harness/invert-red-lut.frag) generates a lookup atlas that inverts only red.

**Matte** replaces alpha with a mask based on the chosen key color. **Edges** detects color changes between neighboring pixels and preserves that alpha. **Blur** softens both the color and the mask. Use **Import Graph** to open the [Green Screen Outline graph](../../../test/harness/green-screen-outline.GRAPH.json). Connect Blur and a bound **Scene Object** to **Set Material Texture** to see the result on a mesh. Enable **threshold** on Edges, lower its factor to **0.75**, and set Blur to **2** iterations with scale X **1** and scale Y **0** for a feathered horizontal outline.

Connect **Texture Preview** to any 2D texture output. Select **Run**, then **Graph Debug** in the editor toolbar. The running graph shows a thumbnail with a checkerboard behind transparent pixels. The node’s **Flip Y** setting changes the orientation of the thumbnail. The thumbnail stays visible when Graph Debug zooms out to fit a large graph, below the zoom where other nodes hide their values. The Green Screen Outline graph already has a preview on Blur’s output.

Use **Texture Average** to estimate the mean color of a 2D texture. It provides a 1×1 texture, an RGBA vector, and the mean of the three RGB channels. The default measures 32 evenly spaced samples. **High quality** filters a 512×512 copy down to its smallest mip level to include more of the image. **Previous frame** delays the result by one graph step after the first sample. Connect the 1×1 output to **Temporal Smooth** to blend it with previous results. Lower the factor to make the meter react more slowly.

**Linear Average Smooth** keeps a rolling strip of center texels. Connect it after Texture Average to smooth the whole-image measurement over a fixed window. A new history starts at zero, then fills at the configured frame interval. The [Automatic Exposure graph](../../../test/harness/automatic-exposure.GRAPH.json) feeds the smoothed result into **Texture Tone Mapping**. During Run, **Graph Debug** shows the rolling strip and tone-mapped output.

## Verification

**Planar reflections compatible across both studios.** The browser suite on `feature/shadergraph` passed on 29 November 2026. Both WebGLStudio LiteGraph runtimes matched the imported Planar Foil material and a fresh Planar Reflection graph export through live capture, edit, save, and reopen. [Compatibility record](../../../../webglstudio.js/test/legacy-compat/planar-reflection-comparison.json)

```sh
npm run test:static
npm run test:e2e -- --workers=2
npm run build-editor
```

The browser suite covers all 14 starters, matching JSON and binary copies, Rover taps and held keys, Jump’s Space control, multiple input listeners, graph highlighting, and legacy project playback. The production build places both starter formats under `docs/editor/files/examples/`.

Run `npm run test:shader-parity` to compare fresh Operation, Painted Tiles, Copper Finish, Ridged Ceramic, Screen-Printed Enamel, Animated Screen, Environment Swatch, View Angle Glaze, Transform Finish, Band Finish, Shifted Panel, Clockwork Panel, Viewport Grid, and Viewport Mask exports with bundled and modern LiteGraph in WebGLStudio. The command captures the nunuStudio editor pixels and verifies edits, editor reopen, and offline ZIP playback in WebGLStudio. Painted Tiles uses a fixed UV so the preview cameras sample the same texel. Copper Finish checks the authored and tuned exports, applying metallic and roughness separately and verifying both edits through undo, redo, and project reopen. Ridged Ceramic uses a front-facing cube in both studios and checks the normal-map strength and light direction separately. Screen-Printed Enamel and Animated Screen use deterministic Time and Random samples. Environment Swatch checks two cubemap faces. View Angle Glaze checks camera inputs, and Transform Finish checks translation, nonuniform scale, and instancing. Band Finish checks mixed GLSL arguments and a wired legacy step input. Shifted Panel checks vertex displacement, and Clockwork Panel checks scene time across the vertex, color, and shadow passes. Viewport Grid checks offset and resized viewports, and Viewport Mask checks the separate shadow viewport.

The command defaults to the sibling `webglstudio.js` checkout, the Atlasan classic build at `../litegraph.js/.lg/classic-build/litegraph.classic.js`, and Playwright’s Chromium. Override those locations with `--webglstudio`, `--classic`, or `--chromium` after `--`. Pass `--output DIR` to keep the exports, case manifests, and WebGLStudio reports under that directory. The command prints the new results folder.

To include another export, tag its browser test `@shader-parity` and write a uniquely named `*.material-case.json` beside the exported graph and its textures.

The shared annotated `node-base-compat-2026-12-11` checkpoint relates this host to upstream publication [`fed4f71d`](https://github.com/atlasan/litegraph.js/commit/fed4f71df540b909949b7a7a193ce369c214155a). See [committed checkpoint relationship](COMPATIBILITY.md#committed-checkpoint-relationship) for immutable component/host links and final tag proof.

RC1 production acceptance: [distribution, save/reopen and ZIP playback](2026-12-12-rc1-distribution-acceptance.md); [emitted asset manifest](RC1-ARTIFACTS.json).

Final linked closure: [upstream RC1 ledger](https://github.com/atlasan/litegraph.js/blob/258a3548/agents/executions/2026-12-12-rc1-closure.md), with host publication `b725afaf731f514ffd9c6f1d7ffe1e08ec3149cc`. The committed publication bytes match all 277 manifest hashes; RC0 tags remain fixed.

Post-RC1 public loader compatibility: [restored overrides with canonical preflight](2026-12-12-loader-dispatch-compatibility.md). This branch fix follows the unchanged RC0/RC1 tag payloads; its production publication is recorded separately.

Post-RC1 production acceptance: [loader override/save/reopen/ZIP verification](2026-12-12-loader-dispatch-publication.md); [current emitted asset manifest](LOADER-DISPATCH-ARTIFACTS.json). Historical RC0/RC1 tag payloads and their records remain fixed.

Final post-RC1 follow-up: [upstream compatibility/verification ledger](https://github.com/atlasan/litegraph.js/blob/44a03ed59d2b6bd46baff296d35aa1e30e08699e/agents/executions/2026-12-12-loader-dispatch-followup.md). Loader source `aff61795f` and verified publication `fb605d436` follow the immutable RC0/RC1 tags.

RC2 source checkpoint: [exact vendored milestone and verification scope](2026-12-13-rc2-source-integration.md). Final production publication and linked tag proof follow separately; RC0/RC1 payloads remain immutable.

The [RC2 export inventory correction](2026-12-13-rc2-export-inventory.md) keeps the required runtime notice sidecar in the existing ZIP playback check. The initial full-suite and isolated outcomes are recorded explicitly; production acceptance follows separately.

The [RC2 publication and closure](2026-12-13-rc2-publication.md) links the 277-file artifact manifest, complete functional case coverage, exact production NSP save/reopen and ZIP playback, and the explicit timing/dependency/platform qualifications. RC0 and RC1 tags remain unchanged.

The immutable [RC2 source closure](https://github.com/atlasan/litegraph.js/blob/8021bcc983033c26528218d02482462268383304/agents/executions/2026-12-13-rc2-closure.md) pins host publication `486d29f16c3673713313d3c32e80c1d4601fdfc1` and records full upstream release CI. All 277 committed publication asset blobs were verified against the clean-build manifest. The paired annotated `v0.18.3-rc.2` tags cross-link final targets and closure records, including the stock host timing limits and existing dependency findings.

The [post-RC2 dependency repair](2026-12-13-host-dependency-repair.md) resolves the 13 recorded production findings, rebuilds browser JSHint from patched sources and tracks the root dependency lock. Use `npm ci --ignore-scripts` to reproduce that tree. Historical release records and tags remain unchanged.

The [render-case budget correction](2026-12-13-render-case-budgets.md) closes Portal/Star Wars verification timeouts with two explicit slow annotations; the stock example selection now passes without a CLI timeout override. Rendering and compatibility assertions remain unchanged.

The [Tentone upstream review](2026-12-13-tentone-upstream-review.md) inventories 11 newer commits through December 10. It recommends selective bitmap-text/postprocessing repairs and separate editor feature work, while preserving ISP and historical NodeScript compatibility. No blanket upstream merge is applied.

The [post-RC2 host-gap closure](2026-12-13-host-gap-closure.md) records zero production findings from locked installs, the complete 163/163 source gate, patched production editor tools, actual NSP save/reopen/ZIP playback and the exact 277-file publication. The runtime remains byte-identical to RC2; release tags and parallel work are unchanged.

The immutable [source-side host-gap closure](https://github.com/atlasan/litegraph.js/blob/c60634cd9123eb62ecfbcd8f4ef1a65028e55384/agents/executions/2026-12-13-host-dependency-render-checks.md) pins host publication `ee033a985c9a1d3a7cb7188895e434ce06f7e9f0` and the verified 277 committed asset blobs. Both branch follow-ups preserve the exact RC0/RC1/RC2 tag objects/targets and independent parallel source work.

The [RC3 exact source bridge](2026-12-14-rc3-source-integration.md) identifies the committed milestone and byte-for-byte vendor verification. New production acceptance follows separately; prior tagged records remain historical.

The [RC3 host release closure](2026-12-14-rc3-closure.md) links the exact 277-file production manifest, fresh embedded-version/save/reopen/ZIP proof and full upstream release CI. New annotated RC3 tags preserve the existing RC0–RC2 payloads.

The immutable [RC3 source release closure](https://github.com/atlasan/litegraph.js/blob/68e57df5949015fd3be05a51f48633fadc6274d3/agents/executions/2026-12-14-rc3-closure.md) pins host publication `89bbe52d9e1e73a6e0dfb3f0075e2e52f393bd92` and the exact verified LiteGraph build. All 277 committed assets match the clean RC3 manifest. Paired annotated RC3 tags cross-link final targets; RC0–RC2 and independent parallel source work remain unchanged.

The [host customization seams](https://github.com/atlasan/litegraph.js/blob/78c9ac6c74a23c858f69abdaa01221c5058a3dd8/agents/plans/2026-12-20-host-customization-seams.md) (H1–H4, merged into `LG/dev` as `78c9ac6c`) replace the editor's LiteGraph workarounds: quick node keys follow the graph filter, extensions come from `litegraph.extensions.mini.js`, the Scene Object node reads the selection reason, and scene selection is shown with node highlights. Vendored `litegraph.mini.js` SHA-256 `feadce96b15f48112ee47ca2ef14419c7e43faedf9ab2b1cb9211d725de0041e`, `litegraph.extensions.mini.js` SHA-256 `4d1896ff886d051f7853806e0c6844f11e08b0c0376bbbd4791775f86c052103`. The paired `host-seams-2026-12-20` tags cross-link both repositories.

The LiteGraph **0.18.3-rc.4** milestone build (`c7a4b31b` on `LG/dev_release_rc4`, which is `LG/dev` @ `25d5b6e4` plus the version and milestone bundles; upstream record `agents/executions/2026-12-22-release-rc4.md`) is vendored with `npm run sync-litegraph`, without `--local`. It adds reroute editing, Link tools named outputs and wire selection, drag pan and the pan key, keyboard shortcuts and the drawing performance fixes with quality levels to the vendored host seams; no nunuStudio source changes. Vendored `litegraph.mini.js` SHA-256 `551a836125407b2dcfd6b9160fc9e237ddc073fb9b24950d5a6814c4b3d5ec5d`, `litegraph.extensions.mini.js` SHA-256 `47e6cab4176a74f97802c993e0365f3adf3683cf82b4a7bd4d683f3fa620ecdd`, `litegraph.css` unchanged. The existing LiteGraph and shader Playwright suites (145 cases, three workers) passed 141; three shader cases that timed out at 60 s under machine load passed alone with one worker. `shadertexture.spec.mjs` "imports, edits and exports a WebGLStudio texture graph from the LiteGraph tab" fails because a `<div>` intercepts the click on **Import Graph**; it fails the same way with the previous `78c9ac6c` vendor, so it predates rc.4 and is left open. The Graph Proving Ground reaches 33/33, stops cleanly and reopens, and the published runtime runs it. Upstream full local CI: `Local-CI: pass c7a4b31 node22.23.4 jest 1913/1915 int 247/247 browser 46/46 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 247/247`.

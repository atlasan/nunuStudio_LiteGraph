# Shader implementation inventory

This inventory covers the Shader Graph materials, WebGLStudio ShaderCode imports, and LiteGraph texture and FX nodes implemented in the nunuStudio `feature/shadergraph` worktree. The [editor guide](README.md) describes authoring, tuning, material assignment, and playback. The [browser fixtures](../../../test/harness/) provide the example files listed below.

## Shader Graph materials

| Area | Implemented capabilities | Examples |
| --- | --- | --- |
| Color and math | Typed uniforms, constants, vector composition and splitting, GLSL functions and snippets, remap, arithmetic, noise, and dithering | Legacy Material, UV Heat Tint, Procedural Glaze, Band Finish |
| Texture sampling | 2D texture and cubemap sampling with project asset bindings | Painted Tiles, Environment Swatch |
| Surface lighting | Lambert lighting, tangent-space normal maps, and metallic/roughness PBR | Ridged Ceramic, Copper Finish |
| Scene inputs | UVs and secondary UVs, local and world position and normals, vertex color, camera, object transforms, time, scene time, random values, and viewport coordinates | Geometry Tint, View Angle Glaze, Transform Finish, Viewport Grid |
| Geometry and shadows | Vertex Offset, fragment discard, and shadow passes that follow displacement and cutouts | Shifted Panel, Screen-Printed Enamel, Perforated Screen, Animated Screen, Clockwork Panel, Viewport Mask |
| Live planar reflections | Local Y or Z plane, capture resolution, UV distortion, and a fallback input. WebGLStudio uses a Realtime Reflector component on the mesh. | [Planar Reflection](../../../test/harness/planar-reflection.GRAPH.json) |

Materials support preview, scene assignment, uniform overrides, project save and reopen, and graph export. **Export Graph** preserves graph defaults. **Export Tuned Graph** writes current material values as defaults where their resources have portable paths.

## WebGLStudio ShaderCode imports

| Example | Implemented behavior |
| --- | --- |
| [Canvas Weave](../../../test/harness/canvas-weave.glsl) | Surface GLSL, authored uniforms, texture bindings, and material edits |
| [Duotone FX](../../../test/harness/duotone-fx.glsl) | Surface material and full-screen `fx.fs` texture pass |
| [Legacy Skybox](../../../test/harness/legacy-skybox.glsl) | Legacy sky shading, color tuning, and saved depth and culling settings |
| [Light and Deformers](../../../test/harness/legacy-light-and-deformers.glsl) | Morphing and skinning, native lights and shadow reception, projected spot textures, and cubemap or equirectangular reflections |
| [Shadow Stencil](../../../test/harness/shadow-stencil.glsl) | Authored shadow vertex displacement and fragment cutouts |
| [Direct Shadow Tint](../../../test/harness/direct-shadow-tint.glsl) | Direct `testShadow()` sampling, a world-space sample offset, and shadow brightness controls |
| [Planar Foil](../../../test/harness/planar-foil.glsl) | Live planar reflections through `applyReflection`, with adjustable reflectivity and capture settings |
| [Distance Fog](../../../test/harness/legacy-distance-fog.glsl) | Legacy fog events bound to scene fog, with distance measured from the fragment to the camera |
| [Point Particles](../../../test/harness/legacy-point-particles.glsl) | Perspective sizing and round sprite cutouts through `pointparticles` on a Points object |
| [Probe Light](../../../test/harness/legacy-probe-light.glsl) | `applyIrradiance` with directional spherical-harmonic coefficients from a scene light probe |
| [Shadow Variants](../../../test/harness/legacy-shadow-variants.glsl) | Explicit hard and soft `testShadow2D` sampling of a real directional shadow map |
| [Picking Marker](../../../test/harness/legacy-picking-marker.glsl) | Local named includes, computed initializer values, and authored picking displacement and discard |
| [Flat](../../../test/harness/stock-flat.glsl), [Textured](../../../test/harness/stock-textured.glsl), [Fake Light](../../../test/harness/stock-fake-light.glsl), [FX](../../../test/harness/stock-fx.glsl) | Stock WebGLStudio templates with material-color or GLSL edits and a save and reopen check |

The importer accepts named color, default, shadow, picking, and FX stages. It expands local includes and uses the supported initializer expressions to build material controls. The [editor guide](README.md#standalone-webglstudio-shaders) describes the supported stages and how to load the examples.

## LiteGraph texture and FX

| Area | Registered node IDs | Examples |
| --- | --- | --- |
| Shader execution and texture binding | `texture/shader`, `texture/shaderGraph`, `texture/texture`, `texture/save`, `texture/preview`, `nunu/material/texture_set` | Raw Shader Texture, legacy nested shader texture, Duotone FX, Studio Banner |
| Generation and upload | `texture/fromdata`, `texture/imageToTexture`, `texture/color`, `texture/gradient`, `texture/perlin`, `texture/cubemapToTexture2D`, `texture/encode` | Texture Upload, Seeded Noise, Cubemap Compass, Texture Encode |
| Sampling and composition | `texture/operation`, `texture/copy`, `texture/resize`, `texture/downsample`, `texture/scaleOffset`, `texture/warp`, `texture/textureChannels`, `texture/channelsTexture`, `texture/mix` | Downsample Ramp, UV transforms, channel packing |
| Color grading and measurement | `texture/exposition`, `texture/LUT`, `texture/tonemapping`, `texture/curve`, `texture/histogram`, `texture/minmax`, `texture/average`, `texture/temporal_smooth`, `texture/linear_avg_smooth` | Texture Curves, Automatic Exposure, Exposure Histogram, Calibration Swatches |
| Filters and compositing FX | `texture/matte`, `texture/edges`, `texture/blur`, `texture/lensfx`, `texture/kuwahara`, `texture/xDoG`, `texture/glow`, `fx/lens`, `fx/vigneting`, `fx/generic`, `fx/bokeh`, `texture/fxstack` | Green Screen Outline, Lens and Paint, Ink Filter, Emissive Glow, Retro Lens, Film Lab, Night Aperture, Film Grade Stack |
| Live sources and viewport | `texture/canvas2D`, `texture/canvas2DfromScript`, `texture/webcam`, `texture/toviewport` | Signal Canvas, Service Sign, Camera Feed, Signal Overlay |
| Camera and depth effects | `nunu/camera/depth_texture`, `texture/linear_depth`, `texture/depth_range`, `texture/motionBlur`, `texture/reproj.depth`, `texture/SSAO`, `texture/volumetric_light` | Depth Focus, Camera Tracking, Depth Parallax, Recessed Panel, Hangar Light |
| Full-screen depth passes | `fx/DOF`, `texture/depthaware_upscale` | [Tilt-Shift Signals](../../../test/harness/tilt-shift-signals.GRAPH.json), [Depth Edge Upscale](../../../test/harness/depth-edge-upscale.GRAPH.json) |

**FX Stack** implements brightness and contrast, hue and saturation, inversion, threshold, colorize, color add, fog, vignette, chromatic aberration, color and monochrome halftone, lens distortion, image overlay, warp, LUT, pixelate, quantize, edges, depth, logarithmic grading, color and monochrome dithering, gamma, and monochrome noise. It also has a final FXAA option. See the [effect registry](../../core/objects/script/litegraph_nodes/FXStackEffects.js) and the [Film Grade Stack example](../../../test/harness/film-grade-stack.GRAPH.json).

## Compatibility scope

The shared examples use the corresponding scene objects in each studio. Their ShaderCode files are portable. WebGLStudio irradiance cache resources use a host-specific scene format. ShaderCode initializers support local values, arithmetic, conditional expressions, and the material setup calls in the editor guide. Custom drawing callbacks and other WebGLStudio JavaScript APIs require a host-specific implementation.

## Compatibility checkpoint

The [ShaderCode port comparison](../../../../webglstudio.js/test/legacy-compat/shadercode-ports-comparison.json) records matching rendered samples before editing, after editing, and after reopening in nunuStudio and both WebGLStudio runtimes. It includes the decoded picking hits and the hard and soft shadow edge checks.

The [shared depth effects comparison](../../../../webglstudio.js/test/legacy-compat/depth-effects-comparison.json) records matching rendered RGBA samples at the initial, edited, and reopened settings in nunuStudio and both WebGLStudio runtimes. Both nodes were disabled drafts in WebGLStudio before this implementation.

Verified on 29 November 2026 with Chromium and SwiftShader. nunuStudio passed 75 shader graph and texture browser tests with zero failures, flakes, or skips. Static checks passed across 459 files. WebGLStudio passed code, shader, texture, and integration with both bundled LiteGraph and the modern classic build.

The 32 cross-studio cases are Operation, Animated Screen, Shifted Panel, Viewport Mask, Clockwork Panel, Band Finish, Copper Finish, Copper Finish Tuned, Painted Tiles, Ridged Ceramic, View Angle Glaze, Screen-Printed Enamel, Viewport Grid, Environment Swatch, Transform Finish, Canvas Weave, Duotone FX, Legacy Skybox, Light and Deformers, Planar Foil, Planar Reflection, Tilt-Shift Signals, Depth Edge Upscale, Distance Fog, Point Particles, Probe Light, Shadow Variants, Picking Marker, Stock Flat, Stock Textured, Stock Fake Light, and Stock FX. The [planar reflection record in the sibling WebGLStudio checkout](../../../../webglstudio.js/test/legacy-compat/planar-reflection-comparison.json) includes pixels and the SHA-256 of the fresh nunuStudio graph export. The full-suite passes cover additional examples. The parity count applies to the named cases.

```sh
npm run test:static
npm run test:e2e -- --workers=2 test/e2e/shadergraph.spec.mjs test/e2e/shadertexture.spec.mjs
npm run test:shader-parity
```

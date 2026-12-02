import {test, expect} from "./fixtures.mjs";

/**
 * Build a portable shader graph document. Ports are "name:type" strings, links are [from, slot, to, slot].
 */
function graph(nodes, links, properties = [])
{
	const json = {last_node_id: Math.max(...nodes.map(({id}) => id)), last_link_id: links.length, nodes: [], links: [],
		groups: [], config: {}, version: 0.4, object_class: "GraphCode", type: 2, properties, extra: {label: "Node test"}};
	const port = (text) =>
	{
		const [name, type = ""] = text.split(":");
		return {name, type};
	};
	for (const [order, {id, type, inputs = [], outputs = [], properties: values = {}}] of nodes.entries())
	{
		json.nodes.push({id, type, pos: [order * 220, 80], flags: {}, order, mode: 0,
			inputs: inputs.map((text) => ({...port(text), link: null})),
			outputs: outputs.map((text) => ({...port(text), links: []})), properties: values});
	}
	const find = (id) => json.nodes.find((node) => node.id === id);
	for (const [index, [from, fromSlot, to, toSlot]] of links.entries())
	{
		const id = index + 1;
		const type = find(from).outputs[fromSlot].type;
		json.links.push([id, from, fromSlot, to, toSlot, type]);
		find(to).inputs[toSlot].link = id;
		find(from).outputs[fromSlot].links.push(id);
	}
	return json;
}

const constant = (id, type, value) => ({id, type: "const/const", outputs: ["out:" + type], properties: {type, value}});
const snippet = (id, code, type = "vec4") => ({id, type: "utils/snippet", inputs: ["A:float,vec2,vec3,vec4", "B:float,vec2,vec3,vec4"],
	outputs: ["C:" + type], properties: {code, type}});
const output = (id) => ({id, type: "output/fragcolor", inputs: ["color:float,vec2,vec3,vec4"]});
const sceneLighting = (id, properties = {}) => ({id, type: "lighting/scene",
	inputs: ["base color:vec4", "normal:vec3", "metallic:float", "roughness:float", "emissive:vec3", "occlusion:float"],
	outputs: ["color:vec4"], properties: {metallic: 0, roughness: 1, color_space: "sRGB", ...properties}});
const sceneFog = (id) => ({id, type: "lighting/scene_fog", inputs: ["color:vec4"], outputs: ["color:vec4", "factor:float"]});

const white = graph([constant(1, "vec4", [1, 1, 1, 1]), sceneLighting(2), output(3)], [[1, 0, 2, 0], [2, 0, 3, 0]]);

/** Open a new Shader Graph material and install page helpers that render it in controlled scenes. */
async function openProbe(page)
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Material", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.getByText("Shader Graph", {exact: true}).filter({visible: true}).first().locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {program} = window.Editor;
		const box = program.getObjectByName("box");
		const ground = program.getObjectByName("ground");
		let sky = null;
		program.traverse((object) => {if (object.sun && object.hemisphere) sky = object;});
		const kit = {
			ShaderGraphMaterial: tab.material.constructor,
			LGraph: tab.material.graph.constructor,
			renderer: tab.canvas.renderer,
			Scene: tab.scene.constructor,
			Mesh: box.constructor,
			box: box.geometry,
			ground: ground.geometry,
			standard: box.material,
			DirectionalLight: sky.sun.constructor,
			HemisphereLight: sky.hemisphere.constructor,
			Color: sky.sun.color.constructor,
			camera: tab.camera
		};
		window.probe = {
			kit,
			material(json)
			{
				const material = new kit.ShaderGraphMaterial(json);
				if (material.compileError) throw new Error(material.compileError);
				return material;
			},
			// Render and read the pixels under world points. Shadows are on only for this render.
			render(scene, camera, points)
			{
				const {renderer} = kit;
				const shadows = renderer.shadowMap.enabled;
				renderer.shadowMap.enabled = true;
				try
				{
					scene.updateMatrixWorld(true);
					camera.updateMatrixWorld(true);
					renderer.setRenderTarget(null);
					renderer.render(scene, camera);
					const gl = renderer.getContext();
					return points.map((point) =>
					{
						const ndc = camera.position.clone().fromArray(point).project(camera);
						const pixel = new Uint8Array(4);
						gl.readPixels(Math.floor((ndc.x + 1) / 2 * gl.drawingBufferWidth), Math.floor((ndc.y + 1) / 2 * gl.drawingBufferHeight),
							1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
						return Array.from(pixel);
					});
				}
				finally
				{
					renderer.shadowMap.enabled = shadows;
				}
			},
			// A unit box seen straight on, with no lights. Returns the color at its front face center.
			color(material)
			{
				const scene = new kit.Scene();
				scene.add(new kit.Mesh(kit.box, material));
				const camera = kit.camera.clone();
				camera.position.set(0, 0, 3);
				camera.lookAt(0, 0, 0);
				return this.render(scene, camera, [[0, 0, 0.5]])[0];
			},
			// A box standing on a floor, lit from the upper right, seen from above.
			stage(floorMaterial, {ambient = 0, sun = 0, receiveShadow = true} = {})
			{
				const scene = new kit.Scene();
				const floor = new kit.Mesh(kit.ground, floorMaterial);
				floor.position.set(0, -1, 0);
				floor.receiveShadow = receiveShadow;
				const blocker = new kit.Mesh(kit.box, kit.standard);
				blocker.position.set(0, 1, 0);
				blocker.castShadow = true;
				scene.add(floor, blocker);
				if (ambient) scene.add(new kit.HemisphereLight(0xffffff, 0xffffff, ambient));
				if (sun)
				{
					const light = new kit.DirectionalLight(0xffffff, sun);
					light.position.set(5, 10, 0);
					scene.add(light);
				}
				const camera = kit.camera.clone();
				camera.position.set(0, 8, 6);
				camera.lookAt(0, 0, 0);
				// In the box's shadow, and in full light.
				return this.render(scene, camera, [[-1.1, -0.5, 0], [2, -0.5, 0]]);
			}
		};
	});
}

function near(actual, expected, tolerance)
{
	expect(actual.length).toBe(expected.length);
	actual.forEach((value, i) => expect(Math.abs(value - expected[i]), `channel ${i} of ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance));
}

test("renders the surface helper nodes with exact values", async ({page}) =>
{
	await openProbe(page);
	const cases = {
		hsv: graph([constant(1, "vec4", [0.8, 0.2, 0.1, 1]),
			{id: 2, type: "math/hsv_adjust", inputs: ["color:vec3,vec4", "hue:float", "saturation:float", "value:float"], outputs: ["color:"],
				properties: {hue: 1 / 3, saturation: 1, value: 1}}, output(3)], [[1, 0, 2, 0], [2, 0, 3, 0]]),
		uv: graph([constant(1, "vec2", [0.75, 0.5]),
			{id: 2, type: "math/uv_transform", inputs: ["uv:vec2", "tiling:vec2", "offset:vec2", "degrees:float"], outputs: ["uv:vec2"],
				properties: {tiling_x: 2, tiling_y: 2, offset_x: 0.1, offset_y: 0, rotation: 90}},
			snippet(3, "C = vec4(A, 0.0, 1.0)"), output(4)], [[1, 0, 2, 0], [2, 0, 3, 0], [3, 0, 4, 0]]),
		fresnel: graph([constant(1, "vec3", [0.6, 0, 0.8]),
			{id: 2, type: "lighting/fresnel", inputs: ["normal:vec3", "power:float"], outputs: ["factor:float"], properties: {power: 1}},
			snippet(3, "C = vec4(vec3(A), 1.0)"), output(4)], [[1, 0, 2, 0], [2, 0, 3, 0], [3, 0, 4, 0]]),
		voronoi: graph([constant(1, "vec2", [0.25, 0.5]),
			{id: 2, type: "math/voronoi", inputs: ["coords:float,vec2,vec3,vec4", "scale:float", "jitter:float"],
				outputs: ["distance:float", "cell:float"], properties: {scale: 1, jitter: 0}},
			snippet(3, "C = vec4(vec3(A), 1.0)"), output(4)], [[1, 0, 2, 0], [2, 0, 3, 0], [3, 0, 4, 0]]),
		// One octave of Fractal Noise is the Noise node, and both share one simplex function.
		fractal: graph([constant(1, "vec2", [0.37, 1.91]),
			{id: 2, type: "math/fractal_noise", inputs: ["coords:float,vec2,vec3,vec4", "scale:float"], outputs: ["out:float"],
				properties: {scale: 1, octaves: 1, lacunarity: 2, gain: 0.5}},
			{id: 3, type: "math/noise", inputs: ["out:float,vec2,vec3,vec4", "scale:float"], outputs: ["out:float"],
				properties: {type: "noise", scale: 1}},
			snippet(4, "C = vec4(A * 0.5 + 0.5, B * 0.5 + 0.5, 0.0, 1.0)"), output(5)],
		[[1, 0, 2, 0], [1, 0, 3, 0], [2, 0, 4, 0], [3, 0, 4, 1], [4, 0, 5, 0]]),
		// An unset texture samples as transparent black on every projection axis.
		triplanar: graph([{id: 1, type: "input/uniform", outputs: ["map:sampler2D"], properties: {name: "map", type: "texture"}},
			{id: 2, type: "texture/triplanar", inputs: ["texture:sampler2D", "position:vec3", "normal:vec3", "scale:float", "sharpness:float"],
				outputs: ["rgba:vec4"], properties: {scale: 1, sharpness: 4}}, output(3)],
		[[1, 0, 2, 0], [2, 0, 3, 0]], [{name: "map", type: "texture", value: null}])
	};
	const colors = await page.evaluate((cases) => Object.fromEntries(Object.entries(cases).map(([name, json]) =>
		[name, window.probe.color(window.probe.material(json))])), cases);
	expect(colors.hsv).toEqual([26, 204, 51, 255]);
	near(colors.uv, [153, 255, 0, 255], 1);
	near(colors.fresnel, [51, 51, 51, 255], 1);
	near(colors.voronoi, [64, 64, 64, 255], 1);
	expect(colors.fractal[0]).toBe(colors.fractal[1]);
	expect(colors.triplanar).toEqual([0, 0, 0, 0]);
});

test("shades with the scene's lights and receives their shadows", async ({page}) =>
{
	await openProbe(page);
	const result = await page.evaluate((json) =>
	{
		const {probe} = window;
		const material = probe.material(json);
		const reference = probe.kit.standard.clone();
		reference.color.setRGB(1, 1, 1);
		reference.roughness = 1;
		reference.metalness = 0;
		reference.toneMapped = false;
		return {
			lights: material.lights,
			dark: probe.stage(material),
			ambient: probe.stage(material, {ambient: 1})[1],
			ambientReference: probe.stage(reference, {ambient: 1})[1],
			sun: probe.stage(material, {sun: 2})[1],
			sunReference: probe.stage(reference, {sun: 2})[1],
			shadowed: probe.stage(material, {ambient: 0.2, sun: 2}),
			unshadowed: probe.stage(material, {ambient: 0.2, sun: 2, receiveShadow: false})
		};
	}, white);
	expect(result.lights).toBe(true);
	// Without lights only the (zero) emissive term is left.
	expect(result.dark).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
	// Lambert diffuse under the same lights as MeshStandardMaterial.
	near(result.ambient, result.ambientReference, 6);
	near(result.sun, result.sunReference, 12);
	expect(result.sun[0]).toBeGreaterThan(result.ambient[0]);
	const [inShadow, inLight] = result.shadowed;
	expect(inShadow[0]).toBeLessThan(inLight[0] * 0.6);
	expect(inShadow[0]).toBeGreaterThan(0);
	near(result.unshadowed[0], inLight, 2);
});

test("blends toward the scene fog and reports the fog factor", async ({page}) =>
{
	await openProbe(page);
	const fogged = graph([constant(1, "vec4", [1, 1, 1, 1]), sceneFog(2), output(3)], [[1, 0, 2, 0], [2, 0, 3, 0]]);
	const factor = graph([constant(1, "vec4", [1, 1, 1, 1]), sceneFog(2), snippet(3, "C = vec4(vec3(A), 1.0)"), output(4)],
		[[1, 0, 2, 0], [2, 1, 3, 0], [3, 0, 4, 0]]);
	const result = await page.evaluate(({fogged, factor}) =>
	{
		const {probe} = window;
		const {kit} = probe;
		const render = (json, fog) =>
		{
			const material = probe.material(json);
			const scene = new kit.Scene();
			scene.fog = fog;
			scene.add(new kit.Mesh(kit.box, material));
			const camera = kit.camera.clone();
			camera.position.set(0, 0, 3);
			camera.lookAt(0, 0, 0);
			return probe.render(scene, camera, [[0, 0, 0.5]])[0];
		};
		const dense = {isFog: true, color: new kit.Color(1, 0, 0), near: 0, far: 0.001};
		const distant = {isFog: true, color: new kit.Color(1, 0, 0), near: 1000, far: 2000};
		return {
			fog: probe.material(fogged).fog,
			clear: render(fogged, null),
			dense: render(fogged, dense),
			distant: render(fogged, distant),
			denseFactor: render(factor, dense),
			clearFactor: render(factor, null)
		};
	}, {fogged, factor});
	expect(result.fog).toBe(true);
	expect(result.clear).toEqual([255, 255, 255, 255]);
	expect(result.dense).toEqual([255, 0, 0, 255]);
	expect(result.distant).toEqual([255, 255, 255, 255]);
	expect(result.denseFactor).toEqual([255, 255, 255, 255]);
	expect(result.clearFactor).toEqual([0, 0, 0, 255]);
});

test("keeps scene nodes out of vertex, shadow and discard stages", async ({page}) =>
{
	await openProbe(page);
	const vertex = graph([constant(1, "vec4", [1, 1, 1, 1]), output(2),
		{id: 3, type: "lighting/fresnel", inputs: ["normal:vec3", "power:float"], outputs: ["factor:float"], properties: {power: 1}},
		snippet(4, "C = vec3(A)", "vec3"), {id: 5, type: "output/vertex", inputs: ["offset:vec3"]}],
	[[1, 0, 2, 0], [3, 0, 4, 0], [4, 0, 5, 0]]);
	const discard = graph([constant(1, "vec4", [1, 1, 1, 1]), sceneLighting(2), output(3),
		{id: 4, type: "output/discard", inputs: ["v:float,vec2,vec3,vec4", "min:float"], properties: {min_value: 0.5}}],
	[[1, 0, 2, 0], [1, 0, 3, 0], [2, 0, 4, 0]]);
	const errors = await page.evaluate(({vertex, discard}) =>
	{
		const {ShaderGraphMaterial} = window.probe.kit;
		const vertexMaterial = new ShaderGraphMaterial(vertex);
		const discardMaterial = new ShaderGraphMaterial(discard);
		return {vertex: vertexMaterial.compileError, discard: discardMaterial.compileError, lights: discardMaterial.lights};
	}, {vertex, discard});
	expect(errors.vertex).toBe("Fresnel reads fragment inputs and cannot feed Vertex Offset.");
	expect(errors.discard).toBe("Scene Lighting can feed Fragment Color only. Shadow and discard passes have no scene lights.");
	expect(errors.lights).toBe(false);
});

test("saves scene lighting without renderer uniforms and reopens it lit", async ({page}) =>
{
	await openProbe(page);
	const result = await page.evaluate((json) =>
	{
		const {probe} = window;
		const material = probe.material(json);
		const saved = JSON.parse(JSON.stringify(material.toJSON()));
		const reopened = new probe.kit.ShaderGraphMaterial().fromJSON(saved, {});
		const copy = material.clone();
		return {
			savedUniforms: Object.keys(saved.uniforms),
			reopened: {lights: reopened.lights, compileError: reopened.compileError, ambient: "ambientLightColor" in reopened.uniforms},
			copy: {lights: copy.lights, ambient: "ambientLightColor" in copy.uniforms},
			isSceneUniform: [material.isSceneUniform("directionalShadowMatrix"), material.isSceneUniform("u_tint")],
			lit: probe.stage(reopened, {ambient: 1})[1],
			original: probe.stage(material, {ambient: 1})[1]
		};
	}, white);
	expect(result.savedUniforms).toEqual([]);
	expect(result.reopened).toEqual({lights: true, compileError: "", ambient: true});
	expect(result.copy).toEqual({lights: true, ambient: true});
	expect(result.isSceneUniform).toEqual([true, false]);
	expect(result.lit).toEqual(result.original);
	expect(result.lit[0]).toBeGreaterThan(0);
});

test("drives a shader graph uniform from a logic graph and restores it on stop", async ({page}) =>
{
	await openProbe(page);
	const tinted = graph([{id: 1, type: "input/uniform", outputs: ["tint:vec3"], properties: {name: "tint", type: "vec3"}},
		snippet(2, "C = vec4(A, 1.0)"), output(3)], [[1, 0, 2, 0], [2, 0, 3, 0]], [{name: "tint", type: "vec3", value: [0, 0, 0]}]);
	const result = await page.evaluate((json) =>
	{
		const {probe} = window;
		const {kit} = probe;
		const material = probe.material(json);
		const mesh = new kit.Mesh(kit.box, material);
		const logic = new kit.LGraph();
		logic.configure({last_node_id: 1, last_link_id: 0, links: [], groups: [], config: {}, version: 0.4,
			nodes: [{id: 1, type: "nunu/material/uniform_set", pos: [0, 0], properties: {uniform: "tint"}}]});
		const node = logic.getNodeById(1);
		let value = null;
		node.getInputData = (slot) => slot === 0 ? mesh : value;
		const color = () => probe.color(material);
		const steps = {before: color()};
		value = new kit.Color(1, 0.5, 0);
		node.onExecute();
		steps.color = {applied: node.getOutputData(0), pixel: color()};
		value = [0.2, 0.4, 0.6];
		node.onExecute();
		steps.array = color();
		value = "not a vector";
		node.onExecute();
		steps.invalid = {applied: node.getOutputData(0), pixel: color()};
		value = 1;
		node.onExecute();
		steps.scalar = color();
		node.onStop();
		steps.stopped = color();
		node.properties.uniform = "missing";
		node.onExecute();
		steps.missing = {applied: node.getOutputData(0), pixel: color()};
		return {type: node.type, steps, value: material.uniforms.u_tint.value};
	}, tinted);
	expect(result.type).toBe("nunu/material/uniform_set");
	expect(result.steps.before).toEqual([0, 0, 0, 255]);
	expect(result.steps.color.applied).toBe(true);
	near(result.steps.color.pixel, [255, 128, 0, 255], 1);
	near(result.steps.array, [51, 102, 153, 255], 1);
	// A value that does not fit gives the material its own value back.
	expect(result.steps.invalid).toEqual({applied: false, pixel: [0, 0, 0, 255]});
	expect(result.steps.scalar).toEqual([255, 255, 255, 255]);
	expect(result.steps.stopped).toEqual([0, 0, 0, 255]);
	expect(result.steps.missing).toEqual({applied: false, pixel: [0, 0, 0, 255]});
	expect(result.value).toEqual([0, 0, 0]);
});

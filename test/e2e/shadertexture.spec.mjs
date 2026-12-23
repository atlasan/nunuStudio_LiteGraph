import {readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {BasicShadowMap, CubeReflectionMapping, DirectionalLight, LinearFilter, Matrix4, OrthographicCamera,
	PerspectiveCamera, RepeatWrapping, SpotLight} from "three";
import {test, expect} from "./fixtures.mjs";

const fixture = (name) => new URL(`../harness/${name}`, import.meta.url);

async function play(page)
{
	await page.evaluate(() =>
	{
		const editor = window.Editor;
		const tabs = editor.gui.tab;
		const addTab = tabs.addTab;
		let runTab;
		tabs.addTab = function (...args)
		{
			runTab = addTab.apply(this, args);
			return runTab;
		};
		try {editor.runProject();}
		finally {tabs.addTab = addTab;}
		window.texturePreview = runTab.program;
	});
	await page.waitForFunction(() => window.texturePreview?.getObjectByName("Texture Baker")?.graph.getNodeById(2).target,
		null, {timeout: 10000});
}

async function renderedTexture(page, points = [[0.25, 0.25], [0.75, 0.75]])
{
	return page.evaluate((points) =>
	{
		const program = window.texturePreview;
		const node = program.getObjectByName("Texture Baker").graph.getNodeById(2);
		const {target} = node;
		const pixels = points.map(([u, v]) =>
		{
			const rgba = new Uint8Array(4);
			program.renderer.readRenderTargetPixels(target, Math.floor(target.width * u), Math.floor(target.height * v), 1, 1, rgba);
			return Array.from(rgba);
		});
		return {
			pixels, size: [target.width, target.height],
			bound: program.getObjectByName("box").material.map === target.texture,
			stateRestored: program.renderer.getRenderTarget() === null && !program.renderer.autoClear
		};
	}, points);
}

async function openTextureScript(page, graph, {assetName = "painted-tiles", editProject} = {})
{
	const precedent = JSON.parse(await readFile(fixture("legacy-litegraph.isp"), "utf8"));
	const script = precedent.object.children[0].children.find((object) => object.type === "LiteGraphScript");
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);

	const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
	await textureMenu.first().hover();
	await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles(fileURLToPath(fixture(assetName + ".png")));
	await page.waitForFunction((name) => Object.values(window.Editor.program.textures).some((asset) => asset.name === name && asset.image.complete), assetName);
	const baseSave = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("texture-asset.isp", false, true, true));
	const data = JSON.parse(await readFile(await (await baseSave).path(), "utf8"));
	if (editProject) editProject(data);
	await page.evaluate(({script, graph, data}) =>
	{
		const {program, loadProgram} = window.Editor;
		const box = program.getObjectByName("box");
		const binding = graph.nodes.find(({type}) => type === "nunu/object");
		if (binding && !binding.properties.nunu_uuid) binding.properties.nunu_uuid = box.uuid;
		data.object.children.find((object) => object.uuid === box.parent.uuid).children.push({...script, name: "Texture Baker", graph});
		loadProgram(new File([JSON.stringify(data)], "legacy-shader-texture.isp"), false);
	}, {script, graph, data});
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Texture Baker"), null, {timeout: 10000});
}

async function reopenSavedProject(page)
{
	const save = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("shader-texture.isp", false, true, true));
	const project = await readFile(await (await save).path(), "utf8");
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "shader-texture.isp"), false), project);
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Texture Baker"), null, {timeout: 10000});
}

for (const {name, size, columns, edit, bypass} of [
	{name: "tilt-shift-signals", size: [64, 16], columns: [10, 11, 50, 51], edit: ["focus_distance", 12], bypass: ["max_blur", 0]},
	{name: "depth-edge-upscale", size: [32, 8], columns: [2, 14, 15, 16, 17, 19, 29], edit: ["depth_sharpness", 0], bypass: ["enabled", false]}
])
{
	test(`renders ${name}, edits it and reopens the material binding`, {tag: "@shader-parity"}, async ({page}, testInfo) =>
	{
		const graph = JSON.parse(await readFile(fixture(name + ".GRAPH.json"), "utf8"));
		const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
		graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
		graph.links = graph.links.filter(([id]) => id !== 2).concat(binding.links.slice(1));
		graph.nodes.find(({id}) => id === 2).outputs[0].links = [3];
		await openTextureScript(page, graph);
		await play(page);
		const sample = async () =>
		{
			const result = await renderedTexture(page, columns.map(column => [(column + 0.5) / size[0], 0.5]));
			expect(result.size).toEqual(size);
			expect(result.bound && result.stateRestored).toBe(true);
			return {size: result.size, pixels: result.pixels};
		};
		const initial = await sample();
		await page.evaluate(([property, value]) =>
		{
			for (const program of [window.Editor.program, window.texturePreview])
			{
				const script = program.getObjectByName("Texture Baker");
				script.graph.getNodeById(2).setProperty(property, value);
			}
			window.texturePreview.getObjectByName("Texture Baker").graph.runStep();
		}, edit);
		const edited = await sample();
		expect(edited.pixels).not.toEqual(initial.pixels);
		if (name === "tilt-shift-signals")
		{
			const contrast = ({pixels}, offset) => Math.abs(pixels[offset][0] - pixels[offset + 1][0]);
			expect(contrast(initial, 0)).toBeGreaterThan(contrast(initial, 2) + 60);
			expect(contrast(edited, 2)).toBeGreaterThan(contrast(edited, 0) + 60);
			expect(edited.pixels.every((pixel) => pixel[3] === 191)).toBe(true);
		}
		else
		{
			expect(initial.pixels[3]).toEqual([220, 40, 20, 100]);
			expect(initial.pixels[4]).toEqual([20, 80, 220, 200]);
			expect(edited.pixels[3][0]).toBeLessThan(190);
			expect(edited.pixels[3][2]).toBeGreaterThan(40);
		}
		await reopenSavedProject(page);
		await play(page);
		const reopened = await sample();
		expect(reopened).toEqual(edited);
		const passedThrough = await page.evaluate(([property, value]) =>
		{
			const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
			graph.getNodeById(2).setProperty(property, value);
			graph.runStep();
			return graph.getNodeById(2).getOutputData(0) === graph.getNodeById(1).getOutputData(0);
		}, bypass);
		expect(passedThrough).toBe(true);
		await writeFile(testInfo.outputPath(name + ".depth-effect-pixels.json"), JSON.stringify({initial, edited, reopened, passedThrough}));
	});
}

test("loads, edits and reopens a WebGLStudio shader texture graph and applies its live texture", async ({page}) =>
{
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	await openTextureScript(page, graph);
	await play(page);
	const before = await renderedTexture(page);
	expect(before.size).toEqual([64, 32]);
	expect(before.bound).toBe(true);
	expect(before.stateRestored).toBe(true);
	expect(before.pixels.every((rgba) => rgba[3] === 255)).toBe(true);
	expect(before.pixels[0]).not.toEqual(before.pixels[1]);
	const stopped = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const node = program.getObjectByName("Texture Baker").graph.getNodeById(2);
		let disposed = false;
		node.target.addEventListener("dispose", () => {disposed = true;});
		window.Editor.runProject();
		return {disposed, targetReleased: node.target === null, mapRestored: program.getObjectByName("box").material.map === null};
	});
	expect(stopped).toEqual({disposed: true, targetReleased: true, mapRestored: true});

	const structure = await page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		const script = program.getObjectByName("Texture Baker");
		gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		const node = script.graph.getNodeById(2);
		const canvas = script.graph.getCanvas();
		node.getExtraMenuOptions(canvas)[0].callback();
		canvas.graph.getNodeById(3).setProperty("code", "C = vec4(1.0 - A.r, A.gb, 0.75)");
		node.setProperty("alpha", true);
		return {attached: canvas.graph === node.subgraph, textureInput: node.subgraph.getNodeById(1).type};
	});
	expect(structure).toEqual({attached: true, textureInput: "shader::input/uniform"});

	await reopenSavedProject(page);
	await play(page);
	const after = await renderedTexture(page);
	expect(after.size).toEqual(before.size);
	expect(after.bound && after.stateRestored).toBe(true);
	for (let i = 0; i < before.pixels.length; i++)
	{
		const [red, green, blue] = before.pixels[i];
		expect(after.pixels[i]).toEqual([255 - red, green, blue, 191]);
	}
});

test("imports a WebGLStudio FX pass and reopens the textured result", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const file = fixture("duotone-fx.glsl");
	const source = await readFile(file, "utf8");
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	graph.nodes[1] = {
		...node, type: "texture/shader", inputs: [{name: "u_texture", type: "Texture", link: 1}],
		properties: {...node.properties, code: "varying vec2 v_coord; uniform sampler2D u_texture; void main() { gl_FragColor = texture2D(u_texture, v_coord); }"}
	};
	await openTextureScript(page, graph);
	const openSource = () => page.evaluate(() =>
	{
		const {gui, program} = window.Editor;
		const script = program.getObjectByName("Texture Baker");
		gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		script.graph.getNodeById(2).getExtraMenuOptions(script.graph.getCanvas())[0].callback();
	});
	await openSource();
	await page.getByLabel("Open shader file").setInputFiles(fileURLToPath(file));
	const dialog = page.getByRole("textbox", {name: "Fragment GLSL"});
	await expect(dialog).toHaveValue(source);
	await page.getByRole("button", {name: "Apply GLSL"}).click();
	const ports = () => page.evaluate(() => window.Editor.program.getObjectByName("Texture Baker")
		.graph.getNodeById(2).inputs.map(({name, link}) => [name, link]));
	expect(await ports()).toEqual([["u_texture", 1], ["u_mix", null], ["u_ink", null]]);
	await play(page);
	await expect.poll(async () => (await renderedTexture(page)).size).toEqual([64, 32]);
	const initial = await renderedTexture(page);
	expect(initial).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
	expect(await page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		return {viewport: node.material.uniforms.u_viewport.value, elapsed: node.material.uniforms.u_time.value > 0};
	})).toEqual({viewport: [0, 0, 64, 32], elapsed: true});
	await page.evaluate(() => window.Editor.runProject());
	await openSource();
	await dialog.fill(source.replace('"float", 0.25', '"float", 0.75'));
	await page.getByRole("button", {name: "Apply GLSL"}).click();
	await play(page);
	await expect.poll(async () => (await renderedTexture(page)).size).toEqual([64, 32]);
	const edited = await renderedTexture(page);
	expect(edited.pixels).not.toEqual(initial.pixels);
	expect(await ports()).toEqual([["u_texture", 1], ["u_mix", null], ["u_ink", null]]);
	await reopenSavedProject(page);
	await play(page);
	await expect.poll(async () => (await renderedTexture(page)).size).toEqual([64, 32]);
	const reopened = await renderedTexture(page);
	expect(reopened).toEqual(edited);
	await writeFile(testInfo.outputPath("duotone-fx.shader-code-pixels.json"), JSON.stringify({
		initial: initial.pixels, edited: edited.pixels, reopened: reopened.pixels
	}));
});

test("renders and reopens stock-fx", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const source = await readFile(fixture("stock-fx.glsl"), "utf8");
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const [input, effect] = graph.nodes;
	input.type = "texture/shader";
	input.properties = {code: "void main() { gl_FragColor = vec4(0.25, 0.5, 0.75, 1.0); }", width: 64, height: 32, precision: 3};
	effect.type = "texture/shader";
	delete effect.subgraph;
	effect.inputs[0].name = "u_texture";
	effect.properties.code = source;
	await openTextureScript(page, graph);
	await play(page);
	const initial = (await renderedTexture(page)).pixels;
	expect(initial).toEqual(Array(2).fill([64, 128, 191, 255]));
	await page.evaluate((code) =>
	{
		const {program} = window.Editor;
		for (const current of [program, window.texturePreview])
		{
			const script = current.getObjectByName("Texture Baker");
			script.graph.getNodeById(2).setProperty("code", code);
			if (current !== program) script.graph.runStep();
		}
	}, source.replace("texture2D( u_texture, v_coord );", "texture2D( u_texture, v_coord ).bgra;"));
	const edited = (await renderedTexture(page)).pixels;
	expect(edited).toEqual(Array(2).fill([191, 128, 64, 255]));
	await reopenSavedProject(page);
	await play(page);
	const reopened = (await renderedTexture(page)).pixels;
	expect(reopened).toEqual(edited);
	await writeFile(testInfo.outputPath("stock-fx.shader-code-pixels.json"), JSON.stringify({initial, edited, reopened}));
});

test("renders legacy texture GLSL, edits its uniform inputs, and reopens the result", async ({page}) =>
{
	const code = await readFile(fixture("raw-shader-texture.frag"), "utf8");
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	graph.nodes[1] = {
		...node, type: "texture/shader",
		inputs: [{name: "in_texture", type: "Texture", link: 1}, {name: "amount", type: "number", link: 4}],
		properties: {...node.properties, code, u_color: [1, 1, 1, 0.5], u_value: 0.5}
	};
	graph.nodes.push({
		id: 5, type: "basic/const", pos: [55, 250], properties: {value: 0.25},
		outputs: [{name: "value", type: "number", links: [4]}]
	});
	graph.links.push([4, 5, 0, 2, 1, "number"]);
	graph.last_node_id = 5;
	graph.last_link_id = 4;
	await openTextureScript(page, graph);
	await play(page);
	const before = await renderedTexture(page);
	expect(before.size).toEqual([64, 32]);
	expect(before.bound && before.stateRestored).toBe(true);
	expect(before.pixels[1][0] - before.pixels[0][0]).toBeGreaterThan(50);
	expect(before.pixels[0][0]).toBeCloseTo(106, -1);
	expect(before.pixels.every((rgba) => rgba[1] === 128 && rgba[3] === 128)).toBe(true);
	expect(await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker")
		.graph.getNodeById(2).material.uniforms.time.value)).toBeGreaterThan(0);
	await page.evaluate(() =>
	{
		const editor = window.Editor;
		editor.runProject();
		const script = editor.program.getObjectByName("Texture Baker");
		editor.gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		const shader = script.graph.getNodeById(2);
		shader.getExtraMenuOptions(script.graph.getCanvas())[0].callback();
	});
	const dialog = page.getByRole("textbox", {name: "Fragment GLSL"});
	await expect(dialog).toHaveValue(code);
	await dialog.fill(code.replace("uniform vec4 u_color;", "uniform vec4 u_color;\nuniform float lift;")
		.replace("tile.r + amount, texSize.y / 64.0", "1.0 - (tile.r + amount), texSize.y / 128.0 + lift"));
	await page.getByRole("button", {name: "Apply GLSL"}).click();
	const inputs = await page.evaluate(() => window.Editor.program.getObjectByName("Texture Baker")
		.graph.getNodeById(2).inputs.map(({name, type, link}) => [name, type, link]));
	expect(inputs).toEqual(expect.arrayContaining([
		["in_texture", "texture", 1], ["amount", "number", 4], ["lift", "number", null]
	]));
	expect(inputs.map(([name]) => name)).not.toContain("texSize");

	await reopenSavedProject(page);
	await play(page);
	const after = await renderedTexture(page);
	expect(after.bound && after.stateRestored).toBe(true);
	for (let i = 0; i < before.pixels.length; i++)
	{
		const [red, , blue] = before.pixels[i];
		expect(after.pixels[i]).toEqual([255 - red, 64, blue, 128]);
	}
});

test("composites a texture asset and shader output with legacy texture operation code", async ({page}) =>
{
	const code = await readFile(fixture("raw-shader-texture.frag"), "utf8");
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	graph.nodes[0].outputs[0].links.push(5);
	graph.nodes[1] = {
		...node, type: "texture/operation",
		inputs: [{name: "Texture", type: "Texture", link: 1}, {name: "TextureB", type: "Texture", link: 4},
			{name: "value", type: "number", link: 6}],
		outputs: [{name: "Texture", type: "Texture", links: [3]}],
		properties: {value: 1, precision: 2, uvcode: "", pixelcode: "mix( color, colorB, color4B.a * value)"}
	};
	graph.nodes.push({
		id: 5, type: "texture/shader", pos: [55, 170],
		inputs: [{name: "in_texture", type: "texture", link: 5}],
		outputs: [{name: "out", type: "texture", links: [4]}],
		properties: {code, width: 0, height: 0, u_value: 0.5, u_color: [1, 1, 1, 0.5], precision: 2}
	}, {
		id: 6, type: "basic/const", pos: [55, 280], properties: {value: 0.5},
		outputs: [{name: "value", type: "number", links: [6]}]
	});
	graph.links.push([4, 5, 0, 2, 1, "texture"], [5, 1, 0, 5, 0, "texture"], [6, 6, 0, 2, 2, "number"]);
	graph.last_node_id = 6;
	graph.last_link_id = 6;
	await openTextureScript(page, graph);
	expect(await page.evaluate(() => window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2).preset.value))
		.toBe("mate");
	await play(page);
	const before = await renderedTexture(page);
	expect(before.size).toEqual([64, 32]);
	expect(before.bound && before.stateRestored).toBe(true);
	expect(before.pixels).toEqual([[42, 100, 126, 255], [137, 189, 9, 255]]);
	await page.evaluate(() =>
	{
		const operation = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		operation.setProperty("precision", 1);
	});
	await expect.poll(() => page.evaluate(() =>
	{
		const program = window.texturePreview;
		const operation = program.getObjectByName("Texture Baker").graph.getNodeById(2);
		return program.getObjectByName("box").material.map === operation.getInputData(0);
	})).toBe(true);

	await page.evaluate(() =>
	{
		const editor = window.Editor;
		editor.runProject();
		const script = editor.program.getObjectByName("Texture Baker");
		editor.gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		const operation = script.graph.getNodeById(2);
		operation.getExtraMenuOptions(script.graph.getCanvas())[0].callback();
	});
	await page.getByRole("textbox", {name: "UV GLSL"}).fill("vec2(1.0 - uv.x, uv.y)");
	await page.getByRole("textbox", {name: "Color GLSL"}).fill("result = colorB;\nalpha = color4B.a;");
	await page.getByRole("button", {name: "Apply Operation"}).click();
	await reopenSavedProject(page);
	await play(page);
	const after = await renderedTexture(page);
	expect(after.size).toEqual(before.size);
	expect(after.bound && after.stateRestored).toBe(true);
	// The flipped probes include filtered texels from the shader output.
	expect(after.pixels).toEqual([[122, 128, 46, 128], [35, 128, 108, 128]]);
});

test("opens, edits and reopens a WebGLStudio copy, resize and UV transform chain", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	graph.nodes[1] = {
		...node, type: "texture/scaleOffset",
		inputs: [{name: "in", type: "Texture", link: 5}, {name: "scale", type: "vec2", link: null},
			{name: "offset", type: "vec2", link: null}],
		outputs: [{name: "out", type: "Texture", links: [3]}],
		properties: {scale: [1, 1], offset: [0, 0], precision: 3}
	};
	graph.nodes.push({
		id: 5, type: "texture/copy", pos: [55, 195],
		inputs: [{name: "Texture", type: "Texture", link: 1}],
		outputs: [{name: "", type: "Texture", links: [4]}],
		properties: {size: 0, generate_mipmaps: false, precision: 3}
	}, {
		id: 6, type: "texture/resize", pos: [55, 300],
		inputs: [{name: "Texture", type: "Texture", link: 4}],
		outputs: [{name: "", type: "Texture", links: [5]}],
		properties: {size: [32, 0], generate_mipmaps: false, precision: 3}
	});
	graph.links[0][3] = 5;
	graph.links.push([4, 5, 0, 6, 0, "texture"], [5, 6, 0, 2, 0, "texture"]);
	graph.last_node_id = 6;
	graph.last_link_id = 5;
	await openTextureScript(page, graph);

	const targets = () => page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return [5, 6, 2].map((id) =>
		{
			const {target} = graph.getNodeById(id);
			return [target.width, target.height, target.texture.generateMipmaps];
		});
	});
	await play(page);
	const initial = await renderedTexture(page);
	expect(initial.bound && initial.stateRestored).toBe(true);
	const initialTargets = await targets();
	expect(initialTargets).toEqual([[64, 32, false], [32, 32, false], [32, 32, false]]);
	expect(initial.pixels).toEqual([[53, 102, 155, 255], [151, 223, 24, 255]]);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		const copy = graph.getNodeById(5);
		const resize = graph.getNodeById(6);
		const transform = graph.getNodeById(2);
		copy.setProperty("size", 16);
		copy.setProperty("generate_mipmaps", true);
		resize.widgets.find(({name}) => name === "width").callback(0);
		resize.widgets.find(({name}) => name === "height").callback(8);
		transform.widgets.find(({name}) => name === "scale X").callback(-1);
		transform.widgets.find(({name}) => name === "offset X").callback(-1);
	});
	await reopenSavedProject(page);
	await play(page);
	const flipped = await renderedTexture(page);
	expect(flipped.bound && flipped.stateRestored).toBe(true);
	const flippedTargets = await targets();
	expect(flippedTargets).toEqual([[16, 16, true], [16, 8, false], [16, 8, false]]);
	expect(flipped.pixels).toEqual([[127, 192, 72, 255], [42, 68, 203, 255]]);
	await testInfo.attach("texture-transform-evidence", {
		body: JSON.stringify({initial: {...initial, targets: initialTargets}, flipped: {...flipped, targets: flippedTargets}}),
		contentType: "application/json"
	});
});

test("reprojects depth as points and triangles after editing and reopening", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("depth-parallax.GRAPH.json"), "utf8"));
	const cameras = ["Depth Source Camera", "Depth Viewer Camera"].map((name) =>
	{
		const camera = new PerspectiveCamera(50, 2, 1, 11);
		camera.name = name;
		camera.position.z = 4;
		camera.updateMatrix();
		return camera;
	});
	graph.nodes.push({id: 4, type: "nunu/object", pos: [40, 310], properties: {nunu_uuid: cameras[0].uuid},
		outputs: [{name: "object", type: "nunu_object", links: [3]}]});
	Object.assign(graph.nodes.find(({id}) => id === 3).inputs[2], {type: "nunu_object,object,camera,component", link: 3});
	graph.links.push([3, 4, 0, 3, 2, "nunu_object"]);
	graph.last_node_id = 4;
	graph.last_link_id = 3;
	await openTextureScript(page, graph, {editProject(data)
	{
		const scene = data.object.children.find(({type}) => type === "Scene");
		scene.children.push(...cameras.map((camera) => camera.toJSON().object));
		scene.cameras = [cameras[1].uuid];
	}});
	await play(page);
	const sample = (x, settings = {}, depthOnly = false) => page.evaluate(({x, settings, depthOnly}) =>
	{
		const program = window.texturePreview;
		const {renderer, scene} = program;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(3);
		const source = program.getObjectByName("Depth Source Camera");
		const viewer = program.getObjectByName("Depth Viewer Camera");
		for (const [name, value] of Object.entries(settings)) node.setProperty(name, value);
		if (depthOnly) node.disconnectInput(0);
		source.aspect = viewer.aspect = 2;
		source.updateProjectionMatrix();
		viewer.position.x = x;
		viewer.updateProjectionMatrix();
		viewer.updateMatrixWorld(true);
		graph.runStep();
		const target = graph.getNodeById(2).allocateTarget(renderer, null, null, {size: [64, 32], precision: 3});
		target.depthBuffer = true;
		const previousTarget = renderer.getRenderTarget();
		const previousColor = renderer.getClearColor(program.getObjectByName("box").material.color.clone());
		const previousAlpha = renderer.getClearAlpha();
		const render = scene.render;
		const objects = scene.children.map((object) => [object, object.visible]);
		const data = new Uint8Array(64 * 32 * 4);
		try
		{
			for (const [object] of objects) object.visible = false;
			renderer.setRenderTarget(target);
			scene.render = () =>
			{
				renderer.setClearColor(0, 1);
				renderer.clear();
				renderer.render(scene, viewer);
			};
			program.render(renderer);
			renderer.readRenderTargetPixels(target, 0, 0, 64, 32, data);
		}
		finally
		{
			scene.render = render;
			for (const [object, visible] of objects) object.visible = visible;
			renderer.setRenderTarget(previousTarget);
			renderer.setClearColor(previousColor, previousAlpha);
			target.dispose();
		}
		if (node.grid?.parent) throw new Error("Graph geometry persisted in the scene");
		let covered = 0;
		for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) covered++;
		return {covered, pixels: [4, 12, 20, 28, 36, 44, 52, 60].map((column) =>
			Array.from(data.slice((12 * 64 + column) * 4, (12 * 64 + column) * 4 + 4)))};
	}, {x, settings, depthOnly});
	const points = await sample(0);
	const surface = await sample(0, {triangles: true});
	const edits = {triangles: true, depth_is_linear: true};
	const edited = await sample(0.5, edits);
	expect(points.covered).toBeGreaterThan(80);
	expect(surface.covered).toBeGreaterThan(points.covered * 4);
	expect(edited.pixels).not.toEqual(surface.pixels);
	await page.evaluate((edits) =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		for (const [name, value] of Object.entries(edits)) graph.getNodeById(3).setProperty(name, value);
	}, edits);
	await reopenSavedProject(page);
	await play(page);
	const reopened = await sample(0.5);
	expect(reopened).toEqual(edited);
	const grayscale = await sample(0.5, {}, true);
	expect(grayscale.pixels.some(([r]) => r > 0)).toBe(true);
	expect(grayscale.pixels.every(([r, g, b]) => r === g && g === b)).toBe(true);
	const hidden = (await sample(0.5, {layers: 0})).covered === 0;
	expect(hidden).toBe(true);
	await testInfo.attach("depth-parallax-evidence", {
		body: JSON.stringify({points, surface, edited, reopened, grayscale, hidden}), contentType: "application/json"
	});
});

test("warps a texture and repacks its channels in a saved WebGLStudio chain", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	graph.nodes[1] = {
		...node, type: "texture/channelsTexture",
		inputs: ["R", "G", "B", "A"].map((name, i) => ({name, type: "Texture", link: [6, 7, 8, null][i]})),
		outputs: [{name: "Texture", type: "Texture", links: [3]}],
		properties: {R: 1, G: 1, B: 1, A: 0.75, precision: 2}
	};
	graph.nodes.push({
		id: 5, type: "texture/warp", pos: [280, 210],
		inputs: [{name: "in", type: "Texture", link: 1}, {name: "warp", type: "Texture", link: 4},
			{name: "factor", type: "number", link: null}],
		outputs: [{name: "out", type: "Texture", links: [5]}],
		properties: {factor: 0, scale: [1, 1], offset: [0, 0], precision: 2}
	}, {
		id: 6, type: "texture/textureChannels", pos: [505, 230],
		inputs: [{name: "Texture", type: "Texture", link: 5}],
		outputs: ["R", "G", "B", "A"].map((name, i) => ({name, type: "Texture", links: [[8], [7], [6], null][i]})),
		properties: {}
	}, {
		id: 7, type: "texture/shader", pos: [55, 215],
		outputs: [{name: "out", type: "Texture", links: [4]}],
		properties: {code: "void main() { gl_FragColor = vec4(1.0, 0.5, 0.0, 1.0); }", width: 8, height: 8, precision: 2}
	});
	graph.links[0][3] = 5;
	graph.links.push([4, 7, 0, 5, 1, "texture"], [5, 5, 0, 6, 0, "texture"],
		[6, 6, 2, 2, 0, "texture"], [7, 6, 1, 2, 1, "texture"], [8, 6, 0, 2, 2, "texture"]);
	graph.last_node_id = 7;
	graph.last_link_id = 8;
	await openTextureScript(page, graph);
	await play(page);
	const before = await renderedTexture(page);
	expect(before.size).toEqual([64, 32]);
	expect(before.bound && before.stateRestored).toBe(true);
	expect(before.pixels).toEqual([[144, 91, 42, 191], [10, 209, 137, 191]]);

	const liveAllocations = await page.evaluate(() =>
	{
		const split = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(6);
		return split.channelTargets.map(Boolean);
	});
	expect(liveAllocations).toEqual([true, true, true, false]);
	await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		const split = graph.getNodeById(6);
		window.channelReleased = false;
		split.channelTargets[0].addEventListener("dispose", () => {window.channelReleased = true;});
		split.disconnectOutput(0);
	});
	await expect.poll(() => page.evaluate(() =>
	{
		const split = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(6);
		return window.channelReleased && split.channelTargets[0] === null;
	})).toBe(true);

	await page.evaluate(() =>
	{
		const liveSplit = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(6);
		window.Editor.runProject();
		window.remainingChannelsReleased = liveSplit.channelTargets.every((target) => target === null);
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(5).setProperty("factor", 0.5);
		graph.getNodeById(2).setProperty("G", 0.5);
		graph.getNodeById(2).setProperty("A", 0.25);
	});
	expect(await page.evaluate(() => window.remainingChannelsReleased)).toBe(true);
	await reopenSavedProject(page);
	await play(page);
	const clamped = await renderedTexture(page);
	expect(clamped.size).toEqual(before.size);
	expect(clamped.bound && clamped.stateRestored).toBe(true);
	expect(clamped.pixels).toEqual([[64, 79, 95, 64], [37, 118, 164, 64]]);

	await page.evaluate((repeat) =>
	{
		window.Editor.runProject();
		const source = Object.values(window.Editor.program.textures).find((texture) => texture.name === "painted-tiles");
		source.wrapS = repeat;
		source.needsUpdate = true;
	}, RepeatWrapping);
	await reopenSavedProject(page);
	await play(page);
	const repeated = await renderedTexture(page);
	expect(repeated.size).toEqual(before.size);
	expect(repeated.bound && repeated.stateRestored).toBe(true);
	expect(repeated.pixels).toEqual([[64, 79, 95, 64], [194, 16, 13, 64]]);
	await testInfo.attach("texture-warp-channels-evidence", {
		body: JSON.stringify({before, clamped, repeated}),
		contentType: "application/json"
	});
});

test("grades a saved legacy texture chain with a gradient, exposure, LUT, and tone mapping", async ({page}, testInfo) =>
{
	const code = await readFile(fixture("invert-red-lut.frag"), "utf8");
	const graph = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const {subgraph, ...node} = graph.nodes[1];
	const input = (name, link, type = "Texture") => ({name, type, link});
	const output = (name, link) => ({name, type: "Texture", links: [link]});
	graph.nodes[1] = {
		...node, type: "texture/tonemapping", inputs: [input("in", 9), input("avg", null, "number,Texture")],
		outputs: [output("out", 3)], properties: {enabled: true, scale: 1, gamma: 1, average_lum: 1, lum_white: 1, precision: 3}
	};
	graph.nodes.push({
		id: 5, type: "texture/color", outputs: [output("Texture", 4)], properties: {color: [0.75, 0.25, 0.5, 0.5], precision: 2}
	}, {
		id: 6, type: "texture/gradient", inputs: [input("A", null, "color"), input("B", null, "color")],
		outputs: [output("Texture", 5)], properties: {angle: 0, scale: 1, A: [0, 0, 0], B: [1, 1, 1], texture_size: 32}
	}, {
		id: 7, type: "texture/mix", inputs: [input("A", 1), input("B", 4), input("Mixer", 5)],
		outputs: [output("Texture", 6)], properties: {factor: 0.5, size_from_biggest: true, invert: false, precision: 2}
	}, {
		id: 8, type: "texture/exposition", inputs: [input("in", 6), input("exp", null, "number")],
		outputs: [output("out", 7)], properties: {exposition: 1, precision: 3}
	}, {
		id: 9, type: "texture/LUT", inputs: [input("Texture", 7), input("LUT", 8), input("Intensity", null, "number")],
		outputs: [output("", 9)], properties: {enabled: true, intensity: 0, precision: 2}
	}, {
		id: 10, type: "texture/shader", outputs: [output("out", 8)], properties: {code, width: 512, height: 512, precision: 2}
	});
	graph.links[0][3] = 7;
	graph.links.push([4, 5, 0, 7, 1, "texture"], [5, 6, 0, 7, 2, "texture"], [6, 7, 0, 8, 0, "texture"],
		[7, 8, 0, 9, 0, "texture"], [8, 10, 0, 9, 1, "texture"], [9, 9, 0, 2, 0, "texture"]);
	graph.last_node_id = 10;
	graph.last_link_id = 9;
	await openTextureScript(page, graph);
	await play(page);
	const initial = await renderedTexture(page);
	expect(initial.size).toEqual([64, 32]);
	expect(initial.bound && initial.stateRestored).toBe(true);
	expect(initial.pixels[0][0]).toBeLessThan(initial.pixels[1][0]);
	expect(initial.pixels.every((pixel) => pixel[3] === 128)).toBe(true);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(9).setProperty("intensity", 1);
		graph.getNodeById(2).setProperty("scale", 0.5);
	});
	await reopenSavedProject(page);
	await play(page);
	const graded = await renderedTexture(page);
	expect(graded.bound && graded.stateRestored).toBe(true);
	expect(graded.size).toEqual(initial.size);
	for (let i = 0; i < initial.pixels.length; i++)
	{
		const [red, green, blue, alpha] = initial.pixels[i];
		const expected = [(255 - red) / 2, green / 2, blue / 2, alpha];
		expect(graded.pixels[i].every((channel, j) => Math.abs(channel - expected[j]) <= 1)).toBe(true);
	}
	await page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(8);
		node.setProperty("exposition", 0.5);
	});
	await expect.poll(async () =>
	{
		const {pixels} = await renderedTexture(page);
		return pixels.every(([r, g, b, a], i) =>
			r > graded.pixels[i][0] && g <= graded.pixels[i][1] / 2 + 1 && b <= graded.pixels[i][2] / 2 + 1 && a === 128);
	}).toBe(true);
	await testInfo.attach("texture-grading-evidence", {
		body: JSON.stringify({initial, graded}),
		contentType: "application/json"
	});
});

test("opens, edits and reopens a keyed outline texture graph with blur", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("green-screen-outline.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const materialLink = graph.links.find(([id]) => id === 3);
	materialLink[4] = 1;
	materialLink[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const initial = await renderedTexture(page);
	expect(initial.size).toEqual([64, 32]);
	expect(initial.pixels).toEqual([[255, 255, 128, 255], [255, 255, 128, 0]]);
	await expect.poll(() => renderedTexture(page)).toMatchObject({bound: true, stateRestored: true});
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(2).setProperty("scale", [1, 0]);
		graph.getNodeById(2).setProperty("iterations", 2);
		graph.getNodeById(6).setProperty("factor", 0.75);
		graph.getNodeById(6).setProperty("threshold", true);
	});
	await play(page);
	const edited = await renderedTexture(page);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened).toEqual(edited);
	expect(reopened.size).toEqual(initial.size);
	expect(reopened.bound && reopened.stateRestored).toBe(true);
	for (const [r, g, b, a] of reopened.pixels)
	{
		expect(r).toBeGreaterThan(30);
		expect(r).toBeLessThan(100);
		expect(g).toBe(r);
		expect(b).toBe(0);
		expect(a).toBeGreaterThan(90);
		expect(a).toBeLessThan(165);
	}
	expect(reopened.pixels[0][3]).toBeGreaterThan(reopened.pixels[1][3]);
	await testInfo.attach("keyed-outline-pixels", {
		body: JSON.stringify({initial, edited, reopened}),
		contentType: "application/json"
	});
});

test("imports, edits and exports a WebGLStudio texture graph from the LiteGraph tab", async ({page}, testInfo) =>
{
	const project = JSON.parse(await readFile(fixture("legacy-litegraph.isp"), "utf8"));
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((project) =>
	{
		const {program, loadProgram} = window.Editor;
		const box = program.getObjectByName("box");
		const data = program.toJSON();
		const script = project.object.children[0].children.find(({type}) => type === "LiteGraphScript");
		data.object.children.find(({uuid}) => uuid === box.parent.uuid).children.push({...script, name: "Texture Baker"});
		loadProgram(new File([JSON.stringify(data)], "texture-baker.isp"), false);
	}, project);
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Texture Baker"));
	await page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		const script = program.getObjectByName("Texture Baker");
		gui.tree.traverse((node) =>
		{
			if (node.object === script) node.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
	});
	// Playwright's pointer starts at (0, 0), over the File menu, which opens on hover and covers the toolbar.
	await page.mouse.move(700, 300);

	const tab = page.locator(".litegraph-script-editor");
	const status = tab.getByRole("status");
	const importGraph = async (name) =>
	{
		const chooser = page.waitForEvent("filechooser");
		await tab.getByRole("button", {name: "Import Graph"}).click();
		await (await chooser).setFiles(fileURLToPath(fixture(name)));
	};
	const graphState = () => page.evaluate(() =>
	{
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		return {attached: graph.getCanvas()?.getTopGraph() === graph, types: graph._nodes.map(({type}) => type)};
	});
	const original = await graphState();
	expect(original.attached).toBe(true);
	await importGraph("copper-finish.GRAPH.json");
	await expect(status).toContainText("Import material shader graphs from Assets");
	expect(await graphState()).toEqual(original);

	await importGraph("green-screen-outline.GRAPH.json");
	// The texture nodes add one "Uses gpu" capability note below the import message.
	await expect(status).toContainText("Imported green-screen-outline.GRAPH.json");
	await expect(status).toContainText(/Uses gpu: [^\n]*Matte/);
	await expect(status).not.toContainText(/Error:|Warning:/);
	const imported = {attached: true, types: ["texture/shader", "texture/matte", "texture/edges", "texture/blur", "texture/preview"]};
	expect(await graphState()).toEqual(imported);
	await page.evaluate(() => window.Editor.undo());
	expect(await graphState()).toEqual(original);
	await page.evaluate(() => window.Editor.redo());
	expect(await graphState()).toEqual(imported);

	await play(page);
	expect((await renderedTexture(page)).pixels).toEqual([[255, 255, 128, 255], [255, 255, 128, 0]]);
	await page.getByText("Graph Debug", {exact: true}).filter({visible: true}).locator("xpath=../..").click({timeout: 5000});
	const monitor = page.locator('canvas[aria-label="Live Graph"]:visible');
	await expect(monitor).toBeVisible();
	await expect.poll(() => monitor.evaluate((canvas) =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		const node = graph.getNodeById(4);
		const view = graph.list_of_graphcanvas.find((view) => view.canvas === canvas);
		if (!view || view.widgetDetail() !== "overview" || !node.thumbnail) return null;
		const [left, top] = view.ds.convertOffsetToCanvas([node.pos[0], node.pos[1] + 54]);
		const [right, bottom] = view.ds.convertOffsetToCanvas([node.pos[0] + node.size[0], node.pos[1] + node.size[1]]);
		const ratio = canvas.width / canvas.clientWidth;
		const screen = canvas.getContext("2d").getImageData(left * ratio, top * ratio, (right - left) * ratio, (bottom - top) * ratio).data;
		let painted = false;
		for (let i = 0; i < screen.length; i += 4)
		{
			if (screen[i] > 200 && screen[i] === screen[i + 1] && screen[i + 2] > 100 && screen[i + 2] < 145) painted = true;
		}
		return {
			painted,
			opaque: Array.from(node.thumbnail.getImageData(16, 23, 1, 1).data),
			keyed: Array.from(node.thumbnail.getImageData(48, 23, 1, 1).data),
			stateRestored: window.texturePreview.renderer.getRenderTarget() === null && !window.texturePreview.renderer.autoClear
		};
	})).toEqual({painted: true, opaque: [255, 255, 128, 255], keyed: [41, 41, 41, 255], stateRestored: true});
	await page.getByRole("button", {name: "Focus preview"}).click();
	await page.evaluate(() =>
	{
		const preview = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(4);
		window.Editor.runProject();
		if (preview.target !== null || preview.thumbnail !== null) throw new Error("Stopped preview retained its render target");
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(2).setProperty("scale", [1, 0]);
		graph.getNodeById(2).setProperty("iterations", 2);
	});
	const download = page.waitForEvent("download");
	await tab.getByRole("button", {name: "Export Graph"}).click();
	const exported = await download;
	expect(exported.suggestedFilename()).toBe("Texture Baker.GRAPH.json");
	const body = await readFile(await exported.path());
	const data = JSON.parse(body);
	expect(data.nodes.map(({type}) => type)).toEqual(imported.types);
	expect(data.nodes.find(({id}) => id === 2).properties).toMatchObject({scale: [1, 0], iterations: 2});
	expect(data.links).toHaveLength(4);
	await testInfo.attach("exported-texture-graph", {body, contentType: "application/json"});

	const chooser = page.waitForEvent("filechooser");
	await tab.getByRole("button", {name: "Import Graph"}).click();
	await (await chooser).setFiles({
		name: exported.suggestedFilename(), mimeType: "application/json", buffer: body
	});
	await expect(status).toContainText("Imported Texture Baker.GRAPH.json");
	await expect(status).not.toContainText(/Error:|Warning:/);
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened.stateRestored).toBe(true);
	expect(reopened.pixels[0][0]).toBeLessThan(100);
	expect(reopened.pixels[0][3]).toBeGreaterThan(100);
	expect(reopened.pixels[1][3]).toBeGreaterThan(100);
	await testInfo.attach("exported-texture-graph-pixels", {
		body: JSON.stringify({size: reopened.size, pixels: reopened.pixels}),
		contentType: "application/json"
	});
});

test("meters a texture and smooths exposure across frames and project reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("automatic-exposure.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const [object, setter] = binding.nodes.slice(2);
	object.outputs[0].links = [10];
	setter.id = 12;
	setter.inputs[0].link = 10;
	setter.inputs[1].link = 11;
	graph.nodes.find(({id}) => id === 2).outputs[0].links.push(11);
	graph.nodes.push(object, setter);
	graph.links.push([10, 3, 0, 12, 0, "nunu_object"], [11, 2, 0, 12, 1, "texture"]);
	graph.last_link_id = 11;
	graph.last_node_id = 12;
	await openTextureScript(page, graph);
	await play(page);
	await expect.poll(() => renderedTexture(page)).toMatchObject({bound: true, stateRestored: true, size: [1, 1]});

	const {frames, delayedLuminance, areaAverage} = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const script = program.getObjectByName("Texture Baker");
		const data = script.graph.serialize();
		// Step an isolated graph against the same renderer so display frame rate cannot advance the history.
		const graph = script.createGraph(data);
		function step()
		{
			graph.runStep(1, true);
			const data = (id) => graph.getNodeById(id).getInputData(0);
			const history = graph.getNodeById(7).history;
			const strip = new Uint8Array(history.width * 4);
			const color = new Uint8Array(4);
			program.renderer.readRenderTargetPixels(history, 0, 0, history.width, 1, strip);
			program.renderer.readRenderTargetPixels(graph.getNodeById(2).target, 0, 0, 1, 1, color);
			return {lum: data(9), rgba: Array.from(data(11)), strip: Array.from(strip.filter((_, i) => i % 4 === 0)), color: Array.from(color)};
		}
		try
		{
			const initial = step();
			graph.getNodeById(1).setProperty("color", [0.2, 0.2, 0.2, 1]);
			const held = step();
			const advanced = step();
			const heldAgain = step();
			const settled = step();
			graph.getNodeById(5).setProperty("use_previous_frame", true);
			graph.getNodeById(1).setProperty("color", [0.4, 0.4, 0.4, 1]);
			const previousFrame = step().lum;
			const nextFrame = step().lum;
			const source = data.nodes.find(({id}) => id === 1);
			source.type = "texture/shader";
			source.properties = {width: 512, height: 32, precision: 3, code: `precision highp float;
varying vec2 v_coord;
void main() { gl_FragColor = vec4(1.0 - step(0.05, v_coord.x), 0.0, 0.0, 1.0); }`};
			const pattern = script.createGraph(data);
			try
			{
				const readRed = () =>
				{
					pattern.runStep(1, true);
					return pattern.getNodeById(11).getInputData(0)[0];
				};
				const sampled = readRed();
				pattern.getNodeById(5).setProperty("high_quality", true);
				const filtered = readRed();
				return {frames: {initial, held, advanced, heldAgain, settled},
					delayedLuminance: [previousFrame, nextFrame], areaAverage: {sampled, filtered}};
			}
			finally
			{
				pattern.clear();
			}
		}
		finally
		{
			graph.clear();
		}
	});
	expect(delayedLuminance[0]).toBeCloseTo(0.2, 5);
	expect(delayedLuminance[1]).toBeCloseTo(0.4, 5);
	expect(areaAverage.sampled).toBe(0);
	expect(Math.abs(areaAverage.filtered - 0.05)).toBeLessThan(0.01);
	expect(frames.initial.strip).toEqual([204, 0, 0, 0]);
	expect(frames.initial.lum).toBeCloseTo(0.8, 5);
	expect(frames.initial.rgba[3]).toBe(1);
	expect(frames.held.lum).toBeCloseTo(0.2, 5);
	expect(frames.held.strip).toEqual(frames.initial.strip);
	expect(frames.held.color).toEqual(frames.initial.color);
	expect(frames.advanced.strip[0]).toBeCloseTo(89, -1);
	expect(frames.advanced.strip.slice(1)).toEqual([204, 0, 0]);
	expect(frames.heldAgain).toEqual(frames.advanced);
	expect(frames.settled.color[0]).toBeLessThan(frames.advanced.color[0]);
	expect(frames.settled.color[3]).toBe(191);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(5).setProperty("high_quality", true);
		graph.getNodeById(6).setProperty("factor", 0.25);
		graph.getNodeById(7).setProperty("samples", 1);
	});
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened.bound && reopened.stateRestored).toBe(true);
	expect(reopened.pixels[0][0]).toBeLessThan(frames.initial.color[0]);
	expect(reopened.pixels[0][3]).toBe(191);
	expect(await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return [graph.getNodeById(5).properties.high_quality, graph.getNodeById(6).properties.factor, graph.getNodeById(7).history.width];
	})).toEqual([true, 0.25, 1]);
	await testInfo.attach("automatic-exposure-evidence", {
		body: JSON.stringify({frames, reopened: reopened.pixels[0]}), contentType: "application/json"
	});
});

test("downsamples a texture in stages and reopens with mipmaps", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("downsample-ramp.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	graph.links[1][4] = 1;
	graph.links[1][5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const sample = async () =>
	{
		const {size, pixels, bound, stateRestored} = await renderedTexture(page);
		const mipmaps = await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).target.texture.generateMipmaps);
		expect(bound && stateRestored).toBe(true);
		return {size, pixels, mipmaps};
	};
	const initial = await sample();
	expect(initial.size).toEqual([32, 8]);
	expect(initial.mipmaps).toBe(false);
	expect(initial.pixels[0][0]).toBeLessThan(initial.pixels[1][0]);
	expect(initial.pixels.every((pixel) => pixel[2] === 64 && pixel[3] === 191)).toBe(true);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("iterations", 3);
		node.setProperty("generate_mipmaps", true);
	});
	await play(page);
	const edited = await sample();
	expect(edited.size).toEqual([8, 2]);
	expect(edited.mipmaps).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	expect(await sample()).toEqual(edited);

	await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		graph.getNodeById(1).setProperty("width", 9);
		graph.getNodeById(1).setProperty("height", 3);
		graph.getNodeById(2).setProperty("iterations", 9);
	});
	await expect.poll(async () => (await renderedTexture(page)).size).toEqual([1, 1]);
	const thin = await sample();
	await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).setProperty("iterations", 0));
	await expect.poll(() => page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return graph.getNodeById(4).getInputData(1) === graph.getNodeById(1).target.texture;
	})).toBe(true);
	await testInfo.attach("downsample-evidence", {
		body: JSON.stringify({initial, edited, reopened: edited, thin}), contentType: "application/json"
	});
});

test("uploads numeric and image textures, edits the channel layout, and reopens the result", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("texture-upload.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const materialLink = graph.links.find(([id]) => id === 3);
	materialLink[4] = 1;
	materialLink[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const expectedInitial = [[16, 0, 255, 255], [224, 0, 255, 128]];
	await expect.poll(async () => (await renderedTexture(page)).pixels).toEqual(expectedInitial);
	const initial = await renderedTexture(page);
	expect(initial).toMatchObject({size: [2, 2], bound: true, stateRestored: true});

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(1).setProperty("value", "[40,12,90,120,20,100,160,30,110,232,44,120]");
		graph.getNodeById(5).setProperty("channels", 3);
		graph.getNodeById(2).setProperty("pixelcode", "result = vec3(color.r, color.g, colorB.b); alpha = color4B.a;");
	});
	await play(page);
	const expectedEdit = [[40, 12, 255, 255], [232, 44, 255, 128]];
	await expect.poll(async () => (await renderedTexture(page)).pixels).toEqual(expectedEdit);
	const edited = await renderedTexture(page);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	await expect.poll(() => renderedTexture(page)).toEqual(edited);
	const reopened = await renderedTexture(page);

	await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		graph.getNodeById(5).setProperty("width", 3);
	});
	await expect.poll(() => page.evaluate(() =>
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).getInputData(0)
	)).toBeNull();
	const measurements = [initial, edited, reopened].map(({size, pixels}) => ({size, pixels}));
	await testInfo.attach("texture-upload-evidence", {
		body: JSON.stringify({initial: measurements[0], edited: measurements[1], reopened: measurements[2], invalidCleared: true}),
		contentType: "application/json"
	});
});

test("edits a texture curve on the canvas and preserves its channel points after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("texture-curves.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const link = graph.links.find(([id]) => id === 3);
	link[4] = 1;
	link[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const original = await renderedTexture(page);
	expect(original).toMatchObject({size: [64, 16], bound: true, stateRestored: true});
	expect(original.pixels[0][0]).toBeLessThan(50);
	expect(original.pixels[1][0]).toBeGreaterThan(160);
	expect(original.pixels.every((pixel) => pixel[3] === 191)).toBe(true);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2).setProperty("split_channels", true);
	});
	await play(page);
	const edited = await renderedTexture(page);
	expect(edited.pixels[0][0]).toBeGreaterThan(175);
	expect(edited.pixels[1][0]).toBeLessThan(75);
	expect(edited.pixels.every((pixel) => pixel[2] === 127 && pixel[3] === 191)).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened).toEqual(edited);
	await testInfo.attach("texture-curve-evidence", {
		body: JSON.stringify({initial: original.pixels, edited: edited.pixels, reopened: reopened.pixels}),
		contentType: "application/json"
	});

	await page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		window.Editor.runProject();
		const script = program.getObjectByName("Texture Baker");
		gui.tree.traverse((node) =>
		{
			if (node.object === script) node.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		const canvas = script.graph.getCanvas();
		canvas.ds.scale = 1;
		canvas.centerOnNode(script.graph.getNodeById(2));
	});
	const canvas = page.locator(".litegraph-script-editor canvas");
	await expect(canvas).toBeVisible();
	const {x, startY, endY} = await canvas.evaluate(async (element) =>
	{
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		const node = graph.getNodeById(2);
		const view = graph.getCanvas();
		await new Promise((resolve) => requestAnimationFrame(resolve));
		const [width, height] = node.editor.size;
		const {margin} = node.editor;
		const left = node.pos[0] + margin;
		const top = node.pos[1] + node.size[1] - height + margin;
		const [x, y] = view.ds.convertOffsetToCanvas([left, top]);
		const rect = element.getBoundingClientRect();
		return {x: rect.left + x, startY: rect.top + y, endY: rect.top + y + (height - 2 * margin) / 2};
	});
	await page.mouse.move(x, startY);
	await page.mouse.down();
	await page.mouse.move(x, endY, {steps: 5});
	await page.mouse.up();
	const endpoint = await page.evaluate(() => window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2).curves.R[0]);
	expect(endpoint[0]).toBe(0);
	expect(Math.abs(endpoint[1] - 0.5)).toBeLessThan(0.02);

	await reopenSavedProject(page);
	await play(page);
	const dragged = await renderedTexture(page);
	expect(dragged.pixels[0][0]).toBeLessThan(edited.pixels[0][0] - 70);
	expect(dragged.pixels[1].slice(1)).toEqual(edited.pixels[1].slice(1));
});

test("renders lens distortion and painterly smoothing and reopens the edited graph", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("lens-and-paint.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const initial = await renderedTexture(page);
	expect(initial).toMatchObject({size: [64, 32], bound: true, stateRestored: true});

	const lens = await page.evaluate(async () =>
	{
		const program = window.texturePreview;
		const graph = program.getObjectByName("Texture Baker").graph;
		const node = graph.getNodeById(5);
		node.setProperty("factor", 3);
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		return [node.target.width, node.target.height];
	});
	expect(lens).toEqual(initial.size);
	const distorted = await renderedTexture(page);
	expect(distorted.pixels[0][0]).toBeLessThan(initial.pixels[0][0] - 1);
	expect(distorted.pixels[1][0]).toBeGreaterThan(initial.pixels[1][0] + 8);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(5).setProperty("factor", 3);
		graph.getNodeById(2).setProperty("intensity", 0.75);
	});
	await play(page);
	const painted = await renderedTexture(page);
	expect(painted.pixels).not.toEqual(distorted.pixels);
	expect(painted.pixels.every((pixel) => pixel[3] === 255)).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened).toEqual(painted);

	await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		graph.getNodeById(5).setProperty("enabled", false);
		graph.getNodeById(2).setProperty("radius", 0);
	});
	await expect.poll(() => page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return graph.getNodeById(4).getInputData(1) === graph.getNodeById(1).target.texture;
	})).toBe(true);
	await testInfo.attach("lens-and-paint-evidence", {
		body: JSON.stringify({initial: initial.pixels, distorted: distorted.pixels, painted: painted.pixels, reopened: reopened.pixels}),
		contentType: "application/json"
	});
});

test("renders the XDoG ink filter and keeps the threshold and steepness after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("ink-filter.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const capture = async () =>
	{
		const result = await renderedTexture(page);
		const edge = await page.evaluate(() =>
		{
			const {renderer} = window.texturePreview;
			const {target} = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
			const pixel = new Uint8Array(4);
			renderer.readRenderTargetPixels(target, 31, 16, 1, 1, pixel);
			return Array.from(pixel);
		});
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return [...result.pixels, edge];
	};
	const initial = await capture();
	expect(initial[0][0]).toBeGreaterThan(40);
	expect(initial[0][0]).toBeLessThan(90);
	expect(initial[1]).toEqual([255, 255, 255, 255]);
	expect(initial[2][0]).toBeLessThan(initial[0][0]);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("epsilon", 45);
		node.setProperty("phi", 0.08);
	});
	await play(page);
	const edited = await capture();
	expect(edited[0][0]).toBeLessThan(initial[0][0] - 20);
	expect(edited[1]).toEqual(initial[1]);
	expect(edited.every(([r, g, b, a]) => r === g && g === b && a === 255)).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	await testInfo.attach("ink-evidence", {
		body: JSON.stringify({initial, edited, reopened}), contentType: "application/json"
	});
});

test("rebuilds seeded noise when offsets or linked seed change and reopens exact pixels", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("seeded-noise.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const initial = await renderedTexture(page);
	expect(initial).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
	expect(initial.pixels.every(([r, g, b, a]) => r === g && g === b && a === 255)).toBe(true);
	expect(initial.pixels[0]).not.toEqual(initial.pixels[1]);
	const rerenders = await page.evaluate(async () =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		const render = node.renderTarget;
		let calls = 0;
		node.renderTarget = function (...args)
		{
			calls++;
			return render.apply(this, args);
		};
		try {await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));}
		finally {node.renderTarget = render;}
		return calls;
	});
	expect(rerenders).toBe(0);

	await page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("offset", [12, 3]);
	});
	await expect.poll(async () => (await renderedTexture(page)).pixels).not.toEqual(initial.pixels);
	const offset = await renderedTexture(page);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(2).setProperty("offset", [12, 3]);
		graph.getNodeById(1).setProperty("value", 4);
	});
	await play(page);
	const edited = await renderedTexture(page);
	expect(edited.pixels).not.toEqual(offset.pixels);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await renderedTexture(page);
	expect(reopened).toEqual(edited);
	await testInfo.attach("seeded-noise-evidence", {
		body: JSON.stringify({initial: initial.pixels, offset: offset.pixels, edited: edited.pixels, reopened: reopened.pixels}),
		contentType: "application/json"
	});
});

test("projects a cubemap into a material texture and restores ordered faces and yaw on reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("cubemap-compass.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {assetName: "compass-cross", editProject(data)
	{
		const asset = data.textures.find(({name}) => name === "compass-cross");
		Object.assign(asset, {
			category: "Cube", size: 16, mode: 21, images: [asset.image], flipY: false,
			mapping: CubeReflectionMapping, minFilter: LinearFilter, magFilter: LinearFilter
		});
		delete asset.image;
	}});
	const capture = () => page.evaluate(() =>
	{
		const program = window.texturePreview;
		const graph = program.getObjectByName("Texture Baker").graph;
		const {target} = graph.getNodeById(2);
		const points = [[0.02, 0.5], [0.25, 0.5], [0.5, 0.5], [0.75, 0.5], [0.5, 0.9], [0.5, 0.1]];
		const pixels = points.map(([u, v]) =>
		{
			const rgba = new Uint8Array(4);
			program.renderer.readRenderTargetPixels(target, Math.floor(target.width * u), Math.floor(target.height * v), 1, 1, rgba);
			return Array.from(rgba);
		});
		return {size: [target.width, target.height], pixels, bound: program.getObjectByName("box").material.map === target.texture,
			stateRestored: program.renderer.getRenderTarget() === null && !program.renderer.autoClear};
	});

	await play(page);
	const faces = [[30, 200, 210, 255], [32, 62, 220, 255], [230, 40, 30, 255], [40, 202, 62, 255],
		[250, 204, 40, 255], [210, 40, 170, 255]];
	const expected = {size: [32, 16], pixels: faces, bound: true, stateRestored: true};
	await expect.poll(capture).toEqual(expected);
	const initial = await capture();
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(5).setProperty("value", Math.PI / 2);
	});
	await play(page);
	await expect.poll(capture).toEqual({...expected, pixels: [faces[3], faces[0], faces[1], faces[2], faces[4], faces[5]]});
	const edited = await capture();
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	await expect.poll(capture).toEqual(edited);
	const reopened = await capture();
	await page.evaluate(() =>
	{
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(1).setProperty("name", "missing");
	});
	await expect.poll(() => page.evaluate(() =>
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).getOutputData(0)
	)).toBeNull();
	await testInfo.attach("cubemap-evidence", {
		body: JSON.stringify({initial: initial.pixels, edited: edited.pixels, reopened: reopened.pixels}),
		contentType: "application/json"
	});
});

test("captures camera depth and reopens linear depth and focus mask edits", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("depth-focus.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	Object.assign(graph.nodes[0], {
		type: "nunu/camera/depth_texture", properties: {width: 64, height: 32},
		outputs: [{name: "depth", type: "texture", links: [1, 4]}]
	});
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {editProject(data)
	{
		const scene = data.object.children.find(({type}) => type === "Scene");
		for (const object of scene.children) object.visible = object.name === "box";
		const camera = new PerspectiveCamera(50, 2, 1, 11);
		camera.name = "Depth Test Camera";
		camera.position.set(0, 0, 4);
		camera.updateMatrix();
		scene.children.push(camera.toJSON().object);
		scene.cameras = [camera.uuid];
	}});
	const capture = () => page.evaluate(() =>
	{
		const program = window.texturePreview;
		const graph = program.getObjectByName("Texture Baker").graph;
		const linear = graph.getNodeById(2).target;
		const mask = graph.getNodeById(5).target;
		const depth = graph.getNodeById(1).getOutputData(0);
		const pixels = (target) => [32, 3].map((x) =>
		{
			const sample = new Uint8Array(4);
			program.renderer.readRenderTargetPixels(target, x, 16, 1, 1, sample);
			return Array.from(sample);
		});
		if (!linear || !mask || !depth) return null;
		return {linear: pixels(linear), mask: pixels(mask), planes: depth.near_far_planes,
			bound: program.getObjectByName("box").material.map === linear.texture,
			restored: program.renderer.getRenderTarget() === null && !program.renderer.autoClear};
	});
	await play(page);
	const expected = {linear: [[64, 64, 64, 255], [255, 255, 255, 255]], mask: [[32, 32, 32, 32], [255, 255, 255, 255]],
		planes: [1, 11], bound: true, restored: true};
	await expect.poll(capture).toEqual(expected);
	const initial = await capture();
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		graph.getNodeById(2).setProperty("invert", true);
		graph.getNodeById(5).setProperty("only_depth", true);
	});
	await play(page);
	await expect.poll(capture).toEqual({...expected, linear: [[191, 191, 191, 255], [0, 0, 0, 255]],
		mask: [[64, 64, 64, 64], [255, 255, 255, 255]]});
	const edited = await capture();
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	await expect.poll(capture).toEqual(edited);
	const reopened = await capture();
	const samples = ({linear, mask, planes}) => ({linear, mask, planes});
	await testInfo.attach("depth-focus-evidence", {
		body: JSON.stringify({initial: samples(initial), edited: samples(edited), reopened: samples(reopened)}),
		contentType: "application/json"
	});
});

test("renders an emissive glow with dirt, exposes both auxiliary textures, and reopens edits", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("emissive-glow.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const capture = () => page.evaluate(() =>
	{
		const program = window.texturePreview;
		const node = program.getObjectByName("Texture Baker").graph.getNodeById(2);
		const sample = (target, points) =>
		{
			const pixels = points.map(([x, y]) =>
			{
				const pixel = new Uint8Array(4);
				program.renderer.readRenderTargetPixels(target, x, y, 1, 1, pixel);
				return Array.from(pixel);
			});
			return {size: [target.width, target.height], pixels};
		};
		const points = [[32, 16], [20, 16], [3, 5]];
		return {out: sample(node.target, points), glow: sample(node.glow, points), average: sample(node.average, [[0, 0]]),
			bound: program.getObjectByName("box").material.map === node.target.texture,
			restored: program.renderer.getRenderTarget() === null && !program.renderer.autoClear};
	});
	const initial = await capture();
	expect(initial).toMatchObject({out: {size: [64, 32]}, glow: {size: [64, 32]}, average: {size: [1, 1]}, bound: true, restored: true});
	expect(initial.glow.pixels[1][0]).toBeGreaterThan(initial.glow.pixels[2][0]);
	expect(initial.out.pixels[1][0]).toBeGreaterThan(32);
	expect(initial.average.pixels[0][0]).toBeGreaterThan(0);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("intensity", 1.2);
		node.setProperty("dirt_factor", 0.8);
		node.setProperty("iterations", 4);
	});
	await play(page);
	const edited = await capture();
	expect(edited.out.pixels[1][1]).toBeGreaterThan(initial.out.pixels[1][1]);
	expect(edited).not.toEqual(initial);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	await page.evaluate(() =>
	{
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).setProperty("enabled", false);
	});
	await expect.poll(() => page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		const node = graph.getNodeById(2);
		return graph.getNodeById(4).getInputData(1) === graph.getNodeById(1).target.texture &&
			node.getOutputData(1) === null && node.getOutputData(2) === null;
	})).toBe(true);
	const samples = ({out, glow, average}) => ({out, glow, average});
	await testInfo.attach("emissive-glow-evidence", {
		body: JSON.stringify({initial: samples(initial), edited: samples(edited), reopened: samples(reopened)}),
		contentType: "application/json"
	});
});

test("encodes source pixels with a symbol atlas and preserves atlas settings after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("texture-encode.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	const material = graph.links.find(([id]) => id === 3);
	material[4] = 1;
	material[5] = "texture";
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {assetName: "encode-symbols"});
	await play(page);

	const capture = async () =>
	{
		const result = await renderedTexture(page);
		const mipmaps = await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).target.texture.generateMipmaps);
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return {pixels: result.pixels, mipmaps};
	};
	const initial = await capture();
	expect(initial.pixels).toEqual([[53, 201, 81, 255], [108, 161, 141, 255]]);
	expect(initial.mipmaps).toBe(false);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("filter", true);
		node.setProperty("invert", true);
		node.setProperty("colorize", true);
		node.setProperty("brightness", 1.5);
		node.setProperty("generate_mipmaps", true);
	});
	await play(page);
	const edited = await capture();
	expect(edited.pixels).not.toEqual(initial.pixels);
	expect(edited.pixels.every((pixel) => pixel[3] === 191)).toBe(true);
	expect(edited.mipmaps).toBe(true);

	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	await page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.disconnectInput(1);
	});
	await expect.poll(capture).toEqual(edited);
	await page.evaluate(() =>
	{
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).setProperty("enabled", false);
	});
	await expect.poll(() => page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return graph.getNodeById(4).getInputData(1) === graph.getNodeById(1).target.texture;
	})).toBe(true);
	await testInfo.attach("texture-encode-evidence", {
		body: JSON.stringify({initial, edited, reopened}), contentType: "application/json"
	});
});

test("publishes a live texture by name and rebuilds the edited publication after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("studio-banner.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links[2][4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);

	const capture = async () =>
	{
		const {pixels, size, bound} = await renderedTexture(page);
		expect(bound).toBe(true);
		const publication = await page.evaluate(() =>
		{
			const program = window.texturePreview;
			const running = program.getObjectByName("Texture Baker").graph;
			const source = running.getNodeById(1).target.texture;
			const save = running.getNodeById(5);
			const output = save.getOutputData(0);
			return {name: save.getOutputData(1), foundByName: running.getNodeById(2).getInputData(0) === output,
				mipmaps: output.generateMipmaps, sourceUnchanged: !source.generateMipmaps,
				passesThrough: output === source, runtimeOnly: !Object.values(program.textures).includes(output)};
		});
		expect(publication).toMatchObject({sourceUnchanged: true, runtimeOnly: true, passesThrough: !publication.mipmaps});
		const {name, foundByName, mipmaps} = publication;
		return {pixels, size, name, foundByName, mipmaps};
	};
	const initial = await capture();
	expect(initial).toEqual({pixels: [[20, 31, 54, 255], [31, 173, 92, 255]],
		size: [64, 32], name: ":studio-banner", foundByName: true, mipmaps: false});
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const graph = window.Editor.program.getObjectByName("Texture Baker").graph;
		const shader = graph.getNodeById(1);
		shader.setProperty("code", shader.properties.code.replace("0.12, 0.68, 0.36", "0.82, 0.30, 0.16"));
		graph.getNodeById(5).setProperty("name", ":studio-banner-edited");
		graph.getNodeById(5).setProperty("generate_mipmaps", true);
		graph.getNodeById(6).setProperty("name", ":studio-banner-edited");
	});
	await play(page);
	const edited = await capture();
	expect(edited).toEqual({pixels: [[20, 31, 54, 255], [209, 76, 41, 255]],
		size: [64, 32], name: ":studio-banner-edited", foundByName: true, mipmaps: true});

	await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		const save = graph.getNodeById(5);
		const reader = graph.getNodeById(6);
		save.setProperty("name", ":studio-banner-temp");
		reader.onExecute();
		save.onExecute();
		reader.onExecute();
	});
	const stale = await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2).getInputData(0));
	expect(stale).toBeNull();
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	await testInfo.attach("studio-banner-evidence", {
		body: JSON.stringify({initial, edited, reopened}), contentType: "application/json"
	});
});

test("renders camera lens and vignette edits with linked controls and rebuilds them after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("retro-lens.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const sample = async () =>
	{
		const result = await renderedTexture(page, [[0.08, 0.17], [0.51, 0.48], [0.78, 0.72]]);
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return result.pixels;
	};
	const initial = await sample();
	expect(initial.every((pixel) => pixel[3] === 191)).toBe(true);
	const edit = async (preview, changes) => page.evaluate(({preview, changes}) =>
	{
		const program = preview ? window.texturePreview : window.Editor.program;
		const {graph} = program.getObjectByName("Texture Baker");
		for (const [id, property, value] of changes) graph.getNodeById(id).setProperty(property, value);
		if (preview) graph.runStep();
	}, {preview, changes});
	const optics = [[8, "value", 24], [5, "distortion", 1.25]];
	await edit(true, optics);
	const warped = await sample();
	expect(warped).not.toEqual(initial);
	await edit(true, [[5, "blur", 4]]);
	const blurred = await sample();
	expect(blurred).not.toEqual(warped);

	await page.evaluate(() => window.Editor.runProject());
	await edit(false, [...optics, [5, "blur", 4], [2, "invert", true], [2, "intensity", 0.85]]);
	await play(page);
	const edited = await sample();
	expect(edited[1][0]).toBeLessThan(blurred[1][0] / 2);
	expect(edited.every((pixel) => pixel[3] === 191)).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await sample();
	expect(reopened).toEqual(edited);
	const authoredAberration = await page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(5).properties.aberration);
	expect(authoredAberration).toBe(1);
	await edit(true, [[5, "precision", 5], [2, "precision", 5]]);
	const safeReuse = await sample();
	expect(safeReuse).toEqual(edited);
	await edit(true, [[5, "precision", 1], [2, "precision", 1]]);
	const bypass = await page.evaluate(() =>
	{
		const graph = window.texturePreview.getObjectByName("Texture Baker").graph;
		return graph.getNodeById(4).getInputData(1) === graph.getNodeById(7).target.texture;
	});
	expect(bypass).toBe(true);
	await testInfo.attach("retro-lens-evidence", {
		body: JSON.stringify({initial, warped, blurred, edited, reopened, authoredAberration, safeReuse, bypass}),
		contentType: "application/json"
	});
});

test("renders all five Generic FX modes and reopens the Film Lab edit", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("film-lab.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const points = [[0.11, 0.14], [0.37, 0.6], [0.82, 0.34]];
	const sample = async (properties = {}, {rows, offset, initialize} = {}) => page.evaluate(({points, properties, rows, offset, initialize}) =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const source = graph.getNodeById(1).target;
		const effect = graph.getNodeById(2);
		const previousRandom = Math.random;
		let draws = initialize ? 512 * 512 * 4 : 0;
		let seed = 17;
		if (offset !== undefined) Math.random = () => draws-- > 0 ? ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) : offset;
		try
		{
			for (const [name, value] of Object.entries(properties)) effect.setProperty(name, value);
			if (rows !== undefined) graph.getNodeById(5).setProperty("value", rows);
			if (offset === undefined) graph.runStep();
			else effect.onExecute();
			const read = (target) => points.map(([u, v]) =>
			{
				const pixel = new Uint8Array(4);
				program.renderer.readRenderTargetPixels(target, Math.floor(u * target.width), Math.floor(v * target.height), 1, 1, pixel);
				return Array.from(pixel);
			});
			const output = graph.getNodeById(4).getInputData(1);
			return {pixels: read(output === source.texture ? source : effect.target), source: read(source),
				bound: program.getObjectByName("box").material.map === output, bypass: output === source.texture,
				effects: effect.widgets[0].options.values, authoredFrequency: effect.properties.value2,
				controls: effect.controls.map(({label, disabled}) => ({label, disabled}))};
		}
		finally {Math.random = previousRandom;}
	}, {points, properties, rows, offset, initialize});
	const initial = await sample();
	const {source, pixels: halftone} = initial;
	expect(initial.bound).toBe(true);
	expect(initial.effects).toEqual({halftone: "Halftone", pixelate: "Pixelate", lowpalette: "Reduce Palette", noise: "Film Grain", gamma: "Gamma"});
	expect(halftone.every(([r, g, b, a]) => r === g && g === b && a === 191)).toBe(true);
	const blocks = await sample({fx: "pixelate", value1: 6}, {rows: 5});
	expect(blocks.controls).toEqual([{label: "Columns", disabled: false}, {label: "Rows", disabled: false}]);
	const pixelate = blocks.pixels;
	const lowpalette = (await sample({fx: "lowpalette", value1: 5})).pixels;
	expect(lowpalette.every((pixel) => pixel[3] === 153)).toBe(true);
	const grain = (await sample({fx: "noise", value1: 0.2}, {offset: 0.25, initialize: true})).pixels;
	const nextGrain = (await sample({}, {offset: 0.57})).pixels;
	expect(grain).not.toEqual(nextGrain);
	expect(grain.every((pixel) => pixel[3] === 191)).toBe(true);
	const gamma = (await sample({fx: "gamma", value1: 2.2})).pixels;
	for (const pixels of [halftone, pixelate, lowpalette, grain, gamma]) expect(pixels).not.toEqual(source);
	expect(gamma.every((pixel, i) => pixel[0] > source[i][0] && pixel[3] === 191)).toBe(true);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		node.setProperty("fx", "gamma");
		node.setProperty("value1", 2.2);
		graph.getNodeById(5).setProperty("value", 5);
	});
	await reopenSavedProject(page);
	await play(page);
	const restored = await sample();
	const {pixels: reopened, authoredFrequency} = restored;
	expect(restored.bound).toBe(true);
	expect(restored.controls).toEqual([{label: "Gamma", disabled: false}, {label: "Unused", disabled: true}]);
	expect(reopened).toEqual(gamma);
	expect(authoredFrequency).toBe(0.75);
	const safeReuse = (await sample({precision: 5})).pixels;
	expect(safeReuse).toEqual(gamma);
	const fallback = (await sample({fx: "constructor"})).pixels;
	expect(fallback).toEqual(source);
	const zeroGamma = (await sample({fx: "gamma", value1: 0})).pixels;
	expect(zeroGamma).toEqual(source);
	const {bypass} = await sample({precision: 1});
	expect(bypass).toBe(true);
	await testInfo.attach("film-lab-evidence", {
		body: JSON.stringify({source, halftone, pixelate, lowpalette, grain, nextGrain, gamma, reopened,
			authoredFrequency, safeReuse, fallback, zeroGamma, bypass}), contentType: "application/json"
	});
});

test("renders masked bokeh with a hexagonal aperture, edits it, and reopens the project", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("night-aperture.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {assetName: "hex-aperture", editProject: (project) =>
	{
		const aperture = project.textures.find(({name}) => name === "hex-aperture");
		// Match the WebGLStudio fixture's aperture sampling.
		aperture.minFilter = aperture.magFilter = LinearFilter;
	}});
	await play(page);
	const sample = async () =>
	{
		const result = await renderedTexture(page, [[0.20, 0.51], [0.62, 0.51], [0.83, 0.56], [0.70, 0.47]]);
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return result.pixels;
	};
	const initial = await sample();
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.getNodeById(2).setProperty("alpha", 0);
		graph.runStep();
	});
	const maskedBlur = await sample();
	expect(initial[0]).toEqual(maskedBlur[0]);
	expect(initial[1][0]).toBeGreaterThan(maskedBlur[1][0] + 12);

	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		graph.getNodeById(2).setProperty("size", 9);
		graph.getNodeById(2).setProperty("alpha", 0.22);
		graph.getNodeById(7).setProperty("value", 0.75);
	});
	await play(page);
	const edited = await sample();
	expect(edited[3][0]).toBeGreaterThan(initial[3][0] + 12);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await sample();
	expect(reopened).toEqual(edited);

	const authoredThreshold = await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		node.addInput(...node.onGetInputs()[0]);
		graph.getNodeById(8).connect(0, node, 4);
		node.setProperty("shape", "");
		graph.runStep();
		return node.properties.threshold;
	});
	expect(authoredThreshold).toBe(0.95);
	const linkedShape = await sample();
	expect(linkedShape).toEqual(edited);
	const {highPrecision, bypass, stateRestored} = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const bokeh = graph.getNodeById(2);
		const oldType = bokeh.target.texture.type;
		bokeh.setProperty("high_precision", true);
		graph.runStep();
		const highPrecision = bokeh.getOutputData(0).type !== oldType;
		bokeh.disconnectInput(4);
		graph.runStep();
		const bypass = graph.getNodeById(4).getInputData(1) === graph.getNodeById(1).target.texture;
		return {highPrecision, bypass, stateRestored: program.renderer.getRenderTarget() === null && !program.renderer.autoClear};
	});
	expect({highPrecision, bypass, stateRestored}).toEqual({highPrecision: true, bypass: true, stateRestored: true});
	await testInfo.attach("night-aperture-evidence", {
		body: JSON.stringify({maskedBlur, initial, edited, reopened, authoredThreshold, linkedShape, highPrecision, bypass, stateRestored}),
		contentType: "application/json"
	});
});

test("draws Canvas2D texture frames during play and saves and reopens the drawing edit", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("signal-canvas.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	const blocked = await page.evaluate(() =>
	{
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.onExecute();
		return !node.drawScript && !node.target;
	});
	expect(blocked).toBe(true);
	await play(page);
	const read = async () =>
	{
		const result = await renderedTexture(page, [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75]]);
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return result.pixels;
	};
	const initial = await read();
	expect(initial).toEqual([[230, 84, 58, 255], [0, 0, 0, 0], [28, 120, 188, 255]]);
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.getNodeById(5).setProperty("value", 2);
		graph.getNodeById(2).setProperty("clear", false);
		graph.runStep();
	});
	const retained = await read();
	expect(retained).toEqual([[230, 84, 58, 255], [0, 0, 0, 0], [242, 166, 75, 255]]);
	const stopped = await page.evaluate(() =>
	{
		const previous = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(2);
		const editor = window.Editor;
		editor.runProject();
		const script = editor.program.getObjectByName("Texture Baker");
		editor.gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		script.graph.getNodeById(5).setProperty("value", 2);
		script.graph.getNodeById(2).getExtraMenuOptions(script.graph.getCanvas())[0].callback();
		return previous.canvas === null && previous.target === null;
	});
	expect(stopped).toBe(true);
	const editor = page.getByRole("textbox", {name: "Canvas2D JavaScript"});
	const source = graph.nodes.find(({id}) => id === 2).properties.code;
	await expect(editor).toHaveValue(source);
	await editor.fill(source.replace("#f2a64b", "#83db78"));
	await page.getByRole("button", {name: "Apply JavaScript"}).click();
	await play(page);
	const edited = await read();
	expect(edited).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [131, 219, 120, 255]]);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await read();
	expect(reopened).toEqual(edited);
	await testInfo.attach("signal-canvas-evidence", {
		body: JSON.stringify({initial, retained, edited, reopened, blocked, stopped}), contentType: "application/json"
	});
});

test("renders a file-backed Canvas2D texture and reopens its edited project asset", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("service-sign.GRAPH.json"), "utf8"));
	const code = await readFile(fixture("signboard.js"), "utf8");
	const uuid = "b4b4ee7e-afe3-40c5-8a60-34647f14ade0";
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {editProject: (project) =>
	{
		project.resources = [...(project.resources || []), {uuid, name: "signboard.js", type: "TextFile", format: "string", encoding: "js", data: code}];
	}});
	const blocked = await page.evaluate(() =>
	{
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.onExecute();
		return !node.drawScript && !node.target;
	});
	expect(blocked).toBe(true);
	await play(page);
	const capture = async () =>
	{
		const result = await renderedTexture(page, [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75]]);
		expect(result).toMatchObject({size: [64, 32], bound: true, stateRestored: true});
		return result.pixels;
	};
	const initial = await capture();
	expect(initial).toEqual([[24, 49, 75, 255], [49, 169, 118, 255], [49, 169, 118, 255]]);
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.getNodeById(5).setProperty("value", 1);
		graph.runStep();
	});
	const linked = await capture();
	expect(linked).toEqual([[24, 49, 75, 255], [178, 67, 56, 255], [178, 67, 56, 255]]);
	const nextCode = code.replace("#b24338", "#e5b442");
	await page.evaluate(({uuid, nextCode}) =>
	{
		const program = window.texturePreview;
		program.resources[uuid].data = nextCode;
		program.getObjectByName("Texture Baker").graph.runStep();
	}, {uuid, nextCode});
	const edited = await capture();
	expect(edited).toEqual([[24, 49, 75, 255], [229, 180, 66, 255], [229, 180, 66, 255]]);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const {program} = window.Editor;
		program.getObjectByName("Texture Baker").graph.getNodeById(5).setProperty("value", 1);
	});
	await page.getByText("signboard.js", {exact: true}).filter({visible: true}).locator("..").dblclick();
	const assetEditor = page.locator(".CodeMirror:visible");
	await expect(assetEditor).toBeVisible();
	await assetEditor.evaluate((element, value) =>
	{
		element.CodeMirror.focus();
		element.CodeMirror.setValue(value);
	}, nextCode);
	await expect.poll(() => page.evaluate((uuid) => window.Editor.program.resources[uuid].data, uuid)).toBe(nextCode);
	await reopenSavedProject(page);
	const saved = await page.evaluate((uuid) =>
	{
		const {program} = window.Editor;
		const {properties} = program.getObjectByName("Texture Baker").graph.getNodeById(2);
		return {reference: properties.filename, embedded: Object.hasOwn(properties, "code"), text: program.resources[uuid].data};
	}, uuid);
	expect(saved).toEqual({reference: "signboard.js", embedded: false, text: nextCode});
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	const unbound = await page.evaluate((uuid) =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		node.setProperty("filename", "");
		graph.runStep();
		const unbound = graph.getNodeById(4).getInputData(1) === null;
		node.setProperty("filename", uuid);
		graph.runStep();
		return unbound;
	}, uuid);
	expect(unbound).toBe(true);
	const rebound = await capture();
	expect(rebound).toEqual(edited);
	await testInfo.attach("service-sign-evidence", {
		body: JSON.stringify({initial, linked, edited, reopened, rebound, blocked, unbound, reference: saved.reference, embedded: saved.embedded}),
		contentType: "application/json"
	});
});

test("renders a graph texture over the viewport and restores the edited overlay after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("signal-overlay.GRAPH.json"), "utf8"));
	await openTextureScript(page, graph);
	await play(page);
	const capture = (properties = {}, gamma, run = true) => page.evaluate(({properties, gamma, run}) =>
	{
		const program = window.texturePreview;
		const {renderer, scene} = program;
		const {graph} = program.getObjectByName("Texture Baker");
		const overlay = graph.getNodeById(4);
		for (const [name, value] of Object.entries(properties)) overlay.setProperty(name, value);
		if (gamma !== undefined) graph.getNodeById(5).setProperty("value", gamma);
		const source = graph.getNodeById(2);
		const framebuffer = source.allocateTarget(renderer, null, null, {size: [64, 48], precision: 3});
		const previous = renderer.getRenderTarget();
		const clearColor = renderer.getClearColor(program.getObjectByName("box").material.color.clone());
		const clearAlpha = renderer.getClearAlpha();
		const renderScene = scene.render;
		const previousAutoClear = renderer.autoClear;
		const magFilter = source.target.texture.magFilter;
		try
		{
			if (run) graph.runStep();
			renderer.setRenderTarget(framebuffer);
			scene.render = () =>
			{
				renderer.setClearColor(clearColor.clone().setRGB(0.08, 0.12, 0.2), 1);
				renderer.clear();
			};
			program.render(renderer);
			const points = [[0.08, 0.08], [0.20, 0.40], [0.35, 0.45], [0.47, 0.48], [0.50, 0.48], [0.66, 0.34]];
			const pixels = points.map(([u, v]) =>
			{
				const pixel = new Uint8Array(4);
				renderer.readRenderTargetPixels(framebuffer, Math.floor(64 * u), Math.floor(48 * v), 1, 1, pixel);
				return Array.from(pixel);
			});
			return {pixels, restoredState: renderer.getRenderTarget() === framebuffer && renderer.autoClear === previousAutoClear &&
				source.target.texture.magFilter === magFilter, savedGamma: overlay.properties.gamma};
		}
		finally
		{
			scene.render = renderScene;
			renderer.setRenderTarget(previous);
			renderer.setClearColor(clearColor, clearAlpha);
			framebuffer.dispose();
		}
	}, {properties, gamma, run});
	const first = await capture();
	const initial = first.pixels;
	expect(first.restoredState).toBe(true);
	expect(initial[0]).toEqual([20, 31, 51, 255]);
	expect(initial[1]).not.toEqual(initial[0]);
	const shift = {viewport: [0.25, 0.25, 0.5, 0.5], additive: true};
	const {pixels: added} = await capture(shift, 2);
	expect(added[1]).toEqual(initial[0]);
	const {pixels: filtered} = await capture({disable_alpha: true, filter: true});
	expect(filtered[2]).not.toEqual(added[2]);
	const {pixels: edited} = await capture({antialiasing: true});
	expect(edited).not.toEqual(filtered);
	const empty = await capture({}, undefined, false);
	expect(empty.pixels.every((pixel) => pixel.every((channel, i) => channel === initial[0][i]))).toBe(true);
	const onScreen = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {renderer} = program;
		const {graph} = program.getObjectByName("Texture Baker");
		const viewport = graph.getNodeById(4).material.uniforms.u_rectangle.value.clone();
		const gl = renderer.getContext();
		const sample = () =>
		{
			renderer.getCurrentViewport(viewport);
			const rgba = new Uint8Array(4);
			gl.readPixels(Math.floor(viewport.x + 0.5 * viewport.z), Math.floor(viewport.y + 0.48 * viewport.w),
				1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
			return Array.from(rgba);
		};
		graph.runStep();
		program.render(renderer);
		const withOverlay = sample();
		renderer.clear();
		program.render(renderer);
		return {withOverlay, sceneOnly: sample()};
	});
	expect(onScreen.withOverlay).not.toEqual(onScreen.sceneOnly);

	await page.evaluate((properties) =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		for (const [name, value] of Object.entries(properties)) graph.getNodeById(4).setProperty(name, value);
		graph.getNodeById(5).setProperty("value", 2);
	}, {...shift, disable_alpha: true, filter: true, antialiasing: true});
	await reopenSavedProject(page);
	await play(page);
	const {pixels: reopened, restoredState, savedGamma} = await capture();
	expect(reopened).toEqual(edited);
	expect(restoredState).toBe(true);
	expect(savedGamma).toBe(1);
	await testInfo.attach("signal-overlay-evidence", {
		body: JSON.stringify({initial, added, filtered, edited, reopened, restoredState, savedGamma}), contentType: "application/json"
	});
});

test("renders simulated webcam frames and releases capture on switch, stop, and reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("camera-feed.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await page.addInitScript({content: await readFile(fixture("camera-test-driver.js"), "utf8")});
	await openTextureScript(page, graph);
	const idle = await page.evaluate(() => window.cameraFixture.requests.length === 0);
	expect(idle).toBe(true);
	await play(page);
	const capture = async () =>
	{
		const {pixels, size, bound, stateRestored} = await renderedTexture(page);
		expect(bound && stateRestored).toBe(true);
		expect(size).toEqual([64, 32]);
		const {dimensions, named} = await page.evaluate(() =>
		{
			const {graph} = window.texturePreview.getObjectByName("Texture Baker");
			const webcam = graph.getNodeById(1);
			const reader = graph.getNodeById(5);
			reader.onExecute();
			return {dimensions: [webcam.getOutputData(1), webcam.getOutputData(2)],
				named: reader.getOutputData(0) === webcam.getOutputData(0)};
		});
		expect(dimensions).toEqual(size);
		expect(named).toBe(true);
		return {pixels, size, dimensions, named};
	};
	const initial = await capture();
	expect(initial.pixels[0][0]).toBeGreaterThan(initial.pixels[0][2]);
	await page.evaluate(() => {window.cameraFixture.accent = true;});
	await expect.poll(async () => (await capture()).pixels[1][0]).toBeGreaterThan(initial.pixels[1][0] + 50);
	const live = await capture();
	const expectVideoPixel = (actual, expected) =>
	{
		expect(actual[3]).toBe(expected[3]);
		for (let i = 0; i < 3; i++) expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(2);
	};
	const switched = await page.evaluate(() =>
	{
		window.cameraFixture.accent = false;
		window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(1).setProperty("facingMode", "environment");
		return window.cameraFixture.tracks[0].readyState === "ended";
	});
	expect(switched).toBe(true);
	await expect.poll(() => page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(1);
		return node.getOutputData(0) !== null && window.cameraFixture.requests.at(-1).facing === "environment";
	})).toBe(true);
	const edited = await capture();
	expect(edited.pixels[0][0]).toBeLessThan(edited.pixels[0][2]);
	expectVideoPixel(edited.pixels[1], initial.pixels[1]);
	const stopped = await page.evaluate(() =>
	{
		const node = window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(1);
		window.Editor.runProject();
		window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(1).setProperty("facingMode", "environment");
		return !node.publication && window.cameraFixture.tracks.every((track) => track.readyState === "ended");
	});
	expect(stopped).toBe(true);
	await reopenSavedProject(page);
	expect(await page.evaluate(() => window.cameraFixture.requests.length)).toBe(0);
	await play(page);
	const reopened = await capture();
	reopened.pixels.forEach((pixel, i) => expectVideoPixel(pixel, edited.pixels[i]));

	const started = await page.evaluate(() =>
	{
		window.cameraFixture.denyNext = true;
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.getNodeById(1).setProperty("facingMode", "user");
		graph.runStep();
		return window.cameraFixture.requests.length;
	});
	await expect.poll(() => page.evaluate(() => window.texturePreview.getObjectByName("Texture Baker").graph.getNodeById(1).failed)).toBe(true);
	const denied = await page.evaluate((started) =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.runStep();
		return window.cameraFixture.requests.length === started && graph.getNodeById(1).getOutputData(0) === null;
	}, started);
	expect(denied).toBe(true);
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		window.cameraFixture.holdNext = true;
		graph.getNodeById(1).setProperty("facingMode", "environment");
		graph.runStep();
		window.Editor.runProject();
		window.cameraFixture.release();
	});
	await expect.poll(() => page.evaluate(() => window.cameraFixture.tracks.length > 1 &&
		window.cameraFixture.tracks.every((track) => track.readyState === "ended"))).toBe(true);
	const videoOnly = await page.evaluate(() => window.cameraFixture.requests.every(({audio}) => audio === false));
	expect(videoOnly).toBe(true);
	await testInfo.attach("camera-feed-evidence", {
		body: JSON.stringify({initial, live, edited, reopened, idle, switched, stopped, denied, cancelled: true, videoOnly}),
		contentType: "application/json"
	});
});

test("computes an RGB histogram texture, plots it, and restores edits after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("exposure-histogram.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph);
	await play(page);
	const sample = async () =>
	{
		const indices = [0, 64, 128, 192, 255];
		const {pixels: color, size, bound, stateRestored} = await renderedTexture(page, indices.map((index) => [(index + 0.5) / 256, 0.5]));
		expect(bound && stateRestored).toBe(true);
		const {totals, bins, count} = await page.evaluate((indices) =>
		{
			const program = window.texturePreview;
			const {renderer, scene} = program;
			const {graph} = program.getObjectByName("Texture Baker");
			const node = graph.getNodeById(5);
			const numbers = node.histogram.image.data;
			const totals = [0, 0, 0];
			for (let i = 0; i < numbers.length; i += 4)
			{
				for (let channel = 0; channel < 3; channel++) totals[channel] += numbers[i + channel];
			}
			const bins = indices.map((index) => Array.from(numbers.slice(4 * index, 4 * index + 3)));
			const target = node.allocateTarget(renderer, null, null, {size: [128, 64], precision: 3});
			const previous = renderer.getRenderTarget();
			const clearColor = renderer.getClearColor(program.getObjectByName("box").material.color.clone());
			const clearAlpha = renderer.getClearAlpha();
			const renderScene = scene.render;
			let count = 0;
			try
			{
				graph.runStep();
				renderer.setRenderTarget(target);
				scene.render = () =>
				{
					renderer.setClearColor(0, 1);
					renderer.clear();
				};
				program.render(renderer);
				const data = new Uint8Array(128 * 64 * 4);
				renderer.readRenderTargetPixels(target, 0, 0, 128, 64, data);
				for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) count++;
			}
			finally
			{
				scene.render = renderScene;
				renderer.setRenderTarget(previous);
				renderer.setClearColor(clearColor, clearAlpha);
				target.dispose();
			}
			return {totals, bins, count};
		}, indices);
		expect(totals).toEqual([256, 256, 256]);
		expect(size).toEqual([256, 1]);
		return {result: {totals, bins, color, size}, count};
	};
	const {result: initial, count: initialPlot} = await sample();
	expect(initial.bins[4][0]).toBeGreaterThan(120);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		const source = graph.getNodeById(1);
		source.setProperty("code", source.properties.code.replace("1.0, 0.751", "0.503, 0.751"));
		graph.getNodeById(5).setProperty("scale", 0.006);
	});
	await play(page);
	const {result: edited, count: editedPlot} = await sample();
	expect(edited.bins[4][0]).toBe(0);
	expect(edited.bins[2][0]).toBeGreaterThan(120);
	expect(edited.color).not.toEqual(initial.color);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const {result: reopened} = await sample();
	expect(reopened).toEqual(edited);
	const {bypass, authoredEnabled, savedScale} = await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		graph.getNodeById(7).setProperty("value", false);
		graph.runStep();
		const node = graph.getNodeById(5);
		return {bypass: node.getOutputData(0) === graph.getNodeById(1).target.texture,
			authoredEnabled: node.properties.enabled, savedScale: node.properties.scale};
	});
	const overlayDrawn = initialPlot > 0;
	const overlayChanged = editedPlot !== initialPlot;
	expect({overlayDrawn, overlayChanged, bypass, authoredEnabled, savedScale}).toEqual({
		overlayDrawn: true, overlayChanged: true, bypass: true, authoredEnabled: true, savedScale: 0.006
	});
	await testInfo.attach("exposure-histogram-evidence", {
		body: JSON.stringify({initial, edited, reopened, overlayDrawn, overlayChanged, bypass, authoredEnabled, savedScale}),
		contentType: "application/json"
	});
});

test("renders camera motion blur, freezes history, and reopens with a fresh camera", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("camera-tracking.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({id}) => id !== 4).concat(binding.nodes.slice(2));
	graph.links.find(([id]) => id === 3)[4] = 1;
	graph.links.push(binding.links[1]);
	await openTextureScript(page, graph, {editProject(data)
	{
		const scene = data.object.children.find(({type}) => type === "Scene");
		const camera = new OrthographicCamera(-1, 1, 0.5, -0.5, 1, 11);
		camera.name = "Tracking Camera";
		camera.position.set(0, 0, 4);
		camera.updateMatrix();
		// The nunuStudio loader takes a size and resize mode for orthographic cameras.
		scene.children.push({...camera.toJSON().object, size: 2, aspect: 2, mode: 1});
		scene.cameras = [camera.uuid];
		const perspective = new PerspectiveCamera(50, 2, 1, 11);
		perspective.name = "Tracking Perspective Camera";
		perspective.position.set(0, 0, 4);
		perspective.updateMatrix();
		scene.children.push(perspective.toJSON().object);
	}});
	await play(page);
	const sample = (positions, settings = {}, perspective = false) => page.evaluate(({positions, settings, perspective}) =>
	{
		const program = window.texturePreview;
		const {renderer} = program;
		const {graph} = program.getObjectByName("Texture Baker");
		const motion = graph.getNodeById(5);
		const camera = program.getObjectByName(perspective ? "Tracking Perspective Camera" : "Tracking Camera");
		program.scene.cameras[0] = camera;
		camera.aspect = 2;
		camera.updateProjectionMatrix();
		for (const [name, value] of Object.entries(settings)) motion.setProperty(name, value);
		return positions.map((x) =>
		{
			camera.position.set(x, 0, 4);
			camera.updateMatrix();
			camera.updateMatrixWorld(true);
			graph.runStep();
			const {target} = graph.getNodeById(2);
			return [24, 31, 32, 40].map((column) =>
			{
				const rgba = new Uint8Array(4);
				renderer.readRenderTargetPixels(target, column, 16, 1, 1, rgba);
				return Array.from(rgba);
			});
		});
	}, {positions, settings, perspective});
	const [still, moving, settled] = await sample([0, 0.8, 0.8]);
	expect(moving).not.toEqual(still);
	expect(settled).toEqual(still);
	await sample([0]);
	const edits = {intensity: 0.8, ghosting_mitigation: true, ghosting_threshold: 0.08, low_quality: true, freeze_camera: true};
	const [edited, frozen] = await sample([0.8, 0.8], edits);
	expect(edited).not.toEqual(moving);
	expect(edited).not.toEqual(still);
	expect(edited[1][0]).toBeGreaterThan(moving[1][0] + 20);
	expect(edited[2][2]).toBeGreaterThan(moving[2][2] + 20);
	expect(frozen).toEqual(edited);
	await page.evaluate((edits) =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		for (const [name, value] of Object.entries(edits)) graph.getNodeById(5).setProperty(name, value);
	}, edits);
	await reopenSavedProject(page);
	await play(page);
	const [reopenedStill, reopened] = await sample([0, 0.8]);
	expect(reopenedStill).toEqual(still);
	expect(reopened).toEqual(edited);
	const [zero] = await sample([0.8], {intensity: 0});
	expect(zero).toEqual(still);
	const bypass = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(5);
		node.setProperty("enabled", false);
		graph.runStep();
		return node.getOutputData(0) === graph.getNodeById(1).getOutputData(0) &&
			program.getObjectByName("box").material.map === graph.getNodeById(2).target.texture;
	});
	expect(bypass).toBe(true);
	const [perspectiveStill, perspectiveMoving, perspectiveSettled] = await sample([0, 0.8, 0.8], {
		enabled: true, intensity: 1, freeze_camera: false, ghosting_mitigation: false
	}, true);
	expect(perspectiveStill).toEqual(still);
	expect(perspectiveMoving).not.toEqual(perspectiveStill);
	expect(perspectiveSettled).toEqual(perspectiveStill);
	await testInfo.attach("camera-tracking-evidence", {
		body: JSON.stringify({still, moving, settled, edited, frozen, reopenedStill, reopened, zero, bypass,
			perspectiveStill, perspectiveMoving, perspectiveSettled}),
		contentType: "application/json"
	});
});

test("renders SSAO at the recessed edge and reopens the radius and intensity edits", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("recessed-panel.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	graph.nodes = graph.nodes.filter(({type}) => type !== "texture/preview").concat(binding.nodes.slice(2));
	graph.links = [graph.links[0], ...binding.links.slice(1)];
	graph.nodes[1].outputs[0].links = [3];
	graph.last_node_id = 4;
	graph.last_link_id = 3;
	await openTextureScript(page, graph, {editProject(data)
	{
		const scene = data.object.children.find(({type}) => type === "Scene");
		const perspective = new PerspectiveCamera(50, 2, 1, 11);
		perspective.name = "Panel Camera";
		perspective.position.z = 4;
		perspective.updateMatrix();
		const orthographic = new OrthographicCamera(-1, 1, 0.5, -0.5, 1, 11);
		orthographic.name = "Panel Orthographic Camera";
		orthographic.position.z = 4;
		orthographic.updateMatrix();
		scene.children.push(perspective.toJSON().object, {...orthographic.toJSON().object, size: 2, aspect: 2, mode: 1});
		scene.cameras = [perspective.uuid];
	}});
	await play(page);
	const capture = async (settings = {}, useOrthographic = false) =>
	{
		await page.evaluate(({settings, useOrthographic}) =>
		{
			const program = window.texturePreview;
			const {graph} = program.getObjectByName("Texture Baker");
			const node = graph.getNodeById(2);
			for (const [name, value] of Object.entries(settings)) node.setProperty(name, value);
			program.scene.cameras[0] = program.getObjectByName(useOrthographic ? "Panel Orthographic Camera" : "Panel Camera");
			graph.runStep();
		}, {settings, useOrthographic});
		const pixels = [3, 13, 15, 16, 17, 20, 23, 31, 48, 53, 60].map((x) => [(x + 0.5) / 64, 0.5]);
		const sample = await renderedTexture(page, pixels);
		expect(sample.size).toEqual([64, 32]);
		expect(sample.bound && sample.stateRestored).toBe(true);
		expect(sample.pixels.every(([r, g, b, a]) => r === g && r === b && a === 255)).toBe(true);
		return sample.pixels.map(([red]) => red);
	};
	const initial = await capture();
	const narrow = await capture({radius: 1.25});
	const edited = await capture({intensity: 1.6});
	expect(initial[0]).toBe(255);
	expect(initial[3]).toBeLessThan(230);
	expect(initial[5]).toBeLessThan(narrow[5]);
	expect(edited[3]).toBeLessThan(narrow[3]);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(2);
		node.setProperty("radius", 1.25);
		node.setProperty("intensity", 1.6);
	});
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	const orthographic = await capture({}, true);
	expect(orthographic).not.toEqual(edited);
	const bypass = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		node.setProperty("enabled", false);
		graph.runStep();
		const output = node.getOutputData(0);
		return output === program.getObjectByName("box").material.map && output.image.data.every((channel) => channel === 255);
	});
	expect(bypass).toBe(true);
	await testInfo.attach("recessed-panel-evidence", {
		body: JSON.stringify({initial, narrow, edited, reopened, orthographic, bypass}), contentType: "application/json"
	});
});

test("renders volumetric light from real shadow maps and restores its graph after reopen", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("hangar-light.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const [object, material] = binding.nodes.slice(2);
	object.id = 4;
	object.outputs[0].links = [4];
	material.id = 5;
	material.inputs[0].link = 4;
	const sun = new DirectionalLight(0xe67a2e, 1);
	const lamp = new SpotLight(0xe67a2e, 1, 12, Math.PI / 6, 0.2);
	sun.name = "Hangar Sun";
	lamp.name = "Hangar Lamp";
	const light = {...object, id: 6, pos: [85, 445], properties: {nunu_uuid: sun.uuid},
		outputs: [{name: "object", type: "nunu_object", links: [5]}]};
	graph.nodes.splice(3, 1, object, material, light);
	Object.assign(graph.nodes[2].inputs[3], {link: 5, type: "nunu_object,object,light,component"});
	graph.links[2] = [3, 3, 0, 5, 1, "texture"];
	graph.links.push([4, 4, 0, 5, 0, "nunu_object"], [5, 6, 0, 3, 3, "nunu_object"]);
	graph.last_node_id = 6;
	graph.last_link_id = 5;
	await openTextureScript(page, graph, {editProject(data)
	{
		const scene = data.object.children.find(({type}) => type === "Scene");
		const camera = new PerspectiveCamera(50, 2, 1, 11);
		camera.name = "Hangar Camera";
		camera.position.z = 4;
		camera.updateMatrix();
		scene.children.push({...camera.toJSON().object, visible: true});
		scene.cameras = [camera.uuid];
		for (const object of scene.children) object.visible = object.name === "box" || object.name === camera.name;
		const caster = scene.children.find(({name}) => name === "box");
		caster.matrix = new Matrix4().makeScale(0.8, 1, 0.5).toArray();
		caster.castShadow = true;
		for (const source of [sun, lamp])
		{
			source.position.set(0, 0, -4);
			source.updateMatrix();
			source.castShadow = true;
			const shadowCamera = {near: 0.5, far: 12};
			if (source === sun) Object.assign(shadowCamera, {left: -4, right: 4, top: 4, bottom: -4});
			scene.children.push({...source.toJSON().object, visible: true,
				shadow: {bias: 0, radius: 1, mapSize: {x: 128, y: 128}, camera: shadowCamera}});
		}
		Object.assign(data.object.rendererConfig, {shadows: true, shadowsAutoUpdate: true});
	}});
	const capture = (settings = {}, lightName = sun.name, mode = {}) => page.evaluate(({settings, lightName, mode}) =>
	{
		const program = window.texturePreview;
		const {renderer} = program;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(3);
		const caster = program.getObjectByName("box");
		const camera = program.getObjectByName("Hangar Camera");
		const light = program.getObjectByName(lightName);
		graph.getNodeById(6).setProperty("nunu_uuid", light.uuid);
		for (const [name, value] of Object.entries(settings)) node.setProperty(name, value);
		if (mode.noCaster) caster.castShadow = false;
		if (mode.shadowType !== undefined) renderer.shadowMap.type = mode.shadowType;
		camera.aspect = 2;
		camera.updateProjectionMatrix();
		renderer.render(program.scene, camera);
		graph.runStep();
		const present = light.shadow.map?.depthTexture;
		if (!present || !node.target || caster.material.map !== node.target.texture)
			throw new Error("The scene shadow and volumetric material must both render");
		if (renderer.getRenderTarget() !== null || renderer.autoClear)
			throw new Error("Volumetric Light changed the renderer's active target or clear state");
		return [12, 31, 51].map((column) =>
		{
			const pixel = new Uint8Array(4);
			renderer.readRenderTargetPixels(node.target, column, 16, 1, 1, pixel);
			return Array.from(pixel);
		});
	}, {settings, lightName, mode});
	await play(page);
	const initial = await capture();
	const edits = {intensity: 19, attenuation: 1.25};
	const edited = await capture(edits);
	expect(edited[0][0]).toBeGreaterThan(initial[0][0] + 10);
	expect(edited.every((pixel) => pixel[3] === 191)).toBe(true);
	await page.evaluate((edits) =>
	{
		window.Editor.runProject();
		const node = window.Editor.program.getObjectByName("Texture Baker").graph.getNodeById(3);
		for (const [name, value] of Object.entries(edits)) node.setProperty(name, value);
	}, edits);
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	const spot = await capture({}, lamp.name);
	expect(spot).not.toEqual(edited);
	expect(spot.some(([r]) => r > 23)).toBe(true);
	const basic = await capture({}, sun.name, {shadowType: BasicShadowMap});
	expect(basic[1][0]).toBeLessThan(230);
	const clear = await capture({}, sun.name, {noCaster: true});
	expect(clear[1][0]).toBeGreaterThan(reopened[1][0] + 12);
	expect(clear[0]).toEqual(reopened[0]);
	const bypass = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(3);
		node.setProperty("enabled", false);
		graph.runStep();
		return node.getOutputData(0) === graph.getNodeById(1).target.texture &&
			program.getObjectByName("box").material.map === node.getOutputData(0);
	});
	expect(bypass).toBe(true);
	await testInfo.attach("hangar-light-evidence", {
		body: JSON.stringify({initial, edited, reopened, spot, basic, clear, bypass}), contentType: "application/json"
	});
});

test("edits and reopens a shared FX Stack with ordered effects and texture assets", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("film-grade-stack.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const [object, material] = binding.nodes.slice(2);
	material.id = 5;
	graph.nodes.splice(2, 1, object, material);
	graph.nodes[1].outputs[0].links = [3];
	graph.links = [graph.links[0], [2, 3, 0, 5, 0, "nunu_object"], [3, 2, 0, 5, 1, "texture"], graph.links[2]];
	const lutCode = await readFile(fixture("invert-red-lut.frag"), "utf8");
	graph.nodes.push({
		id: 6, type: "texture/shader", pos: [20, 535],
		properties: {code: lutCode, width: 512, height: 512, precision: 3},
		outputs: [{name: "out", type: "texture", links: [5]}]
	}, {
		id: 7, type: "texture/save", pos: [240, 535], properties: {name: "film-grade-test-lut", generate_mipmaps: false},
		inputs: [{name: "Texture", type: "texture", link: 5}]
	});
	graph.links.push([5, 6, 0, 7, 0, "texture"]);
	graph.last_node_id = 7;
	graph.last_link_id = 5;
	await openTextureScript(page, graph);

	const capture = async () =>
	{
		await page.waitForFunction(() =>
		{
			const {graph} = window.texturePreview.getObjectByName("Texture Baker");
			const node = graph.getNodeById(2);
			return node.passes.some(({bindings}) => bindings.some(({key}) => key === "image_texture"));
		});
		const points = [8, 21, 23, 32, 44, 49, 56].map((column) => [(column + 0.5) / 64, 13.5 / 32]);
		const sample = await renderedTexture(page, points);
		expect(sample.size).toEqual([64, 32]);
		expect(sample.bound && sample.stateRestored).toBe(true);
		return sample.pixels;
	};
	const openStack = () => page.evaluate(() =>
	{
		const editor = window.Editor;
		const script = editor.program.getObjectByName("Texture Baker");
		editor.gui.tree.traverse((item) =>
		{
			if (item.object === script) item.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
		const node = script.graph.getNodeById(2);
		const canvas = script.graph.getCanvas();
		node.getExtraMenuOptions(canvas)[0].callback();
	});
	await play(page);
	const initial = await capture();
	await page.evaluate(() => window.Editor.runProject());
	await openStack();
	await page.getByRole("group", {name: "Lens Distortion"}).getByRole("button", {name: "Move up"}).click();
	await page.getByRole("button", {name: "Apply stack"}).click();
	await play(page);
	const reordered = await capture();
	expect(reordered).not.toEqual(initial);
	await page.evaluate(() => window.Editor.runProject());
	await openStack();
	const opacity = page.getByRole("spinbutton", {name: "image alpha"});
	await opacity.fill("0.64");
	await opacity.press("Tab");
	await page.getByRole("button", {name: "Apply stack"}).click();
	await play(page);
	const edited = await capture();
	expect(edited).not.toEqual(reordered);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	const {bypass, authoredIntensity} = await page.evaluate(() =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		const source = graph.getNodeById(1);
		source.addOutput("blend amount", "number");
		source.connect(1, node, 2);
		source.setOutputData(1, 0);
		graph.runStep();
		const bypass = node.getOutputData(0) === source.target.texture && program.getObjectByName("box").material.map === source.target.texture;
		source.setOutputData(1, 0.5);
		graph.runStep();
		return {bypass, authoredIntensity: node.properties.intensity};
	});
	expect(bypass).toBe(true);
	expect(authoredIntensity).toBe(1);
	const mixed = await capture();
	expect(mixed).not.toEqual(edited);
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		node.disconnectInput(2);
		node.configureStack({...node.serializeStack(), apply_fxaa: true});
		graph.runStep();
	});
	const aa = await capture();
	expect(aa.every((pixel) => pixel[3] === 255)).toBe(true);
	await page.evaluate(() => window.Editor.runProject());
	await openStack();
	const available = await page.getByRole("combobox", {name: "Effect to add"}).locator("option").evaluateAll((options) =>
		options.map((option) => option.value));
	expect(available).toHaveLength(24);
	await page.getByRole("combobox", {name: "Effect to add"}).selectOption("fog");
	await page.getByRole("button", {name: "Add effect"}).click();
	await expect(page.getByRole("spinbutton", {name: "fog start"})).toBeVisible();
	await page.getByRole("group", {name: "fog", exact: true}).getByRole("button", {name: "Remove"}).click();
	await expect(page.getByRole("spinbutton", {name: "fog start"})).toHaveCount(0);
	await page.getByRole("button", {name: "Cancel"}).click();
	await play(page);
	const compiled = await page.evaluate((available) =>
	{
		const program = window.texturePreview;
		const {graph} = program.getObjectByName("Texture Baker");
		const node = graph.getNodeById(2);
		return available.filter((name) =>
		{
			node.configureStack({fx: [{name, image_texture: "painted-tiles", warp_texture: "painted-tiles",
				lut_texture: "film-grade-test-lut"}]});
			graph.runStep();
			return node.passes.length === 1 && node.getOutputData(0) === node.target.texture;
		});
	}, available);
	expect(compiled).toEqual(available);
	await testInfo.attach("film-grade-stack-evidence", {
		body: JSON.stringify({initial, reordered, edited, reopened, mixed, aa, compiled, bypass, authoredIntensity}),
		contentType: "application/json"
	});
});

test("renders calibrated MinMax swatches and reopens changes to odd-sized textures", async ({page}, testInfo) =>
{
	const graph = JSON.parse(await readFile(fixture("calibration-swatches.GRAPH.json"), "utf8"));
	const binding = JSON.parse(await readFile(fixture("shader-texture-legacy.json"), "utf8"));
	const [object, material] = binding.nodes.slice(2);
	object.id = 4;
	object.outputs[0].links = [6];
	material.id = 5;
	material.inputs[0].link = 6;
	material.inputs[1].link = 5;
	graph.nodes.splice(3, 1, object, material);
	graph.links[4] = [5, 2, 0, 5, 1, "texture"];
	graph.links.push([6, 4, 0, 5, 0, "nunu_object"]);
	graph.last_node_id = 5;
	graph.last_link_id = 6;
	await openTextureScript(page, graph);
	const sample = async () =>
	{
		const view = await renderedTexture(page, [8, 24, 40].map((x) => [(x + 0.5) / 48, 0.5]));
		expect(view.size).toEqual([48, 12]);
		expect(view.bound && view.stateRestored).toBe(true);
		const values = await page.evaluate(() =>
		{
			const {graph} = window.texturePreview.getObjectByName("Texture Baker");
			const stats = graph.getNodeById(3);
			return [0, 1, 2].map((slot) => Array.from(stats.getOutputData(slot)));
		});
		return {values, pixels: view.pixels};
	};
	const compare = ({values, pixels}, width, highRed) =>
	{
		const count = width * 5;
		const background = [36, 104, 170, 205];
		const first = [4, 200, 45, 32], last = [highRed, 18, 220, 250];
		const mean = background.map((value, i) => ((count - 2) * value + first[i] + last[i]) / count);
		const expected = [[4, 18, 45, 32], [highRed, 200, 220, 250], mean];
		expected.forEach((vector, i) => vector.forEach((value, j) => expect(values[i][j]).toBeCloseTo(value / 255, 6)));
		expect(pixels).toEqual([expected[0], mean.map(Math.round), expected[1]]);
	};
	await play(page);
	const initial = await sample();
	compare(initial, 17, 246);
	await page.evaluate(() =>
	{
		window.Editor.runProject();
		const {graph} = window.Editor.program.getObjectByName("Texture Baker");
		const shader = graph.getNodeById(1);
		shader.setProperty("width", 9);
		shader.setProperty("code", shader.properties.code.replace("246.0", "154.0"));
	});
	await play(page);
	const edited = await sample();
	compare(edited, 9, 154);
	await page.evaluate(() => window.Editor.runProject());
	await reopenSavedProject(page);
	await play(page);
	const reopened = await sample();
	expect(reopened).toEqual(edited);
	await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		const shader = graph.getNodeById(1);
		shader.setProperty("width", 1);
		shader.setProperty("height", 1);
		shader.setProperty("precision", 4);
		shader.setProperty("code", "precision highp float; void main() { gl_FragColor = vec4(1.25,-0.25,0.5,0.75); }");
		graph.runStep();
	});
	const singlePixel = await sample();
	expect(singlePixel.values).toEqual(Array(3).fill([1.25, -0.25, 0.5, 0.75]));
	const disconnected = await page.evaluate(() =>
	{
		const {graph} = window.texturePreview.getObjectByName("Texture Baker");
		const node = graph.getNodeById(3);
		node.disconnectInput(0);
		graph.runStep();
		return [0, 1, 2].every((slot) => node.getOutputData(slot) == null);
	});
	expect(disconnected).toBe(true);
	await testInfo.attach("calibration-swatches-evidence", {
		body: JSON.stringify({initial, edited, reopened, singlePixel, disconnected}),
		contentType: "application/json"
	});
});

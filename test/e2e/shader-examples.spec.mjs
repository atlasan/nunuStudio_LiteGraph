import {readFile} from "node:fs/promises";
import {test, expect} from "./fixtures.mjs";

const {examples} = JSON.parse(await readFile(new URL("../../source/files/examples/shader-examples.json", import.meta.url)));

async function sample(page, objects)
{
	return page.evaluate((names) =>
	{
		const editor = window.Editor;
		const {program, canvas} = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
		const {renderer, scene} = program;
		const camera = scene.cameras[0];
		program.render(renderer);
		const gl = renderer.getContext();
		const pixels = names.map((name) =>
		{
			const object = program.getObjectByName(name);
			const point = object.getWorldPosition(object.position.clone()).project(camera);
			const rgba = new Uint8Array(4);
			gl.readPixels(Math.floor((1 + point.x) / 2 * gl.drawingBufferWidth),
				Math.floor((1 + point.y) / 2 * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
			return Array.from(rgba);
		});
		const passes = scene.children.filter(({type, graph}) => type === "LiteGraphScript" &&
			graph.findNodesByType("nunu/material/texture_set").length).map(({graph}) =>
		{
			const {target} = graph.getNodeById(2);
			const object = graph.getNodeById(3).getOutputData(0);
			return {size: [target.width, target.height], bound: object.material.map === target.texture,
				missing: graph.getMissingNodes()};
		});
		const marker = program.getObjectByName("Picking marker");
		const picked = marker ? [-0.5, 0, 0.55].map((x) =>
		{
			const probe = marker.position.clone().set(x, 0, 0);
			const point = marker.localToWorld(probe).project(camera);
			return canvas.pickShaderObject(scene, camera, point) === marker;
		}) : [];
		return {pixels, passes, picked};
	}, objects);
}

const scenarios = {
	"shader-material-lab.isp": {objects: ["Copper PBR", "Ridged ceramic", "View-angle glaze"],
		edit: ["Copper PBR", "surface_metallic", 0.05]},
	"shadercode-gallery.isp": {objects: ["Picking marker", "Near fog panel", "Far fog panel", "Probe-lit sphere"],
		edit: ["Picking marker", "u_signal", 0.3]},
	"shader-shadow-studio.isp": {objects: ["Shadow panel", "Blue shadow caster"],
		edit: ["Shadow panel", "u_signal", 0.25]},
	"shader-depth-workbench.isp": {objects: ["Upscale monitor", "Focus monitor"],
		edit: ["Depth-aware upscale", "depth_sharpness", 0],
		passes: [{size: [64, 16], bound: true, missing: []}, {size: [32, 8], bound: true, missing: []}]},
	// The beacon pulses with time, so it is checked separately instead of sampled.
	"shader-scene-lighting.isp": {objects: ["Triplanar pillar", "Fractal marble", "Fresnel glass"],
		edit: ["Triplanar pillar", "occlusion", 0.3], driven: ["Pulse beacon", "u_glow"]}
};

for (const {title, json} of examples)
{
	const {objects, edit, passes = [], driven} = scenarios[json];
	test(`shader example ${title} runs, edits and reopens`, async ({page}, testInfo) =>
	{
		await page.addInitScript(() =>
		{
			window.confirm = () => true;
			window.alert = () => {};
		});
		await page.goto("/");
		await page.waitForFunction(() => window.Editor?.program);
		const option = (label) => page.getByText(label, {exact: true}).filter({visible: true}).first();
		for (const label of ["File", "Examples", "Shader Examples"]) await option(label).hover();
		const bounds = await option(title).boundingBox();
		await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
		await page.waitForFunction((name) => window.Editor.program.name === name, title);
		expect(await page.evaluate(() => window.Editor.openFile)).toBeNull();
		const run = async () =>
		{
			await page.evaluate(() => window.Editor.runProject());
			await page.waitForFunction(() =>
			{
				const editor = window.Editor;
				const run = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
				return run?.program.renderer && run.program.scene.children.filter(({type, graph}) => type === "LiteGraphScript" &&
					graph.findNodesByType("nunu/material/texture_set").length).every(({graph}) => graph.getNodeById(2).target);
			});
		};
		await run();
		const initial = await sample(page, objects);
		if (driven)
		{
			// A logic graph drives this uniform while the project runs.
			const read = () => page.evaluate(([name, uniform]) =>
			{
				const editor = window.Editor;
				const {program} = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
				return program.getObjectByName(name).material.uniforms[uniform].value;
			}, driven);
			const first = await read();
			await expect.poll(read).not.toBe(first);
		}
		await page.screenshot({path: testInfo.outputPath(json.replace(".isp", ".png"))});
		expect(new Set(initial.pixels.map(String)).size).toBe(objects.length);
		expect(initial.passes).toEqual(passes);
		await page.evaluate(([name, field, value]) =>
		{
			window.Editor.runProject();
			const object = window.Editor.program.getObjectByName(name);
			if (object.graph) object.graph.getNodeById(2).setProperty(field, value);
			else if (object.material.setUniform) object.material.setUniform(field, value);
			else object.material.uniforms[field].value = value;
		}, edit);
		await run();
		const edited = await sample(page, objects);
		expect(edited.pixels[0]).not.toEqual(initial.pixels[0]);
		if (json === "shadercode-gallery.isp")
		{
			expect(initial.picked).toEqual([false, false, true]);
			expect(edited.picked).toEqual([false, true, true]);
		}
		const download = page.waitForEvent("download");
		await page.evaluate((name) => window.Editor.saveProgram(name, false, true, true), json);
		const saved = await readFile(await (await download).path(), "utf8");
		await page.evaluate(() => {window.onbeforeunload = null;});
		await page.reload();
		await page.waitForFunction(() => window.Editor?.program);
		await page.evaluate(({data, filename}) => window.Editor.loadProgram(new File([data], filename), false), {data: saved, filename: json});
		await page.waitForFunction((name) => window.Editor.program.name === name, title);
		await run();
		expect(await sample(page, objects)).toEqual(edited);
	});
}

async function runShaderCodeGallery(page)
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate(() => window.Editor.loadExample("shadercode-gallery.isp"));
	await page.waitForFunction(() => window.Editor.program.name === "ShaderCode Gallery");
	await page.evaluate(() => window.Editor.runProject());
}

test("preserves screen-space coordinates in an authored picking pass", async ({page}) =>
{
	await runShaderCodeGallery(page);
	const result = await page.evaluate((source) =>
	{
		const editor = window.Editor;
		const {canvas, program} = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
		const {renderer, scene} = program;
		const camera = scene.cameras[0];
		const marker = program.getObjectByName("Picking marker");
		for (const object of scene.children)
		{
			if (object.isMesh || object.isSprite || object.isPoints) object.visible = object === marker;
		}
		marker.position.set(0, 0, 0);
		marker.updateMatrix();
		const material = marker.material.constructor.fromSource(source);
		marker.material = material;
		program.render(renderer);

		const gl = renderer.getContext();
		const viewport = material.uniforms.u_viewport.value.clone();
		renderer.setViewport(12, 8, viewport.z - 24, viewport.w - 16);
		renderer.getCurrentViewport(viewport);
		const picked = [-0.1, 0.1].map((x) => canvas.pickShaderObject(scene, camera, {x, y: 0}) === marker);
		return {picked, shaderViewport: material.uniforms.u_viewport.value.toArray(),
			restoredViewport: Array.from(gl.getParameter(gl.VIEWPORT)), viewport: viewport.toArray()};
	}, String.raw`
\color.fs
void main() {
	gl_FragColor = vec4(0.75, 0.25, 0.5, 1.0);
}

\picking.fs
uniform vec4 u_material_color;
uniform vec4 u_viewport;
void main() {
	if (gl_FragCoord.x < u_viewport.x + 0.5 * u_viewport.z) discard;
	gl_FragColor = vec4(u_material_color.rgb, 1.0);
}`);
	expect(result.picked).toEqual([false, true]);
	expect(result.shaderViewport).toEqual(result.viewport);
	expect(result.restoredViewport).toEqual(result.viewport);
});

test("renders ShaderCode particles sized only by vs_final and restores earlier saves", async ({page}) =>
{
	const source = await readFile(new URL("../harness/legacy-point-particles.glsl", import.meta.url), "utf8");
	await runShaderCodeGallery(page);
	const counts = await page.evaluate((source) =>
	{
		const editor = window.Editor;
		const {program} = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
		const {renderer, scene} = program;
		const gl = renderer.getContext();
		const particles = program.getObjectByName("Particle ribbon");
		const Material = particles.material.constructor;
		for (const object of scene.children)
		{
			if (object.isMesh || object.isSprite) object.visible = false;
		}
		const measure = (material) =>
		{
			particles.material = material;
			program.render(renderer);
			const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
			gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
			let count = 0;
			for (let i = 0; i < pixels.length; i += 4)
			{
				if (Math.abs(pixels[i] - 178) < 3 && Math.abs(pixels[i + 1] - 102) < 3 && Math.abs(pixels[i + 2] - 26) < 3) count++;
			}
			return count;
		};
		const reference = measure(Material.fromSource(source));
		const eventOnly = Material.fromSource(source.replace("gl_PointSize = u_point_size;", ""));
		const sizedByEvent = measure(eventOnly);
		const saved = eventOnly.toJSON();
		saved.vertexShader = saved.vertexShader.replace("gl_PointSize = lgLegacyPointScale", "gl_PointSize *= lgLegacyPointScale");
		const reopened = measure(new Material().fromJSON(saved, {}));
		eventOnly.uniforms.u_point_size.value *= 0.5;
		const reducedSize = measure(eventOnly);
		return {reference, sizedByEvent, reopened, reducedSize};
	}, source);
	expect(counts.reference).toBeGreaterThan(100);
	expect(counts.sizedByEvent).toBe(counts.reference);
	expect(counts.reopened).toBe(counts.reference);
	expect(counts.reducedSize).toBeGreaterThan(0);
	expect(counts.reducedSize).toBeLessThan(counts.reference);
});

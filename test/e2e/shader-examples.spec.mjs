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
		const passes = scene.children.filter(({type}) => type === "LiteGraphScript").map(({graph}) =>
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
		passes: [{size: [64, 16], bound: true, missing: []}, {size: [32, 8], bound: true, missing: []}]}
};

for (const {title, json} of examples)
{
	const {objects, edit, passes = []} = scenarios[json];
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
				return run?.program.renderer && run.program.scene.children.filter(({type}) => type === "LiteGraphScript")
					.every(({graph}) => graph.getNodeById(2).target);
			});
		};
		await run();
		const initial = await sample(page, objects);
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

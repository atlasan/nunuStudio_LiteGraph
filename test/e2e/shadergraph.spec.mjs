import {copyFile, readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {AmbientLight, BasicShadowMap, Bone, BoxGeometry, BufferGeometry, Color, DirectionalLight, DoubleSide, EquirectangularReflectionMapping, Float32BufferAttribute, InstancedMesh, LightProbe, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PlaneGeometry, PointLight, Points, PointsMaterial, Skeleton, SkinnedMesh, SpotLight, Uint16BufferAttribute} from "three";
import JSZip from "jszip";
import {test, expect} from "./fixtures.mjs";

const initialColor = [204, 51, 26, 255];
const editedColor = [26, 204, 51, 255];

async function previewColor(page, useProjectMesh = false, gradient = false)
{
	const meshName = typeof useProjectMesh === "string" ? useProjectMesh : useProjectMesh ? "Shader Graph Pilot Mesh" : null;
	return page.evaluate(({meshName, gradient}) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material?.isShaderMaterial && item.canvas);
		const {renderer} = tab.canvas;
		const scene = meshName ? new tab.scene.constructor() : tab.scene;
		if (meshName) scene.add(program.getObjectByName(meshName).clone());
		renderer.render(scene, tab.camera);
		const gl = renderer.getContext();
		const pixels = (gradient ? [-0.09, 0.09] : [0]).map((offset) =>
		{
			const pixel = new Uint8Array(4);
			const x = (gl.drawingBufferWidth >> 1) + Math.round(offset * gl.drawingBufferHeight);
			gl.readPixels(x, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return Array.from(pixel);
		});
		return gradient ? pixels : pixels[0];
	}, {meshName, gradient});
}

async function importShaderFiles(page, files)
{
	await page.mouse.move(500, 100);
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(files);
}

function shaderFile(name, source)
{
	return {name, mimeType: "text/plain", buffer: Buffer.from(source)};
}

test("imports and reopens a ShaderCode material with a lib/demo.glsl include", async ({page}) =>
{
	await page.addInitScript(() =>
	{
		window.editorAlerts = [];
		window.alert = (message) => window.editorAlerts.push(message);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const main = shaderFile("folder-include.glsl", String.raw`
\color.fs
#pragma include "lib/demo.glsl"
void main() {
	gl_FragColor = vec4(demoColor(), 1.0);
}`);
	const demo = shaderFile("demo.glsl", String.raw`
#pragma include "lib/palette.glsl:color"
vec3 demoColor() {
	return paletteColor();
}`);
	const palette = shaderFile("palette.glsl", String.raw`
\color
vec3 paletteColor() {
	return vec3(0.25, 0.5, 0.75);
}`);
	await importShaderFiles(page, [demo, main]);
	await expect.poll(() => page.evaluate(() => window.editorAlerts[0])).toContain("Select the shader include file lib/palette.glsl");
	await importShaderFiles(page, [palette, demo, main]);
	const asset = page.getByText("folder-include", {exact: true}).first().locator("..");
	await expect(asset).toBeVisible();
	await asset.dispatchEvent("dblclick");
	expect(await previewColor(page)).toEqual([64, 128, 191, 255]);

	const download = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("folder-include.isp", false, true, true));
	const saved = await readFile(await (await download).path(), "utf8");
	const material = JSON.parse(saved).materials.find(({name}) => name === "folder-include");
	expect(material.fragmentShader).toContain("vec3 paletteColor()");
	expect(material.fragmentShader).toContain("vec3 demoColor()");

	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "folder-include.isp"), false), saved);
	await expect(asset).toBeVisible();
	await asset.dispatchEvent("dblclick");
	expect(await previewColor(page)).toEqual([64, 128, 191, 255]);
});

test("rejects ambiguous folder-qualified ShaderCode includes", async ({page}) =>
{
	await page.addInitScript(() =>
	{
		window.editorAlerts = [];
		window.alert = (message) => window.editorAlerts.push(message);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const main = shaderFile("ambiguous-includes.glsl", String.raw`
\default.vs
#pragma include "lighting/demo.glsl"
void main() {
	gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}
\color.fs
#pragma include "post/demo.glsl"
void main() {
	gl_FragColor = vec4(demoColor(), 1.0);
}`);
	const demo = shaderFile("demo.glsl", "vec3 demoColor() { return vec3(0.25); }");
	await importShaderFiles(page, [demo, main]);
	await expect.poll(() => page.evaluate(() => window.editorAlerts[0])).toContain(
		'Ambiguous shader includes "lighting/demo.glsl" and "post/demo.glsl" match the same selected file "demo.glsl".');
	expect(await page.evaluate(() => Object.values(window.Editor.program.materials)
		.some(({name}) => name === "ambiguous-includes"))).toBe(false);
});

test("imports a WebGLStudio ShaderCode material and reopens its edited scene", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() =>
	{
		window.editorAlerts = [];
		window.alert = (message) => window.editorAlerts.push(message);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));

	await page.getByText("Texture", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Texture", {exact: true}).filter({visible: true}).last().locator("xpath=../..").dispatchEvent("click");
	const image = fileURLToPath(new URL("../harness/painted-tiles.png", import.meta.url));
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles(image);
	await page.waitForFunction(() => Object.values(window.Editor.program.textures).some((item) =>
		item.name === "painted-tiles" && item.image.complete && item.image.naturalWidth === 64));

	const source = await readFile(new URL("../harness/canvas-weave.glsl", import.meta.url), "utf8");
	const importShader = async (name, body) =>
	{
		await page.mouse.move(500, 100);
		await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
		const option = page.getByText("WebGLStudio Shader (.glsl)", {exact: true});
		await expect(option).toBeVisible();
		await option.locator("xpath=../..").dispatchEvent("click");
		await page.locator('input[type="file"][accept=".glsl"]').setInputFiles({name, mimeType: "text/plain", buffer: Buffer.from(body)});
	};
	await importShader("unsupported.glsl", source.replace("\\js\n", "\\js\nglobalThis.shaderCodeRan = true;\n"));
	await expect.poll(() => page.evaluate(() => window.editorAlerts[0])).toContain("supports only declarative");
	expect(await page.evaluate(() => window.shaderCodeRan)).toBeUndefined();
	await expect(page.getByText("unsupported", {exact: true})).toHaveCount(0);

	await importShader("canvas-weave.glsl", source);
	const asset = page.getByText("canvas-weave", {exact: true}).first().locator("..");
	await asset.dblclick();
	const glaze = page.getByRole("spinbutton", {name: "Glaze red", exact: true});
	await expect(glaze).toHaveValue("0.22");
	await expect(page.getByRole("combobox", {name: "Weave"}).locator("option:checked")).toHaveText("painted-tiles");
	await page.getByRole("combobox").filter({has: page.getByRole("option", {name: "Cube", exact: true})}).selectOption({label: "Cube"});
	const initial = await previewColor(page, false, true);
	expect(initial.map(([red, , , alpha]) => [red, alpha])).toEqual([[56, 255], [56, 255]]);
	expect(initial[0].slice(1, 3)).not.toEqual(initial[1].slice(1, 3));

	await glaze.fill("0.74");
	await glaze.press("Tab");
	const edited = await previewColor(page, false, true);
	expect(edited).toEqual(initial.map(([, ...channels]) => [189, ...channels]));
	await page.evaluate(() => window.Editor.undo());
	await expect(glaze).toHaveValue("0.22");
	expect(await previewColor(page, false, true)).toEqual(initial);
	await page.evaluate(() => window.Editor.redo());
	await expect(glaze).toHaveValue("0.74");

	const editFragment = () => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.material?.type === "WebGLStudioShaderMaterial");
		tab.tab.selectTab(tab.fragmentShader);
		const source = tab.fragmentShader.getText();
		tab.fragmentShader.setText(source.replace("weave.g, weave.b", "weave.b, weave.g"));
	});
	await editFragment();
	expect(await previewColor(page, false, true)).toEqual(edited.map(([red, green, blue, alpha]) => [red, blue, green, alpha]));
	await page.evaluate(() => window.Editor.undo());
	expect(await previewColor(page, false, true)).toEqual(edited);
	await editFragment();
	expect(await previewColor(page, false, true)).toEqual(edited.map(([red, green, blue, alpha]) => [red, blue, green, alpha]));
	await page.evaluate(() => window.Editor.undo());

	const sceneMesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true}).locator("..");
	await asset.dragTo(sceneMesh);
	const sceneBinding = () => page.evaluate(() =>
	{
		const {program} = window.Editor;
		const {material} = program.getObjectByName("box");
		const texture = material.uniforms?.u_weave?.value;
		return material.type === "WebGLStudioShaderMaterial" && material === program.materials[material.uuid] &&
			texture?.name === "painted-tiles" && texture === program.textures[texture.uuid];
	});
	await expect.poll(sceneBinding).toBe(true);

	const download = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("canvas-weave.isp", false, true, true));
	const project = await readFile(await (await download).path(), "utf8");
	const saved = JSON.parse(project).materials.find(({name}) => name === "canvas-weave");
	expect(saved.uniforms.u_glaze.value).toBe(0.74);
	expect(saved.uniforms.u_viewport.value).toEqual([0, 0, 0, 0]);
	expect(saved.fragmentShader).toContain("gl_FragColor = vec4(u_glaze");
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "canvas-weave.isp"), false), project);
	await expect.poll(sceneBinding).toBe(true);
	await asset.dblclick();
	await expect(glaze).toHaveValue("0.74");
	await page.getByRole("combobox").filter({has: page.getByRole("option", {name: "Cube", exact: true})}).selectOption({label: "Cube"});
	const reopened = await previewColor(page, false, true);
	expect(reopened).toEqual(edited);
	expect(await previewColor(page, "box", true)).toEqual(edited);
	const evidence = JSON.stringify({initial, edited, reopened});
	await writeFile(testInfo.outputPath("canvas-weave.shader-code-pixels.json"), evidence);
	await testInfo.attach("canvas-weave-pixels", {body: evidence, contentType: "application/json"});
});

test("renders the surface pass from a multipass shader and reopens its deformed mesh", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(fileURLToPath(new URL("../harness/duotone-fx.glsl", import.meta.url)));
	const asset = page.getByText("duotone-fx", {exact: true}).first().locator("..");
	const ink = page.getByRole("spinbutton", {name: "Ink.x", exact: true});
	const open = async () =>
	{
		await asset.dblclick();
		await page.getByRole("combobox").filter({has: page.getByRole("option", {name: "Cube", exact: true})}).selectOption({label: "Cube"});
	};
	const save = async () =>
	{
		const download = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("duotone-surface.isp", false, true, true));
		return JSON.parse(await readFile(await (await download).path(), "utf8"));
	};
	const load = async (data) =>
	{
		await page.evaluate((project) => window.Editor.loadProgram(new File([JSON.stringify(project)], "duotone-surface.isp"), false), data);
		await page.waitForFunction(() => window.Editor.program?.getObjectByName("Duotone rig")?.skeleton);
	};

	await open();
	await expect(ink).toHaveValue("0.8");
	await expect(page.getByRole("spinbutton", {name: "Tint mix", exact: true})).toHaveCount(0);
	const initial = await previewColor(page);
	expect(initial).toEqual([204, 51, 102, 255]);
	await ink.fill("0.25");
	await ink.press("Tab");
	const edited = await previewColor(page);
	expect(edited).toEqual([64, 51, 102, 255]);

	const data = await save();
	const geometry = new BufferGeometry().copy(new BoxGeometry());
	const count = geometry.attributes.position.count;
	const displacement = new Float32Array(count * 3);
	const weights = new Float32Array(count * 4);
	for (let i = 0; i < count; i++)
	{
		displacement[i * 3] = 1.25;
		weights[i * 4] = 1;
	}
	geometry.morphTargetsRelative = true;
	geometry.morphAttributes.position = [new Float32BufferAttribute(displacement, 3)];
	geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(count * 4), 4));
	geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
	const rig = new SkinnedMesh(geometry, new MeshBasicMaterial());
	rig.name = "Duotone rig";
	const bone = new Bone();
	bone.name = "Duotone bone";
	rig.add(bone);
	rig.bind(new Skeleton([bone]));
	const rigData = rig.toJSON();
	rigData.object.material = data.materials.find(({name}) => name === "duotone-fx").uuid;
	data.geometries.push(...rigData.geometries);
	data.skeletons = [...(data.skeletons || []), ...rigData.skeletons];
	const scene = data.object.children.find(({type}) => type === "Scene");
	scene.children = [rigData.object];
	await load(data);
	await open();
	const samples = (morph, translation) => page.evaluate(({morph, translation}) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material?.type === "WebGLStudioShaderMaterial");
		const mesh = program.getObjectByName("Duotone rig");
		const bone = mesh.skeleton.bones[0];
		mesh.morphTargetInfluences[0] = morph;
		bone.position.x = translation;
		bone.updateMatrix();
		const {renderer} = tab.canvas;
		renderer.clear();
		renderer.render(mesh.parent, tab.camera);
		const gl = renderer.getContext();
		return [0, 1.25].map((x) =>
		{
			const point = tab.camera.position.clone().set(x, 0, 0).project(tab.camera);
			const color = new Uint8Array(4);
			gl.readPixels(Math.floor((point.x * 0.5 + 0.5) * gl.drawingBufferWidth), gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color);
			return Array.from(color.subarray(0, 3));
		});
	}, {morph, translation});
	const base = await samples(0, 0);
	const surfaceColor = edited.slice(0, 3);
	expect(base[0]).toEqual(surfaceColor);
	expect(base[1]).not.toEqual(surfaceColor);
	const moved = [base[1], surfaceColor];
	expect(await samples(1, 0)).toEqual(moved);
	expect(await samples(0, 1.25)).toEqual(moved);
	expect(await samples(0.5, 0.625)).toEqual(moved);
	await samples(0, 0);
	const saved = await save();
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(saved);
	await open();
	await expect(ink).toHaveValue("0.25");
	const reopened = await previewColor(page);
	expect(reopened).toEqual(edited);
	expect(await samples(1, 0)).toEqual(moved);
	expect(await samples(0, 1.25)).toEqual(moved);
	await writeFile(testInfo.outputPath("duotone-fx.surface-pixels.json"), JSON.stringify({initial, edited, reopened}));
});

test("renders the legacy Textured template's closing directive", async ({page}) =>
{
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	const source = [
		"\\color.fs",
		"void main() {",
		"#ifdef DRAW_BUFFERS",
		"    gl_FragData[0] = vec4(0.25, 0.5, 0.75, 1.0);",
		"#else",
		"    gl_FragColor = vec4(0.25, 0.5, 0.75, 1.0);",
		"#endif}"
	].join("\n");
	await page.locator('input[type="file"][accept=".glsl"]').setInputFiles({
		name: "legacy-directive.glsl", mimeType: "text/plain", buffer: Buffer.from(source)
	});
	await page.getByText("legacy-directive", {exact: true}).first().locator("..").dblclick();
	expect(await previewColor(page)).toEqual([64, 128, 191, 255]);
});

test("imports the original Skybox material with its render settings", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(fileURLToPath(new URL("../harness/legacy-skybox.glsl", import.meta.url)));
	const asset = page.getByText("legacy-skybox", {exact: true}).first().locator("..");
	const culling = page.getByRole("checkbox", {name: "Ignore frustum culling"});
	const red = page.getByRole("spinbutton", {name: "ground_color.x", exact: true});
	await asset.dblclick();
	await expect(culling).toBeChecked();
	await expect(red).toHaveValue("0.5");
	const save = async () =>
	{
		const download = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("skybox.isp", false, true, true));
		return JSON.parse(await readFile(await (await download).path(), "utf8"));
	};
	const load = async (data) =>
	{
		await page.evaluate((json) => window.Editor.loadProgram(new File([JSON.stringify(json)], "skybox.isp"), false), data);
		await page.waitForFunction(() => window.Editor.program?.getObjectByName("Skybox plane"));
	};
	const project = await save();
	const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
	plane.name = "Skybox plane";
	plane.rotation.x = Math.PI / 6;
	plane.updateMatrix();
	const authored = plane.toJSON();
	authored.object.material = project.materials.find(({name}) => name === "legacy-skybox").uuid;
	project.geometries.push(...authored.geometries);
	project.object.children.find(({type}) => type === "Scene").children.push(authored.object);
	await load(project);
	await asset.dblclick();

	const probe = (behind = false) => page.evaluate((behind) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material?.type === "WebGLStudioShaderMaterial");
		const mesh = program.getObjectByName("Skybox plane").clone();
		const scene = new tab.scene.constructor();
		scene.add(mesh);
		const camera = tab.camera.clone();
		if (behind)
		{
			camera.position.set(0, 0, -2.5);
			camera.lookAt(0, 0, 0);
		}
		const {renderer} = tab.canvas;
		mesh.geometry.computeBoundingSphere();
		const bounds = mesh.geometry.boundingSphere;
		mesh.geometry.boundingSphere = bounds.clone();
		// Keep the actual triangle in view while moving its culling bounds out of frame.
		mesh.geometry.boundingSphere.center.x += 1000;
		try
		{
			renderer.clear();
			renderer.render(scene, camera);
			const gl = renderer.getContext();
			const pixel = new Uint8Array(4);
			gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return {color: Array.from(pixel), cullingRestored: mesh.frustumCulled};
		}
		finally {mesh.geometry.boundingSphere = bounds;}
	}, behind);
	const initial = [64, 64, 64, 255];
	expect(await probe()).toEqual({color: initial, cullingRestored: true});
	expect(await probe(true)).toEqual({color: initial, cullingRestored: true});
	await culling.uncheck();
	expect((await probe()).color).not.toEqual(initial);
	await page.evaluate(() => window.Editor.undo());
	await expect(culling).toBeChecked();
	expect((await probe()).color).toEqual(initial);

	await red.fill("0.875");
	await red.press("Tab");
	const edited = (await probe()).color;
	expect(edited).toEqual([112, 64, 64, 255]);
	const saved = await save();
	const material = saved.materials.find(({name}) => name === "legacy-skybox");
	expect(material).toMatchObject({ignoreFrustumCulling: true, side: 2, depthTest: false});
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(saved);
	await asset.dblclick();
	await expect(culling).toBeChecked();
	await expect(red).toHaveValue("0.875");
	const reopened = await probe(true);
	expect(reopened).toEqual({color: edited, cullingRestored: true});
	await writeFile(testInfo.outputPath("legacy-skybox.shader-code-pixels.json"), JSON.stringify({initial, edited, reopened: reopened.color}));
});

test("imports Light and Deformers with native scene lights and reflections", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
	await textureMenu.first().hover();
	await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles(fileURLToPath(new URL("../harness/painted-tiles.png", import.meta.url)));
	await page.waitForFunction(() => Object.values(window.Editor.program.textures).some((texture) => texture.name === "painted-tiles" && texture.image.complete));
	await page.mouse.move(500, 100);
	await textureMenu.first().hover();
	await page.getByText("Import Cubemap Cross", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
		name: "legacy-reflection-CUBECROSSL.png", mimeType: "image/png",
		buffer: await readFile(new URL("../harness/compass-cross.png", import.meta.url))
	});
	await page.waitForFunction(() => Object.values(window.Editor.program.textures).some((texture) =>
		texture.name === "legacy-reflection-CUBECROSSL" && texture.isCubeTexture));
	const importShader = async (name) =>
	{
		await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
		await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
		await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(fileURLToPath(new URL(`../harness/${name}.glsl`, import.meta.url)));
		const entry = page.getByText(name, {exact: true}).first().locator("..");
		await expect(entry).toBeVisible();
		return entry;
	};
	const asset = await importShader("legacy-light-and-deformers");
	const stencilAsset = await importShader("shadow-stencil");
	const directAsset = await importShader("direct-shadow-tint");
	const red = page.getByRole("spinbutton", {name: "Material color.x", exact: true});
	await asset.dblclick();
	await expect(red).toHaveValue("1");
	const save = async () =>
	{
		const download = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("legacy-lighting.isp", false, true, true));
		return JSON.parse(await readFile(await (await download).path(), "utf8"));
	};
	const load = async (data) =>
	{
		await page.evaluate((json) => window.Editor.loadProgram(new File([JSON.stringify(json)], "legacy-lighting.isp"), false), data);
		await page.waitForFunction(() => window.Editor.program?.getObjectByName("Lit panel"));
	};
	const project = await save();
	const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
	plane.name = "Lit panel";
	plane.receiveShadow = true;
	const panel = plane.toJSON();
	panel.object.material = project.materials.find(({name}) => name === "legacy-light-and-deformers").uuid;
	project.geometries.push(...panel.geometries);
	const blocker = new Mesh(new PlaneGeometry(0.75, 0.75), new MeshBasicMaterial({side: DoubleSide}));
	blocker.name = "Legacy blocker";
	blocker.layers.set(1);
	blocker.castShadow = true;
	blocker.position.z = 1;
	blocker.updateMatrix();
	const authoredBlocker = blocker.toJSON();
	project.geometries.push(...authoredBlocker.geometries);
	project.materials.push(...authoredBlocker.materials);
	const ambient = new AmbientLight(0xffffff, 0.125);
	const key = new DirectionalLight(0xffffff, 0.25);
	key.name = "Legacy key";
	key.castShadow = true;
	key.shadow.mapSize.set(128, 128);
	key.position.set(0, 0, 4);
	key.updateMatrix();
	const fill = new DirectionalLight(0xffffff, 0);
	fill.name = "Legacy fill";
	fill.position.copy(key.position);
	fill.updateMatrix();
	const point = new PointLight(0xffffff, 0, 0, 0);
	point.name = "Legacy point";
	point.shadow.mapSize.set(128, 128);
	point.position.copy(key.position);
	point.updateMatrix();
	const spot = new SpotLight(0xffffff, 0, 0, Math.PI / 4, 0.2, 0);
	spot.name = "Legacy spot";
	spot.position.copy(key.position);
	spot.updateMatrix();
	const scene = project.object.children.find(({type}) => type === "Scene");
	scene.background = new Color(0).getHex();
	scene.children = [panel.object, authoredBlocker.object, ...[ambient, key, fill, point, spot].map((light) => light.toJSON().object)];
	await load(project);
	await asset.dblclick();
	const probe = (mode = "default") => page.evaluate(({mode, environmentMapping, shadowMapType}) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material?.type === "WebGLStudioShaderMaterial");
		const panel = program.getObjectByName("Lit panel");
		const key = program.getObjectByName("Legacy key");
		const fill = program.getObjectByName("Legacy fill");
		const point = program.getObjectByName("Legacy point");
		const spot = program.getObjectByName("Legacy spot");
		const scene = panel.parent;
		const previousEnvironment = scene.environment;
		const image = Object.values(program.textures).find(({name}) => name === "painted-tiles");
		const previousMapping = image.mapping;
		const previousSpotMap = spot.map;
		const previousReceiveShadow = panel.receiveShadow;
		let cookie;
		const pointShadow = mode === "point shadow";
		const previousPointShadow = point.castShadow;
		key.intensity = pointShadow || ["ambient", "point", "spot", "cookie"].includes(mode) ? 0 : 0.25;
		fill.intensity = mode === "fill" ? 0.25 : 0;
		point.intensity = mode === "point" || pointShadow ? 0.25 : 0;
		point.castShadow = pointShadow;
		spot.intensity = mode === "spot" || mode === "cookie" ? 0.25 : 0;
		const camera = tab.camera.clone();
		camera.position.set(0, 0, 4);
		camera.lookAt(0, 0, 0);
		const {renderer} = tab.canvas;
		const previousShadows = {enabled: renderer.shadowMap.enabled, type: renderer.shadowMap.type, autoUpdate: renderer.shadowMap.autoUpdate};
		renderer.shadowMap.enabled = mode === "shadow" || mode === "no receive" || pointShadow;
		renderer.shadowMap.type = shadowMapType;
		renderer.shadowMap.autoUpdate = true;
		key.shadow.camera.layers.enable(1);
		point.shadow.camera.layers.enable(1);
		try
		{
			if (mode === "no receive") panel.receiveShadow = false;
			if (mode === "environment")
			{
				image.mapping = environmentMapping;
				scene.environment = image;
			}
			else if (mode === "cubemap")
			{
				scene.environment = Object.values(program.textures).find(({name}) => name === "legacy-reflection-CUBECROSSL");
			}
			else if (mode === "cookie")
			{
				const canvas = document.createElement("canvas");
				canvas.width = canvas.height = 1;
				canvas.getContext("2d").fillRect(0, 0, 1, 1);
				cookie = image.clone();
				cookie.source = new image.source.constructor(canvas);
				cookie.needsUpdate = true;
				spot.map = cookie;
			}
			renderer.clear();
			renderer.render(scene, camera);
			const gl = renderer.getContext();
			const pixel = new Uint8Array(4);
			gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return Array.from(pixel);
		}
		finally
		{
			key.intensity = 0.25;
			fill.intensity = point.intensity = spot.intensity = 0;
			point.castShadow = previousPointShadow;
			spot.map = previousSpotMap;
			panel.receiveShadow = previousReceiveShadow;
			cookie?.dispose();
			scene.environment = previousEnvironment;
			image.mapping = previousMapping;
			Object.assign(renderer.shadowMap, previousShadows);
		}
	}, {mode, environmentMapping: EquirectangularReflectionMapping, shadowMapType: BasicShadowMap});
	const initial = await probe();
	expect(initial).toEqual([96, 96, 96, 255]);
	expect((await probe("ambient"))[0]).toBeLessThan(initial[0] - 20);
	expect((await probe("fill"))[0]).toBeGreaterThan(initial[0] + 20);
	expect(await probe("point")).toEqual(initial);
	expect(await probe("spot")).toEqual(initial);
	expect(await probe("cookie")).toEqual(await probe("ambient"));
	expect(await probe("environment")).not.toEqual(initial);
	expect(await probe("cubemap")).not.toEqual(initial);
	expect(await probe()).toEqual(initial);
	const albedo = page.getByRole("combobox", {name: "Texture", exact: true});
	await albedo.selectOption({label: "painted-tiles"});
	expect(await probe()).not.toEqual(initial);
	await albedo.selectOption({label: "None"});
	expect(await probe()).toEqual(initial);
	await red.fill("0.5");
	await red.press("Tab");
	const edited = await probe();
	expect(edited[0]).toBeLessThan(initial[0] - 15);
	expect(edited.slice(1)).toEqual(initial.slice(1));
	const blocked = await probe("shadow");
	expect(blocked).toEqual([12, 24, 24, 255]);
	const moveBlocker = (x) => page.evaluate((x) =>
	{
		const blocker = window.Editor.program.getObjectByName("Legacy blocker");
		blocker.position.x = x;
		blocker.updateMatrix();
	}, x);
	await moveBlocker(2);
	const moved = await probe("shadow");
	expect(moved).toEqual(edited);
	await moveBlocker(0);
	await page.evaluate(() =>
	{
		const {program} = window.Editor;
		program.getObjectByName("Legacy blocker").material = Object.values(program.materials).find(({name}) => name === "shadow-stencil");
	});
	await stencilAsset.dblclick();
	const shift = page.getByRole("spinbutton", {name: "Shadow shift", exact: true});
	const cutout = page.getByRole("spinbutton", {name: "Cutout", exact: true});
	await expect(cutout).toHaveValue("0.25");
	const stencil = {initial: await probe("shadow")};
	expect(stencil.initial).toEqual(blocked);
	expect(await probe("point shadow")).toEqual(blocked);
	await shift.fill("2");
	await shift.press("Tab");
	stencil.shifted = await probe("shadow");
	expect(stencil.shifted).toEqual(edited);
	expect(await probe("point shadow")).toEqual(edited);
	await shift.fill("0");
	await shift.press("Tab");
	await cutout.fill("0.75");
	await cutout.press("Tab");
	stencil.cut = await probe("shadow");
	expect(stencil.cut).toEqual(edited);

	const saved = await save();
	const material = saved.materials.find(({name}) => name === "legacy-light-and-deformers");
	expect(material).toMatchObject({lights: true, legacyReflection: true});
	expect(Object.keys(material.uniforms)).not.toContain("directionalLights");
	expect(Object.keys(material.uniforms)).not.toContain("lg_environmentImage");
	expect(material.uniforms.u_normal_texture.value).toBeNull();
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(saved);
	await asset.dblclick();
	await expect(red).toHaveValue("0.5");
	const reopened = await probe();
	expect(reopened).toEqual(edited);
	const reopenedShadow = await probe("shadow");
	expect(reopenedShadow).toEqual(moved);
	await stencilAsset.dblclick();
	await expect(shift).toHaveValue("0");
	await expect(cutout).toHaveValue("0.75");
	stencil.reopened = reopenedShadow;
	await cutout.fill("0.25");
	await cutout.press("Tab");
	stencil.restored = await probe("shadow");
	expect(stencil.restored).toEqual(blocked);
	expect(await probe("point shadow")).toEqual(blocked);
	await page.evaluate(() =>
	{
		const {program} = window.Editor;
		program.getObjectByName("Lit panel").material = Object.values(program.materials).find(({name}) => name === "direct-shadow-tint");
	});
	await directAsset.dblclick();
	const floor = page.getByRole("spinbutton", {name: "Shadow floor", exact: true});
	const offset = page.getByRole("spinbutton", {name: "Shadow offset", exact: true});
	const directShadow = {initial: await probe("shadow"), disabled: await probe()};
	expect(directShadow.initial).toEqual([32, 32, 32, 255]);
	expect(directShadow.disabled).toEqual([191, 191, 191, 255]);
	expect(await probe("no receive")).toEqual(directShadow.disabled);
	expect(await probe("point shadow")).toEqual(directShadow.initial);
	await floor.fill("0.25");
	await floor.press("Tab");
	directShadow.edited = await probe("shadow");
	expect(directShadow.edited).toEqual([64, 64, 64, 255]);
	await offset.fill("1");
	await offset.press("Tab");
	directShadow.offset = await probe("shadow");
	expect(directShadow.offset).toEqual(directShadow.disabled);
	await offset.fill("0");
	await offset.press("Tab");
	const tintedScene = await save();
	await load(tintedScene);
	await directAsset.dblclick();
	await expect(floor).toHaveValue("0.25");
	await expect(offset).toHaveValue("0");
	directShadow.reopened = await probe("shadow");
	expect(directShadow.reopened).toEqual(directShadow.edited);
	await page.evaluate(() =>
	{
		const panel = window.Editor.program.getObjectByName("Lit panel");
		panel.material = panel.material.constructor.fromSource(String.raw`
\js
this._light_mode = 1;
\color.fs
varying vec3 v_pos, v_normal;
varying vec2 v_uvs;
uniform vec4 u_material_color;
#pragma snippet "light_structs"
#pragma shaderblock "applyReflection"
void main() {
	vec4 color = vec4(getLight().Ambient * 0.25, 1.0);
	gl_FragColor = applyReflection(getInput(), getSurfaceOutput(), color);
}`);
	});
	expect(await probe()).toEqual([64, 64, 64, 255]);
	await writeFile(testInfo.outputPath("legacy-light-and-deformers.shader-code-pixels.json"), JSON.stringify({
		initial, edited, reopened, shadow: {blocked, moved, reopened: reopenedShadow}, stencil, directShadow
	}));
});

for (const [name, kind] of [
	["legacy-distance-fog", "fog"], ["legacy-point-particles", "points"], ["legacy-probe-light", "probe"],
	["legacy-shadow-variants", "shadows"], ["legacy-picking-marker", "picking"],
	["stock-flat", "stock-flat"], ["stock-textured", "stock-textured"], ["stock-fake-light", "stock-fake-light"]
])
{
	test(`renders and reopens ${name}`, {tag: "@shader-parity"}, async ({page}, testInfo) =>
	{
		await page.addInitScript(() => {window.alert = () => {};});
		await page.goto("/");
		await page.waitForFunction(() => window.Editor?.program);
		await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
		await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
		const files = [...(kind === "picking" ? ["legacy-marker-utils.glsl"] : []), name + ".glsl"];
		await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(
			files.map((filename) => fileURLToPath(new URL(`../harness/${filename}`, import.meta.url))));
		const asset = page.getByText(name, {exact: true}).first().locator("..");
		await expect(asset).toBeVisible();
		const stock = kind.startsWith("stock-");
		if (kind === "stock-textured")
		{
			await page.mouse.move(500, 100);
			const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
			await textureMenu.first().hover();
			await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
			await page.locator('input[type="file"][accept="image/*"]').setInputFiles(fileURLToPath(new URL("../harness/stock-template-swatch.png", import.meta.url)));
			await page.waitForFunction(() => Object.values(window.Editor.program.textures)
				.some((texture) => texture.name === "stock-template-swatch" && texture.image.complete));
		}
		const save = async () =>
		{
			const download = page.waitForEvent("download");
			await page.evaluate((name) => window.Editor.saveProgram(name + ".isp", false, true, true), name);
			return JSON.parse(await readFile(await (await download).path(), "utf8"));
		};
		const load = async (data) =>
		{
			await page.evaluate((data) => window.Editor.loadProgram(new File([JSON.stringify(data)], "legacy-events.isp"), false), data);
			await page.waitForFunction(() => window.Editor.program?.getObjectByName("Legacy event sample"));
		};
		const project = await save();
		const points = kind === "points";
		const geometry = points ? new BufferGeometry().setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3)) :
			new PlaneGeometry(2, 2);
		const object = points ? new Points(geometry, new PointsMaterial()) : new Mesh(geometry, new MeshBasicMaterial());
		object.name = "Legacy event sample";
		object.receiveShadow = kind === "shadows";
		const authored = object.toJSON();
		const scene = project.object.children.find(({type}) => type === "Scene");
		scene.background = 0;
		scene.children = [authored.object];
		if (kind === "fog") scene.fog = {type: "WebGLStudioFog", color: 0x00ff00, start: 2, density: 0.2};
		if (kind === "probe")
		{
			const probe = new LightProbe();
			probe.sh.coefficients[0].set(1, 2, 1.5);
			probe.sh.coefficients[2].set(0.5, 0.25, 0.125);
			scene.children.push(probe.toJSON().object);
		}
		if (kind === "shadows")
		{
			const light = new DirectionalLight();
			light.position.set(0, 0, 4);
			light.updateMatrix();
			light.castShadow = true;
			light.shadow.mapSize.set(32, 32);
			scene.children.push(light.toJSON().object);
			const blocker = new Mesh(new PlaneGeometry(0.75, 0.75), new MeshBasicMaterial({side: DoubleSide}));
			blocker.castShadow = true;
			blocker.position.z = 1;
			blocker.layers.set(1);
			blocker.updateMatrix();
			const shape = blocker.toJSON();
			scene.children.push(shape.object);
			project.geometries.push(...shape.geometries);
			project.materials.push(...shape.materials);
		}
		const material = project.materials.find((material) => material.name === name);
		authored.object.material = material.uuid;
		if (stock) material.uniforms.u_material_color.value = [0.75, 0.5, 0.25, 1];
		if (kind === "stock-textured")
		{
			const texture = project.textures.find(({name}) => name === "stock-template-swatch");
			material.uniforms.u_texture = {type: "t", value: texture.uuid};
		}
		project.geometries.push(...authored.geometries);
		await load(project);
		await page.mouse.move(500, 100);
		await asset.dispatchEvent("dblclick");
		const signal = page.getByRole("spinbutton", {name: "Signal", exact: true});
		const draw = () => page.evaluate(({kind, shadowMapType}) =>
		{
			const {program, gui} = window.Editor;
			const object = program.getObjectByName("Legacy event sample");
			const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material === object.material && item.canvas);
			const camera = tab.camera.clone();
			camera.fov = 45;
			camera.position.set(0, 0, 4);
			camera.lookAt(0, 0, 0);
			camera.updateProjectionMatrix();
			const {renderer} = tab.canvas;
			const previous = {enabled: renderer.shadowMap.enabled, type: renderer.shadowMap.type};
			if (kind === "shadows")
			{
				renderer.shadowMap.enabled = true;
				renderer.shadowMap.type = shadowMapType;
				object.parent.children.find((item) => item.isDirectionalLight).shadow.camera.layers.enable(1);
			}
			try
			{
				renderer.clear();
				renderer.render(object.parent, camera);
			}
			finally {Object.assign(renderer.shadowMap, previous);}
			const gl = renderer.getContext();
			const x = gl.drawingBufferWidth >> 1;
			const y = gl.drawingBufferHeight >> 1;
			const pixels = (kind === "points" ? [0, 0.02, 0.08] : [0]).map((offset) =>
			{
				const rgba = new Uint8Array(4);
				gl.readPixels(x + Math.floor(offset * gl.drawingBufferHeight), y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
				return Array.from(rgba);
			});
			if (kind === "fog")
			{
				const scene = object.parent;
				const saved = scene.fog;
				try
				{
					const curves = [1, 2].map((mode) =>
					{
						scene.setFogMode(mode);
						scene.fog.color.copy(saved.color);
						if (mode === 1)
						{
							scene.fog.near = 2;
							scene.fog.far = 6;
						}
						else scene.fog.density = 0.1;
						renderer.clear();
						renderer.render(scene, camera);
						const rgba = new Uint8Array(4);
						gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
						return Array.from(rgba);
					});
					return {pixels, curves};
				}
				finally {scene.fog = saved;}
			}
			if (kind === "picking")
			{
				const picked = [-0.15, 0, 0.15, 0.32].map((offset) =>
					tab.canvas.pickShaderObject(object.parent, camera, {x: 2 * offset * gl.drawingBufferHeight / gl.drawingBufferWidth, y: 0}) === object);
				return {pixels, picked};
			}
			if (kind === "shadows")
			{
				const radius = Math.floor(gl.drawingBufferHeight * 0.22);
				const row = new Uint8Array(radius * 8);
				gl.readPixels(x - radius, y, radius * 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
				const floor = pixels[0][0];
				const softEdge = row.some((value, index) => index % 4 === 1 && value > floor + 2 && value < 220 &&
					(row[index - 1] === floor || row[index - 1] >= 222));
				return {pixels, softEdge};
			}
			return {pixels};
		}, {kind, shadowMapType: BasicShadowMap});
		const initial = await draw();
		const editedLevel = kind === "shadows" ? "0.25" : "0.3";
		if (stock)
		{
			await page.evaluate(() =>
			{
				window.Editor.program.getObjectByName("Legacy event sample").material.uniforms.u_material_color.value = [0.25, 0.5, 0.25, 1];
			});
		}
		else
		{
			await signal.fill(editedLevel);
			await signal.press("Tab");
		}
		const edited = await draw();
		expect(edited.pixels[0][0]).toBeLessThan(initial.pixels[0][0] - (stock ? 8 : 20));
		if (kind === "points")
		{
			expect(initial.pixels[1]).toEqual(initial.pixels[0]);
			expect(initial.pixels[2]).toEqual([0, 0, 0, 255]);
		}
		if (kind === "fog")
		{
			expect(initial.pixels[0][1]).toBeGreaterThan(110);
			expect(initial.curves[0][1]).toBeGreaterThan(initial.pixels[0][1]);
			expect(initial.curves[1][1]).toBeLessThan(initial.pixels[0][1]);
		}
		if (kind === "probe") expect(initial.pixels[0][1]).toBeGreaterThan(initial.pixels[0][0]);
		if (kind === "shadows")
		{
			expect(initial.pixels[0][0]).toBe(128);
			expect(initial.softEdge && edited.softEdge).toBe(true);
		}
		if (kind === "picking")
		{
			expect(initial.picked).toEqual([false, false, true, true]);
			expect(edited.picked).toEqual([false, true, true, true]);
		}
		const saved = await save();
		await page.evaluate(() => {window.onbeforeunload = null;});
		await page.reload();
		await page.waitForFunction(() => window.Editor?.program);
		await load(saved);
		await page.mouse.move(500, 100);
		await asset.dispatchEvent("dblclick");
		if (!stock) await expect(signal).toHaveValue(editedLevel);
		const reopened = await draw();
		expect(reopened).toEqual(edited);
		await writeFile(testInfo.outputPath(name + ".shader-code-pixels.json"), JSON.stringify({initial, edited, reopened}));
	});
}

test("captures live planar foil reflections and reopens the edited material", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("WebGLStudio Shader (.glsl)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".glsl"]').setInputFiles(fileURLToPath(new URL("../harness/planar-foil.glsl", import.meta.url)));
	const asset = page.getByText("planar-foil", {exact: true}).first().locator("..");
	await expect(asset).toBeVisible();
	const save = async () =>
	{
		const download = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("planar-foil.isp", false, true, true));
		return JSON.parse(await readFile(await (await download).path(), "utf8"));
	};
	const load = async (data) =>
	{
		await page.evaluate((json) => window.Editor.loadProgram(new File([JSON.stringify(json)], "planar-foil.isp"), false), data);
		await page.waitForFunction(() => window.Editor.program?.getObjectByName("Reflection foil"));
	};
	const project = await save();
	const foil = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
	foil.name = "Reflection foil";
	const badge = new Mesh(new PlaneGeometry(0.75, 0.75), new MeshBasicMaterial());
	badge.name = "Reflection badge";
	badge.position.z = 1;
	badge.rotation.y = Math.PI;
	badge.updateMatrix();
	const authoredFoil = foil.toJSON();
	const authoredBadge = badge.toJSON();
	const foilMaterial = project.materials.find(({name}) => name === "planar-foil");
	foilMaterial.uniforms.u_material_color.value = [0.25, 0.125, 0.0625, 1];
	const badgeMaterial = structuredClone(foilMaterial);
	badgeMaterial.uuid = badge.material.uuid;
	badgeMaterial.name = "Badge material";
	badgeMaterial.uniforms.u_material_color.value = [0.125, 0.75, 0.5, 1];
	badgeMaterial.uniforms.u_reflectivity.value = 0;
	project.materials.push(badgeMaterial);
	project.geometries.push(...authoredFoil.geometries, ...authoredBadge.geometries);
	authoredFoil.object.material = foilMaterial.uuid;
	const scene = project.object.children.find(({type}) => type === "Scene");
	scene.background = 0;
	scene.children = [authoredFoil.object, authoredBadge.object];
	await load(project);
	await page.mouse.move(500, 100);
	await asset.dblclick();
	const mode = page.getByRole("combobox", {name: "Reflection", exact: true});
	const resolution = page.getByRole("combobox", {name: "Reflection resolution", exact: true});
	const reflectivity = page.getByRole("spinbutton", {name: "Reflectivity", exact: true});
	await expect(mode).toHaveValue("Scene environment");
	await expect(resolution).toBeDisabled();
	const draw = () => page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		const foil = program.getObjectByName("Reflection foil");
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.material === foil.material && item.canvas);
		const camera = tab.camera.clone();
		camera.position.set(0, 0, 4);
		camera.lookAt(0, 0, 0);
		const {renderer} = tab.canvas;
		renderer.clear();
		renderer.render(foil.parent, camera);
		const gl = renderer.getContext();
		const pixel = new Uint8Array(4);
		gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		const texture = foil.material.planarUniforms?.lg_graph_reflection_texture.value ?? foil.material.uniforms.lg_planarReflection?.value;
		return {color: Array.from(pixel), width: texture?.image.width || 0};
	});
	const environment = (await draw()).color;
	expect(environment).toEqual([0, 0, 0, 255]);
	await mode.selectOption({label: "Planar reflection (local Z)"});
	await resolution.selectOption({label: "128 × 128"});
	const capture = await draw();
	const initial = capture.color;
	expect(capture).toEqual({color: [32, 191, 128, 255], width: 128});
	const moveBadge = (x) => page.evaluate((position) =>
	{
		const badge = window.Editor.program.getObjectByName("Reflection badge");
		badge.position.x = position;
		badge.updateMatrix();
	}, x);
	await moveBadge(2);
	const moved = (await draw()).color;
	expect(moved).toEqual(environment);
	await moveBadge(0);
	await reflectivity.fill("0.5");
	await reflectivity.press("Tab");
	const edited = (await draw()).color;
	expect(edited).toEqual([48, 111, 72, 255]);
	const saved = await save();
	const savedFoil = saved.materials.find(({name}) => name === "planar-foil");
	expect(savedFoil).toMatchObject({reflectionMode: "planar-z", planarReflectionResolution: 128});
	expect(Object.keys(savedFoil.uniforms)).not.toContain("lg_planarReflection");
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(saved);
	await asset.dblclick();
	await expect(reflectivity).toHaveValue("0.5");
	const reopen = await draw();
	const reopened = reopen.color;
	expect(reopen).toEqual({color: edited, width: 128});
	await page.evaluate(() =>
	{
		const foil = window.Editor.program.getObjectByName("Reflection foil");
		foil.geometry.rotateX(-Math.PI / 2);
		foil.rotation.x = Math.PI / 2;
		foil.updateMatrix();
	});
	await mode.selectOption({label: "Planar reflection (local Y)"});
	expect((await draw()).color).toEqual(edited);
	await writeFile(testInfo.outputPath("planar-foil.shader-code-pixels.json"), JSON.stringify({environment, initial, moved, edited, reopened}));

	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(new URL("../harness/planar-reflection.GRAPH.json", import.meta.url)));
	await page.mouse.move(500, 100);
	const nativeAsset = page.getByText("planar-reflection", {exact: true}).first().locator("..");
	await expect(nativeAsset).toBeVisible();
	await page.evaluate(() =>
	{
		const {program} = window.Editor;
		const foil = program.getObjectByName("Reflection foil");
		foil.geometry.rotateX(Math.PI / 2);
		foil.rotation.x = 0;
		foil.updateMatrix();
		foil.material = Object.values(program.materials).find(({name}) => name === "planar-reflection");
	});
	await nativeAsset.dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	await page.getByRole("button", {name: "Find Node", exact: true}).click();
	const search = page.getByRole("combobox", {name: "Search shader nodes"});
	await search.fill("Planar Reflection");
	await expect(page.getByText("Planar Reflection", {exact: true})).toBeVisible();
	await search.press("Escape");
	const fallback = [64, 32, 16, 255];
	const setAxis = (axis) => page.evaluate((value) =>
	{
		const {material} = window.Editor.program.getObjectByName("Reflection foil");
		material.graph.findNodesByType("shader::texture/planar_reflection")[0].setProperty("axis", value);
	}, axis);
	await setAxis("Y");
	const graphFallback = (await draw()).color;
	expect(graphFallback).toEqual(fallback);
	await setAxis("Z");
	const graphInitial = await draw();
	expect(graphInitial).toEqual({color: initial, width: 128});
	await moveBadge(2);
	const graphMoved = (await draw()).color;
	expect(graphMoved).toEqual(environment);
	await moveBadge(0);
	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	const exported = await exporting;
	expect(exported.suggestedFilename()).toBe("planar-reflection.GRAPH.json");
	const graphFile = testInfo.outputPath("portable-planar-reflection.GRAPH.json");
	await exported.saveAs(graphFile);
	const graph = JSON.parse(await readFile(graphFile, "utf8"));
	expect(graph.nodes.find(({type}) => type === "texture/planar_reflection").properties).toEqual({axis: "Z", resolution: 128});
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	const shift = page.getByRole("spinbutton", {name: "reflection_shift.x", exact: true});
	await shift.fill("2");
	await shift.press("Tab");
	const graphEdited = (await draw()).color;
	expect(graphEdited).toEqual(fallback);
	const nativeSaved = await save();
	const savedGraph = nativeSaved.materials.find(({name}) => name === "planar-reflection");
	expect(savedGraph.uniforms.u_reflection_shift.value).toEqual([2, 0]);
	expect(Object.keys(savedGraph.uniforms)).not.toContain("lg_graph_reflection_texture");
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(nativeSaved);
	await nativeAsset.dblclick();
	const graphReopened = await draw();
	expect(graphReopened).toEqual({color: fallback, width: 128});
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	await expect(shift).toHaveValue("2");
	await shift.fill("0");
	await shift.press("Tab");
	expect((await draw()).color).toEqual(initial);
	await writeFile(testInfo.outputPath("planar-reflection.shader-code-pixels.json"), JSON.stringify({
		environment: graphFallback, initial: graphInitial.color, moved: graphMoved, edited: graphEdited, reopened: graphReopened.color
	}));
});

async function dragShaderSocket(page, nodeType, slot, {nodeIndex = 0, fromInput = true} = {})
{
	const port = await page.evaluate(({nodeType, slot, nodeIndex, fromInput}) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graphCanvas} = tab.graphEditor;
		const node = graphCanvas.graph.findNodesByType(nodeType).at(nodeIndex);
		const [x, y] = graphCanvas.convertOffsetToCanvas(node.getConnectionPos(fromInput, slot));
		const rect = graphCanvas.canvas.getBoundingClientRect();
		return {x: rect.left + x, y: rect.top + y, endX: rect.left + 36, endY: rect.bottom - 58};
	}, {nodeType, slot, nodeIndex, fromInput});
	await page.mouse.move(port.x, port.y);
	await page.mouse.down();
	await page.mouse.move(port.endX, port.endY, {steps: 8});
	await page.mouse.up();
}

test("creates a native shader graph, assigns it with undo, and exports and reopens it", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));

	const materialMenu = page.getByText("Material", {exact: true}).filter({visible: true}).first();
	await materialMenu.hover();
	await page.getByText("Shader Graph", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	const asset = page.getByText("Shader Graph", {exact: true}).filter({visible: true}).first();
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	expect(await previewColor(page)).toEqual([64, 128, 191, 255]);

	const apply = page.getByRole("button", {name: "Apply to Selection"});
	await expect(apply).toBeDisabled();
	const assignedMaterial = () => page.evaluate(() => window.Editor.program.getObjectByName("box").material.uuid);
	const originalMaterial = await assignedMaterial();
	const sceneMesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await sceneMesh.locator("..").click();
	await apply.click();
	const appliedMaterial = await assignedMaterial();
	expect(appliedMaterial).not.toBe(originalMaterial);
	await page.evaluate(() => window.Editor.undo());
	expect(await assignedMaterial()).toBe(originalMaterial);
	await page.evaluate(() => window.Editor.redo());
	expect(await assignedMaterial()).toBe(appliedMaterial);

	const canvas = page.locator(".shader-graph-editor canvas");
	const constantPosition = (part) => page.evaluate((part) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graphCanvas} = tab.graphEditor;
		const [node] = graphCanvas.graph.findNodesByType("shader::const/const");
		const [x, y] = graphCanvas.convertOffsetToCanvas(
			[node.pos[0] + node.size[0] / 2, node.pos[1] + (part === "title" ? -12 : node.widgets[1].last_y + 10)]
		);
		const rect = graphCanvas.canvas.getBoundingClientRect();
		return {x: rect.left + x, y: rect.top + y};
	}, part);
	const widget = await constantPosition("widget");
	await page.mouse.click(widget.x, widget.y);
	const valueInput = page.locator(".shader-graph-editor .graphdialog input");
	await valueInput.fill("0.1");
	await valueInput.press("Enter");
	const widgetColor = [26, 128, 191, 255];
	await expect.poll(() => previewColor(page, "box")).toEqual(widgetColor);
	await canvas.press("Control+z");
	await expect.poll(() => previewColor(page, "box")).toEqual([64, 128, 191, 255]);
	expect(await assignedMaterial()).toBe(appliedMaterial);
	await canvas.press("Control+Shift+z");
	await expect.poll(() => previewColor(page, "box")).toEqual(widgetColor);

	const title = await constantPosition("title");
	await page.mouse.click(title.x, title.y);
	await canvas.press("Delete");
	await expect(page.locator(".shader-graph-editor [role=status]")).toContainText("Connect a vec4");
	await canvas.press("Control+z");
	await expect.poll(() => previewColor(page, "box")).toEqual(widgetColor);

	const openOutputPicker = () => dragShaderSocket(page, "shader::const/const", 0, {fromInput: false});
	const outputPicker = page.getByRole("combobox", {name: "Connect shader output"});
	const choices = page.locator(".litesearchbox .helper");
	await openOutputPicker();
	await expect(outputPicker).toBeFocused();
	await expect(choices.getByText("Fragment Color (vec4)", {exact: true})).toHaveCount(0);
	await outputPicker.press("Escape");
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graph} = tab.material;
		graph.remove(graph.findNodesByType("shader::output/fragcolor")[0]);
	});
	await expect(page.locator(".shader-graph-editor [role=status]")).toContainText("Connect a vec4");
	await openOutputPicker();
	await choices.getByText("Operation · A (vec4)", {exact: true}).click();
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const [operation] = tab.material.graph.findNodesByType("shader::math/operation");
		tab.graphEditor.graphCanvas.centerOnNode(operation);
	});
	await dragShaderSocket(page, "shader::math/operation", 0, {fromInput: false});
	await expect(outputPicker).toBeFocused();
	await choices.getByText("Fragment Color (vec4)", {exact: true}).click();
	await expect.poll(() => previewColor(page, "box")).toEqual(widgetColor);
	await canvas.press("Control+z");
	await expect(page.locator(".shader-graph-editor [role=status]")).toContainText("Connect a vec4");
	await canvas.press("Control+Shift+z");
	await expect.poll(() => previewColor(page, "box")).toEqual(widgetColor);

	const beforeExportEdit = await previewColor(page, "box");
	const previousConstant = await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		return Array.from(tab.material.graph.findNodesByType("shader::const/const")[0].properties.value);
	});
	await page.evaluate((value) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.material.graph.findNodesByType("shader::const/const")[0].setProperty("value", value);
	}, [0.1, 0.8, 0.2, 1]);
	const exportedPixels = await previewColor(page, "box");
	expect(exportedPixels).toEqual(editedColor);

	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph"}).click();
	const exported = await exporting;
	expect(exported.suggestedFilename()).toBe("Shader Graph.GRAPH.json");
	const graphFile = testInfo.outputPath("authored.GRAPH.json");
	await exported.saveAs(graphFile);
	const bytes = await readFile(graphFile);
	const graph = JSON.parse(bytes.toString("utf8"));
	expect(graph).toMatchObject({object_class: "GraphCode", type: 2, properties: [], extra: {label: "Shader Graph"}});
	expect(graph.nodes.map(({type}) => type).sort()).toEqual(["const/const", "math/operation", "output/fragcolor"]);
	const constant = graph.nodes.find(({type}) => type === "const/const");
	expect(constant.properties.value).toEqual([0.1, 0.8, 0.2, 1]);
	const operation = graph.nodes.find(({type}) => type === "math/operation");
	expect(operation.outputs[0].type).toBe("");
	expect(graph.links.some(([, origin, , target]) => origin === constant.id && target === operation.id)).toBe(true);
	await writeFile(testInfo.outputPath("operation.material-case.json"), JSON.stringify({
		graph: "authored.GRAPH.json",
		initial: exportedPixels,
		edited: beforeExportEdit,
		edit: {node: constant.id, property: "value", value: previousConstant}
	}, null, 2) + "\n");

	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles({
		name: "Exported Graph.GRAPH.json", mimeType: "application/json", buffer: bytes
	});
	const imported = page.getByText("Exported Graph", {exact: true}).filter({visible: true}).first();
	await imported.locator("..").dblclick();
	expect(await previewColor(page)).toEqual(editedColor);

	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("authored-shader.isp", false, true, true));
	const project = await readFile(await (await saving).path(), "utf8");
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "authored-shader.isp"), false), project);
	await expect.poll(assignedMaterial).toBe(appliedMaterial);
	await imported.locator("..").dblclick();
	expect(await previewColor(page, "box")).toEqual(editedColor);
});

test("assigns a shader graph to one mesh slot and preserves the other slot after reopen", async ({page}) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	const saveProject = async () =>
	{
		const download = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("material-slots.isp", false, true, true));
		return JSON.parse(await readFile(await (await download).path(), "utf8"));
	};
	const loadProject = (data) => page.evaluate((data) =>
		window.Editor.loadProgram(new File([JSON.stringify(data)], "material-slots.isp"), false), data);
	const data = await saveProject();
	const geometry = new PlaneGeometry(2, 2, 2, 1).toNonIndexed();
	geometry.addGroup(0, 6, 0);
	geometry.addGroup(6, 6, 1);
	const left = new MeshBasicMaterial({color: 0xff0000, name: "Red"});
	const right = new MeshBasicMaterial({color: 0x0000ff, name: "Blue"});
	const panel = new Mesh(geometry, [left, right]);
	panel.name = "Two-slot panel";
	const authored = panel.toJSON();
	data.geometries.push(...authored.geometries);
	data.materials.push(...authored.materials);
	data.object.children.find(({type}) => type === "Scene").children.push(authored.object);
	await loadProject(data);
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Two-slot panel"));

	await page.getByText("Material", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	const asset = page.getByText("Shader Graph", {exact: true}).filter({visible: true}).first();
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	const panelRow = page.getByText(panel.name, {exact: true}).and(page.locator("span")).filter({visible: true}).locator("..");
	await panelRow.click();
	const slot = page.getByRole("combobox", {name: "Material slot"});
	await slot.selectOption({label: "Slot 2 · Blue"});
	const apply = page.getByRole("button", {name: "Apply to Selection"});
	const colors = () => previewColor(page, panel.name, true);
	const original = [[255, 0, 0, 255], [0, 0, 255, 255]];
	const graph = [64, 128, 191, 255];
	expect(await colors()).toEqual(original);
	await apply.click();
	await expect(apply).toBeDisabled();
	expect(await colors()).toEqual([original[0], graph]);
	await page.evaluate(() => window.Editor.undo());
	await expect(slot.locator("option:checked")).toHaveText("Slot 2 · Blue");
	expect(await colors()).toEqual(original);
	await page.evaluate(() => window.Editor.redo());
	await expect(slot.locator("option:checked")).toHaveText("Slot 2 · Shader Graph");
	await slot.selectOption({label: "All slots"});
	await apply.click();
	expect(await colors()).toEqual([graph, graph]);
	await page.evaluate(() => window.Editor.undo());
	expect(await colors()).toEqual([original[0], graph]);

	await asset.locator("..").dragTo(panelRow);
	expect(await colors()).toEqual([graph, graph]);
	await page.evaluate(() => window.Editor.undo());
	expect(await colors()).toEqual([original[0], graph]);

	await page.evaluate(() => window.Editor.undo());
	expect(await colors()).toEqual(original);
	const viewportDrop = await asset.locator("..").evaluate((element, name) =>
	{
		const {gui, program} = window.Editor;
		const materialTab = [].concat(gui.tab.getActiveTab()).find((tab) => tab?.graphEditor);
		const {container} = materialTab;
		const sceneTab = container.options.find((tab) => tab.raycaster);
		const mesh = program.getObjectByName(name);
		const originalCamera = sceneTab.camera;
		const meshLayers = mesh.layers.mask;
		const raycasterLayers = sceneTab.raycaster.layers.mask;
		container.selectTab(sceneTab);
		const {canvas} = sceneTab;
		mesh.layers.enable(1);
		sceneTab.raycaster.layers.set(1);
		const camera = materialTab.camera.clone();
		camera.position.set(0, 0, 4);
		camera.quaternion.identity();
		camera.aspect = canvas.size.x / canvas.size.y;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld(true);
		sceneTab.camera = camera;
		const point = mesh.position.clone().set(-0.5, 0, 0).applyMatrix4(mesh.matrixWorld).project(camera);
		const target = canvas.canvas;
		const {left, top} = target.getBoundingClientRect();
		const dataTransfer = new DataTransfer();
		try
		{
			element.dispatchEvent(new DragEvent("dragstart", {dataTransfer}));
			target.dispatchEvent(new DragEvent("drop", {
				dataTransfer, cancelable: true,
				clientX: left + (point.x + 1) * canvas.size.x / 2,
				clientY: top + (1 - point.y) * canvas.size.y / 2
			}));
			const hit = sceneTab.raycaster.intersectObjects(sceneTab.scene.children, true)[0];
			return {mesh: hit?.object.name, slot: hit?.face.materialIndex};
		}
		finally
		{
			element.dispatchEvent(new DragEvent("dragend", {dataTransfer}));
			mesh.layers.mask = meshLayers;
			sceneTab.raycaster.layers.mask = raycasterLayers;
			sceneTab.camera = originalCamera;
			container.selectTab(materialTab);
		}
	}, panel.name);
	expect(viewportDrop).toEqual({mesh: panel.name, slot: 0});
	expect(await colors()).toEqual([graph, original[1]]);
	await page.evaluate(() => window.Editor.undo());
	await slot.selectOption({label: "Slot 2 · Blue"});
	await apply.click();
	expect(await colors()).toEqual([original[0], graph]);

	const saved = await saveProject();
	const savedScene = saved.object.children.find(({type}) => type === "Scene");
	const savedPanel = savedScene.children.find(({name}) => name === panel.name);
	expect(savedPanel.material).toEqual([left.uuid, saved.materials.find(({type}) => type === "ShaderGraphMaterial").uuid]);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await loadProject(saved);
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	await expect.poll(colors).toEqual([original[0], graph]);
	await asset.locator("..").click({button: "right"});
	await page.getByText("Select Objects", {exact: true}).filter({visible: true}).locator("xpath=../..").click();
	expect(await page.evaluate(() => window.Editor.selection.map(({name}) => name))).toEqual([panel.name]);

	await page.evaluate(() =>
	{
		window.confirm = () => true;
		const {Editor} = window;
		Editor.selectObject(Editor.program.getObjectByName("box"));
	});
	await apply.click();
	const graphId = savedPanel.material[1];
	const bindings = () => page.evaluate(({panelName, graphId}) =>
	{
		const {Editor} = window;
		const {program} = Editor;
		return {
			panel: program.getObjectByName(panelName).material.map(({uuid}) => uuid),
			box: program.getObjectByName("box").material.uuid,
			fallback: Editor.defaultMaterial.uuid,
			registered: Object.hasOwn(program.materials, graphId)
		};
	}, {panelName: panel.name, graphId});
	const intact = await bindings();
	expect(intact).toMatchObject({panel: [left.uuid, graphId], box: graphId, registered: true});
	await asset.locator("..").click({button: "right"});
	await page.getByText("Delete", {exact: true}).filter({visible: true}).locator("xpath=../..").click();
	await expect(asset).toHaveCount(0);
	const removed = {...intact, panel: [left.uuid, intact.fallback], box: intact.fallback, registered: false};
	expect(await bindings()).toEqual(removed);
	const withoutGraph = await saveProject();
	expect(withoutGraph.materials.some(({uuid}) => uuid === graphId)).toBe(false);
	expect(withoutGraph.object.children.find(({type}) => type === "Scene").children
		.find(({name}) => name === panel.name).material).toEqual(removed.panel);
	await page.evaluate(() => window.Editor.undo());
	expect(await bindings()).toEqual(intact);
	await asset.locator("..").dblclick();
	await expect.poll(colors).toEqual([original[0], graph]);
	await page.evaluate(() => window.Editor.redo());
	expect(await bindings()).toEqual(removed);
	await page.evaluate(() => window.Editor.undo());
	expect(await bindings()).toEqual(intact);
	await loadProject(withoutGraph);
	await expect.poll(bindings).toEqual(removed);
});

test("renames and removes uniforms while preserving live graph references", async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.getByText("Material", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	const asset = page.getByText("Shader Graph", {exact: true}).filter({visible: true}).first();
	await asset.locator("..").dblclick();

	const openUniformMenu = async () =>
	{
		const canvas = page.locator(".shader-graph-editor canvas");
		const bounds = await canvas.boundingBox();
		await canvas.click({button: "right", position: {x: 35, y: bounds.height - 35}});
		const menus = page.locator(".litecontextmenu");
		await menus.getByText("Add Shader Node", {exact: true}).click();
		await menus.getByText("Uniform", {exact: true}).click();
		return menus;
	};
	await (await openUniformMenu()).getByText("Add Uniform…", {exact: true}).click();
	const name = page.getByRole("textbox", {name: "Uniform name"});
	await expect(name).toBeFocused();
	await name.fill("glaze_color");
	await page.getByRole("combobox", {name: "Uniform type"}).selectOption({label: "vec4"});
	await page.getByRole("button", {name: "Add Uniform", exact: true}).click();
	const currentRed = page.getByRole("spinbutton", {name: "glaze_color.x", exact: true});
	await expect(currentRed).toHaveValue("0");
	await page.evaluate(() => window.Editor.undo());
	await expect(currentRed).toHaveCount(0);
	await page.evaluate(() => window.Editor.redo());
	await expect(currentRed).toHaveValue("0");

	for (const [label, value] of [["Default glaze_color.x", 0.25], ["Default glaze_color.w", 1],
		["glaze_color.x", 0.8], ["glaze_color.y", 0.2], ["glaze_color.z", 0.1], ["glaze_color.w", 1]])
	{
		const field = page.getByRole("spinbutton", {name: label, exact: true});
		await field.fill(String(value));
		await field.press("Tab");
	}
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.graphEditor);
	});
	await page.getByRole("button", {name: "Find Node", exact: true}).click();
	const search = page.getByRole("combobox", {name: "Search shader nodes"});
	const results = page.locator(".litesearchbox .helper");
	await expect(search).toBeFocused();
	await expect(results.getByText("PBR Metallic/Roughness", {exact: true})).toBeVisible();
	await expect(results.getByText("logic/branch", {exact: true})).toHaveCount(0);
	await search.pressSequentially("glaze_color");
	await expect(results.getByText("Uniform: glaze_color", {exact: true})).toBeVisible();
	await expect(results.locator(".lite-search-item")).toHaveCount(1);
	await search.press("Escape");
	await expect(search).toHaveCount(0);
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const [output] = tab.material.graph.findNodesByType("shader::output/fragcolor");
		output.disconnectInput(0);
	});
	await dragShaderSocket(page, "shader::output/fragcolor", 0);
	const connect = page.getByRole("combobox", {name: "Connect shader input"});
	await expect(connect).toBeFocused();
	await expect(results.getByText("Uniform: glaze_color", {exact: true})).toBeVisible();
	await expect(results.getByText("Vertex Color", {exact: true})).toBeVisible();
	await expect(results.getByText("UV Coordinates", {exact: true})).toHaveCount(0);
	await connect.press("Escape");
	await expect(connect).toHaveCount(0);
	const connectionState = () => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graph} = tab.material;
		const [output] = graph.findNodesByType("shader::output/fragcolor");
		return {source: output.getInputNode(0)?.properties.name ?? null, count: graph.findNodesByType("shader::input/uniform").length};
	});
	expect(await connectionState()).toEqual({source: null, count: 0});
	await dragShaderSocket(page, "shader::output/fragcolor", 0);
	await expect(results.getByText("Constant (float)", {exact: true})).toHaveCount(0);
	await results.getByText("Constant (vec4)", {exact: true}).click();
	expect(await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const source = tab.material.graph.findNodesByType("shader::output/fragcolor")[0].getInputNode(0);
		return {type: source.type, output: source.outputs[0].type};
	})).toEqual({type: "shader::const/const", output: "vec4"});
	await expect(page.locator(".shader-graph-editor [role=status]")).toBeHidden();
	expect(await connectionState()).toEqual({source: null, count: 0});
	await page.evaluate(() => window.Editor.undo());

	const newUniform = async () =>
	{
		await dragShaderSocket(page, "shader::output/fragcolor", 0);
		await results.getByText("New Uniform…", {exact: true}).click();
		await expect(name).toBeFocused();
	};
	const declaredTypes = page.getByRole("combobox", {name: "Uniform type"});
	await newUniform();
	await expect(declaredTypes).toBeDisabled();
	await expect(declaredTypes.locator("option")).toHaveText(["vec4"]);
	await name.fill("draft_color");
	await page.getByRole("button", {name: "Cancel", exact: true}).click();
	expect(await connectionState()).toEqual({source: null, count: 0});
	await newUniform();
	await name.fill("glaze_color");
	await name.press("Enter");
	expect(await name.evaluate((input) => input.validationMessage)).toContain("already exists");
	expect(await connectionState()).toEqual({source: null, count: 0});
	await name.fill("draft_color");
	await page.getByRole("button", {name: "Add and Connect", exact: true}).click();
	const declarations = () => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		return tab.material.uniformDefinitions.map(({name}) => name);
	});
	expect(await connectionState()).toEqual({source: "draft_color", count: 1});
	expect(await declarations()).toEqual(["glaze_color", "draft_color"]);
	await page.evaluate(() => window.Editor.undo());
	expect(await connectionState()).toEqual({source: null, count: 0});
	expect(await declarations()).toEqual(["glaze_color"]);
	await page.evaluate(() => window.Editor.redo());
	expect(await connectionState()).toEqual({source: "draft_color", count: 1});
	expect(await declarations()).toEqual(["glaze_color", "draft_color"]);
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.material.setUniform("draft_color", [0.25, 0, 0, 1]);
	});
	await expect.poll(() => previewColor(page)).toEqual([64, 0, 0, 255]);
	const connectedExport = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
	const connectedFile = testInfo.outputPath("created-and-connected.GRAPH.json");
	await (await connectedExport).saveAs(connectedFile);
	const connected = JSON.parse(await readFile(connectedFile, "utf8"));
	const source = connected.nodes.find(({type}) => type === "input/uniform");
	const target = connected.nodes.find(({type}) => type === "output/fragcolor");
	expect(connected.properties.find(({name}) => name === "draft_color"))
		.toEqual({name: "draft_color", type: "vec4", value: [0.25, 0, 0, 1]});
	expect(connected.links.some(([, origin, , destination]) => origin === source.id && destination === target.id)).toBe(true);
	await page.evaluate(() => window.Editor.undo());

	await dragShaderSocket(page, "shader::output/fragcolor", 0);
	await connect.pressSequentially("glaze_color");
	await connect.press("Enter");
	expect(await connectionState()).toEqual({source: "glaze_color", count: 1});
	await page.evaluate(() => window.Editor.undo());
	expect(await connectionState()).toEqual({source: null, count: 0});
	await page.evaluate(() => window.Editor.redo());
	expect(await connectionState()).toEqual({source: "glaze_color", count: 1});

	const input = await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graph} = tab.material;
		const node = graph.findNodesByType("shader::input/uniform")[0];
		return {properties: node.properties, type: node.outputs[0].type};
	});
	expect(input).toEqual({properties: {name: "glaze_color", type: "vec4"}, type: "vec4"});
	expect(await previewColor(page)).toEqual(initialColor);

	await page.getByRole("button", {name: "Find Node", exact: true}).click();
	await search.pressSequentially("GLSL Snippet");
	await expect(results.getByText("GLSL Snippet", {exact: true})).toBeVisible();
	await search.press("Enter");
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {graph} = tab.material;
		const [snippet] = graph.findNodesByType("shader::utils/snippet");
		const [uniform] = graph.findNodesByType("shader::input/uniform");
		const [output] = graph.findNodesByType("shader::output/fragcolor");
		snippet.setProperty("type", "vec4");
		snippet.setProperty("code", "C = 0.5 * (A + u_glaze_color) /* u_unused_tint */");
		uniform.connect(0, snippet, 0);
		snippet.connect(0, output, 0);
	});

	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	const reset = page.getByRole("button", {name: "Reset glaze_color to graph default", exact: true});
	await reset.click();
	await expect(reset).toBeDisabled();
	await expect(currentRed).toHaveValue("0.25");
	expect(await previewColor(page)).toEqual([64, 0, 0, 255]);
	await page.evaluate(() => window.Editor.undo());
	await expect(reset).toBeEnabled();
	await expect(currentRed).toHaveValue("0.8");
	expect(await previewColor(page)).toEqual(initialColor);

	const rename = page.getByRole("button", {name: "Rename uniform glaze_color", exact: true});
	await rename.click();
	await expect(name).toBeFocused();
	await expect(name).toHaveValue("glaze_color");
	await name.fill("another_color");
	await page.getByRole("button", {name: "Cancel Rename", exact: true}).click();
	await expect(currentRed).toHaveValue("0.8");
	await rename.click();
	await name.fill("bad name");
	await name.press("Enter");
	expect(await name.evaluate((input) => input.validationMessage)).toContain("letters");
	await name.fill("coating_color");
	await name.press("Enter");
	const renamedRed = page.getByRole("spinbutton", {name: "coating_color.x", exact: true});
	const renamedDefault = page.getByRole("spinbutton", {name: "Default coating_color.x", exact: true});
	await expect(renamedRed).toHaveValue("0.8");
	await expect(renamedDefault).toHaveValue("0.25");
	await expect(currentRed).toHaveCount(0);
	expect(await previewColor(page)).toEqual(initialColor);
	await page.evaluate(() => window.Editor.undo());
	await expect(currentRed).toHaveValue("0.8");
	expect(await previewColor(page)).toEqual(initialColor);
	await page.evaluate(() => window.Editor.redo());
	await expect(renamedRed).toHaveValue("0.8");
	expect(await previewColor(page)).toEqual(initialColor);

	await expect(page.getByRole("button", {name: "Remove uniform coating_color", exact: true})).toHaveCount(0);
	await page.getByRole("button", {name: "Find references to coating_color", exact: true}).click();
	const canvas = page.locator(".shader-graph-editor canvas");
	await expect(canvas).toBeFocused();
	await expect.poll(() => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		return Object.values(tab.graphEditor.graphCanvas.selected_nodes).map(({type}) => type).sort();
	})).toEqual(["shader::input/uniform", "shader::utils/snippet"]);
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	await name.fill("unused_tint");
	await name.press("Enter");
	const unused = page.getByRole("spinbutton", {name: "unused_tint", exact: true});
	const unusedDefault = page.getByRole("spinbutton", {name: "Default unused_tint", exact: true});
	await unused.fill("0.75");
	await unused.press("Tab");
	await unusedDefault.fill("0.25");
	await unusedDefault.press("Tab");
	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.graphEditor);
	});
	await page.getByRole("button", {name: "Find Node", exact: true}).click();
	await search.pressSequentially("unused_tint");
	await expect(results.getByText("Uniform: unused_tint", {exact: true})).toBeVisible();
	await search.press("Enter");
	const openMaterial = () => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	await openMaterial();
	await page.getByRole("button", {name: "Find references to unused_tint", exact: true}).click();
	await canvas.press("Delete");
	await openMaterial();
	await page.getByRole("button", {name: "Remove uniform unused_tint", exact: true}).click();
	await expect(unused).toHaveCount(0);
	expect(await previewColor(page)).toEqual(initialColor);
	await page.evaluate(() => window.Editor.undo());
	await expect(unused).toHaveValue("0.75");
	await expect(unusedDefault).toHaveValue("0.25");
	await page.evaluate(() => window.Editor.redo());
	await expect(unused).toHaveCount(0);

	await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.graphEditor);
	});

	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph"}).click();
	const graphFile = testInfo.outputPath("authored-uniform.GRAPH.json");
	await (await exporting).saveAs(graphFile);
	const graph = JSON.parse(await readFile(graphFile, "utf8"));
	expect(graph.properties).toEqual([{name: "coating_color", type: "vec4", value: [0.25, 0, 0, 1]}]);
	expect(graph.nodes.find(({type}) => type === "input/uniform").properties.name).toBe("coating_color");
	expect(graph.nodes.find(({type}) => type === "utils/snippet").properties.code).toBe("C = 0.5 * (A + u_coating_color) /* u_unused_tint */");
	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("uniforms.isp", false, true, true));
	const project = await readFile(await (await saving).path(), "utf8");
	const saved = JSON.parse(project).materials.find(({name}) => name === "Shader Graph");
	expect(saved.graph.properties).toEqual(graph.properties);
	expect(saved.uniforms.u_coating_color.value).toEqual([0.8, 0.2, 0.1, 1]);
	expect(saved.uniforms.u_glaze_color).toBeUndefined();
	expect(saved.uniforms.u_unused_tint).toBeUndefined();

	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "uniforms.isp"), false), project);
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	expect(await previewColor(page)).toEqual(initialColor);
});

for (const example of [
	{name: "legacy-material", label: "Authored material graph", id: 1, type: "const/const", output: 2, upstream: 1, property: "value", value: [0.1, 0.8, 0.2, 1]},
	{name: "uv-heat-tint", label: "UV heat tint", id: 3, type: "math/remap", output: 6, upstream: 5, property: "max_value2", value: 0.35, gradient: true},
	{name: "painted-tiles", label: "Painted tiles", id: 4, type: "input/uniform", output: 7, upstream: 6, property: "red_level", value: 0.74, texture: "painted-tiles", sampler: "tile_texture", initial: 0.22},
	{name: "ridged-ceramic", label: "Ridged ceramic", id: 2, type: "input/uniform", output: 8, upstream: 7, property: "normal_strength", value: 0, texture: "ceramic-ridges-normal", sampler: "ridge_normal", initial: 1, lit: true},
	{name: "copper-finish", label: "Copper Finish", id: 2, type: "input/uniform", output: 6, upstream: 5, property: "surface_metallic", value: 1, initial: 0, pbr: true},
	{name: "procedural-glaze", label: "Procedural Glaze", id: 3, type: "utils/snippet", output: 4, upstream: 3, property: "code", value: "C = vec4(A, 0.62, 1.0 - A, 1.0)", procedural: true},
	{name: "geometry-tint", label: "Geometry Tint", id: 4, type: "utils/snippet", output: 6, upstream: 5, property: "code", value: "C = vec4(abs(A).bgr * B.rgb, 1.0)", attributes: true}
])
{
	test(`imports, edits and reopens ${example.name}`, example.texture || example.pbr ? {tag: "@shader-parity"} : {}, async ({page}, testInfo) =>
	{
		const fixture = fileURLToPath(new URL(`../harness/${example.name}.GRAPH.json`, import.meta.url));
		const {gradient = false, texture = false, pbr = false, procedural = false, attributes = false} = example;
		const surfaceSamples = gradient || texture;
		await page.addInitScript(() =>
		{
			window.editorAlerts = [];
			window.alert = (message) => window.editorAlerts.push(message);
		});
		await page.goto("/");
		await page.waitForFunction(() => window.Editor?.program);
		if (texture)
		{
			const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
			await textureMenu.first().hover();
			await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
			const image = fileURLToPath(new URL(`../harness/${texture}.png`, import.meta.url));
			await page.locator('input[type="file"][accept="image/*"]').setInputFiles(image, {timeout: 10000});
			await page.waitForFunction((name) => Object.values(window.Editor.program.textures).some((item) => item.name === name && item.image.complete && item.image.naturalWidth === 64), texture);
		}
		await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
		const item = page.getByText("Shader Graph (.GRAPH.json)", {exact: true});
		await expect(item).toBeVisible();
		await item.locator("xpath=../..").dispatchEvent("click");
		await page.locator('input[type="file"][accept=".json"]').setInputFiles(fixture, {timeout: 10000});
		await expect.poll(() => page.evaluate((assetName) =>
		{
			return window.editorAlerts[0] ?? Object.values(window.Editor.program.materials).some(({name}) => name === assetName);
		}, example.name)).toBe(true);

		const asset = page.getByText(example.name, {exact: true}).first();
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
		const initial = await previewColor(page, false, surfaceSamples);
		if (example.name === "painted-tiles")
		{
			await dragShaderSocket(page, "shader::input/uniform", 0, {fromInput: false});
			const downstream = page.getByRole("combobox", {name: "Connect shader output"});
			await expect(downstream).toBeFocused();
			const downstreamChoices = page.locator(".litesearchbox .helper");
			await expect(downstreamChoices.getByText("Sample Texture 2D · uv (sampler2D)", {exact: true})).toHaveCount(0);
			await downstreamChoices.getByText("Sample Texture 2D · tex (sampler2D)", {exact: true}).click();
			const bindings = () => page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				return tab.material.graph.findNodesByType("shader::texture/sampler2D")
					.map((node) => node.getInputNode(0).properties.name);
			});
			expect(await bindings()).toEqual(["tile_texture", "tile_texture"]);
			expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
			await page.evaluate(() => window.Editor.undo());
			expect(await bindings()).toEqual(["tile_texture"]);
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.graph.findNodesByType("shader::texture/sampler2D")[0].disconnectInput(0);
			});
			await dragShaderSocket(page, "shader::texture/sampler2D", 0);
			const connect = page.getByRole("combobox", {name: "Connect shader input"});
			await expect(connect).toBeFocused();
			const results = page.locator(".litesearchbox .helper");
			await expect(results.getByText("Uniform: tile_texture", {exact: true})).toBeVisible();
			await expect(results.getByText("Uniform: red_level", {exact: true})).toHaveCount(0);
			await results.getByText("New Uniform…", {exact: true}).click();
			const types = page.getByRole("combobox", {name: "Uniform type"});
			await expect(types).toBeDisabled();
			await expect(types.locator("option")).toHaveText(["Texture 2D"]);
			await page.getByRole("button", {name: "Cancel", exact: true}).click();
			await dragShaderSocket(page, "shader::texture/sampler2D", 0);
			await connect.press("Enter");
			expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
			await page.evaluate(() => {window.Editor.undo(); window.Editor.undo();});
			expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);

			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				const {graphCanvas} = tab.graphEditor;
				const [compose] = tab.material.graph.findNodesByType("shader::const/vec3");
				compose.disconnectInput(0);
				graphCanvas.centerOnNode(compose);
			});
			await dragShaderSocket(page, "shader::const/vec3", 0);
			await expect(results.getByText("Sample Texture 2D · rgba (vec4)", {exact: true})).toHaveCount(0);
			await results.getByText("Sample Texture 2D · rgb (vec3)", {exact: true}).click();
			const newPort = await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				const {graph} = tab.material;
				const [compose] = graph.findNodesByType("shader::const/vec3");
				const link = graph.links[compose.inputs[0].link];
				tab.graphEditor.graphCanvas.centerOnNode(graph.getNodeById(link.origin_id));
				return link.origin_slot;
			});
			expect(newPort).toBe(1);
			await dragShaderSocket(page, "shader::texture/sampler2D", 0, {nodeIndex: -1});
			await results.getByText("Uniform: tile_texture", {exact: true}).click();
			expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.setUniform("red_level", 0.74);
			});
			const pickerExport = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
			await (await pickerExport).saveAs(testInfo.outputPath("picker-painted-tiles-tuned.GRAPH.json"));
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				const {graphEditor, material} = tab;
				const {graph} = material;
				// A fixed UV lets both studios compare the same texel with their own preview cameras.
				graph.transact("pinParityUV", () =>
				{
					graphEditor.addNode({type: "shader::const/const", properties: {type: "vec2", value: [0.25, 0.25]}}, [240, 500]);
					const uv = graph.findNodesByType("shader::const/const").at(-1);
					const sampler = graph.findNodesByType("shader::texture/sampler2D").at(-1);
					uv.connect(0, sampler, 1);
				});
			});
			const portableInitial = await previewColor(page);
			const portabilityDownload = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
			await (await portabilityDownload).saveAs(testInfo.outputPath("portable-painted-tiles.GRAPH.json"));
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.setUniform("red_level", 0.22);
			});
			const portableEdited = await previewColor(page);
			expect(portableEdited).not.toEqual(portableInitial);
			await copyFile(new URL("../harness/painted-tiles.png", import.meta.url), testInfo.outputPath("painted-tiles.png"));
			await writeFile(testInfo.outputPath("painted-tiles.material-case.json"), JSON.stringify({
				graph: "portable-painted-tiles.GRAPH.json",
				textures: {"fixtures/painted-tiles.png": "painted-tiles.png"},
				initial: portableInitial,
				edited: portableEdited,
				edit: {uniform: "red_level", value: 0.22}
			}, null, 2) + "\n");
			await page.evaluate(() => {window.Editor.undo(); window.Editor.undo(); window.Editor.undo(); window.Editor.undo();});
			expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
		}
		if (gradient) assertGradient(initial);
		else if (procedural)
		{
			expect(initial).toEqual([224, 61, 31, 255]);
			await page.waitForFunction(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				return !!tab?.graphEditor.workingGraph;
			});
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.graph.getNodeById(3).setProperty("code", "C = missing_glaze_color");
			});
			const status = page.locator(".shader-graph-editor [role=status]");
			const restore = page.getByRole("button", {name: "Restore Working Graph"});
			await expect(status).toContainText("missing_glaze_color");
			await restore.click();
			await expect(status).toBeHidden();
			await expect.poll(() => previewColor(page)).toEqual(initial);
			await page.evaluate(() => window.Editor.undo());
			await expect(status).toContainText("missing_glaze_color");
			await page.evaluate(() => window.Editor.redo());
			await expect(status).toBeHidden();
			await expect.poll(() => previewColor(page)).toEqual(initial);
			await page.evaluate((id) =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.graph.getNodeById(id).disconnectInput(0);
			}, example.output);
			await expect(status).toContainText("Connect a vec4");
			await restore.click();
			await expect(status).toBeHidden();
			await expect.poll(() => previewColor(page)).toEqual(initial);
		}
		else if (attributes)
		{
			expect(initial[1]).toBeLessThan(8);
			expect(initial[2]).toBeGreaterThan(245);
			await page.evaluate(() =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				const geometry = tab.mesh.geometry.toNonIndexed();
				const {count, constructor: Attribute} = geometry.getAttribute("position");
				const color = new Float32Array(count * 3);
				const uv = new Float32Array(count * 2);
				for (let i = 0; i < count; i++)
				{
					color.set([0.75, 0.5, 0.5], i * 3);
					uv.set([0.8, 0.0], i * 2);
				}
				geometry.setAttribute("color", new Attribute(color, 3));
				geometry.setAttribute("uv1", new Attribute(uv, 2));
				tab.mesh.geometry = geometry;
			});
			const withAttributes = await previewColor(page);
			expect(withAttributes[2]).toBeCloseTo(128, -1);
			expect(withAttributes[1] - initial[1]).toBeCloseTo(51, -1);
		}
		else if (!texture && !pbr) expect(initial).toEqual(initialColor);

		const structure = await page.evaluate(({id, property, value, output, texture, pbr, procedural}) =>
		{
			const {program, gui} = window.Editor;
			const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
			const {material, graphEditor} = tab;
			const mesh = tab.mesh.clone();
			mesh.name = "Shader Graph Pilot Mesh";
			program.children.find((object) => object.isScene).add(mesh);
			const node = graphEditor.graphCanvas.graph.getNodeById(id);
			if (procedural) material.graph.getNodeById(2).setProperty("func", "sin");
			else if (!texture && !pbr) node.setProperty(property, value);
			return {
				editsAttachedMaterial: graphEditor.graphCanvas.graph === material.graph,
				type: node.type,
				link: material.graph.getNodeById(output).getInputNode(0).id,
				label: material.graph.extra.label,
				palette: graphEditor.graphCanvas.getCanvasMenuOptions().find((option) => option?.content === "Add Shader Node").submenu.options.map(({content}) => content)
			};
		}, example);
		expect(structure).toEqual({editsAttachedMaterial: true, type: `shader::${example.type}`, link: example.upstream, label: example.label,
			palette: ["Mesh Attribute", "Uniform", "Sample Texture 2D", "Sample Cubemap", "Planar Reflection", "Constant", "Compose / Split vec2", "Compose / Split vec3", "Compose / Split vec4", "GLSL Function", "Remap", "Operation", "Noise", "Dither", "UV Transform", "Fractal Noise", "Voronoi", "HSV Adjust", "Triplanar Sample", "Time", "Scene Time", "Screen Coordinates", "Random", "Scene Camera", "Object Transform", "Discard", "GLSL Snippet", "Normal Map", "Lambert Lighting", "PBR Metallic/Roughness", "Fresnel", "Scene Lighting", "Scene Fog", "Vertex Offset", "Fragment Color"]});
		if (procedural)
		{
			expect(await previewColor(page)).toEqual([122, 61, 133, 255]);
			await page.evaluate(({id, property, value}) =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.graphEditor.graphCanvas.graph.getNodeById(id).setProperty(property, value);
			}, example);
		}
		let normalDisabled;
		let metallic;
		if (texture || pbr)
		{
			await page.evaluate(() => {
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.tab.selectTab(tab.general);
			});
			if (texture)
			{
				const texturePicker = page.getByRole("combobox", {name: example.sampler});
				await expect(texturePicker.locator("option:checked")).toHaveText(texture);
				if (!example.lit)
				{
					const resetTexture = page.getByRole("button", {name: "Reset " + example.sampler + " to graph default", exact: true});
					await expect(resetTexture).toBeDisabled();
					await texturePicker.selectOption({label: "None"});
					expect(await previewColor(page, false, surfaceSamples)).not.toEqual(initial);
					await resetTexture.click();
					await expect(resetTexture).toBeDisabled();
					await expect(texturePicker.locator("option:checked")).toHaveText(texture);
					expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);

					await page.getByRole("button", {name: "Rename uniform " + example.sampler, exact: true}).click();
					const uniformName = page.getByRole("textbox", {name: "Uniform name", exact: true});
					await uniformName.fill("paint_layer");
					await uniformName.press("Enter");
					const renamedTexture = page.getByRole("combobox", {name: "paint_layer", exact: true});
					await expect(renamedTexture.locator("option:checked")).toHaveText(texture);
					await expect(page.getByRole("textbox", {name: "Default paint_layer", exact: true}))
						.toHaveValue("fixtures/painted-tiles.png");
					expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
					await page.evaluate(() => window.Editor.undo());
					await expect(texturePicker.locator("option:checked")).toHaveText(texture);
					expect(await previewColor(page, false, surfaceSamples)).toEqual(initial);
				}
			}
			const uniform = page.getByRole("spinbutton", {name: example.property, exact: true});
			await expect(uniform).toHaveValue(String(example.initial));
			await uniform.fill(String(example.value));
			await uniform.press("Tab");
			if (pbr)
			{
				expect(initial[0] > initial[1] && initial[1] > initial[2] && initial[3] === 255,
					`Expected a copper-colored dielectric coating: ${initial}`).toBe(true);
				metallic = await previewColor(page);
				expect(metallic[0] - initial[0] > 15 && metallic[0] * initial[2] > initial[0] * metallic[2] && metallic[3] === 255,
					`Metallic should tint the specular peak: ${initial} → ${metallic}`).toBe(true);
				const roughness = page.getByRole("spinbutton", {name: "surface_roughness", exact: true});
				await expect(roughness).toHaveValue("0.6");
				await roughness.fill("0.9");
				await roughness.press("Tab");
			}
			if (example.lit)
			{
				normalDisabled = await previewColor(page, false, surfaceSamples);
				expect(normalDisabled.some((pixel, i) => Math.abs(pixel[0] - initial[i][0]) > 15),
					`The normal map must affect the render: ${initial} vs ${normalDisabled}`).toBe(true);
				const direction = page.getByRole("spinbutton", {name: "light_direction.z", exact: true});
				await direction.fill("-0.76");
				await direction.press("Tab");
			}
		}
		const edited = await previewColor(page, false, surfaceSamples);
		if (gradient)
		{
			assertGradient(edited);
			edited.forEach((pixel, i) => expect(initial[i][0] - pixel[0]).toBeGreaterThan(10));
		}
		else if (example.lit)
		{
			expect(edited.some((pixel, i) => normalDisabled[i][0] - pixel[0] > 30),
				`The light edit must affect the render: ${normalDisabled} vs ${edited}`).toBe(true);
			expect(edited.every((pixel) => pixel[0] >= 35 && pixel[3] === 255)).toBe(true);
		}
		else if (texture)
		{
			expect(Math.abs(initial[0][1] - initial[1][1])).toBeGreaterThan(20);
			for (let i = 0; i < edited.length; i++)
			{
				expect(Math.abs(initial[i][0] - 56)).toBeLessThanOrEqual(2);
				expect(Math.abs(edited[i][0] - 189)).toBeLessThanOrEqual(2);
				expect(edited[i].slice(1)).toEqual(initial[i].slice(1));
			}
		}
		else if (pbr)
		{
			expect(metallic[0] - edited[0] > 40 && edited[0] > 5 && edited[3] === 255,
				`Roughness should lower the specular peak: ${metallic} → ${edited}`).toBe(true);
			const metallicControl = page.getByRole("spinbutton", {name: "surface_metallic", exact: true});
			const roughnessControl = page.getByRole("spinbutton", {name: "surface_roughness", exact: true});
			await page.evaluate(() => window.Editor.undo());
			await expect(metallicControl).toHaveValue("1");
			await expect(roughnessControl).toHaveValue("0.6");
			expect(await previewColor(page)).toEqual(metallic);
			await page.evaluate(() => window.Editor.undo());
			await expect(metallicControl).toHaveValue("0");
			expect(await previewColor(page)).toEqual(initial);
			await page.evaluate(() => window.Editor.redo());
			await expect(metallicControl).toHaveValue("1");
			expect(await previewColor(page)).toEqual(metallic);
			await page.evaluate(() => window.Editor.redo());
			await expect(roughnessControl).toHaveValue("0.9");
			expect(await previewColor(page)).toEqual(edited);
		}
		else if (procedural) expect(edited).toEqual([122, 158, 133, 255]);
		else if (attributes)
		{
			expect(edited[0]).toBeCloseTo(191, -1);
			expect(edited[1] - initial[1]).toBeCloseTo(51, -1);
			expect(edited[2]).toBeLessThan(8);
		}
		else expect(edited).toEqual(editedColor);

		let variantPixels;
		const variantAsset = page.getByText("painted-tiles*", {exact: true}).filter({visible: true}).first();
		if (example.name === "painted-tiles")
		{
			await asset.locator("..").click({button: "right"});
			await page.getByText("Duplicate", {exact: true}).filter({visible: true}).locator("xpath=../..").click();
			await variantAsset.locator("..").dblclick();
			await expect.poll(() => previewColor(page, false, true)).toEqual(edited);
			const variantState = await page.evaluate(() =>
			{
				const materials = Object.values(window.Editor.program.materials);
				const original = materials.find(({name}) => name === "painted-tiles");
				const variant = materials.find(({name}) => name === "painted-tiles*");
				variant.setUniform("red_level", 0.42);
				variant.graph.getNodeById(6).setProperty("w", 0.5);
				return {
					separateGraph: original.graph !== variant.graph,
					sharedTexture: variant.uniforms.u_tile_texture.value === original.uniforms.u_tile_texture.value,
					originalRed: original.uniforms.u_red_level.value,
					originalAlpha: original.graph.getNodeById(6).properties.w
				};
			});
			expect(variantState).toEqual({separateGraph: true, sharedTexture: true, originalRed: 0.74, originalAlpha: 1});
			variantPixels = await previewColor(page, false, true);
			expect(variantPixels).not.toEqual(edited);

			await page.evaluate(() =>
			{
				window.confirm = () => true;
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.tab.selectTab(tab.general);
			});
			const picker = page.getByRole("combobox", {name: "tile_texture", exact: true});
			await expect(picker.locator("option:checked")).toHaveText("painted-tiles");
			const textureAsset = page.locator('[draggable="true"]')
				.filter({has: page.getByText("painted-tiles", {exact: true})})
				.filter({has: page.locator('img[src$="/icons/misc/texture.png"]')});
			await expect(textureAsset).toHaveCount(1);
			await textureAsset.dispatchEvent("contextmenu", {clientX: 160, clientY: 160});
			const removeTexture = page.getByText("Delete", {exact: true}).filter({visible: true}).locator("xpath=../..");
			await expect(removeTexture).toBeVisible();
			await removeTexture.dispatchEvent("click");
			await expect(picker.locator("option:checked")).toHaveText("None");
			await expect(picker.getByRole("option", {name: "painted-tiles", exact: true})).toHaveCount(0);
			expect(await previewColor(page, false, true)).not.toEqual(variantPixels);
			const removedDownload = page.waitForEvent("download");
			await page.evaluate(() => window.Editor.saveProgram("unbound-painted-tiles.isp", false, true, true));
			const removed = JSON.parse(await readFile(await (await removedDownload).path(), "utf8"));
			expect(removed.textures.some(({name}) => name === "painted-tiles")).toBe(false);
			for (const name of ["painted-tiles", "painted-tiles*"])
			{
				const material = removed.materials.find((asset) => asset.name === name);
				expect(material.uniforms.u_tile_texture.value).toBeNull();
				expect(material.graph.properties.find(({name}) => name === "tile_texture").value).toBe("fixtures/painted-tiles.png");
			}
			await page.evaluate(() => window.Editor.undo());
			await expect(picker.locator("option:checked")).toHaveText("painted-tiles");
			expect(await previewColor(page, false, true)).toEqual(variantPixels);
			await page.evaluate(() => window.Editor.redo());
			await expect(picker.locator("option:checked")).toHaveText("None");
			await page.evaluate(() => window.Editor.undo());
			await expect(picker.locator("option:checked")).toHaveText("painted-tiles");
			await asset.locator("..").dblclick();
			expect(await previewColor(page, false, true)).toEqual(edited);
		}

		const download = page.waitForEvent("download", {timeout: 10000});
		await page.evaluate(() => window.Editor.saveProgram("shader-graph-pilot.isp", false, true, true));
		const project = await readFile(await (await download).path(), "utf8");
		const savedProject = JSON.parse(project);
		const savedMaterial = savedProject.materials.find(({name}) => name === example.name);
		expect(savedMaterial.type).toBe("ShaderGraphMaterial");
		if (texture || pbr)
		{
			expect(savedMaterial.uniforms[`u_${example.property}`].value).toBe(example.value);
			expect(savedMaterial.graph.properties.find(({name}) => name === example.property).value).toBe(example.initial);
		}
		if (texture)
		{
			if (example.lit) expect(savedMaterial.uniforms.u_light_direction.value).toEqual([0.65, 0, -0.76]);
			const binding = savedMaterial.uniforms[`u_${example.sampler}`];
			expect(binding.type).toBe("t");
			const savedTexture = savedProject.textures.find(({uuid}) => uuid === binding.value);
			expect(savedTexture.name).toBe(texture);
			const savedImage = savedProject.images.find(({uuid}) => uuid === savedTexture.image);
			const sourceImage = await readFile(new URL(`../harness/${texture}.png`, import.meta.url));
			expect(savedImage.data).toBe(`data:image/png;base64,${sourceImage.toString("base64")}`);
		}
		else if (pbr)
		{
			expect(savedMaterial.uniforms.u_surface_roughness.value).toBe(0.9);
			expect(savedMaterial.graph.properties.find(({name}) => name === "surface_roughness").value).toBe(0.6);
		}
		else expect(savedMaterial.graph.nodes.find(({id}) => id === example.id).properties[example.property]).toEqual(example.value);
		if (procedural) expect(savedMaterial.graph.nodes.find(({id}) => id === 2).properties.func).toBe("sin");
		expect(savedMaterial.fragmentShader).toBeUndefined();

		await page.evaluate(() => {window.onbeforeunload = null;});
		await page.reload();
		await page.waitForFunction(() => window.Editor?.program);
		await page.evaluate((data) => window.Editor.loadProgram(new File([data], "shader-graph-pilot.isp"), false), project);
		await expect.poll(() => page.evaluate(() =>
		{
			return {loaded: !!window.Editor.program.getObjectByName("Shader Graph Pilot Mesh"), alerts: window.editorAlerts};
		})).toEqual({loaded: true, alerts: ["Project loaded"]});
		expect(await page.evaluate(() =>
		{
			const {program} = window.Editor;
			const mesh = program.getObjectByName("Shader Graph Pilot Mesh");
			return mesh.material === program.materials[mesh.material.uuid] && mesh.material.type === "ShaderGraphMaterial";
		})).toBe(true);
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
		if (!attributes) await expect.poll(() => previewColor(page, false, surfaceSamples)).toEqual(edited);
		await expect.poll(() => previewColor(page, true, surfaceSamples)).toEqual(edited);
		if (example.name === "painted-tiles")
		{
			const variant = savedProject.materials.find(({name}) => name === "painted-tiles*");
			expect(variant.uniforms.u_tile_texture).toEqual(savedMaterial.uniforms.u_tile_texture);
			expect(variant.uniforms.u_red_level.value).toBe(0.42);
			expect(variant.graph.nodes.find(({id}) => id === 6).properties.w).toBe(0.5);
			await variantAsset.locator("..").dblclick();
			await expect.poll(() => previewColor(page, false, true)).toEqual(variantPixels);
			await asset.locator("..").dblclick();
			const exporting = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
			const tuned = await exporting;
			const tunedPath = testInfo.outputPath(tuned.suggestedFilename());
			await tuned.saveAs(tunedPath);
			expect(tuned.suggestedFilename()).toBe("painted-tiles-tuned.GRAPH.json");
			const graph = JSON.parse(await readFile(tunedPath, "utf8"));
			expect(graph.properties).toEqual([
				{name: "tile_texture", type: "texture", value: "fixtures/painted-tiles.png"},
				{name: "red_level", type: "float", value: 0.74}
			]);
			await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
			await item.locator("xpath=../..").dispatchEvent("click");
			await page.locator('input[type="file"][accept=".json"]').setInputFiles(tunedPath);
			await page.getByText("painted-tiles-tuned", {exact: true}).filter({visible: true}).first().locator("..").dblclick();
			await expect.poll(() => previewColor(page, false, true)).toEqual(edited);

			const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
			await textureMenu.first().hover();
			await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
			await page.locator('input[type="file"][accept="image/*"]').setInputFiles(
				fileURLToPath(new URL("../harness/ceramic-ridges-normal.png", import.meta.url)));
			await page.waitForFunction(() => Object.values(window.Editor.program.textures).some((texture) =>
				texture.name === "ceramic-ridges-normal" && texture.image.naturalWidth === 64));
			await page.evaluate(() =>
			{
				const {program, gui} = window.Editor;
				const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.setUniform("tile_texture", Object.values(program.textures).find(({name}) => name === "ceramic-ridges-normal"));
			});
			expect(await previewColor(page, false, true)).not.toEqual(edited);
			const alternateExporting = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
			const alternate = JSON.parse(await readFile(await (await alternateExporting).path(), "utf8"));
			expect(alternate.properties.find(({name}) => name === "tile_texture").value).toBe("ceramic-ridges-normal.png");

			const copied = await page.evaluate(() =>
			{
				const {Editor} = window;
				const mesh = Editor.program.getObjectByName("Shader Graph Pilot Mesh");
				const second = mesh.clone();
				second.name = "Shader Graph Pilot Mesh copy";
				mesh.parent.add(second);
				Editor.selectObject(mesh);
				Editor.addToSelection(second);
				Editor.copyObject();
				const [data] = JSON.parse(Editor.clipboard.get("text"));
				const material = data.materials.find(({uuid}) => uuid === data.object.material);
				const texture = data.textures.find(({uuid}) => uuid === material.uniforms.u_tile_texture.value);
				const image = data.images.find(({uuid}) => uuid === texture.image);
				Editor.createNewProgram();
				return {material: material.uuid, texture: texture.uuid, image: image.uuid, imageData: image.data};
			});
			expect(copied.imageData).toBe(savedProject.images.find(({uuid}) => uuid === copied.image).data);
			const registered = () => page.evaluate(({material, texture, image}) =>
			{
				const {program} = window.Editor;
				const meshes = [];
				program.traverse((mesh) =>
				{
					if (mesh.isMesh && mesh.name.startsWith("Shader Graph Pilot Mesh")) meshes.push(mesh);
				});
				return {
					meshes: meshes.length,
					material: !!program.materials[material],
					texture: !!program.textures[texture],
					image: !!program.images[image],
					shared: meshes.length > 0 && meshes.every((mesh) =>
					{
						const bound = mesh.material.uniforms.u_tile_texture.value;
						return !!bound && mesh.material === program.materials[material] &&
							bound === program.textures[texture] && bound.sourceImage === program.images[image];
					})
				};
			}, copied);
			const empty = {meshes: 0, material: false, texture: false, image: false, shared: false};
			const pasted = {meshes: 2, material: true, texture: true, image: true, shared: true};
			expect(await registered()).toEqual(empty);
			const alerts = await page.evaluate(() =>
			{
				const count = window.editorAlerts.length;
				window.Editor.pasteObject();
				return window.editorAlerts.slice(count);
			});
			expect(alerts).toEqual([]);
			await expect.poll(registered).toEqual(pasted);
			await page.evaluate(() => window.Editor.undo());
			expect(await registered()).toEqual(empty);
			await page.evaluate(() => window.Editor.redo());
			expect(await registered()).toEqual(pasted);
			await asset.locator("..").dblclick();
			await expect.poll(() => previewColor(page, true, true)).toEqual(edited);

			const movedDownload = page.waitForEvent("download");
			await page.evaluate(() => window.Editor.saveProgram("moved-painted-tiles.isp", false, true, true));
			const moved = await readFile(await (await movedDownload).path(), "utf8");
			await page.evaluate((data) => window.Editor.loadProgram(new File([data], "moved-painted-tiles.isp"), false), moved);
			await expect.poll(registered).toEqual(pasted);
			await asset.locator("..").dblclick();
			await expect.poll(() => previewColor(page, true, true)).toEqual(edited);

			await page.evaluate((id) =>
			{
				const {Editor} = window;
				Editor.program.materials[id].setUniform("red_level", 0.31);
				Editor.pasteObject();
			}, copied.material);
			expect(await registered()).toEqual({...pasted, meshes: 4});
			expect(await page.evaluate((id) => window.Editor.program.materials[id].uniforms.u_red_level.value, copied.material)).toBe(0.31);
			const repeatedPixels = await previewColor(page, true, true);
			expect(repeatedPixels[0][0]).toBeCloseTo(79, -1);
			expect(repeatedPixels.map((pixel) => pixel.slice(1))).toEqual(edited.map((pixel) => pixel.slice(1)));
			await page.evaluate(() => window.Editor.undo());
			expect(await registered()).toEqual(pasted);
			await page.evaluate(() => window.Editor.redo());
			expect(await registered()).toEqual({...pasted, meshes: 4});
		}
		if (example.lit)
		{
			const cubePreview = page.getByRole("combobox").filter({
				has: page.getByRole("option", {name: "Cube", exact: true})
			});
			await cubePreview.selectOption({label: "Cube"});
			const setLighting = (strength, z) => page.evaluate(({strength, z}) =>
			{
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.material.setUniform("normal_strength", strength);
				tab.material.setUniform("light_direction", [0.65, 0, z]);
			}, {strength, z});
			await setLighting(1, 0.76);
			const normalMapInitial = await previewColor(page);
			await setLighting(0, 0.76);
			const normalMapDisabled = await previewColor(page);
			await setLighting(0, -0.76);
			const normalMapEdited = await previewColor(page);
			expect(new Set([normalMapInitial[0], normalMapDisabled[0], normalMapEdited[0]]).size).toBe(3);
			const exporting = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Graph", exact: true}).click();
			await (await exporting).saveAs(testInfo.outputPath("portable-ridged-ceramic.GRAPH.json"));
			await copyFile(new URL("../harness/ceramic-ridges-normal.png", import.meta.url),
				testInfo.outputPath("ceramic-ridges-normal.png"));
			await writeFile(testInfo.outputPath("ridged-ceramic.material-case.json"), JSON.stringify({
				graph: "portable-ridged-ceramic.GRAPH.json",
				view: "front",
				textures: {"fixtures/ceramic-ridges-normal.png": "ceramic-ridges-normal.png"},
				initial: normalMapInitial,
				edits: [
					{uniform: "normal_strength", value: example.value, pixels: normalMapDisabled},
					{uniform: "light_direction", value: [0.65, 0, -0.76], pixels: normalMapEdited}
				]
			}, null, 2) + "\n");
		}
		if (pbr)
		{
			const exporting = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Graph", exact: true}).click();
			const exportedPath = testInfo.outputPath("portable-copper-finish.GRAPH.json");
			await (await exporting).saveAs(exportedPath);
			const exported = JSON.parse(await readFile(exportedPath, "utf8"));
			expect(exported.properties.find(({name}) => name === "surface_metallic").value).toBe(0);
			expect(exported.properties.find(({name}) => name === "surface_roughness").value).toBe(0.6);
			await writeFile(testInfo.outputPath("copper-finish.material-case.json"), JSON.stringify({
				graph: "portable-copper-finish.GRAPH.json",
				view: "front",
				initial,
				edits: [
					{uniform: "surface_metallic", value: example.value, pixels: metallic},
					{uniform: "surface_roughness", value: 0.9, pixels: edited}
				]
			}, null, 2) + "\n");
			const tuning = page.waitForEvent("download");
			await page.getByRole("button", {name: "Export Tuned Graph", exact: true}).click();
			const tunedPath = testInfo.outputPath("portable-copper-finish-tuned.GRAPH.json");
			await (await tuning).saveAs(tunedPath);
			const tuned = JSON.parse(await readFile(tunedPath, "utf8"));
			expect(tuned.properties.find(({name}) => name === "surface_metallic").value).toBe(1);
			expect(tuned.properties.find(({name}) => name === "surface_roughness").value).toBe(0.9);
			await writeFile(testInfo.outputPath("copper-finish-tuned.material-case.json"), JSON.stringify({
				graph: "portable-copper-finish-tuned.GRAPH.json",
				view: "front",
				initial: edited,
				edits: [
					{uniform: "surface_roughness", value: 0.6, pixels: metallic},
					{uniform: "surface_metallic", value: example.initial, pixels: initial}
				]
			}, null, 2) + "\n");
			await testInfo.attach("pbr-copper-finish-pixels", {
				body: JSON.stringify({initial, metallic, edited, reopened: await previewColor(page, true)}),
				contentType: "application/json"
			});
			await page.evaluate(() => {
				const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
				tab.tab.selectTab(tab.general);
			});
			await expect(page.getByRole("spinbutton", {name: "surface_metallic", exact: true})).toHaveValue("1");
			await expect(page.getByRole("spinbutton", {name: "surface_roughness", exact: true})).toHaveValue("0.9");
		}
	});
}

function assertGradient(pixels)
{
	for (const [, green, blue, alpha] of pixels)
	{
		expect(Math.abs(green - 64)).toBeLessThanOrEqual(2);
		expect(Math.abs(blue - 153)).toBeLessThanOrEqual(2);
		expect(alpha).toBe(255);
	}
	expect(Math.abs(pixels[0][0] - pixels[1][0])).toBeGreaterThan(4);
}

test("samples a cubemap directly in a shader material and reopens the scene binding", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "environment-swatch";
	const texture = "compass-cross-CUBECROSSL";
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
	await textureMenu.first().hover();
	await page.getByText("Import Cubemap Cross", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
		name: texture + ".png", mimeType: "image/png",
		buffer: await readFile(new URL("../harness/compass-cross.png", import.meta.url))
	});
	const textureId = await (await page.waitForFunction((name) => Object.values(window.Editor.program.textures)
		.find((entry) => entry.name === name && entry.isCubeTexture)?.uuid, texture)).jsonValue();
	const save = async () =>
	{
		const saving = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("environment-swatch.isp", false, true, true));
		return JSON.parse(await readFile(await (await saving).path(), "utf8"));
	};
	const load = (project) => page.evaluate((data) =>
		window.Editor.loadProgram(new File([JSON.stringify(data)], "environment-swatch.isp"), false), project);
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(
		new URL("../harness/environment-swatch.GRAPH.json", import.meta.url)));
	const asset = page.getByText(name, {exact: true}).first();
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	const initial = [30, 200, 210, 255];
	await expect.poll(() => previewColor(page)).toEqual(initial);
	const exportGraph = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exportGraph).saveAs(testInfo.outputPath("portable-environment-swatch.GRAPH.json"));

	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	await page.evaluate(() =>
	{
		const {Editor} = window;
		const tab = [].concat(Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.general);
	});
	const picker = page.getByRole("combobox", {name: "environment", exact: true});
	await expect(picker.locator("option:checked")).toHaveText(texture);
	await expect(picker.locator("option")).toHaveText(["None", texture]);
	await page.getByRole("spinbutton", {name: "look_direction.x", exact: true}).fill("0");
	await page.getByRole("spinbutton", {name: "look_direction.y", exact: true}).fill("1");
	await page.getByRole("spinbutton", {name: "look_direction.y", exact: true}).press("Tab");
	const edited = [250, 204, 40, 255];
	await expect.poll(() => previewColor(page, "box")).toEqual(edited);

	const saved = await save();
	const material = saved.materials.find((entry) => entry.name === name);
	expect(material.uniforms.u_environment.value).toBe(textureId);
	expect(material.uniforms.u_look_direction.value).toEqual([0, 1, 0]);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await load(saved);
	await asset.locator("..").dblclick();
	await expect.poll(() => previewColor(page, "box")).toEqual(edited);

	await copyFile(new URL("../harness/compass-cross.png", import.meta.url), testInfo.outputPath("compass-cross.png"));
	await writeFile(testInfo.outputPath("environment-swatch.material-case.json"), JSON.stringify({
		graph: "portable-environment-swatch.GRAPH.json",
		textures: {["fixtures/" + texture + ".png"]: "compass-cross.png"},
		initial, edited, edit: {uniform: "look_direction", value: [0, 1, 0]}
	}, null, 2) + "\n");
});

test("renders a camera-driven glaze and reopens the edited graph", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "view-angle-glaze";
	const fixture = new URL("../harness/view-angle-glaze.GRAPH.json", import.meta.url);
	const graph = JSON.parse(await readFile(fixture, "utf8"));
	const editedCode = graph.nodes[1].properties.code.replace("0.18 +", "0.4 +");
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(fixture));
	const asset = page.getByText(name, {exact: true}).first();
	const open = async () =>
	{
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
		await page.getByRole("combobox").filter({has: page.getByRole("option", {name: "Cube", exact: true})})
			.selectOption({label: "Cube"});
	};
	await open();
	const previewState = () => page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		return {eye: tab.camera.position.toArray(), distance: tab.camera.position.length(),
			model: tab.interactive.quaternion.toArray()};
	});
	const preview = page.locator(".shader-material-preview canvas");
	const mode = page.getByRole("combobox", {name: "Preview drag"});
	const reset = page.getByRole("button", {name: "Reset view"});
	const drag = async (changed) =>
	{
		const {x, y, width, height} = await preview.boundingBox();
		await page.mouse.move(x + width * 0.3, y + height * 0.5);
		await page.mouse.down();
		try
		{
			await page.mouse.move(x + width * 0.65, y + height * 0.5, {steps: 10});
			await expect.poll(changed).toBe(true);
		}
		finally
		{
			await page.mouse.up();
		}
	};
	const initial = [46, 115, 122, 255];
	await expect.poll(() => previewColor(page)).toEqual(initial);
	const front = await previewState();
	await expect(mode.locator("option:checked")).toHaveText("Rotate model");
	await drag(async () => Math.abs((await previewState()).model[1]) > 0.15);
	expect((await previewState()).eye).toEqual(front.eye);
	await reset.click();
	expect(await previewState()).toEqual(front);

	await mode.selectOption({label: "Orbit camera"});
	await drag(async () => Math.abs((await previewState()).eye[0]) > 0.5);
	expect((await previewState()).model).toEqual(front.model);
	const angled = await previewColor(page);
	expect(angled[0]).toBeGreaterThan(initial[0]);
	expect(angled[1]).toBeLessThan(initial[1]);
	expect(angled[2]).toBeGreaterThan(initial[2]);
	await page.mouse.wheel(0, -180);
	await expect.poll(async () => (await previewState()).distance).toBeLessThan(front.distance - 0.1);
	await reset.click();
	expect(await previewState()).toEqual(front);
	await expect.poll(() => previewColor(page)).toEqual(initial);

	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exporting).saveAs(testInfo.outputPath("portable-view-angle-glaze.GRAPH.json"));
	await page.evaluate((code) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.material.graph.getNodeById(2).setProperty("code", code);
	}, editedCode);
	const edited = [102, 115, 122, 255];
	await expect.poll(() => previewColor(page)).toEqual(edited);
	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("view-angle-glaze.isp", false, true, true));
	const project = await readFile(await (await saving).path(), "utf8");
	const savedMaterial = JSON.parse(project).materials.find((material) => material.name === name);
	expect(savedMaterial.uniforms).toEqual({});
	expect(savedMaterial.graph.nodes.find(({id}) => id === 2).properties.code).toBe(editedCode);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((json) => window.Editor.loadProgram(new File([json], "view-angle-glaze.isp"), false), project);
	await open();
	await expect.poll(() => previewColor(page, "box")).toEqual(edited);

	await writeFile(testInfo.outputPath("view-angle-glaze.material-case.json"), JSON.stringify({
		graph: "portable-view-angle-glaze.GRAPH.json", view: "front", initial, edited,
		edit: {node: 2, property: "code", value: editedCode}
	}, null, 2) + "\n");
});

test("shades translated, scaled and instanced meshes and reopens the shared transform material", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "transform-finish";
	const fixture = new URL("../harness/transform-finish.GRAPH.json", import.meta.url);
	const graph = JSON.parse(await readFile(fixture, "utf8"));
	const editedCode = graph.nodes[2].properties.code.replace("0.2 +", "0.4 +");
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(fixture));
	const asset = page.getByText(name, {exact: true}).first();
	const open = async () =>
	{
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	};
	await open();
	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exporting).saveAs(testInfo.outputPath("portable-transform-finish.GRAPH.json"));
	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const transform = {position: [0.25, 0, 0], scale: [2, 1, 0.5]};
	const move = (transform) => page.evaluate(({position, scale}) =>
	{
		const mesh = window.Editor.program.getObjectByName("box");
		mesh.position.fromArray(position);
		mesh.scale.fromArray(scale);
	}, transform);
	await move({position: [0, 0, 0], scale: [1, 1, 1]});
	await expect.poll(() => previewColor(page, "box")).toEqual([51, 116, 102, 255]);
	await move(transform);
	const initial = [83, 56, 166, 255];
	await expect.poll(() => previewColor(page, "box")).toEqual(initial);
	await page.evaluate((code) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.material.graph.getNodeById(3).setProperty("code", code);
	}, editedCode);
	const edited = [134, 56, 166, 255];
	await expect.poll(() => previewColor(page, "box")).toEqual(edited);

	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("transform-finish.isp", false, true, true));
	const project = JSON.parse(await readFile(await (await saving).path(), "utf8"));
	const scene = project.object.children.find(({type}) => type === "Scene");
	const savedMaterial = project.materials.find((material) => material.name === name);
	expect(savedMaterial.uniforms).toEqual({});

	const examples = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2);
	examples.name = "Transform Finish instances";
	const instances = [
		{position: [-0.4, 0, 0], scale: [0.5, 1, 0.5], pixel: [51, 116, 166, 255]},
		{position: [0.4, 0, 0], scale: [0.5, 1, 1], pixel: [153, 140, 102, 255]}
	];
	for (const [index, {position, scale}] of instances.entries())
	{
		examples.setMatrixAt(index, new Matrix4().makeScale(...scale).setPosition(...position));
	}
	const instancedData = examples.toJSON();
	project.geometries.push(...instancedData.geometries);
	scene.children.push({...instancedData.object, material: savedMaterial.uuid});
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((json) => window.Editor.loadProgram(new File([JSON.stringify(json)], "transform-finish.isp"), false), project);
	await open();
	await expect.poll(() => previewColor(page, "box")).toEqual(edited);
	await expect.poll(() => previewColor(page, examples.name, true)).toEqual(instances.map(({pixel}) => pixel));

	await writeFile(testInfo.outputPath("transform-finish.material-case.json"), JSON.stringify({
		graph: "portable-transform-finish.GRAPH.json", view: "front", transform, instances, initial, edited,
		edit: {node: 3, property: "code", value: editedCode}
	}, null, 2) + "\n");
});

test("compiles mixed GLSL signatures and reopens the shared band material", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "band-finish";
	const fixture = new URL("../harness/band-finish.GRAPH.json", import.meta.url);
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(fixture));
	const asset = page.getByText(name, {exact: true}).first();
	const open = async () =>
	{
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	};
	await open();
	const slots = await page.evaluate(() =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const node = tab.material.graph.getNodeById(4);
		const initial = node.inputs.map(({name, link}) => [name, link]);
		node.setProperty("func", "smoothstep");
		const smooth = node.inputs.map(({name}) => name);
		node.setProperty("func", "step");
		return {initial, smooth, restored: node.inputs.map(({name, link}) => [name, link]),
			choices: node.widgets.find(({name}) => name === "func").options.values,
			legacy: tab.material.graph.getNodeById(18).inputs.map(({name, link}) => [name, link])};
	});
	expect(slots.initial).toEqual([["edge", 1], ["value", 2]]);
	expect(slots.smooth).toEqual(["edge 0", "edge 1", "value"]);
	expect(slots.restored).toEqual(slots.initial);
	expect(slots.choices).toEqual(expect.arrayContaining(["atan", "atan2", "refract", "round"]));
	expect(slots.legacy.map(([name]) => name)).toEqual(["edge", "unused legacy input", "value"]);
	expect(slots.legacy.every(([, link]) => Number.isInteger(link))).toBe(true);
	const initial = [159, 149, 97, 255];
	await expect.poll(() => previewColor(page)).toEqual(initial);
	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exporting).saveAs(testInfo.outputPath("portable-band-finish.GRAPH.json"));

	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const edits = [
		{node: 1, property: "value", value: 0.65, pixels: [32, 0, 97, 255]},
		{node: 12, property: "value", value: 1, pixels: [32, 0, 173, 255]}
	];
	for (const {node, property, value, pixels} of edits)
	{
		await page.evaluate(({node, property, value}) =>
		{
			const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
			tab.material.graph.getNodeById(node).setProperty(property, value);
		}, {node, property, value});
		await expect.poll(() => previewColor(page, "box")).toEqual(pixels);
	}
	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("band-finish.isp", false, true, true));
	const project = await readFile(await (await saving).path(), "utf8");
	const saved = JSON.parse(project).materials.find((material) => material.name === name);
	expect(saved.graph.nodes.find(({id}) => id === 4).inputs.map(({name}) => name)).toEqual(["edge", "value"]);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((json) => window.Editor.loadProgram(new File([json], "band-finish.isp"), false), project);
	await open();
	await expect.poll(() => previewColor(page, "box")).toEqual(edits.at(-1).pixels);

	await writeFile(testInfo.outputPath("band-finish.material-case.json"), JSON.stringify({
		graph: "portable-band-finish.GRAPH.json", initial, edits
	}, null, 2) + "\n");
});

test("renders viewport-relative coordinates at different sizes and reopens the edited grid", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "viewport-grid";
	const fixture = new URL("../harness/viewport-grid.GRAPH.json", import.meta.url);
	const graph = JSON.parse(await readFile(fixture, "utf8"));
	const code = graph.nodes[1].properties.code.replace("0.15 +", "0.35 +");
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(fixture));
	const asset = page.getByText(name, {exact: true}).first();
	const open = async () =>
	{
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	};
	await open();
	const capture = (rect, ratio, width, height, bindMesh = false) => page.evaluate(({rect, ratio, width, height, bindMesh}) =>
	{
		const {gui, program} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {renderer} = tab.canvas;
		const size = renderer.getSize(tab.canvas.size.clone());
		const previousRatio = renderer.getPixelRatio();
		const previousViewport = renderer.getViewport({copy: ({x, y, z, w}) => [x, y, z, w]});
		const scene = bindMesh ? new tab.scene.constructor() : tab.scene;
		if (bindMesh) scene.add(program.getObjectByName("box").clone());
		const [x, y, w, h] = rect;
		try
		{
			renderer.setPixelRatio(ratio);
			renderer.setSize(width, height, false);
			renderer.setViewport(x * width, y * height, w * width, h * height);
			renderer.clear();
			renderer.render(scene, tab.camera);
			const gl = renderer.getContext();
			const pixel = new Uint8Array(4);
			gl.readPixels(Math.floor((x + w / 2) * gl.drawingBufferWidth),
				Math.floor((y + h / 2) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return Array.from(pixel);
		}
		finally
		{
			renderer.setPixelRatio(previousRatio);
			renderer.setSize(size.x, size.y, false);
			renderer.setViewport(...previousViewport);
		}
	}, {rect, ratio, width, height, bindMesh});
	const viewport = [0.25, 0.25, 0.5, 0.5];
	const initial = [153, 153, 115, 255];
	const edited = [153, 153, 166, 255];
	const viewportChecks = [
		{rect: [0, 0, 1, 1], pixel: [153, 153, 38, 255]},
		{rect: [0.125, 0.25, 0.5, 0.25], pixel: [153, 153, 134, 255]}
	];
	await expect.poll(() => capture(viewport, 1, 320, 240)).toEqual(initial);
	await expect.poll(() => capture(viewport, 2, 400, 320)).toEqual(initial);
	for (const {rect, pixel} of viewportChecks) await expect.poll(() => capture(rect, 2, 320, 240)).toEqual(pixel);
	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exporting).saveAs(testInfo.outputPath("portable-viewport-grid.GRAPH.json"));
	await page.evaluate((code) =>
	{
		const tab = [].concat(window.Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.material.graph.getNodeById(2).setProperty("code", code);
	}, code);
	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	await expect.poll(() => capture(viewport, 1, 320, 240, true)).toEqual(edited);
	const saving = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("viewport-grid.isp", false, true, true));
	const project = await readFile(await (await saving).path(), "utf8");
	expect(JSON.parse(project).materials.find((entry) => entry.name === name).uniforms).toEqual({});
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((json) => window.Editor.loadProgram(new File([json], "viewport-grid.isp"), false), project);
	await open();
	await expect.poll(() => capture(viewport, 2, 400, 320, true)).toEqual(edited);

	await writeFile(testInfo.outputPath("viewport-grid.material-case.json"), JSON.stringify({
		graph: "portable-viewport-grid.GRAPH.json", viewport, viewportChecks, initial, edited,
		edit: {node: 2, property: "code", value: code}
	}, null, 2) + "\n");
});

test("preserves shader texture sampling across projects and in the standalone player", async ({page}, testInfo) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	const textureMenu = page.getByText("Texture", {exact: true}).filter({visible: true});
	await textureMenu.first().hover();
	await textureMenu.last().locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept="image/*"]').setInputFiles(
		fileURLToPath(new URL("../harness/painted-tiles.png", import.meta.url)));
	await page.waitForFunction(() => Object.values(window.Editor.program.textures).some((texture) =>
		texture.name === "painted-tiles" && texture.image.naturalWidth > 0));
	await page.evaluate(() =>
	{
		const texture = Object.values(window.Editor.program.textures).find(({name}) => name === "painted-tiles");
		texture.generateMipmaps = false;
		texture.minFilter = texture.magFilter;
		texture.channel = 1;
		texture.needsUpdate = true;
	});

	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(
		fileURLToPath(new URL("../harness/painted-tiles.GRAPH.json", import.meta.url)));
	const materialAsset = page.getByText("painted-tiles", {exact: true}).filter({visible: true}).first();
	await materialAsset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	const dataPixels = await previewColor(page, false, true);

	const textureAsset = page.locator('[draggable="true"]')
		.filter({has: page.getByText("painted-tiles", {exact: true})})
		.filter({has: page.locator('img[src$="/icons/misc/texture.png"]')});
	await textureAsset.dblclick();
	const colorSpace = page.getByRole("combobox", {name: "Texture color space"});
	await expect(colorSpace.locator("option:checked")).toHaveText("Data (no conversion)");
	await colorSpace.selectOption({label: "sRGB"});
	await page.evaluate(() => window.Editor.undo());
	await expect(colorSpace.locator("option:checked")).toHaveText("Data (no conversion)");
	await page.evaluate(() => window.Editor.redo());
	await expect(colorSpace.locator("option:checked")).toHaveText("sRGB");
	await materialAsset.locator("..").dblclick();
	const mesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await mesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const colorPixels = await previewColor(page, false, true);
	expect(colorPixels[0][1]).toBeLessThan(dataPixels[0][1] - 20);
	expect(colorPixels[1][2]).toBeLessThan(dataPixels[1][2] - 20);
	expect(colorPixels.map(([red, , , alpha]) => [red, alpha])).toEqual(dataPixels.map(([red, , , alpha]) => [red, alpha]));

	const download = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("texture-sampling.isp", false, true, true));
	const project = await readFile(await (await download).path(), "utf8");
	const settings = {colorSpace: "srgb", generateMipmaps: false, channel: 1};
	expect(JSON.parse(project).textures.find(({name}) => name === "painted-tiles")).toMatchObject(settings);
	const verifySampling = async (meshName) =>
	{
		await materialAsset.locator("..").dblclick();
		await expect.poll(() => page.evaluate((name) =>
		{
			const {program} = window.Editor;
			const mesh = program.getObjectByName(name);
			const texture = mesh?.material.uniforms?.u_tile_texture?.value;
			if (!texture || texture !== program.textures[texture.uuid] || !texture.image.naturalWidth) return null;
			const {colorSpace, generateMipmaps, channel} = texture;
			return {colorSpace, generateMipmaps, channel};
		}, meshName)).toEqual(settings);
		await expect.poll(() => previewColor(page, false, true)).toEqual(colorPixels);
	};
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "texture-sampling.isp"), false), project);
	await verifySampling("box");

	await page.evaluate(() =>
	{
		const {Editor} = window;
		const mesh = Editor.program.getObjectByName("box");
		mesh.name = "Sampling Transfer";
		Editor.copyObject(mesh);
		Editor.createNewProgram();
		Editor.pasteObject();
	});
	await verifySampling("Sampling Transfer");

	await page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const mesh = program.getObjectByName("Sampling Transfer");
		const scene = mesh.parent;
		for (const child of scene.children) child.visible = child === mesh;
		mesh.geometry = tab.mesh.geometry;
		const camera = new scene.defaultCamera.constructor(tab.camera.fov, tab.camera.aspect, tab.camera.near, tab.camera.far);
		camera.position.copy(tab.camera.position);
		camera.quaternion.copy(tab.camera.quaternion);
		camera.updateMatrixWorld(true);
		scene.defaultCamera = camera;
		window.prompt = () => "painted-tiles-player";
	});
	await page.getByText("File", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Publish", {exact: true}).filter({visible: true}).hover();
	const publishing = page.waitForEvent("download");
	await page.getByText("Web", {exact: true}).filter({visible: true}).locator("xpath=../..").dispatchEvent("click");
	const exported = await publishing;
	expect(exported.suggestedFilename()).toBe("painted-tiles-player.zip");
	const archivePath = testInfo.outputPath(exported.suggestedFilename());
	await exported.saveAs(archivePath);
	const archive = await JSZip.loadAsync(await readFile(archivePath));
	expect(Object.keys(archive.files).sort()).toEqual([
		"app.nsp", "ar.png", "fullscreen.png", "index.html", "logo.png", "nunu.min.js", "nunu.min.js.LICENSE.txt", "vr.png"
	]);

	const base = "/shader-export/";
	const unexpected = [];
	const contentTypes = {html: "text/html", js: "text/javascript", png: "image/png", nsp: "application/octet-stream"};
	await page.route("**/*", async (route) =>
	{
		const {pathname} = new URL(route.request().url());
		if (pathname === "/favicon.ico") return route.fulfill({status: 204});
		const name = pathname.startsWith(base) ? pathname.slice(base.length) : "";
		const file = archive.file(name);
		if (!file)
		{
			unexpected.push(route.request().url());
			return route.abort();
		}
		return route.fulfill({body: await file.async("nodebuffer"), contentType: contentTypes[name.split(".").pop()]});
	});
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.goto(base + "index.html");
	await page.waitForFunction(() =>
	{
		const mesh = window.app?.program?.getObjectByName("Sampling Transfer");
		return mesh?.material.uniforms?.u_tile_texture?.value?.image.naturalWidth > 0;
	});
	const playback = await page.evaluate(() =>
	{
		const {app} = window;
		app.pause();
		app.update();
		const mesh = app.program.getObjectByName("Sampling Transfer");
		const texture = mesh.material.uniforms.u_tile_texture.value;
		const {colorSpace, generateMipmaps, channel} = texture;
		const gl = app.renderer.getContext();
		const pixels = [-0.09, 0.09].map((offset) =>
		{
			const pixel = new Uint8Array(4);
			const x = (gl.drawingBufferWidth >> 1) + Math.round(offset * gl.drawingBufferHeight);
			gl.readPixels(x, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return Array.from(pixel);
		});
		return {pixels, type: mesh.material.type, settings: {colorSpace, generateMipmaps, channel}};
	});
	expect(playback.type).toBe("ShaderGraphMaterial");
	expect(playback.settings).toEqual(settings);
	for (let sample = 0; sample < colorPixels.length; sample++)
	{
		playback.pixels[sample].forEach((value, channel) => expect(Math.abs(value - colorPixels[sample][channel])).toBeLessThanOrEqual(2));
	}
	expect(unexpected).toEqual([]);
});

test("resumes animated shader textures after delete, undo, and project reopen", async ({page}) =>
{
	await page.addInitScript(() => {window.alert = () => {}; window.confirm = () => true;});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const textureMenu = () => page.getByText("Texture", {exact: true}).filter({visible: true}).first();
	for (const [option, file, name, mimeType] of [
		["Texture", "../../source/theme-docs/assets/img/spinner.gif", "shader-undo-gif.gif", "image/gif"],
		["Video Texture", "../../source/files/default.webm", "shader-undo-video.webm", "video/webm"]
	])
	{
		await textureMenu().hover();
		await page.getByText(option, {exact: true}).filter({visible: true}).last().locator("xpath=../..").dispatchEvent("click");
		await page.locator(`input[type="file"][accept="${mimeType.split("/")[0]}/*"]`).setInputFiles({
			name, mimeType, buffer: await readFile(new URL(file, import.meta.url))
		});
		await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	}
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(new URL("../harness/painted-tiles.GRAPH.json", import.meta.url)));
	await page.getByText("painted-tiles", {exact: true}).filter({visible: true}).first().locator("..").dblclick();
	await page.waitForFunction(() =>
	{
		const names = Object.values(window.Editor.program.textures).map(({name}) => name);
		return names.includes("shader-undo-gif") && names.includes("shader-undo-video");
	});
	await page.evaluate(() =>
	{
		const {program, gui} = window.Editor;
		const textures = Object.values(program.textures);
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		window.animatedTextures = {
			gif: textures.find(({name}) => name === "shader-undo-gif"),
			video: textures.find(({name}) => name === "shader-undo-video")
		};
		tab.tab.selectTab(tab.general);
	});
	const picker = page.getByRole("combobox", {name: "tile_texture", exact: true});
	const remove = async (name) =>
	{
		const asset = page.locator('[draggable="true"]')
			.filter({has: page.getByText(name, {exact: true})})
			.filter({has: page.locator('img[src$="/icons/misc/texture.png"]')});
		await expect(asset).toHaveCount(1);
		await asset.dispatchEvent("contextmenu", {clientX: 160, clientY: 160});
		await page.getByText("Delete", {exact: true}).filter({visible: true}).locator("xpath=../..").dispatchEvent("click");
		await expect(picker.locator("option:checked")).toHaveText("None");
	};

	await picker.selectOption({label: "shader-undo-gif"});
	await page.waitForFunction(() => window.animatedTextures.gif.image.naturalWidth > 0);
	const gifVersion = () => page.evaluate(() => window.animatedTextures.gif.version);
	const animating = await gifVersion();
	await expect.poll(gifVersion).toBeGreaterThan(animating);
	await remove("shader-undo-gif");
	const stopped = await gifVersion();
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	expect(await gifVersion()).toBe(stopped);
	await page.evaluate(() => window.Editor.undo());
	await expect(picker.locator("option:checked")).toHaveText("shader-undo-gif");
	await expect.poll(gifVersion).toBeGreaterThan(stopped);

	await picker.selectOption({label: "shader-undo-video"});
	await page.waitForFunction(() => window.animatedTextures.video.image.readyState >= 2);
	await page.evaluate(async () =>
	{
		const {video} = window.animatedTextures;
		video.setAutoPlay(false);
		video.setLoop(false);
		video.setPlaybackRate(0.75);
		video.setVolume(0.4);
		video.image.muted = true;
		video.pause();
		const seeked = new Promise((resolve) => video.image.addEventListener("seeked", resolve, {once: true}));
		video.setTime(1.25);
		await seeked;
		await new Promise((resolve) => requestAnimationFrame(resolve));
	});
	await expect.poll(async () => (await previewColor(page, false, true))[0][1]).toBeGreaterThan(20);
	const frame = await previewColor(page, false, true);
	await remove("shader-undo-video");
	expect(await page.evaluate(() => window.animatedTextures.video.image.getAttribute("src"))).toBeNull();
	expect(await previewColor(page, false, true)).not.toEqual(frame);
	await page.evaluate(() => window.Editor.undo());
	await expect(picker.locator("option:checked")).toHaveText("shader-undo-video");
	await page.waitForFunction(() =>
	{
		const {image} = window.animatedTextures.video;
		return image.readyState >= 2 && !image.seeking && Math.abs(image.currentTime - 1.25) < 0.05;
	});
	expect(await page.evaluate(() => window.animatedTextures.video.image.paused)).toBe(true);
	expect(await page.evaluate(() => window.animatedTextures.video.image.playbackRate)).toBe(0.75);
	await expect.poll(() => previewColor(page, false, true)).toEqual(frame);

	await page.evaluate(() => window.animatedTextures.video.image.play());
	await page.waitForFunction(() => window.animatedTextures.video.image.currentTime > 1.35);
	await remove("shader-undo-video");
	await page.evaluate(() => {window.Editor.undo(); window.Editor.redo(); window.Editor.undo();});
	await expect(picker.locator("option:checked")).toHaveText("shader-undo-video");
	await page.waitForFunction(() =>
	{
		const {image} = window.animatedTextures.video;
		return !image.paused && image.readyState >= 2 && image.currentTime > 1.4;
	});

	await page.evaluate(() =>
	{
		const {Editor} = window;
		Editor.selectObject(Editor.program.getObjectByName("box"));
		const tab = [].concat(Editor.gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		tab.tab.selectTab(tab.graphEditor);
	});
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const download = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("video-shader.isp", false, true, true));
	const project = await readFile(await (await download).path(), "utf8");
	const saved = JSON.parse(project);
	const texture = saved.textures.find(({name}) => name === "shader-undo-video");
	const material = saved.materials.find(({name}) => name === "painted-tiles");
	const video = saved.videos.find(({uuid}) => uuid === texture.video);
	const source = await readFile(new URL("../../source/files/default.webm", import.meta.url));
	expect(video.data).toBe("data:video/webm;base64," + source.toString("base64"));
	expect(texture).toMatchObject({category: "Video", autoplay: false, loop: false, playbackRate: 0.75, volume: 0.4});
	expect(material.uniforms.u_tile_texture.value).toBe(texture.uuid);

	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "video-shader.isp"), false), project);
	const verifyLoadedVideo = async (meshName) =>
	{
		await page.getByText("painted-tiles", {exact: true}).filter({visible: true}).first().locator("..").dblclick();
		await page.waitForFunction(({meshName, materialId, textureId, videoId}) =>
		{
			const {program} = window.Editor;
			const texture = program.textures[textureId];
			const material = program.materials[materialId];
			return texture && texture.image.readyState >= 2 && texture.video === program.videos[videoId] &&
				program.getObjectByName(meshName).material === material && material.uniforms.u_tile_texture.value === texture;
		}, {meshName, materialId: material.uuid, textureId: texture.uuid, videoId: video.uuid});
		const playback = await page.evaluate(async (id) =>
		{
			const texture = window.Editor.program.textures[id];
			const seeked = new Promise((resolve) => texture.image.addEventListener("seeked", resolve, {once: true}));
			texture.setTime(1.25);
			await seeked;
			const {paused, loop, playbackRate, volume} = texture.image;
			return {paused, loop, playbackRate, volume};
		}, texture.uuid);
		expect(playback).toEqual({paused: true, loop: false, playbackRate: 0.75, volume: 0.4});
		await expect.poll(() => previewColor(page, false, true)).toEqual(frame);
	};
	await verifyLoadedVideo("box");
	await page.evaluate(() =>
	{
		const {Editor} = window;
		const mesh = Editor.program.getObjectByName("box");
		mesh.name = "Video Shader Transfer";
		Editor.copyObject(mesh);
		Editor.createNewProgram();
		Editor.pasteObject();
	});
	await verifyLoadedVideo("Video Shader Transfer");
});

test("renders animated screen-printed enamel with shader operations and cutouts after reopening", {tag: "@shader-parity"}, async ({page}, testInfo) =>
{
	const name = "screen-printed-enamel";
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(new URL(
		"../harness/screen-printed-enamel.GRAPH.json", import.meta.url)));
	const asset = page.getByText(name, {exact: true}).first();
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	const sceneMesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await sceneMesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();

	const capture = (time, random) => page.evaluate(({time, random}) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const mesh = program.getObjectByName("box");
		if (mesh.material !== tab.material) throw new Error("The graph material should be assigned to the project mesh");
		const {renderer} = tab.canvas;
		const scene = new tab.scene.constructor();
		scene.add(mesh.clone());
		const now = performance.now, rand = Math.random;
		performance.now = () => time;
		Math.random = () => random;
		try
		{
			renderer.clear();
			renderer.render(scene, tab.camera);
			const gl = renderer.getContext();
			const pixels = new Uint8Array(8 * 8 * 4);
			gl.readPixels((gl.drawingBufferWidth >> 1) - 4, (gl.drawingBufferHeight >> 1) - 4, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
			const green = Math.round(time / 2000 * 255), blue = Math.round(random * 255);
			const reds = [];
			for (let i = 0; i < pixels.length; i += 4)
				if (Math.abs(pixels[i + 1] - green) <= 1 && Math.abs(pixels[i + 2] - blue) <= 1)
					reds.push(pixels[i]);
			return {covered: reds.length, green, blue, reds, error: mesh.material.shaderError};
		}
		finally
		{
			performance.now = now;
			Math.random = rand;
		}
	}, {time, random});
	const initial = await capture(500, 0.375);
	const animated = await capture(900, 0.625);
	expect(initial).toMatchObject({covered: 32, green: 64, blue: 96, error: ""});
	expect(animated).toMatchObject({covered: 32, green: 115, blue: 159, error: ""});
	expect(new Set(initial.reds).size).toBeGreaterThan(1);
	const exporting = page.waitForEvent("download");
	await page.getByRole("button", {name: "Export Graph", exact: true}).click();
	await (await exporting).saveAs(testInfo.outputPath("portable-screen-printed-enamel.GRAPH.json"));
	await page.evaluate(() =>
	{
		const {graph} = window.Editor.program.getObjectByName("box").material;
		graph.getNodeById(9).setProperty("value", 0.25);
	});
	const coverageEdited = await capture(500, 0.375);
	expect(coverageEdited).toMatchObject({covered: 16, error: ""});
	const frame = ({covered, green, blue}, time, random) => ({covered, time, random, match: [green, blue]});
	await writeFile(testInfo.outputPath("screen-printed-enamel.material-case.json"), JSON.stringify({
		graph: "portable-screen-printed-enamel.GRAPH.json",
		view: "front",
		sample: "coverage",
		initial: frame(initial, 500, 0.375),
		frames: [frame(animated, 900, 0.625)],
		edits: [{node: 9, property: "value", value: 0.25, pixels: frame(coverageEdited, 500, 0.375)}]
	}, null, 2) + "\n");
	await page.evaluate(() =>
	{
		const {graph} = window.Editor.program.getObjectByName("box").material;
		graph.getNodeById(5).setProperty("type", "rand");
	});
	const edited = await capture(500, 0.375);
	expect(edited).toMatchObject({covered: 16, error: ""});
	expect(new Set(edited.reds).size).toBeGreaterThan(2);
	const save = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("screen-printed-enamel.isp", false, true, true));
	const project = await readFile(await (await save).path(), "utf8");
	const saved = JSON.parse(project).materials.find((material) => material.name === name);
	expect(Object.keys(saved.uniforms)).toEqual([]);
	expect(saved.graph.nodes.find(({id}) => id === 9).properties.value).toBe(0.25);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate((data) => window.Editor.loadProgram(new File([data], "screen-printed-enamel.isp"), false), project);
	await asset.locator("..").dblclick();
	await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	const reopened = await capture(500, 0.375);
	expect(reopened).toEqual(edited);
	await testInfo.attach("screen-printed-enamel-evidence", {
		body: JSON.stringify({initial, animated, edited, reopened}), contentType: "application/json"
	});
});

for (const name of ["perforated-screen", "animated-screen", "shifted-panel", "clockwork-panel", "viewport-mask"])
test(`casts and reopens the ${name} shader shadow on a real receiver`,
	name !== "perforated-screen" ? {tag: "@shader-parity"} : {}, async ({page}, testInfo) =>
{
	const animated = name === "animated-screen";
	const shifted = name === "shifted-panel";
	const clockwork = name === "clockwork-panel";
	const viewportMask = name === "viewport-mask";
	const displaced = shifted || clockwork;
	const paired = animated || displaced || viewportMask;
	const uniform = displaced ? {name: "offset_x", type: "float", value: 0.9} : {name: "opening", type: "float", value: 0.5};
	const edit = displaced ? -0.9 : viewportMask ? 0.65 : 0.75;
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.getObjectByName("box"));
	await page.getByText("Import", {exact: true}).filter({visible: true}).first().hover();
	await page.getByText("Shader Graph (.GRAPH.json)", {exact: true}).locator("xpath=../..").dispatchEvent("click");
	await page.locator('input[type="file"][accept=".json"]').setInputFiles(fileURLToPath(new URL(
		`../harness/${name}.GRAPH.json`, import.meta.url)));
	const asset = page.getByText(name, {exact: true}).first();
	await asset.locator("..").dblclick();
	const sceneMesh = page.getByText("box", {exact: true}).and(page.locator("span")).filter({visible: true});
	await sceneMesh.locator("..").click();
	await page.getByRole("button", {name: "Apply to Selection"}).click();
	const download = async () =>
	{
		const save = page.waitForEvent("download");
		await page.evaluate(() => window.Editor.saveProgram("perforated-shadow.isp", false, true, true));
		return JSON.parse(await readFile(await (await save).path(), "utf8"));
	};
	const data = await download();
	const scene = data.object.children.find(({type}) => type === "Scene");
	const caster = scene.children.find(({name}) => name === "box");
	for (const object of scene.children) object.visible = object === caster;
	const plane = new PlaneGeometry(2, 2);
	data.geometries.push(plane.toJSON());
	Object.assign(caster, {geometry: plane.uuid, matrix: new Matrix4().toArray(), castShadow: true, receiveShadow: false, layers: 2});
	const receiver = new Mesh(new PlaneGeometry(3, 3), new MeshLambertMaterial({color: 0xffffff}));
	receiver.name = "Shadow receiver";
	receiver.position.z = -1;
	receiver.receiveShadow = true;
	receiver.updateMatrix();
	const receiverData = receiver.toJSON();
	data.geometries.push(...receiverData.geometries);
	data.materials.push(...receiverData.materials);
	scene.children.push({...receiverData.object, visible: true});
	const view = new OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.5, 10);
	view.name = "Shadow viewer";
	view.position.z = 4;
	view.updateMatrix();
	scene.children.push({...view.toJSON().object, visible: true, size: 3, aspect: 1, mode: 1});
	scene.cameras = [view.uuid];
	const sun = new DirectionalLight(0xffffff, 2);
	const point = new PointLight(0xffffff, 40, 10, 2);
	sun.name = "Screen sun";
	point.name = "Screen point";
	for (const light of [sun, point])
	{
		light.position.set(0, 0, 4);
		light.castShadow = true;
		light.updateMatrix();
		scene.children.push({...light.toJSON().object, visible: light === sun,
			shadow: {bias: 0, radius: 1, mapSize: {x: 128, y: 128},
				camera: {near: 0.5, far: 10, left: -2, right: 2, top: 2, bottom: -2}}});
	}
	Object.assign(data.object.rendererConfig, {shadows: true, shadowsAutoUpdate: true});
	const reopen = async (project) =>
	{
		await page.evaluate((json) => window.Editor.loadProgram(new File([JSON.stringify(json)], "perforated-shadow.isp"), false), project);
		await page.waitForFunction(() => window.Editor?.program?.getObjectByName("Shadow receiver"));
		await asset.locator("..").dblclick();
		await expect(page.locator(".shader-graph-editor canvas")).toBeVisible();
	};
	await reopen(data);
	const capture = (lightName = sun.name, time = 150, random = 0.5, sceneTime = clockwork ? 0.25 : undefined) => page.evaluate(
		({lightName, animated, shifted, paired, time, random, sceneTime}) =>
	{
		const {program, gui} = window.Editor;
		const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
		const {renderer} = tab.canvas;
		const caster = program.getObjectByName("box");
		const camera = program.getObjectByName("Shadow viewer");
		const receiver = program.getObjectByName("Shadow receiver");
		const scene = receiver.parent;
		const previousTime = scene.elapsedTime;
		for (const name of ["Screen sun", "Screen point"])
		{
			const light = program.getObjectByName(name);
			light.visible = name === lightName;
			light.shadow.camera.layers.enable(1);
		}
		Object.assign(camera, {left: -1.5, right: 1.5, top: 1.5, bottom: -1.5});
		camera.updateProjectionMatrix();
		caster.material.shadowSide = 0;
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.autoUpdate = true;
		const gl = renderer.getContext();
		const pixelAt = (x, y, color) =>
		{
			const column = Math.floor((0.5 + x / 3) * gl.drawingBufferWidth);
			const row = Math.floor((0.5 + y / 3) * gl.drawingBufferHeight);
			const pixel = new Uint8Array(4);
			gl.readPixels(column, row, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return color ? pixel[1] - pixel[0] : pixel[0];
		};
		const sample = (color) => [-0.75, -0.25, 0.25, 0.75].map((x) => pixelAt(x, 0, color));
		const now = performance.now, rand = Math.random, afterShadow = caster.onAfterShadow;
		const cameraLayers = camera.layers.mask;
		if (animated || sceneTime !== undefined)
		{
			performance.now = () => time;
			Math.random = () => random;
		}
		try
		{
			if (sceneTime !== undefined)
			{
				// The editor fixture has not entered play mode, which normally attaches these.
				const sceneProgram = scene.program;
				const canvas = scene.canvas;
				const mouse = program.mouse;
				scene.program = program;
				scene.canvas = canvas || renderer.domElement;
				program.mouse = mouse || tab.mouse;
				try
				{
					scene.elapsedTime = 0;
					scene.update(sceneTime);
				}
				finally
				{
					scene.program = sceneProgram;
					scene.canvas = canvas;
					program.mouse = mouse;
				}
			}
			renderer.clear();
			renderer.render(receiver.parent, camera);
			const shadow = sample(false);
			if (!paired) return shadow;

			camera.layers.enable(1);
			let drewShadow = false;
			caster.onAfterShadow = (...args) =>
			{
				afterShadow.apply(caster, args);
				drewShadow = true;
				// A second animation sample would close the opening before the color pass.
				if (animated)
				{
					performance.now = () => 925;
					Math.random = () => 0.99;
				}
				if (sceneTime !== undefined) scene.elapsedTime = sceneTime + 0.5;
			};
			renderer.clear();
			renderer.render(receiver.parent, camera);
			if (!drewShadow) throw new Error("The caster did not render into the shadow map");
			const shape = shifted ? [-0.75, 0.75].map(y => pixelAt(-0.1, y, true)) : undefined;
			return {shadow, color: sample(true), shape};
		}
		finally
		{
			performance.now = now;
			Math.random = rand;
			caster.onAfterShadow = afterShadow;
			camera.layers.mask = cameraLayers;
			scene.elapsedTime = previousTime;
		}
	}, {lightName, animated, shifted, paired, time, random, sceneTime});
	const shadowOf = (sample) => paired ? sample.shadow : sample;
	const coverage = (shadow) =>
	{
		const lit = Math.max(...shadow);
		return shadow.map((value) => lit - value > 20);
	};
	const expectPattern = (sample, wide) =>
	{
		const shadow = shadowOf(sample);
		if (viewportMask)
		{
			const expected = [true, true, wide, false];
			expect(coverage(shadow)).toEqual(expected);
			expect(sample.color).toEqual(expected.map(visible => visible ? 97 : 0));
			return;
		}
		if (displaced)
		{
			expect(coverage(shadow)).toEqual([wide, wide, !wide, !wide]);
			const color = clockwork ? 20 : 97;
			expect(sample.color).toEqual(wide ? [color, color, 0, 0] : [0, 0, color, color]);
			return;
		}
		const boundary = wide ? 2 : 1;
		expect(shadow[boundary] - shadow[boundary + 1], JSON.stringify(sample)).toBeGreaterThan(20);
		if (animated) expect(sample.color.map((value) => value > 30)).toEqual([false, false, !wide, true]);
	};

	const initial = await capture();
	expectPattern(initial, false);
	if (shifted)
	{
		expect(initial.shape).toEqual([97, 0]);
		const editCode = (code) => page.evaluate((code) =>
		{
			const {gui} = window.Editor;
			const tab = [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor);
			const snippet = tab.material.graph.getNodeById(3);
			const previous = snippet.properties.code;
			snippet.setProperty("code", code);
			return previous;
		}, code);
		const compileError = () => page.evaluate(() =>
		{
			const {gui} = window.Editor;
			return [].concat(gui.tab.getActiveTab()).find((item) => item?.graphEditor).material.compileError;
		});
		const workingCode = await editCode("C = undefined_vertex_offset");
		await previewColor(page);
		await expect.poll(compileError).toContain("undefined_vertex_offset");
		await editCode(workingCode);
		await previewColor(page);
		await expect.poll(compileError).toBe("");
		expect(await capture()).toEqual(initial);
	}
	let animation;
	let sceneFrames;
	if (animated)
	{
		const timeChanged = await capture(sun.name, 400);
		const randomLow = await capture(sun.name, 240, 0.125);
		const randomHigh = await capture(sun.name, 240, 0.875);
		expectPattern(timeChanged, true);
		expectPattern(randomLow, false);
		expectPattern(randomHigh, true);
		animation = {timeChanged, randomLow, randomHigh};
	}
	if (clockwork)
	{
		const held = await capture(sun.name, 925, 0.99, 0.25);
		expect(held).toEqual(initial);
		const advanced = await capture(sun.name, 150, 0.5, 0.75);
		expect(coverage(advanced.shadow)).toEqual([true, false, false, false]);
		expect(advanced.color).toEqual([61, 0, 0, 0]);
		sceneFrames = [held, advanced];
	}
	if (paired)
	{
		const exporting = page.waitForEvent("download");
		await page.getByRole("button", {name: "Export Graph", exact: true}).click();
		await (await exporting).saveAs(testInfo.outputPath(`portable-${name}.GRAPH.json`));
	}
	await page.evaluate(({name, edit}) => window.Editor.program.getObjectByName("box").material.setUniform(name, edit),
		{name: uniform.name, edit});
	const edited = await capture();
	expectPattern(edited, true);
	const project = await download();
	const material = project.materials.find((entry) => entry.name === name);
	expect(material.graph.properties).toEqual([uniform]);
	expect(material.uniforms["u_" + uniform.name].value).toBe(edit);
	expect(Object.keys(material.uniforms)).toEqual(["u_" + uniform.name]);
	await page.evaluate(() => {window.onbeforeunload = null;});
	await page.reload();
	await page.waitForFunction(() => window.Editor?.program);
	await reopen(project);
	const reopened = await capture();
	expect(reopened).toEqual(edited);
	if (paired)
	{
		const frame = ({shadow, color}, time, random, sceneTime) => ({time, random, sceneTime, shadow: coverage(shadow), color});
		const frames = animated ? [
			frame(animation.timeChanged, 400, 0.5),
			frame(animation.randomLow, 240, 0.125),
			frame(animation.randomHigh, 240, 0.875)
		] : clockwork ? [frame(sceneFrames[0], 925, 0.99, 0.25), frame(sceneFrames[1], 150, 0.5, 0.75)] : [];
		const sceneTime = clockwork ? 0.25 : undefined;
		await writeFile(testInfo.outputPath(`${name}.material-case.json`), JSON.stringify({
			graph: `portable-${name}.GRAPH.json`,
			sample: "shadow",
			initial: frame(initial, 150, 0.5, sceneTime),
			frames,
			edits: [{uniform: uniform.name, value: edit, pixels: frame(edited, 150, 0.5, sceneTime)}]
		}, null, 2) + "\n");
	}
	let pointLight;
	if (!viewportMask)
	{
		pointLight = await capture(point.name);
		const pointShadow = shadowOf(pointLight);
		if (displaced) expect(pointShadow[3] - pointShadow[0], JSON.stringify(pointLight)).toBeGreaterThan(10);
		else expect(pointShadow[2] - pointShadow[3], JSON.stringify(pointLight)).toBeGreaterThan(10);
	}
	await testInfo.attach(name + "-evidence", {
		body: JSON.stringify({initial, ...animation, sceneFrames, edited, reopened, pointLight}), contentType: "application/json"
	});
});

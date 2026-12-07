import {test, expect} from "./fixtures.mjs";

async function loadRuntime(page, runtime)
{
	await page.goto(`/harness/runtime.html?project=/harness/legacy-litegraph.isp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() =>
	{
		window.app.pause();
		window.makeSafetyScript = (types) =>
		{
			const script = new window.Nunu.LiteGraphScript();
			window.app.program.scene.add(script);
			script.graph.configure({nodes: types.map((type, index) => ({id: index + 1, type,
				pos: [0, index * 120], properties: {}})), links: [], last_node_id: types.length, last_link_id: 0});
			return script;
		};
	});
}

test("transform actions reject stale references and invalid fields atomically without moving legacy ports", async ({page, runtime}) =>
{
	await loadRuntime(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu, app} = window;
		const scene = app.program.scene;
		const script = window.makeSafetyScript(["nunu/transform/set", "nunu/transform/translate", "nunu/transform/rotate", "nunu/transform/get"]);
		const [set, translate, rotate, read] = script.graph._nodes;
		const object = new Nunu.Group();
		const foreign = new Nunu.Group();
		scene.add(object);
		const values = {1: object, 2: [3, 4, 5], 3: [0, NaN, 0]};
		set.getInputData = (slot) => values[slot];
		set.isInputConnected = (slot) => slot === 2 || slot === 3;
		set.onAction("apply");
		const atomic = object.position.toArray();
		const badField = set.getOutputData(2) === false && /finite/.test(set.getOutputData(3));
		values[3] = [0, 0, 0];
		set.onAction("apply");
		const valid = object.position.toArray();
		values[1] = foreign;
		set.onAction("apply");
		const crossScene = foreign.position.toArray();
		const missing = set.getOutputData(2) === false;
		const motion = [];
		for (const node of [translate, rotate])
		{
			node.getInputData = (slot) => slot === 1 ? foreign : slot === 2 ? [1, 0, 0] : 1;
			node.isInputConnected = (slot) => slot === 2 || slot === 3;
			node.onAction("apply");
			motion.push(node.getOutputData(2));
		}
		translate.getInputData = (slot) => slot === 1 ? object : slot === 2 ? [Number.MAX_VALUE, 0, 0] : Number.MAX_VALUE;
		translate.getInputOrProperty = () => [Number.MAX_VALUE, 0, 0];
		translate.onAction("apply");
		const overflow = object.position.toArray();
		scene.remove(object);
		read.getInputData = () => object;
		read.onExecute();
		const staleRead = read.getOutputData(0);
		const saved = set.serialize();
		saved.outputs = [{name: "done", type: -1, links: null}];
		set.configure(saved);
		const ports = set.outputs.map((output) => output.name);
		script.dispose();
		return {atomic, badField, valid, crossScene, missing, motion, overflow, staleRead, ports};
	});
	expect(result).toEqual({atomic: [0, 0, 0], badField: true, valid: [3, 4, 5], crossScene: [0, 0, 0],
		missing: true, motion: [false, false], overflow: [3, 4, 5], staleRead: null,
		ports: ["done", "failed", "success", "message"]});
});

test("ON_EVENT playback nodes sample external playback changes without issuing commands", async ({page, runtime}) =>
{
	await loadRuntime(page, runtime);
	const result = await page.evaluate(async () =>
	{
		const {Nunu, app} = window;
		const script = window.makeSafetyScript(["nunu/animation/playback", "nunu/audio/playback"]);
		const [animation, audio] = script.graph._nodes;
		const animated = new Nunu.Group();
		let running = true;
		animated.mixer = {playing: true, time: 2, _actions: [{getClip: () => ({name: "Walk"}), isRunning: () => running}]};
		const emitter = new Nunu.Group();
		emitter.type = "Audio";
		emitter.isPlaying = true;
		app.program.scene.add(animated, emitter);
		animation.getInputData = () => animated;
		audio.getInputData = () => emitter;
		await script.initialize();
		script.update(0.01);
		const before = [animation.getOutputData(4), animation.getOutputData(5), audio.getOutputData(4)];
		running = false;
		animated.mixer.time = 3;
		emitter.isPlaying = false;
		script.update(0.01);
		const after = [animation.getOutputData(4), animation.getOutputData(5), audio.getOutputData(4)];
		app.program.scene.remove(animated, emitter);
		script.update(0.01);
		const missing = [animation.getOutputData(4), animation.getOutputData(5), audio.getOutputData(4)];
		script.dispose();
		return {before, after, missing};
	});
	expect(result).toEqual({before: [true, 2, true], after: [false, 3, false], missing: [false, 0, false]});
});

test("material copy leases restore originals and dispose once after the last graph releases them", async ({page, runtime}) =>
{
	await loadRuntime(page, runtime);
	const result = await page.evaluate(async () =>
	{
		const {Nunu, app} = window;
		const mesh = new Nunu.Mesh();
		app.program.scene.add(mesh);
		const original = mesh.material;
		let originalDisposals = 0;
		original.addEventListener("dispose", () => originalDisposals++);
		const first = window.makeSafetyScript(["nunu/material/color"]);
		const second = window.makeSafetyScript(["nunu/material/color"]);
		await first.initialize();
		await second.initialize();
		for (const script of [first, second])
		{
			const node = script.graph._nodes[0];
			node.getInputData = () => mesh;
			node.onAction("apply");
		}
		const copy = mesh.material;
		let copyDisposals = 0;
		copy.addEventListener("dispose", () => copyDisposals++);
		first.dispose();
		const stillOwned = mesh.material === copy && copyDisposals === 0;
		second.dispose();
		second.dispose();
		const restored = mesh.material === original;
		// Removing a tint node also releases its material while its graph remains alive.
		const third = window.makeSafetyScript(["nunu/material/color"]);
		await third.initialize();
		const node = third.graph._nodes[0];
		node.getInputData = () => mesh;
		node.onAction("apply");
		third.graph.remove(node);
		const removedRestored = mesh.material === original;
		third.dispose();
		app.program.scene.remove(mesh);
		mesh.geometry.dispose();
		return {stillOwned, restored, removedRestored, copyDisposals, originalDisposals};
	});
	expect(result).toEqual({stillOwned: true, restored: true, removedRestored: true, copyDisposals: 1, originalDisposals: 0});
});

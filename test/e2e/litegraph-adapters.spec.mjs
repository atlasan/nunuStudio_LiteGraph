import {test, expect} from "./fixtures.mjs";

async function loadAdapters(page, runtime)
{
	await page.goto(`/harness/runtime.html?project=/harness/legacy-litegraph.isp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() =>
	{
		window.app.pause();
		window.makeAdapterScript = (types) =>
		{
			const script = new window.Nunu.LiteGraphScript();
			window.app.program.scene.add(script);
			script.graph.configure({nodes: types.map((type, index) => ({id: index + 1, type,
				pos: [0, index * 120], properties: {}})), links: [], last_node_id: types.length, last_link_id: 0});
			return script;
		};
	});
}

test("scene queries use visible world geometry and reject foreign roots", async ({page, runtime}) =>
{
	await loadAdapters(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu, app} = window;
		const script = window.makeAdapterScript(["nunu/query/raycast", "nunu/query/overlap_sphere"]);
		const [ray, overlap] = script.graph._nodes;
		const root = new Nunu.Group();
		const geometry = new Nunu.GeometryLoader().parse({uuid: "0b494124-39d5-47fa-8a4c-a2c6e0737f70", type: "BoxGeometry", width: 2, height: 2, depth: 2});
		const mesh = new Nunu.Mesh(geometry);
		const hidden = new Nunu.Mesh(geometry, mesh.material);
		hidden.position.z = 3; hidden.visible = false;
		root.add(mesh, hidden); app.program.scene.add(root);
		for (const node of [ray, overlap])
		{
			node.getInputData = () => root;
			node.isInputConnected = (slot) => slot === 1;
		}
		ray.properties.origin = [0, 0, 5];
		ray.onAction("apply");
		const hit = {success: ray.getOutputData(2), hit: ray.getOutputData(4), object: ray.getOutputData(5) === mesh,
			point: ray.getOutputData(6), distance: ray.getOutputData(7), normal: ray.getOutputData(8)};
		ray.properties.layers = 0;
		ray.onAction("apply");
		const miss = {success: ray.getOutputData(2), hit: ray.getOutputData(4), point: ray.getOutputData(6)};
		overlap.properties.radius = 0.5;
		overlap.onAction("apply");
		const bounds = {success: overlap.getOutputData(2), count: overlap.getOutputData(5), object: overlap.getOutputData(4)[0] === mesh};
		ray.getInputData = () => new Nunu.Group();
		ray.onAction("apply");
		const foreign = ray.getOutputData(2) === false && ray.getOutputData(4) === false;
		script.dispose(); root.removeFromParent(); geometry.dispose(); mesh.material.dispose();
		return {hit, miss, bounds, foreign};
	});
	expect(result).toEqual({hit: {success: true, hit: true, object: true, point: [0, 0, 1], distance: 4, normal: [0, 0, 1]},
		miss: {success: true, hit: false, point: null}, bounds: {success: true, count: 1, object: true}, foreign: true});
});

test("save slots enforce data versions and uniform writes own their material copies", async ({page, runtime}) =>
{
	await loadAdapters(page, runtime);
	const result = await page.evaluate(async () =>
	{
		const {Nunu, app} = window;
		const script = window.makeAdapterScript(["nunu/save/slot", "nunu/material/uniform_apply", "nunu/camera/activate"]);
		const [save, uniform, cameraNode] = script.graph._nodes;
		await script.initialize();
		save.properties.slot = "adapter-test";
		save.properties.data = {health: 85, position: [1, 2, 3], unlocked: true};
		save.onAction("apply");
		save.properties.operation = "load";
		save.onAction("apply");
		const loaded = save.getOutputData(4);
		save.properties.version = 2;
		save.onAction("apply");
		const mismatch = save.getOutputData(2) === false && /version/.test(save.getOutputData(3));
		save.properties.operation = "save";
		save.properties.data = {owner: new Nunu.Group()};
		save.onAction("apply");
		const refusedObject = save.getOutputData(2) === false;
		save.properties.operation = "delete";
		save.onAction("apply");
		const material = Nunu.ShaderGraphMaterial.create();
		material.uniformLayout = material.layoutWithUniform("glow", "float");
		material.setUniform("glow", 0.2);
		const mesh = new Nunu.Mesh(undefined, material);
		app.program.scene.add(mesh);
		uniform.getInputData = () => mesh;
		uniform.properties.name = "glow";
		uniform.properties.value = 0.8;
		uniform.onAction("apply");
		const tuned = mesh.material;
		const instance = mesh.material !== material && mesh.material.uniforms.u_glow.value === 0.8 && material.uniforms.u_glow.value === 0.2;
		let disposals = 0;
		tuned.addEventListener("dispose", () => disposals++);
		uniform.properties.value = NaN;
		uniform.onAction("apply");
		const invalidUniform = uniform.getOutputData(2) === false && tuned.uniforms.u_glow.value === 0.8;
		const scene = app.program.scene;
		const cameras = scene.cameras.slice();
		const camera = new Nunu.PerspectiveCamera();
		scene.add(camera);
		cameraNode.getInputData = () => camera;
		cameraNode.onAction("apply");
		const activated = scene.cameras.length === 1 && scene.cameras[0] === camera;
		cameraNode.properties.active = false;
		cameraNode.onAction("apply");
		const deactivated = !scene.isCameraActive(camera);
		scene.cameras = cameras;
		script.dispose();
		const restored = mesh.material === material && disposals === 1;
		mesh.removeFromParent(); camera.removeFromParent(); mesh.geometry.dispose(); material.dispose();
		return {loaded, mismatch, refusedObject, instance, invalidUniform, activated, deactivated, restored};
	});
	expect(result).toEqual({loaded: {health: 85, position: [1, 2, 3], unlocked: true}, mismatch: true, refusedObject: true,
		instance: true, invalidUniform: true, activated: true, deactivated: true, restored: true});
});

test("media adapters observe readiness and completion and detach their event handlers", async ({page, runtime}) =>
{
	await loadAdapters(page, runtime);
	const result = await page.evaluate(async () =>
	{
		const {Nunu, app} = window;
		const script = window.makeAdapterScript(["nunu/audio/state", "nunu/audio/settings", "nunu/animation/state"]);
		const [audio, settings, animation] = script.graph._nodes;
		const emitter = new Nunu.AudioEmitter();
		emitter.autoplay = false; emitter.loop = false;
		emitter.buffer = emitter.context.createBuffer(1, 4 * 44100, 44100);
		const animated = new Nunu.Group();
		animated.mixer = new Nunu.AnimationMixer(animated);
		const action = {getClip: () => ({name: "Open"}), isRunning: () => true};
		animated.mixer._actions = [action]; animated.mixer.playing = true;
		app.program.scene.add(emitter, animated);
		audio.getInputData = () => emitter;
		settings.getInputData = () => emitter;
		animation.getInputData = () => animated;
		const audioEvents = [], animationEvents = [];
		audio.triggerSlot = (slot) => audioEvents.push(slot);
		animation.triggerSlot = (slot, value) => animationEvents.push([slot, value]);
		await script.initialize();
		emitter.play();
		script.update(0.01);
		const ready = audio.getOutputData(0) && audio.getOutputData(2) === 4;
		emitter.source.onended(new Event("ended"));
		const ended = audioEvents.filter((slot) => slot === 5).length;
		settings.properties.volume = 0.3;
		settings.onAction("apply");
		const volume = emitter.volume;
		emitter.play();
		const old = emitter.source;
		settings.properties.operation = "seek"; settings.properties.seconds = 2;
		settings.onAction("apply");
		const sought = emitter.isPlaying && emitter.startTime === 2 && emitter.source !== old && old.onended === null;
		script.update(0.01);
		emitter.pause();
		emitter.source.onended(new Event("ended"));
		const noPauseEnd = audioEvents.filter((slot) => slot === 5).length === ended;
		animated.mixer.dispatchEvent({type: "finished", action});
		const clips = animation.getOutputData(0);
		const completed = animationEvents.slice();
		script.dispose();
		animated.mixer.dispatchEvent({type: "finished", action});
		const detached = animationEvents.length === completed.length;
		emitter.source.onended = null;
		emitter.removeFromParent(); animated.removeFromParent();
		return {ready, ended, loaded: audioEvents.filter((slot) => slot === 4).length, volume, sought, noPauseEnd, clips, completed, detached};
	});
	expect(result).toEqual({ready: true, ended: 1, loaded: 1, volume: 0.3, sought: true, noPauseEnd: true,
		clips: ["Open"], completed: [[3, "Open"]], detached: true});
});

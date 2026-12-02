import {test, expect} from "./fixtures.mjs";

async function openRuntime(page)
{
	await page.goto("/harness/runtime.html?project=/harness/legacy-litegraph.isp");
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() => window.app.pause());
}

test("possession transfers ownership and camera, and clears retained commands on scope cancellation", async ({page}) =>
{
	await openRuntime(page);
	const state = await page.evaluate(() =>
	{
		const {Nunu, app} = window;
		const scene = app.program.scene;
		const runtime = scene.behaviorRuntime;
		const make = (name) => {const object = new Nunu.LiteGraphScript(); object.name = name; scene.add(object); return object;};
		const player = make("Player");
		const ai = make("AI");
		const target = make("Rover");
		const camera = new Nunu.PerspectiveCamera();
		scene.add(camera);
		const original = scene.cameras.slice();
		const first = new Nunu.LifetimeScope();
		const second = new Nunu.LifetimeScope();
		runtime.controls.possess(first, player, target, {camera});
		runtime.controls.command(player, [2, 0, 0]);
		runtime.controls.step(0.5, "frame");
		const moved = target.position.x;
		const cameraChanged = scene.cameras[0] === camera;
		runtime.controls.possess(second, ai, target);
		const playerReleased = !runtime.controllers.has(player);
		const restored = scene.cameras.length === original.length && scene.cameras.every((item, index) => item === original[index]);
		runtime.controls.command(ai, [0, 0, 4]);
		runtime.controls.step(0.25, "frame");
		const aiMoved = target.position.z;
		second.dispose();
		runtime.controls.step(1, "frame");
		const stopped = target.position.z === aiMoved && runtime.controllers.size === 0;
		first.dispose();
		scene.remove(player, ai, target, camera);
		return {moved, cameraChanged, playerReleased, restored, aiMoved, stopped};
	});
	expect(state).toEqual({moved: 1, cameraChanged: true, playerReleased: true, restored: true, aiMoved: 1, stopped: true});
});

test("controllers reject foreign targets before ownership changes and release removed targets", async ({page}) =>
{
	await openRuntime(page);
	const state = await page.evaluate(() =>
	{
		const {Nunu, app} = window;
		const scene = app.program.scene;
		const runtime = scene.behaviorRuntime;
		const controller = new Nunu.LiteGraphScript();
		const target = new Nunu.LiteGraphScript();
		const foreign = new Nunu.LiteGraphScript();
		scene.add(controller, target);
		const scope = new Nunu.LifetimeScope();
		runtime.controls.possess(scope, controller, target);
		let rejected = false;
		try {runtime.controls.possess(scope, controller, foreign);} catch (error) {rejected = true;}
		const intact = runtime.controllers.get(controller).target === target;
		scene.remove(target);
		runtime.controls.step(0.1, "frame");
		const released = runtime.controllers.size === 0;
		scope.dispose();
		scene.remove(controller);
		return {rejected, intact, released};
	});
	expect(state).toEqual({rejected: true, intact: true, released: true});
});

test("rigidbody commands run only in physics and stop on unpossess", async ({page}) =>
{
	await openRuntime(page);
	const state = await page.evaluate(() =>
	{
		const {Nunu, app} = window;
		const scene = app.program.scene;
		const runtime = scene.behaviorRuntime;
		const controller = new Nunu.LiteGraphScript();
		const target = new Nunu.PhysicsObject();
		scene.add(controller, target);
		target.initialize();
		const scope = new Nunu.LifetimeScope();
		runtime.controls.possess(scope, controller, target, {motor: "rigidbody"});
		runtime.controls.command(controller, [3, 0, 2]);
		runtime.controls.step(0.1, "frame");
		const before = [target.body.velocity.x, target.body.velocity.y, target.body.velocity.z];
		runtime.controls.step(1 / 60, "physics");
		const moving = [target.body.velocity.x, target.body.velocity.y, target.body.velocity.z];
		runtime.controls.release(controller);
		const stopped = [target.body.velocity.x, target.body.velocity.y, target.body.velocity.z];
		scope.dispose();
		target.dispose();
		scene.remove(controller, target);
		return {before, moving, stopped};
	});
	expect(state.before).toEqual([0, 0, 0]);
	expect(state.moving).toEqual([3, 0, 2]);
	expect(state.stopped).toEqual([0, 0, 0]);
});

test("first-person timestep movement is opt-in and survives project cloning", async ({page}) =>
{
	await openRuntime(page);
	const state = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const controls = new Nunu.FirstPersonControls();
		controls.mouse = {buttonPressed: () => false};
		controls.keyboard = {keyPressed: (key) => key === controls.moveKeys[0]};
		controls.needsButtonPressed = true;
		controls.moveSpeed = 2;
		controls.update(0.25);
		const legacy = controls.position.length();
		controls.position.set(0, 0, 0);
		controls.useDeltaTime = true;
		controls.update(0.25);
		const phased = controls.position.length();
		const clone = new Nunu.ObjectLoader().parse(controls.toJSON());
		return {legacy, phased, roundtrip: clone.useDeltaTime};
	});
	expect(state).toEqual({legacy: 2, phased: 0.5, roundtrip: true});
});

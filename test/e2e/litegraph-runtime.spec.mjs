import {test, expect} from "./fixtures.mjs";

async function runtimePage(page, runtime)
{
	await page.goto(`/harness/runtime.html?project=/harness/legacy-litegraph.isp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() => { window.app.pause(); window.app.exit(); });
}

test("lifetime cleanup, bounded FIFO events and game-time cancellation survive Stop", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const scene = new Nunu.Scene();
		const host = new Nunu.BehaviorRuntime(scene);
		const scope = new Nunu.LifetimeScope();
		const seen = [];
		host.subscribe(scope, "ping", (value) => { seen.push(value); if (value === 1) host.emit("ping", 2); });
		host.emit("ping", 1);
		host.boundary();
		const first = seen.slice();
		host.boundary();
		let done = 0, cancelled = 0;
		host.delay(scope, 1, () => done++, () => cancelled++);
		host.paused = true;
		host.advance(10);
		host.paused = false;
		host.advance(0.5);
		scope.dispose();
		scope.dispose();
		host.advance(1);
		host.emit("ping", 3);
		host.boundary();
		for (let i = 0; i < 1025; i++) host.emit("bounded", i);
		const bounded = host.queue.length;
		host.dispose();
		return {first, seen, done, cancelled, listeners: host.listeners.size, tasks: host.tasks.size, bounded, diagnostics: host.diagnostics.length};
	});
	expect(result).toEqual({first: [1], seen: [1, 2], done: 0, cancelled: 1, listeners: 0, tasks: 0, bounded: 1024, diagnostics: 1});
});

test("phased scenes wait for initialization and run fixed physics before frame and late ticks", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const program = new Nunu.Program();
		program.canvas = document.getElementById("canvas");
		const scene = new Nunu.Scene();
		scene.behaviorScheduling = "phased";
		scene.usePhysics = false;
		program.add(scene);
		const script = new Nunu.LiteGraphScript();
		const sibling = new Nunu.Group();
		let initialized = false, readyAfterSibling = false;
		sibling.initialize = () => { initialized = true; };
		script.graph.configure({nodes: ["ready", "beforePhysics", "afterPhysics", "frame", "late"].map((name, i) => ({id: i + 1, type: "nunu/phase/" + name})), links: []});
		const order = [];
		for (const node of script.graph._nodes)
		{
			const original = node.onPhase.bind(node);
			node.onPhase = (name, context) =>
			{
				if (node.type === "nunu/phase/" + name)
				{
					order.push(name);
					if (name === "ready") readyAfterSibling = initialized;
				}
				original(name, context);
			};
		}
		scene.add(script, sibling);
		program.initialize();
		scene.update(1 / 30);
		const sequence = order.slice();
		script.tickEnabled = false;
		scene.update(1 / 60);
		const disabled = order.length === sequence.length;
		script.tickEnabled = true;
		scene.update(1);
		const dropped = scene.behaviorRuntime.diagnostics.some((message) => message.includes("five steps"));
		const serialized = program.toJSON();
		program.dispose();
		const copy = new Nunu.ObjectLoader().parse(serialized);
		return {readyAfterSibling, sequence, disabled, dropped, scheduling: copy.children[0].behaviorScheduling};
	});
	expect(result).toEqual({readyAfterSibling: true, sequence: ["ready", "beforePhysics", "afterPhysics", "beforePhysics", "afterPhysics", "frame", "late"], disabled: true, dropped: true, scheduling: "phased"});
});

test("old projects keep variable physics timing and new host tasks are disposed with their script", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const program = new Nunu.Program();
		program.canvas = document.getElementById("canvas");
		const scene = new Nunu.Scene();
		const script = new Nunu.LiteGraphScript();
		const owner = new Nunu.Group();
		owner.add(script);
		scene.add(owner);
		program.add(scene);
		program.initialize();
		const steps = [];
		scene.world.step = (delta) => steps.push(delta);
		let fired = false;
		scene.behaviorRuntime.delay(script.lifetime, 1, () => { fired = true; });
		scene.update(0.1);
		scene.remove(owner);
		scene.behaviorRuntime.advance(2);
		const result = {steps, fired, scopeClosed: script.lifetime.closed, tasks: scene.behaviorRuntime.tasks.size, scheduling: scene.behaviorScheduling};
		program.dispose();
		return result;
	});
	expect(result).toEqual({steps: [0.05], fired: false, scopeClosed: true, tasks: 0, scheduling: "legacy"});
});

test("typed events and synchronous interfaces reject mismatches and unsubscribe on disposal", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const scene = new Nunu.Scene();
		const target = new Nunu.Group();
		scene.add(target);
		const host = new Nunu.BehaviorRuntime(scene);
		const scope = new Nunu.LifetimeScope();
		host.declareEvent(scope, "Damage", "number");
		const rejected = !host.emit("Damage", "oops");
		const accepted = host.emit("Damage", 10);
		host.registerInterface(scope, target, "Double", {input: "number", output: "number"}, (value) => value * 2);
		const doubled = host.callInterface(target, "Double", 3);
		let invalid = 0;
		try { host.callInterface(target, "Double", "3"); } catch { invalid++; }
		host.registerInterface(scope, target, "Async", {input: "number", output: "number"}, async () => 1);
		try { host.callInterface(target, "Async", 3); } catch { invalid++; }
		scope.dispose();
		try { host.callInterface(target, "Double", 3); } catch { invalid++; }
		host.dispose();
		return {rejected, accepted, doubled, invalid, interfaces: host.interfaces.size, declarations: host.eventTypes.size};
	});
	expect(result).toEqual({rejected: true, accepted: true, doubled: 6, invalid: 3, interfaces: 0, declarations: 0});
});

test("template instances remap scene bindings and release their physics bodies", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(async () =>
	{
		const {Nunu} = window;
		const program = new Nunu.Program();
		program.canvas = document.getElementById("canvas");
		const scene = new Nunu.Scene();
		const spawner = new Nunu.LiteGraphScript();
		const source = new Nunu.Group();
		const body = new Nunu.PhysicsObject();
		const behavior = new Nunu.LiteGraphScript({
			config: {execution: "ancestors"}, nodes: [{id: 1, type: "nunu/object/binding", properties: {nunu_uuid: body.uuid}}], links: []
		});
		source.add(body, behavior);
		scene.add(source, spawner);
		program.add(scene);
		program.initialize();
		const count = scene.world.bodies.length;
		const instance = await Nunu.instantiateTemplate(spawner, source, {offset: [2, 0, 0]});
		const copiedBody = instance.children[0];
		const copiedBehavior = instance.children[1];
		const result = {
			bound: copiedBehavior.graph.getNodeById(1).properties.nunu_uuid === copiedBody.uuid,
			distinct: copiedBody.uuid !== body.uuid,
			started: copiedBehavior.started,
			added: scene.world.bodies.length === count + 1,
			serialized: JSON.stringify(program.toJSON()).includes(instance.uuid)
		};
		Nunu.destroyTemplate(spawner, instance);
		result.cleaned = scene.world.bodies.length === count && copiedBehavior.lifetime.closed && Nunu.templateStats(scene).objects === 0;
		program.dispose();
		return result;
	});
	expect(result).toEqual({bound: true, distinct: true, started: true, added: true, serialized: false, cleaned: true});
});

test("state machines enforce guards and runtime parameters require explicit application", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const program = new Nunu.Program();
		program.canvas = document.getElementById("canvas");
		const scene = new Nunu.Scene();
		const data = {config: {execution: "ancestors"}, nodes: [{id: 1, type: "nunu/behavior/state_machine"}], links: []};
		const script = new Nunu.LiteGraphScript(data);
		script.localBehavior = {id: "local", name: "Test", version: 1, graph: data,
			parameters: [{name: "speed", type: "number", default: 1, runtimeEditable: true}],
			variables: [{name: "travel", type: "vec3", default: [1, 2, 3]}],
			stateMachines: [{name: "Movement", initial: "Idle", states: ["Idle", "Moving"], transitions: [{from: "Idle", to: "Moving"}]}]};
		scene.add(script);
		program.add(scene);
		const authored = new Nunu.ObjectLoader().parse(program.toJSON()).getObjectByProperty("uuid", script.uuid);
		program.initialize();
		const authoredVariable = Nunu.getBehaviorVariable(script, "graph", "travel");
		authoredVariable[0] = 77;
		const isolatedDefault = Nunu.getBehaviorVariable(script, "graph", "travel");
		let rejectedVariable = false;
		try { Nunu.setBehaviorVariable(script, "graph", "travel", "bad"); } catch { rejectedVariable = true; }
		Nunu.setBehaviorVariable(script, "graph", "travel", [4, 5, 6]);
		const liveVariable = Nunu.getBehaviorVariable(script, "graph", "travel");
		const authoredDefault = Nunu.getBehaviorVariable(authored, "graph", "travel");
		const machine = script.graph.getNodeById(1);
		const initial = machine.activeState;
		machine.actionDo("transition", "Unknown");
		const rejected = machine.activeState;
		machine.actionDo("transition", "Moving");
		const moved = machine.activeState;
		Nunu.setRuntimeParameter(script, "speed", 3);
		const live = Nunu.getBehaviorParameter(script, "speed");
		const stored = program.toJSON().object.children[0].children[0].behaviorOverrides;
		const applicable = Nunu.getApplicableRuntimeParameters(script, authored);
		program.dispose();
		return {initial, rejected, moved, live, stored, applicable, isolatedDefault, rejectedVariable, liveVariable, authoredDefault};
	});
	expect(result).toEqual({initial: "Idle", rejected: "Idle", moved: "Moving", live: 3, stored: {}, applicable: {speed: 3},
		isolatedDefault: [1, 2, 3], rejectedVariable: true, liveVariable: [4, 5, 6], authoredDefault: [1, 2, 3]});
});

test("node breakpoints pause again on subsequent frames and unregister on Stop", async ({page, runtime}) =>
{
	await runtimePage(page, runtime);
	const result = await page.evaluate(() =>
	{
		const {Nunu} = window;
		const program = new Nunu.Program();
		program.canvas = document.getElementById("canvas");
		const scene = new Nunu.Scene();
		const script = new Nunu.LiteGraphScript({nodes: [{id: 1, type: "basic/const"}], links: []});
		scene.add(script);
		program.add(scene);
		program.initialize();
		const host = scene.behaviorRuntime;
		const node = script.graph.getNodeById(1);
		const debug = new window.LiteGraph.ExecutionDebugger(script.graph);
		debug.addBreakpoint(node);
		scene.update(1 / 60);
		const first = host.paused && debug.moment.hit.path === node.getPath();
		const frame = script.graph._frame;
		scene.update(1 / 60);
		const held = script.graph._frame === frame;
		host.paused = false;
		const resumed = !debug.paused;
		scene.update(1 / 60);
		const second = resumed && host.paused && debug.hits.length === 2;
		const before = script.graph._frame;
		debug.step();
		const stepped = host.paused && script.graph._frame === before + 1;
		script.dispose();
		const cleared = !host.paused && !debug.paused;
		debug.detach();
		program.dispose();
		return {first, held, second, stepped, cleared};
	});
	expect(result).toEqual({first: true, held: true, second: true, stepped: true, cleared: true});
});

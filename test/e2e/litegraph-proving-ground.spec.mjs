import {readFileSync} from "node:fs";
import {test, expect} from "./fixtures.mjs";

/**
 * Graph Proving Ground: one project where LiteGraph scripts use every nunuStudio scene and gameplay node together.
 * The core arena proves the scene nodes; the gameplay wing proves shared behaviors, input mappings, phases,
 * queries, templates, a save slot and a second scene. Each part sets userData.proven on its Proof board row once
 * it has run; the test drives every control and expects the board to reach 33 of 33, then checks Stop, a save and
 * reopen, and the standalone runtime.
 */

const examples = new URL("../../source/files/examples/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("visual-script-catalog.json", examples))).nodes.map((node) => node.type);
const project = JSON.parse(readFileSync(new URL("litegraph-proving-ground.isp", examples)));
const title = project.object.name;

/** LiteGraph scripts of a serialized object tree, in traversal order. */
function scriptsOf(root)
{
	const found = [];
	const visit = (object) =>
	{
		if (object.type === "LiteGraphScript") {found.push(object);}
		(object.children ?? []).forEach(visit);
	};
	visit(root);
	return found;
}

/** Graph Debug labels: a script nested under objects is shown with their names, "Parent / Script". */
function debugLabels(scene)
{
	const labels = [];
	const visit = (object, path) =>
	{
		if (object.type === "LiteGraphScript") {labels.push([...path, object.name].join(" / "));}
		(object.children ?? []).forEach((child) => visit(child, [...path, object.name]));
	};
	(scene.children ?? []).forEach((child) => visit(child, []));
	return labels;
}

const [arenaScene, vaultScene] = project.object.children;
const scripts = scriptsOf(arenaScene).map((script) => script.name);
const core = ["Self test · spawn, delay, delete", "Self test · camera projection", "Self test · find, info, compare",
	"Sentinel · world transform + look at", "WASD · keyboard, branch, translate", "Beacon · proximity, once, visibility",
	"Beacon · audio playback", "Sentinel range · light settings", "Space · collision + physics impulse",
	"Crystal click · pointer + spawn copy", "X · delete spawned copy", "P · animation playback", "Right mouse · zoom projection"];
const gameplay = ["Clock · ready, physics, frame, late phases", "Sentinel · raycast + vector math", "Chime · audio settings + state",
	"Windmill · animation state loops", "Arrows · input action, possess, drive", "Shift · runtime parameter", "Hold L · input context",
	"G / H · shared behavior, toggle slide", "Pylon · proximity + state machine", "Pylon · tween + shader uniform",
	"Pylon · emit + receive event", "Pylon · scene variable", "Event line · behavior delay", "Both pylons · save slot record",
	"F · call behavior interface", "E · instantiate template", "Q · destroy template", "Scanner · overlap sphere",
	"C · behavior state + activate camera", "V · change scene + session variable"];
const rows = [...core, ...gameplay];
// Proven on their own after Run: self test, the sentinel, the phase clock, the chime volume, windmill loops, the scanner
const automatic = [...core.slice(0, 4), gameplay[0], gameplay[2], gameplay[3], "Scanner · overlap sphere"];
const total = rows.length;
// Capability notes are information, not problems; any other diagnostic fails
// One note per capability a graph needs, naming its nodes
const capabilities = {
	"Pylon A · Signal pylon": ["Uses gpu: Set glow uniform."],
	"Pylon B · Signal pylon": ["Uses gpu: Set glow uniform."],
	"Drone bay": ["Uses audio: Instantiate helper.", "Uses gpu: Instantiate helper."],
	"Media monitor": ["Uses audio: Chime at half volume, Chime state."],
	"Wing display": ["Uses storage: Save the run, Load the last run."],
	"XR probe": ["Uses xr: Right controller ray, Pulse."]
};

function visibleText(page, text)
{
	return page.getByText(text, {exact: true}).filter({visible: true}).first();
}

async function clickText(page, text)
{
	const bounds = await visibleText(page, text).boundingBox();
	await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

function poll(page, read, arg)
{
	return expect.poll(() => page.evaluate(read, arg));
}

/** Rows whose script has proven them, in board order. */
function proven(page)
{
	return page.evaluate((rows) => rows.filter((name) => window.arena.getObjectByName(name).userData.proven === 1), rows);
}

/** Screen position of an object's world position in the Run preview. */
function screenPoint(page, name)
{
	return page.evaluate((name) =>
	{
		const {program, canvas} = window.preview;
		const camera = program.scene.cameras[0];
		const object = program.getObjectByName(name);
		const point = object.getWorldPosition(object.position.clone()).project(camera);
		const bounds = canvas.canvas.getBoundingClientRect();
		// The camera keeps 16:9 inside the canvas: map through its fitted viewport (bottom-left origin)
		const {viewport: view, width, height} = camera.viewport;
		const sx = bounds.width / width;
		const sy = bounds.height / height;
		const left = bounds.left + view.x * sx;
		const top = bounds.top + (height - view.y - view.w) * sy;
		return {x: left + (1 + point.x) * view.z * sx / 2, y: top + (1 - point.y) * view.w * sy / 2};
	}, name);
}

function moveRover(page, x, z)
{
	return page.evaluate(([x, z]) =>
	{
		const rover = window.arena.getObjectByName("Rover");
		rover.position.set(x, rover.position.y, z);
		rover.updateMatrixWorld(true);
	}, [x, z]);
}

/** Move the scout's rigid body; the controller keeps flying it from there. */
function placeScout(page, x, z)
{
	return page.evaluate(([x, z]) =>
	{
		const scout = window.arena.getObjectByName("Scout");
		scout.body.position.set(x, 0.36, z);
		scout.body.velocity.set(0, 0, 0);
		scout.position.set(x, 0.36, z);
		scout.updateMatrixWorld(true);
	}, [x, z]);
}

/** Every node of a serialized graph document, including subgraph definitions. */
function documentNodes(graph)
{
	return [...graph.nodes, ...(graph.definitions?.subgraphs ?? []).flatMap((definition) => definition.nodes)];
}

test("the project uses every scene and gameplay node, with clean graphs and one shared Proof row", () =>
{
	const graphs = [...scriptsOf(project.object).map((script) => script.graph), ...project.object.behaviors.map((behavior) => behavior.graph)];
	const used = new Set(graphs.flatMap((graph) => documentNodes(graph).map((node) => node.type)));
	// Texture, FX and material-graph nodes need a texture or shader graph; the Shader Examples cover them
	const sceneNodes = catalog.filter((type) => !/^(texture|fx)\/|^nunu\/(material\/|camera\/depth_texture)/.test(type));
	expect(sceneNodes.filter((type) => !used.has(type))).toEqual([]);
	expect(sceneNodes.length).toBeGreaterThanOrEqual(65);

	const board = scriptsOf(arenaScene).find((script) => script.name === "Proof board").graph;
	const definitions = board.definitions.subgraphs;
	expect(definitions.map((definition) => [definition.name, definition.inputs.map((input) => input.name),
		definition.outputs.map((output) => output.name)])).toEqual([["Proof row", ["row", "count in"], ["count out"]]]);
	expect(board.nodes.filter((node) => node.type === definitions[0].id)).toHaveLength(total);

	const drive = scriptsOf(arenaScene).find((script) => script.name === "Rover drive").graph;
	expect(drive.definitions.subgraphs.map((definition) => definition.name)).toEqual(["Format position"]);

	// Three shared definitions; five instances use them with their own overrides
	const behaviors = Object.fromEntries(project.object.behaviors.map((behavior) => [behavior.id, behavior.name]));
	expect(Object.values(behaviors)).toEqual(["Slide gate", "Signal pylon", "Scout controller"]);
	expect(scriptsOf(arenaScene).filter((script) => script.behaviorId).map((script) => [script.name, behaviors[script.behaviorId], script.behaviorOverrides]))
		.toEqual([["Gate west · Slide gate", "Slide gate", {action: "Gate west", seconds: 0.5}],
			["Gate east · Slide gate", "Slide gate", {action: "Gate east", seconds: 0.8}],
			["Scout operator", "Scout controller", {}],
			["Pylon A · Signal pylon", "Signal pylon", {message: "PYLON A ONLINE"}],
			["Pylon B · Signal pylon", "Signal pylon", {message: "PYLON B ONLINE"}]]);
	// The pylon exposes its "Amplify" function definition through a Function node
	const pylon = project.object.behaviors.find((behavior) => behavior.name === "Signal pylon").graph;
	const exposed = pylon.nodes.find((node) => node.type === "nunu/behavior/interface");
	expect(pylon.nodes.find((node) => String(node.id) === exposed.properties.functionNode).type).toBe("graph/function");
	expect(pylon.definitions.subgraphs.map((definition) => definition.name)).toEqual(["Amplify"]);

	expect(project.object.inputActions.map((context) => [context.name, context.actions.map((action) => action.name)])).toEqual([
		["Scout", ["Fly scout", "Turbo", "Ping"]],
		["Wing", ["Gate west", "Gate east", "Spawn helper", "Recycle helper", "Camera", "Vault", "Lock scout"]]]);
	expect([arenaScene.behaviorScheduling, vaultScene.name, scriptsOf(vaultScene).map((script) => script.name)]).toEqual(["phased", "Vault", ["Vault keeper"]]);

	// Each Scene Object node is bound to an object of this project
	const uuids = new Set();
	const collect = (object) => {uuids.add(object.uuid); (object.children ?? []).forEach(collect);};
	collect(project.object);
	const bindings = graphs.flatMap((graph) => documentNodes(graph)).filter((node) => node.type === "nunu/object/binding");
	expect(bindings.filter((node) => !uuids.has(node.properties.nunu_uuid))).toEqual([]);
});

test("Graph Proving Ground proves every system, stops cleanly and reopens", async ({page}) =>
{
	test.setTimeout(240000);
	await page.addInitScript(() =>
	{
		window.confirm = () => true;
		window.projectMessages = [];
		window.alert = (message) => window.projectMessages.push(message);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	for (const label of ["File", "Examples", "LiteGraph Starters"])
	{
		await visibleText(page, label).hover();
	}
	await clickText(page, title);
	// Software WebGL renders every asset preview: allow more than the default for the load
	await expect.poll(() => page.evaluate(() => window.projectMessages), {timeout: 30000}).toEqual(["Project loaded"]);

	// In the editor: every graph loads with nothing missing and passes LiteGraph's execution check
	const allScripts = [...scripts, ...scriptsOf(vaultScene).map((script) => script.name)];
	expect(await page.evaluate(() =>
	{
		const result = [];
		window.Editor.program.traverse((object) =>
		{
			if (object.type === "LiteGraphScript")
			{
				const diagnostics = object.getDiagnostics();
				result.push({name: object.name, problems: diagnostics.filter((issue) => issue.severity !== "info").map((issue) => issue.message),
					notes: diagnostics.filter((issue) => issue.severity === "info").map((issue) => issue.message),
					execution: object.graph.checkExecution().issues.map((issue) => issue.message)});
			}
		});
		return result;
	})).toEqual(allScripts.map((name) => ({name, problems: [], notes: capabilities[name] ?? [], execution: []})));

	await clickText(page, "Run");
	await page.evaluate(() =>
	{
		const editor = window.Editor;
		window.preview = editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== editor.program);
		window.arena = window.preview.program;
	});
	const text = (name) => page.evaluate((name) => window.arena.getObjectByName(name).text, name);
	const preview = page.locator('canvas[aria-label="Run"]:visible');
	await expect(preview).toBeFocused();

	// Proven on start: spawn, wait, delete; camera lens; find by name; look at; phases; chime volume; windmill loops; scanner
	await expect.poll(() => proven(page), {timeout: 15000}).toEqual(automatic);
	expect(await page.evaluate(() => window.arena.getObjectByName("Camera").fov)).toBe(45);
	expect(await page.evaluate(() => window.arena.getObjectByName("Self-test probe"))).toBeUndefined();
	await expect.poll(() => text("Proof tally")).toBe(`Proven ${automatic.length} / ${total}`);
	await expect.poll(() => text(automatic[0])).toBe("✓ " + automatic[0]);
	expect(await text(core[4])).toBe("○ " + core[4]);
	expect(await text("Clock")).toMatch(/^Clock · fixed steps \d+ → \d+ · frames \d+$/);
	expect(await text("Media line")).toMatch(/^Windmill loops [1-9]\d* · chime loaded$/);
	expect(await text("XR line")).toBe("XR · no headset tracked (pose and haptics wait for one)");

	// Drive: keys move the rover, the Format position subgraph prints it, the marker follows, R returns it
	const rover = () => page.evaluate(() => window.arena.getObjectByName("Rover").position.toArray());
	await page.keyboard.down("w");
	await expect.poll(async () => (await rover())[2]).toBeLessThan(1.1);
	await page.keyboard.up("w");
	await page.keyboard.down("d");
	await expect.poll(async () => (await rover())[0]).toBeGreaterThan(0.4);
	await page.keyboard.up("d");
	await expect.poll(() => text("Input status")).toContain("D released");
	const [x, , z] = await rover();
	await expect.poll(() => text("Rover readout")).toBe(`Rover x ${x.toFixed(1)}  z ${z.toFixed(1)}`);
	// LiteGraph vectors are Float32Array: compare at float precision
	await expect.poll(() => page.evaluate(([x, z]) =>
	{
		const marker = window.arena.getObjectByName("Rover marker").position;
		return Math.max(Math.abs(marker.x - x), Math.abs(marker.y - 0.02), Math.abs(marker.z - z));
	}, [x, z])).toBeLessThan(1e-6);
	await page.keyboard.press("r");
	await expect.poll(async () => (await rover()).map((value) => Math.round(value * 1e5) / 1e5)).toEqual([0, 0.15, 1.5]);

	// Beacons: proximity collects each one once, hides it, counts it and plays the chime
	for (const [name, bx, bz] of [["Beacon A", -3.4, -0.8], ["Beacon B", -1.2, -2.9], ["Beacon C", 3.2, -1.6]])
	{
		await moveRover(page, bx, bz);
		await poll(page, (name) => window.arena.getObjectByName(name).visible, name).toBe(false);
		await moveRover(page, 0, 1.5);
	}
	await expect.poll(() => text("Score")).toMatch(/^Beacons 3\/3 · Bounces \d+ · Copies 0$/);
	// The beep is short: check the playback that proved the row, not whether it is still playing
	await expect.poll(() => proven(page)).toContain("Beacon · audio playback");
	expect(await page.evaluate(() => window.arena.getObjectByName("Chime").source !== null)).toBe(true);

	// Sentinel: tracks the rover, turns the alarm light red in range and green again outside it
	const light = () => page.evaluate(() => window.arena.getObjectByName("Alarm light").color.getHexString());
	await moveRover(page, 0.9, -1.6);
	await expect.poll(light).toBe("ff4d4d");
	// The sentinel faces the rover in the same step: World Transform runs on request, when Look At needs it
	await poll(page, () =>
	{
		const sentinel = window.arena.getObjectByName("Sentinel");
		const rover = window.arena.getObjectByName("Rover");
		const toRover = rover.getWorldPosition(rover.position.clone()).sub(sentinel.getWorldPosition(sentinel.position.clone())).normalize();
		return sentinel.getWorldDirection(sentinel.position.clone()).dot(toRover);
	}).toBeGreaterThan(0.9999);
	await expect.poll(() => text("Sight line")).toBe("Sentinel · rover in sight");
	// Line of sight: a raycast from the sentinel's eye toward the rover hits the crate when the rover hides behind it
	await moveRover(page, -2.2, -0.6);
	await expect.poll(() => text("Sight line")).toBe("Sentinel · the rover hides behind the crate");
	await moveRover(page, 0, 1.5);
	await expect.poll(light).toBe("4dff88");
	await expect.poll(() => text("Sight line")).toBe("Sentinel · rover in sight");

	// Bouncer: Space jumps only while the ball touches the pad, and each landing counts as a bounce
	await poll(page, () => window.arena.getObjectByName("Bouncer").body.velocity.length()).toBeLessThan(0.05);
	const bounces = Number((await text("Score")).match(/Bounces (\d+)/)[1]);
	await page.keyboard.press("Space");
	await poll(page, () => window.arena.getObjectByName("Bouncer").body.velocity.y).toBeGreaterThan(1);
	// The landing needs about 1.2 s of physics steps, which software WebGL can take several seconds to render
	await expect.poll(async () => Number((await text("Score")).match(/Bounces (\d+)/)[1]), {timeout: 30000}).toBeGreaterThan(bounces);

	// Crystal: hover tints it, a click copies it, X recycles the latest copy
	const crystal = await screenPoint(page, "Crystal");
	const tint = () => page.evaluate(() => window.arena.getObjectByName("Crystal").material.color.getHexString());
	await page.mouse.move(crystal.x - 200, crystal.y);
	await page.mouse.move(crystal.x, crystal.y);
	await expect.poll(tint).toBe("ffd166");
	await page.mouse.down();
	await page.mouse.up();
	const spawned = () => page.evaluate(() => window.arena.getObjectByName("Crystal pointer").getObjectByName("Runtime spawns")?.children.length ?? 0);
	await expect.poll(spawned).toBe(1);
	await expect.poll(() => text("Score")).toMatch(/Copies 1$/);
	await page.mouse.move(crystal.x - 200, crystal.y);
	await expect.poll(tint).toBe("b48cff");
	await page.keyboard.press("x");
	await expect.poll(spawned).toBe(0);
	await expect.poll(() => text("Score")).toMatch(/Copies 0$/);

	// Windmill: P pauses its animation
	await poll(page, () => window.arena.getObjectByName("Windmill").mixer.playing).toBe(true);
	await page.keyboard.press("p");
	await poll(page, () => window.arena.getObjectByName("Windmill").mixer.playing).toBe(false);

	// Zoom: holding the right mouse button narrows the lens, releasing restores it
	const fov = () => page.evaluate(() => window.arena.getObjectByName("Camera").fov);
	const middle = await preview.boundingBox();
	await page.mouse.move(middle.x + middle.width / 2, middle.y + middle.height / 2);
	await page.mouse.down({button: "right"});
	await expect.poll(fov).toBe(26);
	await page.mouse.up({button: "right"});
	await expect.poll(fov).toBe(45);
	await expect.poll(() => proven(page)).toEqual(expect.arrayContaining(core));

	// Scout: the controller possesses it at Ready; the arrow keys fly it through the Fly scout action
	const scout = () => page.evaluate(() => window.arena.getObjectByName("Scout").position.toArray());
	const [, , startZ] = await scout();
	await page.keyboard.down("ArrowUp");
	await expect.poll(async () => (await scout())[2]).toBeLessThan(startZ - 0.5);
	await page.keyboard.up("ArrowUp");
	// Turbo: Shift sets the runtime-editable speed while held
	const speed = () => page.evaluate(() => window.arena.getObjectByName("Scout operator").graph._nodes.find((node) => node.title === "Speed").getOutputData(0));
	await page.keyboard.down("Shift");
	await expect.poll(speed).toBe(7);
	await page.keyboard.up("Shift");
	await expect.poll(speed).toBe(3.5);
	// Holding L disables the Scout input context: the arrows no longer fly it
	await page.keyboard.down("l");
	await expect.poll(() => proven(page)).toContain("Hold L · input context");
	const [, , lockedZ] = await scout();
	await page.keyboard.down("ArrowUp");
	await page.waitForTimeout(400);
	expect(Math.abs((await scout())[2] - lockedZ)).toBeLessThan(0.05);
	await page.keyboard.up("ArrowUp");
	await page.keyboard.up("l");

	// Gates: G sinks the west gate; a click on the east gate is its mouse binding. One definition, two instances.
	const gate = (name) => page.evaluate((name) => window.arena.getObjectByName(name).position.y, name);
	await page.keyboard.press("g");
	await expect.poll(() => gate("Gate west")).toBeLessThan(-0.3);
	const eastGate = await screenPoint(page, "Gate east");
	await page.mouse.click(eastGate.x, eastGate.y);
	await expect.poll(() => gate("Gate east")).toBeLessThan(-0.3);

	// Pylons: reaching each one charges it once through its state machine, raises its own glow uniform,
	// counts it in a scene variable and tells the wing display, which saves the run once both are charged
	const glow = (name) => page.evaluate((name) => window.arena.getObjectByName(name).material.uniforms.u_glow.value, name);
	await placeScout(page, -3.6, -10.5);
	await expect.poll(() => text("Event line")).toBe("PYLON A ONLINE");
	await expect.poll(() => text("Wing status")).toBe("Pylons 1/2");
	await expect.poll(() => glow("Pylon A")).toBe(1);
	expect(await glow("Pylon B")).toBeCloseTo(0.05);
	expect(await page.evaluate(() => window.arena.getObjectByName("Pylon A").material !== window.arena.getObjectByName("Pylon B").material)).toBe(true);
	await placeScout(page, 3.6, -10.5);
	await expect.poll(() => text("Event line")).toBe("PYLON B ONLINE");
	await expect.poll(() => text("Wing status")).toBe("Pylons 2/2");
	await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith(":wing-run"))
		.map((key) => JSON.parse(localStorage[key])))).toEqual([{format: "nunu-behavior-save", version: 1, data: {seconds: expect.any(Number)}}]);
	// The behavior delay puts the hint back three seconds after the last message
	await expect.poll(() => text("Event line"), {timeout: 10000}).toBe("Fly the scout to the other pylon");
	await placeScout(page, 0, -8.4);

	// F calls the Amplify interface that Pylon A exposes from its Function node
	await page.keyboard.press("f");
	await expect.poll(() => text("Event line")).toBe("Pylon A amplified 21 → 42");

	// E instantiates the helper template with its own spinning script; Q destroys the latest one
	const helpers = () => page.evaluate(() => window.arena.getObjectByName("Drone bay").getObjectByName("Runtime templates")?.children.length ?? 0);
	await page.keyboard.press("e");
	await expect.poll(helpers).toBe(1);
	await page.keyboard.press("e");
	await expect.poll(helpers).toBe(2);
	await expect.poll(() => text("Bay status")).toBe("Helpers 2/4 · scanner sees 2");
	expect(await page.evaluate(() =>
	{
		const spins = [];
		window.arena.getObjectByName("Drone bay").getObjectByName("Runtime templates").traverse((object) =>
		{
			if (object.type === "LiteGraphScript") {spins.push(object.name);}
		});
		return spins;
	})).toEqual(["Helper drone · spin", "Helper drone · spin"]);
	await page.keyboard.press("q");
	await expect.poll(helpers).toBe(1);
	await expect.poll(() => text("Bay status")).toBe("Helpers 1/4 · scanner sees 1");

	// C enters the Wing view state and activates the wing camera; C again exits it
	const cameras = () => page.evaluate(() => window.arena.scene.cameras.map((camera) => camera.name));
	await page.keyboard.press("c");
	await expect.poll(cameras).toEqual(["Wing camera"]);
	await page.keyboard.press("c");
	await expect.poll(cameras).toEqual(["Camera"]);

	// V changes to the Vault scene, which counts the visit in a session variable; V again returns, where the
	// session variable proves the trip and the saved run record loads
	const scene = () => page.evaluate(() => window.arena.scene.name);
	await page.keyboard.press("v");
	await expect.poll(scene).toBe("Vault");
	await expect.poll(() => text("Vault visits")).toBe("Visits 1");
	await page.keyboard.press("v");
	await expect.poll(scene).toBe(title);
	await expect.poll(() => text("Run record")).toMatch(/^Last wing run · both pylons in \d+ s$/);

	await expect.poll(() => proven(page)).toEqual(rows);
	await expect.poll(() => text("Proof tally")).toBe(`Proven ${total} / ${total} · every system proven`);
	expect(await page.evaluate(() =>
	{
		const failed = [];
		window.arena.traverse((object) => {if (object.type === "LiteGraphScript" && object.graph.errors_in_execution) {failed.push(object.name);}});
		return failed;
	})).toEqual([]);

	// Graph Debug follows any of the running scripts (the return from the vault restarted the scene, without helpers)
	await clickText(page, "Graph Debug");
	await expect(page.getByLabel("Running graph").locator("option")).toHaveText(debugLabels(arenaScene));

	// Stop: runtime objects go away and the edited project is untouched
	await clickText(page, "Stop");
	expect(await page.evaluate((row) =>
	{
		const {program} = window.Editor;
		const runtime = [];
		program.traverse((object) => {if (object.name === "Runtime spawns" || object.name === "Runtime templates") {runtime.push(object);}});
		return {runtime: runtime.length, beacon: program.getObjectByName("Beacon A").visible,
			rover: program.getObjectByName("Rover").position.toArray(), fov: program.getObjectByName("Camera").fov,
			scout: program.getObjectByName("Scout").position.toArray(), gate: program.getObjectByName("Gate west").position.y,
			glow: program.getObjectByName("Pylon A").material.uniforms.u_glow.value, scene: program.scene?.name ?? program.children[0].name,
			proven: program.getObjectByName(row).userData.proven ?? null};
	}, automatic[0])).toEqual({runtime: 0, beacon: true, rover: [0, 0.15, 1.5], fov: 50, scout: [0, 0.36, -8.4], gate: 0.35, glow: 0.05,
		scene: title, proven: null});

	// Save and reopen: the same graphs and behavior definitions come back
	const saved = await page.evaluate(() =>
	{
		const data = window.Editor.program.toJSON();
		window.savedProject = JSON.stringify(data);
		return data;
	});
	await page.evaluate(() => window.Editor.loadProgram(new File([window.savedProject], "proving-ground.isp"), false));
	await expect.poll(() => page.evaluate(() => window.projectMessages.length), {timeout: 30000}).toBe(2);
	const reopened = await page.evaluate(() => window.Editor.program.toJSON());
	const graphsOf = (data) => Object.fromEntries(scriptsOf(data.object).map((script) => [script.name, script.graph]));
	expect(graphsOf(reopened)).toEqual(graphsOf(saved));
	expect(Object.keys(graphsOf(saved))).toEqual(allScripts);
	expect(reopened.object.behaviors).toEqual(saved.object.behaviors);
	expect(reopened.object.inputActions).toEqual(saved.object.inputActions);
});

test("the published runtime runs Graph Proving Ground", async ({page, runtime}) =>
{
	await page.goto(`/harness/runtime.html?project=/files/examples/litegraph-proving-ground.nsp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() => {window.arena = window.app.program;});
	await expect.poll(() => proven(page), {timeout: 15000}).toEqual(automatic);
	await expect.poll(() => page.evaluate(() => window.arena.getObjectByName("Proof tally").text)).toBe(`Proven ${automatic.length} / ${total}`);
	await page.evaluate(() =>
	{
		const rover = window.arena.getObjectByName("Rover");
		rover.position.set(-3.4, rover.position.y, -0.8);
	});
	await expect.poll(() => page.evaluate(() => window.arena.getObjectByName("Score").text)).toMatch(/^Beacons 1\/3/);
	await expect.poll(() => proven(page)).toContain("Beacon · proximity, once, visibility");
	// The gameplay wing runs standalone too: the pylon charges and the wing display hears it
	await page.evaluate(() =>
	{
		const scout = window.arena.getObjectByName("Scout");
		scout.body.position.set(-3.6, 0.36, -10.5);
	});
	await expect.poll(() => page.evaluate(() => window.arena.getObjectByName("Event line").text)).toBe("PYLON A ONLINE");
});

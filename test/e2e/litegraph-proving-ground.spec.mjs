import {readFileSync} from "node:fs";
import {test, expect} from "./fixtures.mjs";

/**
 * Graph Proving Ground: one project where nine LiteGraph scripts use every nunuStudio scene node together.
 * Each part sets userData.proven on its Proof board row once it has run; the test drives every control and
 * expects the board to reach 13 of 13, then checks Stop, a save and reopen, and the standalone runtime.
 */

const examples = new URL("../../source/files/examples/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("visual-script-catalog.json", examples))).nodes.map((node) => node.type);
const project = JSON.parse(readFileSync(new URL("litegraph-proving-ground.isp", examples)));
const title = project.object.name;

const scripts = ["Self test", "Rover drive", "Beacon collector", "Sentinel watch", "Bouncer jump", "Crystal pointer", "Windmill control",
	"Camera zoom", "Proof board"];
const automatic = ["Self test · spawn, delay, delete", "Self test · camera projection", "Self test · find, info, compare",
	"Sentinel · world transform + look at"];
const rows = [...automatic, "WASD · keyboard, branch, translate", "Beacon · proximity, once, visibility", "Beacon · audio playback",
	"Sentinel range · light settings", "Space · collision + physics impulse", "Crystal click · pointer + spawn copy",
	"X · delete spawned copy", "P · animation playback", "Right mouse · zoom projection"];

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
		return {x: bounds.left + (1 + point.x) * bounds.width / 2, y: bounds.top + (1 - point.y) * bounds.height / 2};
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

/** Every node of a serialized graph document, including subgraph definitions. */
function documentNodes(graph)
{
	return [...graph.nodes, ...(graph.definitions?.subgraphs ?? []).flatMap((definition) => definition.nodes)];
}

test("the project uses every scene node, with clean graphs and one shared Proof row", () =>
{
	const graphs = [];
	const visit = (object) =>
	{
		if (object.type === "LiteGraphScript") {graphs.push(object);}
		(object.children ?? []).forEach(visit);
	};
	visit(project.object);
	expect(graphs.map((script) => script.name)).toEqual(scripts);

	const used = new Set(graphs.flatMap((script) => documentNodes(script.graph).map((node) => node.type)));
	// The shader and texture nodes need a shader graph material; the Shader Examples cover them
	const sceneNodes = catalog.filter((type) => !/^nunu\/(material\/|camera\/depth_texture)/.test(type));
	expect(sceneNodes.filter((type) => !used.has(type))).toEqual([]);
	expect(sceneNodes.length).toBeGreaterThanOrEqual(31);

	const board = graphs.find((script) => script.name === "Proof board").graph;
	const definitions = board.definitions.subgraphs;
	expect(definitions.map((definition) => [definition.name, definition.inputs.map((input) => input.name),
		definition.outputs.map((output) => output.name)])).toEqual([["Proof row", ["row", "count in"], ["count out"]]]);
	expect(board.nodes.filter((node) => node.type === definitions[0].id)).toHaveLength(rows.length);

	const drive = graphs.find((script) => script.name === "Rover drive").graph;
	expect(drive.definitions.subgraphs.map((definition) => definition.name)).toEqual(["Format position"]);

	// Each Scene Object node is bound to an object of this project
	const uuids = new Set();
	const collect = (object) => {uuids.add(object.uuid); (object.children ?? []).forEach(collect);};
	collect(project.object);
	const bindings = graphs.flatMap((script) => documentNodes(script.graph)).filter((node) => node.type === "nunu/object");
	expect(bindings.filter((node) => !uuids.has(node.properties.nunu_uuid))).toEqual([]);
});

test("Graph Proving Ground proves every system, stops cleanly and reopens", async ({page}) =>
{
	test.setTimeout(120000);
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
	expect(await page.evaluate(() =>
	{
		const result = [];
		window.Editor.program.traverse((object) =>
		{
			if (object.type === "LiteGraphScript")
			{
				result.push({name: object.name, diagnostics: object.getDiagnostics().map((issue) => issue.message),
					execution: object.graph.checkExecution().issues.map((issue) => issue.message)});
			}
		});
		return result;
	})).toEqual(scripts.map((name) => ({name, diagnostics: [], execution: []})));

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

	// Self test and Sentinel prove themselves on start: spawn, wait, delete; camera lens; find by name; look at
	await expect.poll(() => proven(page)).toEqual(automatic);
	expect(await page.evaluate(() => window.arena.getObjectByName("Camera").fov)).toBe(45);
	expect(await page.evaluate(() => window.arena.getObjectByName("Self-test probe"))).toBeUndefined();
	await expect.poll(() => text("Proof tally")).toBe("Proven 4 / 13");
	await expect.poll(() => text(automatic[0])).toBe("✓ " + automatic[0]);
	expect(await text(rows[4])).toBe("○ " + rows[4]);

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
	await moveRover(page, 0, 1.5);
	await expect.poll(light).toBe("4dff88");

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

	await expect.poll(() => proven(page)).toEqual(rows);
	await expect.poll(() => text("Proof tally")).toBe("Proven 13 / 13 · every system proven");
	expect(await page.evaluate(() =>
	{
		const failed = [];
		window.arena.traverse((object) => {if (object.type === "LiteGraphScript" && object.graph.errors_in_execution) {failed.push(object.name);}});
		return failed;
	})).toEqual([]);

	// Graph Debug follows any of the nine running scripts
	await clickText(page, "Graph Debug");
	await expect(page.getByLabel("Running graph").locator("option")).toHaveText(scripts);

	// Stop: runtime objects go away and the edited project is untouched
	await clickText(page, "Stop");
	expect(await page.evaluate((row) =>
	{
		const {program} = window.Editor;
		const spawns = [];
		program.traverse((object) => {if (object.name === "Runtime spawns") {spawns.push(object);}});
		return {spawns: spawns.length, beacon: program.getObjectByName("Beacon A").visible,
			rover: program.getObjectByName("Rover").position.toArray(), fov: program.getObjectByName("Camera").fov,
			proven: program.getObjectByName(row).userData.proven ?? null};
	}, automatic[0])).toEqual({spawns: 0, beacon: true, rover: [0, 0.15, 1.5], fov: 50, proven: null});

	// Save and reopen: the same graphs come back and run again
	const saved = await page.evaluate(() =>
	{
		const data = window.Editor.program.toJSON();
		window.savedProject = JSON.stringify(data);
		return data;
	});
	await page.evaluate(() => window.Editor.loadProgram(new File([window.savedProject], "proving-ground.isp"), false));
	await expect.poll(() => page.evaluate(() => window.projectMessages.length), {timeout: 30000}).toBe(2);
	const reopened = await page.evaluate(() => window.Editor.program.toJSON());
	const graphsOf = (data) =>
	{
		const found = {};
		const visit = (object) =>
		{
			if (object.type === "LiteGraphScript") {found[object.name] = object.graph;}
			(object.children ?? []).forEach(visit);
		};
		visit(data.object);
		return found;
	};
	expect(graphsOf(reopened)).toEqual(graphsOf(saved));
	expect(Object.keys(graphsOf(saved))).toEqual(scripts);
});

test("the published runtime runs Graph Proving Ground", async ({page, runtime}) =>
{
	await page.goto(`/harness/runtime.html?project=/files/examples/litegraph-proving-ground.nsp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() => {window.arena = window.app.program;});
	await expect.poll(() => proven(page)).toEqual(automatic);
	await expect.poll(() => page.evaluate(() => window.arena.getObjectByName("Proof tally").text)).toBe("Proven 4 / 13");
	await page.evaluate(() =>
	{
		const rover = window.arena.getObjectByName("Rover");
		rover.position.set(-3.4, rover.position.y, -0.8);
	});
	await expect.poll(() => page.evaluate(() => window.arena.getObjectByName("Score").text)).toMatch(/^Beacons 1\/3/);
	await expect.poll(() => proven(page)).toContain("Beacon · proximity, once, visibility");
});

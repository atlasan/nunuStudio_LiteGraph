import {readFileSync} from "node:fs";
import {test, expect} from "./fixtures.mjs";

const playground = JSON.parse(readFileSync(new URL("../../source/files/examples/interaction-playground.isp", import.meta.url)));

test("shared behaviors keep instance bindings and state through standalone reopen", async ({page, runtime}) =>
{
	await page.goto(`/harness/runtime.html?project=/harness/legacy-litegraph.isp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	const setup = await page.evaluate((data) =>
	{
		const {Nunu} = window;
		window.app.pause();
		window.app.exit();
		const program = new Nunu.ObjectLoader().parse(data);
		program.canvas = document.getElementById("canvas");
		program.initialize();
		window.behaviorProgram = program;
		const a = program.getObjectByName("Door behavior A");
		const b = program.getObjectByName("Door behavior B");
		Nunu.setBehaviorVariable(a, "graph", "open", true);
		const isolated = Nunu.getBehaviorVariable(b, "graph", "open", false) === false;
		Nunu.resetBehaviorVariables(a);
		Nunu.setBehaviorOverride(a, "offset", [0, 3, 0]);
		const invalid = [];
		for (const value of [[0, NaN, 0], [1, 2], "bad"])
		{
			try { Nunu.setBehaviorOverride(a, "offset", value); } catch { invalid.push(true); }
		}
		return {isolated, invalid: invalid.length, separate: a.graph !== b.graph, sameDefinition: a.behaviorId === b.behaviorId,
			bound: Nunu.getBehaviorParameter(a, "target").name, otherOffset: Nunu.getBehaviorParameter(b, "offset"),
			ready: program.scene.behaviorRuntime.ready};
	}, playground);
	expect(setup).toEqual({isolated: true, invalid: 3, separate: true, sameDefinition: true, bound: "Door A", otherOffset: [0, 2.3, 0], ready: true});
	const toggles = await page.evaluate(() =>
	{
		const {Nunu, behaviorProgram: program} = window;
		const a = program.getObjectByName("Door behavior A");
		const b = program.getObjectByName("Door behavior B");
		const doorA = program.getObjectByName("Door A");
		const doorB = program.getObjectByName("Door B");
		// Dispatch only A's input node to prove its state/target do not leak to B.
		a.graph.getNodeById(1).triggerSlot(2, true);
		const first = [doorA.position.y, doorB.position.y];
		a.graph.getNodeById(1).triggerSlot(2, true);
		const second = [doorA.position.y, doorB.position.y];
		b.graph.getNodeById(1).triggerSlot(2, true);
		const third = [doorA.position.y, doorB.position.y];
		const saved = program.toJSON();
		program.dispose();
		const reopened = new Nunu.ObjectLoader().parse(saved);
		reopened.canvas = document.getElementById("canvas");
		reopened.initialize();
		const again = reopened.getObjectByName("Door behavior A");
		const result = {first, second, third, definitions: reopened.behaviors.length,
			parameter: Nunu.getBehaviorParameter(again, "offset"), reset: Nunu.getBehaviorVariable(again, "graph", "open", false),
			bound: Nunu.getBehaviorParameter(again, "target").name};
		reopened.dispose();
		return result;
	});
	expect(toggles.first[0]).toBeCloseTo(3.4);
	expect(toggles.first[1]).toBeCloseTo(0.4);
	expect(toggles.second).toEqual([0.4, 0.4]);
	expect(toggles.third[0]).toBeCloseTo(0.4);
	expect(toggles.third[1]).toBeCloseTo(2.7);
	expect(toggles).toMatchObject({definitions: 1, parameter: [0, 3, 0], reset: false, bound: "Door A"});
});

test("behavior inspector creates, attaches and resets parameters with undo", async ({page}) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate(() => window.Editor.loadProgram("/harness/legacy-litegraph.isp", false));
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Legacy Motion"));
	await page.evaluate(() => window.Editor.selectObject(window.Editor.program.getObjectByName("Legacy Motion")));
	const panel = page.locator(".behavior-inspector");
	await expect(panel).toBeVisible();
	await panel.getByLabel("New behavior name", {exact: true}).fill("Shared Motion");
	await panel.getByRole("button", {name: "Create Behavior", exact: true}).click();
	await expect(panel.getByLabel("Definition", {exact: true})).toHaveValue(/.+/);
	await panel.getByLabel("Parameter name", {exact: true}).fill("speed");
	await panel.getByLabel("Default (JSON; strings as text)", {exact: true}).fill("2");
	await panel.getByRole("button", {name: "Add Parameter", exact: true}).click();
	await expect(panel.getByLabel("speed (default)", {exact: true})).toHaveValue("2");
	await panel.getByLabel("speed (default)", {exact: true}).fill("7");
	await panel.getByLabel("speed (default)", {exact: true}).press("Tab");
	await expect(panel.getByLabel("speed (override)", {exact: true})).toHaveValue("7");
	await panel.getByRole("button", {name: "Reset speed", exact: true}).click();
	await expect(panel.getByLabel("speed (default)", {exact: true})).toHaveValue("2");
	await page.evaluate(() => window.Editor.undo());
	await expect(panel.getByLabel("speed (override)", {exact: true})).toHaveValue("7");
	await panel.getByRole("button", {name: "Make Local Copy", exact: true}).click();
	await expect(panel.getByLabel("Definition", {exact: true})).toHaveValue("");
	await expect(panel.getByLabel("speed (override)", {exact: true})).toHaveValue("7");
});

test("shared raw scene references remap on same-project and cross-project paste", async ({page}) =>
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await page.evaluate(() => window.Editor.loadProgram("/harness/legacy-litegraph.isp", false));
	await page.waitForFunction(() => window.Editor.program.getObjectByName("Legacy Motion"));
	await page.evaluate(() => window.Editor.selectObject(window.Editor.program.getObjectByName("Legacy Motion")));
	await page.locator(".behavior-inspector").getByRole("button", {name: "Create Behavior", exact: true}).click();
	const sameProject = await page.evaluate(() =>
	{
		const {Editor} = window;
		const script = Editor.program.getObjectByName("Legacy Motion");
		const target = Editor.program.getObjectByName("Legacy Target");
		Editor.selection = [script, target];
		Editor.copyObject();
		window.behaviorClipboard = Editor.clipboard.get("text");
		Editor.pasteObject(Editor.program.children[0]);
		const scripts = [];
		Editor.program.traverse((object) => {if (object.type === "LiteGraphScript") scripts.push(object);});
		const copied = scripts.find((object) => object !== script);
		const binding = copied.graph.getNodeById(1).properties.nunu_uuid;
		const copy = Editor.program.getObjectByProperty("uuid", binding);
		const preview = Editor.program.clone();
		preview.canvas = document.createElement("canvas");
		preview.initialize();
		preview.scene.update(1 / 60);
		const moved = preview.getObjectByProperty("uuid", copy.uuid).position.toArray();
		preview.dispose();
		return {sameDefinition: copied.behaviorId === script.behaviorId, remapped: binding !== target.uuid, moved};
	});
	expect(sameProject).toEqual({sameDefinition: true, remapped: true, moved: [3, 2, 1]});
	await page.evaluate(() => window.Editor.loadProgram("/harness/legacy-litegraph.isp", false));
	await page.waitForFunction(() => window.Editor.program.behaviors.length === 0);
	const crossProject = await page.evaluate(() =>
	{
		const {Editor} = window;
		Editor.clipboard.set(window.behaviorClipboard, "text");
		Editor.pasteObject(Editor.program.children[0]);
		const scripts = [];
		Editor.program.traverse((object) => {if (object.type === "LiteGraphScript") scripts.push(object);});
		const pasted = scripts.find((object) => object.localBehavior !== null);
		const binding = pasted.graph.getNodeById(1).properties.nunu_uuid;
		const preview = Editor.program.clone();
		preview.canvas = document.createElement("canvas");
		preview.initialize();
		preview.scene.update(1 / 60);
		const moved = preview.getObjectByProperty("uuid", binding).position.toArray();
		preview.dispose();
		return {local: pasted.behaviorId === "", snapshot: pasted.localBehavior.name, moved};
	});
	expect(crossProject).toEqual({local: true, snapshot: "Legacy Motion", moved: [3, 2, 1]});
});

test("Interaction Playground opens from Examples and supports mapped input, queued HUD and rover possession", async ({page}) =>
{
	await page.addInitScript(() =>
	{
		window.alert = () => {};
		window.confirm = () => true;
		window.mockBehaviorPads = [];
		Object.defineProperty(navigator, "getGamepads", {configurable: true, value: () => window.mockBehaviorPads});
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const visible = (text) => page.getByText(text, {exact: true}).filter({visible: true}).first();
	const click = async (text) =>
	{
		const bounds = await visible(text).boundingBox();
		await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
	};
	for (const label of ["File", "Examples", "Behavior Examples"]) await visible(label).hover();
	await click("Interaction Playground — Reusable Doors");
	await page.waitForFunction(() => window.Editor.program.name === "Interaction Playground");
	await click("Run");
	await page.evaluate(() =>
	{
		window.behaviorPreview = window.Editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== window.Editor.program);
	});
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.behaviorRuntime.ready)).toBe(true);
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Door behavior A").graph._frame)).toBeGreaterThan(0);
	await page.keyboard.press("e");
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Door A").position.y)).toBeGreaterThan(2);
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Event status").text)).toContain("scene event queue");
	await page.evaluate(() => {window.mockBehaviorPads = [{connected: true, axes: [0, 0], buttons: [{value: 1}]}];});
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Door A").position.y)).toBeCloseTo(0.4);
	await page.evaluate(() => {window.mockBehaviorPads = [];});
	await page.keyboard.press("p");
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.behaviorRuntime.controllers.size)).toBe(1);
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.cameras[0].name)).toBe("Rover camera");
	const start = await page.evaluate(() => window.behaviorPreview.program.getObjectByName("Rover").position.z);
	await page.keyboard.down("w");
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Rover").position.z)).toBeLessThan(start - 0.1);
	await page.keyboard.up("w");
	await page.keyboard.press("o");
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.behaviorRuntime.controllers.size)).toBe(0);
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.cameras[0].name)).toBe("Camera");
	const roverPosition = () => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Rover").position.toArray());
	const checkpoint = await roverPosition();
	await page.keyboard.press("k");
	await expect.poll(() => page.evaluate(() =>
		localStorage.getItem("nunu:behavior:" + window.behaviorPreview.program.uuid + ":rover"))).toContain('"position"');
	await page.keyboard.press("i");
	await expect.poll(() => page.evaluate(() =>
		[...window.behaviorPreview.program.scene.behaviorRuntime.controllers.keys()].map((object) => object.name))).toEqual(["Rover AI"]);
	await expect.poll(async () => (await roverPosition())[0]).toBeGreaterThan(checkpoint[0] + 0.02);
	await page.keyboard.press("o");
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.behaviorRuntime.controllers.size)).toBe(0);
	await page.keyboard.press("l");
	await expect.poll(roverPosition).toEqual(checkpoint);
	const diagnostics = await page.evaluate(() =>
	{
		const errors = [];
		window.behaviorPreview.program.traverse((object) =>
		{
			if (object.type === "LiteGraphScript") errors.push(...object.getDiagnostics().filter((issue) => issue.severity === "error").map((issue) => issue.message));
		});
		return errors;
	});
	expect(diagnostics).toEqual([]);
	await click("Stop");
});

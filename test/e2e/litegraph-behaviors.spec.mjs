import {readFileSync} from "node:fs";
import {test, expect} from "./fixtures.mjs";

const playground = JSON.parse(readFileSync(new URL("../../source/files/examples/interaction-playground.isp", import.meta.url)));

test("shared service gates keep independent motion and settings through standalone reopen", async ({page, runtime}) =>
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
		const a = program.getObjectByName("Gate A · Service Gate");
		const b = program.getObjectByName("Gate B · Service Gate");
		const gateA = a.parent, gateB = b.parent;
		const slide = (behavior) => behavior.graph._nodes.find((node) => node.type === "nunu/transform/toggle_slide");
		const advance = (frames) => {for (let i = 0; i < frames; i++) program.scene.update(1 / 60);};
		const invalid = [];
		for (const value of [[0, NaN, 0], [1, 2], "bad"])
		{
			try { Nunu.setBehaviorOverride(a, "travel", value); } catch { invalid.push(true); }
		}
		Nunu.setBehaviorOverride(a, "travel", [0, 1.8, 0]);
		Nunu.setBehaviorVariable(a, "graph", "exampleCounter", 3);
		const isolated = Nunu.getBehaviorVariable(b, "graph", "exampleCounter", 0) === 0;
		advance(2);
		const initial = gateA.position.y;
		slide(a).onAction("toggle");
		advance(12);
		const halfway = gateA.position.y;
		const otherStillClosed = gateB.position.y === initial;
		const synchronized = gateA.body.position.y === halfway;
		slide(a).onAction("toggle");
		const continuous = gateA.position.y === halfway;
		advance(60);
		const closed = gateA.position.y;
		slide(b).onAction("toggle");
		advance(65);
		const opened = gateB.position.y;
		const saved = new Nunu.ObjectLoader().parse(data);
		Nunu.setBehaviorOverride(saved.getObjectByName(a.name), "travel", [0, 1.8, 0]);
		const serialized = saved.toJSON();
		// Disposal during an active motion must clear the node’s state and the possession scope.
		slide(a).onAction("toggle");
		const runtime = program.scene.behaviorRuntime;
		program.dispose();
		const stopped = slide(a).slide === null && runtime.controllers.size === 0;
		const reopened = new Nunu.ObjectLoader().parse(serialized);
		reopened.canvas = document.getElementById("canvas");
		reopened.initialize();
		const again = reopened.getObjectByName(a.name);
		reopened.resize(400, 800);
		const viewport = reopened.scene.cameras[0].viewport.viewport.toArray();
		const result = {initial, halfway, closed, opened, continuous, synchronized, otherStillClosed, stopped, isolated,
			invalid: invalid.length, separate: a.graph !== b.graph, sameDefinition: a.behaviorId === b.behaviorId,
			definitions: reopened.behaviors.length, viewport, friction: reopened.scene.world.defaultContactMaterial.friction, travel: Nunu.getBehaviorParameter(again, "travel"),
			reset: Nunu.getBehaviorVariable(again, "graph", "exampleCounter", 0)};
		reopened.dispose();
		return result;
	}, playground);
	expect(setup).toMatchObject({continuous: true, synchronized: true, otherStillClosed: true, stopped: true,
		isolated: true, invalid: 3, separate: true, sameDefinition: true, definitions: 2, viewport: [0, 287, 400, 225], friction: 0, travel: [0, 1.8, 0], reset: 0});
	expect(setup.halfway).toBeGreaterThan(setup.initial + 0.1);
	expect(setup.halfway).toBeLessThan(setup.initial + 1.8);
	expect(setup.closed).toBeCloseTo(setup.initial);
	expect(setup.opened).toBeCloseTo(setup.initial + 1.73);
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
	await panel.getByText("Edit shared definition", {exact: true}).click();
	await panel.getByLabel("New variable name", {exact: true}).fill("uses");
	await panel.getByLabel("Variable type", {exact: true}).selectOption("number");
	await panel.getByRole("button", {name: "Add instance variable", exact: true}).click();
	await panel.getByLabel("Initial value for uses", {exact: true}).fill("4");
	await panel.getByRole("button", {name: "Save initial value", exact: true}).click();
	await panel.getByLabel("New event name", {exact: true}).fill("gate_opened");
	await panel.getByRole("button", {name: "Declare scene event", exact: true}).click();
	await panel.getByLabel("New machine name", {exact: true}).fill("Gate");
	await panel.getByRole("button", {name: "Add state machine", exact: true}).click();
	await panel.getByLabel("New state in Gate", {exact: true}).fill("Open");
	await panel.getByRole("button", {name: "Add state", exact: true}).click();
	await panel.getByRole("button", {name: "Add transition", exact: true}).click();
	const declaration = await page.evaluate(() => window.Editor.program.behaviors[0]);
	expect(declaration.variables).toEqual([{name: "uses", type: "number", default: 4}]);
	expect(declaration.events).toEqual([{name: "gate_opened", type: "string"}]);
	expect(declaration.stateMachines).toEqual([{name: "Gate", initial: "Idle", states: ["Idle", "Open"], transitions: [{from: "Idle", to: "Open"}]}]);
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

test("Rover Service Bay opens from Examples and supports gated docking with keyboard and gamepad", async ({page}, testInfo) =>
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
	await click("Interaction Playground — Rover Service Bay");
	await page.waitForFunction(() => window.Editor.program.name === "Interaction Playground · Rover Service Bay");
	const openGateGraph = await page.evaluate(() =>
	{
		const gate = window.Editor.program.getObjectByName("Gate B · Service Gate");
		window.Editor.selectObject(gate);
		return gate.graph.serialize().nodes.map((node) => node.title);
	});
	expect(openGateGraph).toEqual(["Gate action", "On gate press", "Open offset", "Travel time", "Raise or lower this gate"]);
	await expect(page.locator(".behavior-inspector").getByLabel("Gate action (override)", {exact: true})).toHaveValue("Gate B");
	await page.evaluate(() =>
	{
		const {gui, program} = window.Editor;
		const gate = program.getObjectByName("Gate B · Service Gate");
		gui.tree.traverse((node) =>
		{
			if (node.object === gate) node.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
	});
	await page.mouse.move(700, 300);
	const graphCanvas = page.locator(".litegraph-script-editor canvas");
	await expect(graphCanvas).toBeVisible();
	await graphCanvas.screenshot({path: testInfo.outputPath("00-service-gate-graph.png")});
	await page.evaluate(() =>
	{
		const gate = window.Editor.program.getObjectByName("Gate B · Service Gate");
		const input = gate.graph._nodes.find((node) => node.type === "nunu/input/action");
		gate.graph.getCanvas().getNodeMenuOptions(input).find((item) => item?.content === "Find input mapping in Project Explorer").callback();
	});
	const selectedAction = page.locator(".input-mapping-panel").getByLabel("Mapped action");
	await expect(selectedAction.locator("option:checked")).toHaveText("Gate B");
	await expect(page.locator(".input-mapping-panel").getByText("MOUSE · Left click · Gate B entrance")).toBeVisible();
	await click("Run");
	await page.evaluate(() =>
	{
		window.behaviorPreview = window.Editor.gui.tab.getActiveTab().find((tab) => tab.program && tab.program !== window.Editor.program);
	});
	await expect.poll(() => page.evaluate(() => window.behaviorPreview.program.scene.behaviorRuntime.controllers.size)).toBe(1);
	// Exercise actual keyboard events and mapped gamepad samples without tying simulation progress to headless GPU throughput.
	await page.evaluate(() => {
		const {canvas, program} = window.behaviorPreview;
		canvas.renderer.setAnimationLoop(null);
		program.clock.update = () => ({getDelta: () => 1 / 60});
		window.stepServiceBay = (frames, name, axis, threshold, direction) => {
			const advance = () => program.update();
			const object = name && program.getObjectByName(name);
			const reached = () => axis === "text" ? object?.text === threshold : direction * (object?.position[axis] - threshold) > 0;
			for (let frame = 0; frame < frames && !reached(); frame++) advance();
		};
	});
	const step = (...args) => page.evaluate((args) => window.stepServiceBay(...args), args);
	const position = (name, axis) => page.evaluate(([name, axis]) => window.behaviorPreview.program.getObjectByName(name).position[axis], [name, axis]);
	const rover = (axis) => position("Service Rover", axis);
	const height = (letter) => position(`Gate ${letter} shutter`, "y");
	const status = () => page.evaluate(() => window.behaviorPreview.program.getObjectByName("Dock Status").text);
	const capture = async (name) => {
		const canvas = await page.evaluateHandle(() => {
			const {canvas, program} = window.behaviorPreview;
			program.render(canvas.renderer);
			return program.canvas;
		});
		const file = testInfo.outputPath(name + ".png");
		await canvas.asElement().screenshot({path: file});
		await testInfo.attach(name, {path: file, contentType: "image/png"});
	};
	expect(await status()).toContain("PARK ON ITS LIT PAD");
	await capture("01-closed-service-bay");
	const clickGate = async (side) =>
	{
		const point = await page.evaluate((side) =>
		{
			const program = window.behaviorPreview.program;
			const bay = program.getObjectByName(side === "A" ? "Bay A · Cyan" : "Bay B · Amber");
			const face = bay.getObjectByName("Shutter housing");
			const camera = program.scene.cameras[0];
			const {viewport, width, height} = camera.viewport;
			const box = program.canvas.getBoundingClientRect();
			const position = face.getWorldPosition(face.position.clone()).project(camera);
			return [box.left + (viewport.x + (position.x + 1) / 2 * viewport.z) / width * box.width,
				box.top + (height - viewport.y - (position.y + 1) / 2 * viewport.w) / height * box.height];
		}, side);
		await page.mouse.click(...point);
		await step(90);
	};
	await clickGate("B");
	expect(await height("B")).toBeGreaterThan(2.36);
	expect(await height("A")).toBeCloseTo(0.74);
	await clickGate("B");
	expect(await height("B")).toBeCloseTo(0.74);
	await page.keyboard.down("a");
	await step(120, "Service Rover", "x", -3.48, -1);
	await page.keyboard.up("a");
	expect(await rover("x")).toBeLessThan(-3.48);
	await page.keyboard.down("w");
	await step(150);
	await page.keyboard.up("w");
	expect(await rover("z")).toBeLessThan(-0.2);
	expect(await rover("z")).toBeGreaterThan(-0.75); // the closed shutter blocks the rigidbody
	await page.keyboard.press("1");
	await step(90);
	expect(await height("A")).toBeGreaterThan(2.28);
	expect(await height("B")).toBeCloseTo(0.74);
	await page.keyboard.down("w");
	await step(180, "Dock Status", "text", "LAST DOCK  /  BAY A");
	await page.keyboard.up("w");
	expect(await status()).toBe("LAST DOCK  /  BAY A");
	await capture("02-docked-in-bay-a");
	await page.evaluate(() => {
		window.mockBehaviorPads = [{connected: true, axes: [0, 0], buttons: Array.from({length: 6}, (_, i) => ({value: i === 5 ? 1 : 0}))}];
	});
	await step(90);
	expect(await height("B")).toBeGreaterThan(2.36);
	await page.evaluate(() => {window.mockBehaviorPads[0].buttons[5].value = 0; window.mockBehaviorPads[0].axes[1] = 1;});
	await step(180, "Service Rover", "z", 0.3, 1);
	expect(await rover("z")).toBeGreaterThan(0.3);
	await page.evaluate(() => {window.mockBehaviorPads[0].axes = [1, 0];});
	await step(180, "Service Rover", "x", 3.48, 1);
	expect(await rover("x")).toBeGreaterThan(3.48);
	await page.evaluate(() => {window.mockBehaviorPads[0].axes = [0, -1];});
	await step(180, "Dock Status", "text", "LAST DOCK  /  BAY B");
	expect(await status()).toBe("LAST DOCK  /  BAY B");
	await page.evaluate(() => {window.mockBehaviorPads = [];});
	await step(2);
	await capture("03-docked-in-bay-b");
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

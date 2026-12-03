import {test, expect} from "./fixtures.mjs";

async function run(page, testCase)
{
	await page.goto("/harness/runtime.html?project=/harness/legacy-litegraph.isp");
	await page.waitForFunction(() => window.loaded === true);
	return page.evaluate((source) =>
	{
		window.app.pause();
		return new Function("InputActions", "return (" + source + ")(InputActions)")(window.Nunu.InputActions);
	}, testCase.toString());
}

test("input actions broadcast immutable samples and preserve between-frame taps", async ({page}) =>
{
	const result = await run(page, (InputActions) =>
	{
		const input = new InputActions([{name: "Gameplay", actions: [{name: "Interact", type: "boolean", bindings: [{device: "keyboard", key: 69}]}]}]);
		const program = {inputFrame: 1, keyboard: {keyPressed: () => false, keyJustPressed: () => true, keyJustReleased: () => true}};
		input.sample(program, []);
		const first = input.read("Interact");
		const second = input.read("Interact");
		input.sample(program, []);
		program.inputFrame++;
		program.keyboard.keyJustPressed = () => false;
		program.keyboard.keyJustReleased = () => false;
		input.sample(program, []);
		return {same: first === second, frozen: Object.isFrozen(first), first, next: input.read("Interact")};
	});
	expect(result.same).toBe(true);
	expect(result.frozen).toBe(true);
	expect(result.first).toMatchObject({value: false, down: false, pressed: true, released: true});
	expect(result.next).toMatchObject({pressed: false, released: false});
});

test("mapping contexts consume before listeners execute and release suppressed actions", async ({page}) =>
{
	const result = await run(page, (InputActions) =>
	{
		const action = (name) => ({name, type: "boolean", bindings: [{device: "keyboard", key: 32}]});
		const input = new InputActions([
			{name: "Gameplay", actions: [action("Jump")]},
			{name: "Menu", enabled: false, priority: 10, consume: true, actions: [action("Confirm")]}
		]);
		const program = {inputFrame: 1, keyboard: {keyPressed: () => true, keyJustPressed: () => false, keyJustReleased: () => false}};
		input.sample(program, []);
		const playing = input.read("Jump");
		input.setContext("Menu", true);
		program.inputFrame++;
		input.sample(program, []);
		const menu = {jump: input.read("Jump"), confirm: input.read("Confirm")};
		input.setContext("Menu", false);
		program.inputFrame++;
		input.sample(program, []);
		return {playing, menu, resumed: input.read("Jump"), confirmReleased: input.read("Confirm"), authoredEnabled: input.toJSON()[1].enabled};
	});
	expect(result.playing.down).toBe(true);
	expect(result.menu.jump).toMatchObject({down: false, released: true});
	expect(result.menu.confirm).toMatchObject({down: true, pressed: true});
	expect(result.resumed).toMatchObject({down: true, pressed: true});
	expect(result.confirmReleased.released).toBe(true);
	expect(result.authoredEnabled).toBe(false);
});

test("gamepad axes support deadzones, vectors, disconnect, remapping and reset", async ({page}) =>
{
	const result = await run(page, (InputActions) =>
	{
		const input = new InputActions([{name: "Gameplay", actions: [{name: "Move", type: "vec2", deadzone: 0.2, bindings: [
			{device: "gamepad", axis: 0, component: 0}, {device: "gamepad", axis: 1, component: 1}
		]}]}]);
		const program = {inputFrame: 1};
		const pads = [{axes: [0.1, 0.1], connected: true}];
		input.sample(program, pads);
		const quiet = input.read("Move");
		pads[0].axes = [1, 1];
		program.inputFrame++;
		input.sample(program, pads);
		const move = input.read("Move");
		program.inputFrame++;
		input.sample(program, []);
		const disconnected = input.read("Move");
		input.remap("Gameplay", "Move", [{device: "keyboard", key: 68, component: 0}]);
		program.keyboard = {keyPressed: () => true};
		program.inputFrame++;
		input.sample(program, []);
		const remapped = input.read("Move");
		input.reset();
		program.inputFrame++;
		input.sample(program, []);
		return {quiet, move, disconnected, remapped, reset: input.read("Move"), authoredDevice: input.toJSON()[0].actions[0].bindings[0].device};
	});
	expect(result.quiet.value).toEqual([0, 0]);
	expect(Math.hypot(...result.move.value)).toBeCloseTo(1);
	expect(result.move.pressed).toBe(true);
	expect(result.disconnected).toMatchObject({down: false, released: true});
	expect(result.remapped.value).toEqual([1, 0]);
	expect(result.reset).toMatchObject({down: false, released: true});
	expect(result.authoredDevice).toBe("gamepad");
});

test("invalid mappings fail before replacing the authored input configuration", async ({page}) =>
{
	const result = await run(page, (InputActions) =>
	{
		const input = new InputActions([{name: "Gameplay", actions: []}]);
		let errors = 0;
		for (const contexts of [[{name: "Bad", actions: [{name: "A", type: "object", bindings: []}]}], [{name: "Bad", actions: [{name: "A", type: "number", bindings: [{device: "keyboard", key: -1}]}]}]])
		{
			try {input.configure(contexts);} catch (error) {errors++;}
		}
		return {errors, contexts: input.toJSON()};
	});
	expect(result.errors).toBe(2);
	expect(result.contexts).toEqual([{name: "Gameplay", priority: 0, enabled: true, consume: false, actions: []}]);
});

test("program input mappings validate, undo, redo and round-trip through the project loader", async ({page}) =>
{
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program?.inputActions);
	await page.evaluate(() => window.Editor.selectObject(window.Editor.program));
	const mappings = [{name: "Gameplay", actions: [{name: "Interact", type: "boolean", bindings: [{device: "keyboard", key: 69}, {device: "gamepad", button: 0}]}]}];
	const field = page.getByRole("textbox", {name: "Input action mappings"});
	await expect(field).toBeVisible();
	const previous = await page.evaluate(() => window.Editor.program.inputActions.toJSON());
	await field.fill(JSON.stringify(mappings));
	await page.getByLabel("Apply input mappings", {exact: true}).click();
	await expect(page.getByLabel("Input mapping status")).toHaveText("Input mappings applied.");
	const authored = await page.evaluate(() => window.Editor.program.inputActions.toJSON());
	expect(authored[0].actions[0].name).toBe("Interact");
	await page.evaluate(() => window.Editor.undo());
	expect(await page.evaluate(() => window.Editor.program.inputActions.toJSON())).toEqual(previous);
	await page.evaluate(() => window.Editor.redo());
	expect(await page.evaluate(() => window.Editor.program.inputActions.toJSON())).toEqual(authored);
	await field.fill('{"invalid":true}');
	await page.getByLabel("Apply input mappings", {exact: true}).click();
	await expect(page.getByLabel("Input mapping status")).toContainText("array");
	expect(await page.evaluate(() => window.Editor.program.inputActions.toJSON())).toEqual(authored);
	const reopened = await page.evaluate(() =>
	{
		const program = window.Editor.program;
		return program.clone(true).inputActions.toJSON();
	});
	expect(reopened).toEqual(authored);
	const visual = page.locator(".input-mapping-panel");
	await expect(visual.getByLabel("Mapped action")).toHaveValue("0");
	await visual.getByText("KEYBOARD · E", {exact: true}).click();
	await visual.getByLabel("Key", {exact: true}).fill("70");
	await visual.getByLabel("Key", {exact: true}).press("Tab");
	await expect(visual.getByText("KEYBOARD · F", {exact: true})).toBeVisible();
	expect(await page.evaluate(() => window.Editor.program.inputActions.toJSON()[0].actions[0].bindings[0].key)).toBe(70);
	await page.evaluate(() => window.Editor.undo());
	await expect(visual.getByText("KEYBOARD · E", {exact: true})).toBeVisible();
});

test("touch and XR input share frame samples and release when the device disappears", async ({page}) =>
{
	const result = await run(page, (InputActions) =>
	{
		const input = new InputActions([{name: "Devices", actions: [
			{name: "Touch", type: "boolean", bindings: [{device: "touch"}]},
			{name: "Select", type: "boolean", bindings: [{device: "xr", hand: "right", action: "select"}]}
		]}]);
		const canvas = document.createElement("canvas");
		const session = new EventTarget();
		const source = {handedness: "right"};
		session.inputSources = [source];
		let current = session;
		const program = {canvas, renderer: {xr: {getSession: () => current}}, inputFrame: 1};
		input.sample(program, []);
		canvas.dispatchEvent(new PointerEvent("pointerdown", {pointerType: "touch", pointerId: 73}));
		session.dispatchEvent(Object.assign(new Event("selectstart"), {inputSource: source}));
		program.inputFrame++;
		input.sample(program, []);
		const pressed = [input.read("Touch").pressed, input.read("Select").pressed];
		current = null;
		canvas.dispatchEvent(new PointerEvent("pointercancel", {pointerType: "touch", pointerId: 73}));
		program.inputFrame++;
		input.sample(program, []);
		const released = [input.read("Touch").released, input.read("Select").released];
		input.devices.dispose();
		return {pressed, released, detached: input.devices.canvas === null && input.devices.session === null};
	});
	expect(result).toEqual({pressed: [true, true], released: [true, true], detached: true});
});

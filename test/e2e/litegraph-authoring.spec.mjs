import {test, expect} from "./fixtures.mjs";

const project = "/harness/legacy-litegraph.isp";
const editor = (page, fn, arg) => page.evaluate(fn, arg);

/** Load a project and open its script in a LiteGraph tab. */
async function openScript(page, url = project, name = "Legacy Motion")
{
	await page.addInitScript(() => {window.alert = () => {};});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	await editor(page, (url) => window.Editor.loadProgram(url, false), url);
	await page.waitForFunction((name) => window.Editor.program.getObjectByName(name), name);
	await editor(page, (name) =>
	{
		const {program, gui} = window.Editor;
		const script = program.getObjectByName(name);
		gui.tree.traverse((node) =>
		{
			if (node.object === script) node.element.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
		});
	}, name);
	await expect(page.locator(".litegraph-script-editor canvas")).toBeVisible();
}

/** Client coordinates of a graph position in the script tab's canvas. */
function clientPoint(page, position)
{
	return editor(page, (position) =>
	{
		const graph = window.Editor.program.getObjectByName("Legacy Motion").graph;
		const canvas = graph.getCanvas();
		const [x, y] = canvas.convertOffsetToCanvas(position);
		const bounds = canvas.canvas.getBoundingClientRect();
		return {x: bounds.left + x, y: bounds.top + y};
	}, position);
}

test("graph edits share the project undo history with the scene", async ({page}) =>
{
	await openScript(page);
	const empty = await clientPoint(page, [250, 300]);
	await page.mouse.click(empty.x, empty.y);
	await editor(page, () =>
	{
		const graph = window.Editor.program.getObjectByName("Legacy Motion").graph;
		graph.add(graph.getNodeById(2).clone());
	});
	const nodes = () => editor(page, () => window.Editor.program.getObjectByName("Legacy Motion").graph._nodes.length);
	await expect.poll(nodes).toBe(4);

	await page.keyboard.press("Control+z");
	await expect.poll(nodes).toBe(3);
	expect(await editor(page, () => window.Editor.program.getObjectByName("Legacy Target") !== undefined)).toBe(true);

	await page.keyboard.press("Control+y");
	await expect.poll(nodes).toBe(4);
	const attached = await editor(page, () =>
	{
		const graph = window.Editor.program.getObjectByName("Legacy Motion").graph;
		return graph.getCanvas()?.graph === graph;
	});
	expect(attached).toBe(true);

	// Delete and F2 stay in the graph, in its node search box and with no graph selection:
	// no scene delete prompt and no rename of the selected object (the fixture fails on dialogs).
	await editor(page, () => window.Editor.selectObject(window.Editor.program.getObjectByName("Legacy Target")));
	await page.mouse.click(empty.x, empty.y);
	await editor(page, (point) =>
	{
		const canvas = window.Editor.program.getObjectByName("Legacy Motion").graph.getCanvas();
		canvas.showSearchBox(new MouseEvent("pointerdown", {clientX: point.x, clientY: point.y}));
	}, empty);
	const search = page.locator(".litesearchbox input");
	await expect(search).toBeFocused();
	await search.press("Delete");
	await search.press("F2");
	await search.press("Escape");
	await page.mouse.click(empty.x, empty.y);
	await expect(page.locator(".litegraph-script-editor canvas")).toBeFocused();
	await page.keyboard.press("Delete");
	await page.keyboard.press("F2");
	expect(await editor(page, () => window.Editor.program.getObjectByName("Legacy Target") !== undefined)).toBe(true);
});

test("undo and redo keep the canvas on the restored subgraph", async ({page}) =>
{
	await openScript(page, "/files/examples/visual-script-input-monitor.isp", "Listener B");
	const result = await editor(page, () =>
	{
		const {Editor} = window;
		const {graph} = Editor.program.getObjectByName("Listener B");
		const canvas = graph.getCanvas();
		const {id, subgraph} = graph._nodes.find((node) => node.subgraph);
		const inspect = () =>
		{
			const current = graph.getNodeById(id).subgraph;
			return {nodes: current._nodes.length, attached: canvas.graph === current, scale: canvas.ds.scale};
		};

		canvas.openSubgraph(subgraph);
		canvas.ds.scale = 0.8;
		const original = inspect();
		subgraph.add(subgraph._nodes.find((node) => node.type.startsWith("nunu/")).clone());
		const edited = inspect();
		Editor.undo();
		const undone = inspect();
		Editor.redo();
		return {original, edited, undone, redone: inspect()};
	});
	expect(result.edited.nodes).toBe(result.original.nodes + 1);
	expect(result.undone).toEqual(result.original);
	expect(result.redone).toEqual(result.edited);
});

test("dropping scene tree objects on the graph adds and rebinds Scene Object nodes", async ({page}) =>
{
	await openScript(page);
	const drop = async (name, position) =>
	{
		const point = await clientPoint(page, position);
		await editor(page, ({name, point}) =>
		{
			const {program, gui} = window.Editor;
			const object = program.getObjectByName(name);
			let source;
			gui.tree.traverse((node) => {if (node.object === object) source = node.element;});
			const canvas = program.getObjectByName("Legacy Motion").graph.getCanvas().canvas;
			const dataTransfer = new DataTransfer();
			const init = {bubbles: true, cancelable: true, dataTransfer, clientX: point.x, clientY: point.y};
			source.dispatchEvent(new DragEvent("dragstart", init));
			canvas.dispatchEvent(new DragEvent("dragover", init));
			canvas.dispatchEvent(new DragEvent("drop", init));
			source.dispatchEvent(new DragEvent("dragend", init));
		}, {name, point});
	};

	await drop("Replacement Target", [250, 300]);
	const added = await editor(page, () =>
	{
		const {program} = window.Editor;
		const graph = program.getObjectByName("Legacy Motion").graph;
		const node = graph._nodes.at(-1);
		return {nodes: graph._nodes.length, type: node.type, bound: node.properties.nunu_uuid === program.getObjectByName("Replacement Target").uuid};
	});
	expect(added).toEqual({nodes: 4, type: "nunu/object/binding", bound: true});
	await expect(page.locator(".litegraph-script-status")).toContainText("Added a Scene Object node for Replacement Target.");

	const center = await editor(page, () =>
	{
		const node = window.Editor.program.getObjectByName("Legacy Motion").graph.getNodeById(1);
		return [node.pos[0] + node.size[0] / 2, node.pos[1] + node.size[1] / 2];
	});
	await drop("Replacement Target", center);
	const rebound = await editor(page, () =>
	{
		const {program} = window.Editor;
		const graph = program.getObjectByName("Legacy Motion").graph;
		return {nodes: graph._nodes.length, bound: graph.getNodeById(1).properties.nunu_uuid === program.getObjectByName("Replacement Target").uuid};
	});
	expect(rebound).toEqual({nodes: 4, bound: true});

	// Both drops are project history steps.
	await editor(page, () => window.Editor.undo());
	expect(await editor(page, () =>
	{
		const {program} = window.Editor;
		return program.getObjectByName("Legacy Motion").graph.getNodeById(1).properties.nunu_uuid === program.getObjectByName("Legacy Target").uuid;
	})).toBe(true);
});

test("the script tab reports unbound and missing references", async ({page}) =>
{
	await openScript(page);
	const status = page.locator(".litegraph-script-status");
	await expect(status).toBeEmpty();
	await editor(page, () =>
	{
		const graph = window.Editor.program.getObjectByName("Legacy Motion").graph;
		graph.getNodeById(1).setProperty("nunu_uuid", "");
	});
	await expect(status).toContainText("Warning: Scene Object is not bound to an object.");
	await editor(page, () =>
	{
		const graph = window.Editor.program.getObjectByName("Legacy Motion").graph;
		graph.getNodeById(1).setProperty("nunu_uuid", "00000000-0000-4000-8000-000000000000");
	});
	await expect(status).toContainText("refers to an object that is not in this scene");
});

test("pasting a script with its targets points the copy at the pasted objects", async ({page}) =>
{
	await openScript(page);
	const result = await editor(page, () =>
	{
		const {Editor} = window;
		const {program} = Editor;
		const script = program.getObjectByName("Legacy Motion");
		const target = program.getObjectByName("Legacy Target");
		const reference = (object) => object.graph.getNodeById(1).properties.nunu_uuid;
		const scene = script.parent;

		Editor.selectObject(script);
		Editor.addToSelection(target);
		Editor.copyObject();
		const before = scene.children.length;
		Editor.pasteObject();
		const pasted = scene.children.slice(before);
		const pastedScript = pasted.find((object) => object.type === "LiteGraphScript");
		const pastedTarget = pasted.find((object) => object.name === "Legacy Target");

		Editor.copyObject(script);
		Editor.pasteObject();
		const alone = scene.children.at(-1);
		return {
			withTarget: reference(pastedScript) === pastedTarget.uuid && pastedTarget.uuid !== target.uuid,
			original: reference(script) === target.uuid,
			alone: reference(alone) === target.uuid
		};
	});
	expect(result).toEqual({withTarget: true, original: true, alone: true});
});

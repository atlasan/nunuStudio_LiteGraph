import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {test, expect} from "./fixtures.mjs";

// Historical compatibility tests explicitly requested for NBC-4/5.
test("curated checkpoint assets gain only explicit policy metadata", async () =>
{
	const root = new URL("../../", import.meta.url);
	const provenance = JSON.parse(readFileSync(new URL("source/lib/litegraph/RC0-POLICY-PROVENANCE.json", root)));
	for (const [file, entry] of Object.entries(provenance.files))
	{
		let text = readFileSync(new URL(file, root), "utf8");
		for (const fragment of entry.insertedFragments) text = text.split(fragment).join("");
		expect(createHash("sha256").update(text).digest("hex")).toBe(entry.beforeSha256);
	}
});

test("historical imports cancel atomically, choose once and save mixed policies", async ({page}) =>
{
	await page.addInitScript(() =>
	{
		window.policyChoice = null;
		window.policyPrompts = [];
		window.policyAlerts = [];
		window.prompt = (message) => {window.policyPrompts.push(message); return window.policyChoice;};
		window.alert = (message) => window.policyAlerts.push(message);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.Editor?.program);
	const data = JSON.parse(readFileSync(new URL("../harness/legacy-litegraph.isp", import.meta.url), "utf8"));
	const visit = (object) =>
	{
		if (object.type === "LiteGraphScript") return object;
		for (const child of object.children || []) {const found = visit(child); if (found) return found;}
	};
	const original = visit(data.object);
	original.name = "NBC legacy one";
	original.graph = {version: 0.4, litegraph_version: "0.18.1", litegraph_modes: 2, config: {}, nodes: [{id: 1, type: "logic/selector", pos: [91, 73], size: [220, 90], mode: 0, properties: {}}], links: []};
	const definition = {id: "historical-shared", name: "Historical shared", version: 1, graph: structuredClone(original.graph)};
	original.behaviorId = definition.id;
	original.localBehavior = structuredClone(definition);
	const unused = structuredClone(definition);
	unused.id = "historical-unused";
	const explicit = structuredClone(definition);
	explicit.id = "saved-current";
	explicit.graph.config.litegraph_compatibility = {version: 1, profile: "current"};
	explicit.graph.nodes[0].litegraph_compatibility = {version: 1, profile: "legacy"};
	data.object.behaviors = [definition, unused, explicit];
	const copy = structuredClone(original);
	copy.uuid = "bbbbbbbb-1111-4111-8111-111111111111";
	copy.name = "NBC legacy two";
	const current = structuredClone(original);
	current.uuid = "cccccccc-1111-4111-8111-111111111111";
	current.name = "NBC explicit current";
	current.behaviorId = "";
	current.graph.config.litegraph_compatibility = {version: 1, profile: "current"};
	const parent = (object) =>
	{
		if ((object.children || []).includes(original)) {object.children.push(copy, current); return true;}
		return (object.children || []).some(parent);
	};
	parent(data.object);
	data.object.name = "NBC policy import";
	const inputBefore = JSON.stringify(data);
	const before = await page.evaluate(() => window.Editor.program.uuid);
	await page.evaluate((data) => window.Editor.loadProgram(new File([JSON.stringify(data)], "nbc.isp"), false), data);
	await page.waitForFunction(() => window.policyAlerts.length > 0);
	expect(await page.evaluate(() => window.Editor.program.uuid)).toBe(before);
	expect(await page.evaluate(() => window.policyPrompts.length)).toBe(1);
	expect(JSON.stringify(data)).toBe(inputBefore);
	await expect.poll(() => page.problems.length).toBe(1);
	expect(page.problems[0]).toContain("Choose legacy (pre-node-base) or current (checkpoint)");
	page.problems.length = 0; // The asserted deliberate refusal is the only expected error.
	await page.evaluate(() => {window.policyChoice = "legacy"; window.policyPrompts = []; window.policyAlerts = [];});
	await page.evaluate((data) => window.Editor.loadProgram(new File([JSON.stringify(data)], "nbc.isp"), false), data);
	await page.waitForFunction(() => window.Editor.program.name === "NBC policy import");
	expect(await page.evaluate(() => window.policyPrompts.length)).toBe(1);
	expect(await page.evaluate(() => ["NBC legacy one", "NBC legacy two", "NBC explicit current"].map((name) => window.Editor.program.getObjectByName(name).graph.getCompatibilityProfile()))).toEqual(["legacy", "legacy", "current"]);
	expect(await page.evaluate(() => window.Editor.program.behaviors.map((definition) => definition.graph.config.litegraph_compatibility.profile))).toEqual(["legacy", "legacy", "current"]);
	expect(await page.evaluate(() => window.Editor.program.behaviors[2].graph.nodes[0].litegraph_compatibility.profile)).toBe("legacy");
	expect(await page.evaluate(() => window.Editor.program.getObjectByName("NBC legacy one").localBehavior.graph.config.litegraph_compatibility.profile)).toBe("legacy");
	const download = page.waitForEvent("download");
	await page.evaluate(() => window.Editor.saveProgram("nbc-saved.isp", false, true, true));
	const saved = readFileSync(await (await download).path(), "utf8");
	await page.evaluate(() => {window.policyChoice = null; window.policyPrompts = []; window.policyBeforeReopen = window.Editor.program;});
	await page.evaluate((saved) => window.Editor.loadProgram(new File([saved], "nbc-reopen.isp"), false), saved);
	await page.waitForFunction(() => window.Editor.program !== window.policyBeforeReopen && window.Editor.program.name === "NBC policy import");
	expect(await page.evaluate(() => window.policyPrompts.length)).toBe(0);
	expect(await page.evaluate(() => Array.from(window.Editor.program.getObjectByName("NBC legacy one").graph.getNodeById(1).pos))).toEqual([91, 73]);
	const savedData = JSON.parse(saved);
	expect(savedData.object.behaviors.map((definition) => definition.graph.config.litegraph_compatibility.profile)).toEqual(["legacy", "legacy", "current"]);
	const playback = await page.evaluate(() =>
	{
		const program = window.Editor.program.clone();
		program.canvas = document.createElement("canvas");
		program.initialize();
		const script = program.getObjectByName("NBC legacy one");
		const result = {profile: script.graph.getCompatibilityProfile(), node: script.graph.getNodeById(1).id, prompts: window.policyPrompts.length};
		program.dispose();
		return result;
	});
	expect(playback).toEqual({profile: "legacy", node: 1, prompts: 0});
	expect(JSON.stringify(data)).toBe(inputBefore);

});

test("legacy ordinary Stop keeps a node session but script-owner disposal releases it", async ({page, runtime}) =>
{
	await page.goto(`/harness/runtime.html?project=/harness/legacy-litegraph.isp&runtime=${runtime}`);
	await page.waitForFunction(() => window.loaded === true);
	await page.evaluate(() => window.app.pause());
	const result = await page.evaluate(async () =>
	{
		const script = new window.Nunu.LiteGraphScript({config: {litegraph_compatibility: {version: 1, profile: "legacy"}}, nodes: [{id: 1, type: "network/websocket", pos: [0, 0], size: [220, 90], mode: 0, properties: {}}], links: []});
		const node = script.graph.getNodeById(1);
		let closed = 0;
		node._ws = {close() {closed++;}};
		await script.initialize();
		script.graph.stop();
		const afterStop = closed;
		script.dispose();
		await script.graph.whenIdle();
		return {afterStop, afterDispose: closed, nodes: script.graph._nodes.length};
	});
	expect(result).toEqual({afterStop: 0, afterDispose: 1, nodes: 1});
});

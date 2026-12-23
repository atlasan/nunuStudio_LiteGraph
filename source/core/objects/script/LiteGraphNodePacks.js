import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {getNunuNodeTypes} from "./LiteGraphNodeCatalog.js";

/**
 * Titles of the nunuStudio node packs, by the domain in the node type (nunu/<domain>/<name>).
 *
 * @type {Object}
 */
const domainTitles = Object.freeze({
	animation: "Animation",
	audio: "Audio",
	behavior: "Behaviors",
	camera: "Cameras",
	data: "Data",
	input: "Input",
	light: "Lights",
	material: "Materials",
	object: "Objects",
	phase: "Phases",
	physics: "Physics",
	query: "Queries",
	save: "Save slots",
	script: "Script",
	text: "Text",
	texture: "Textures and effects",
	transform: "Transforms",
	xr: "XR"
});

/**
 * LiteGraph packs a game script offers besides the nunuStudio packs. The others (audio, MIDI, graphics, geometry,
 * gamepad, network, Socket.IO, libraries, HTML and the LiteGraph meta nodes) stay loadable and can be turned on in the
 * node palette's Packs panel.
 *
 * @type {Array}
 */
const gamePacks = Object.freeze([
	"nunu/",
	"litegraph/core",
	"litegraph/basic",
	"litegraph/events",
	"litegraph/logic",
	"litegraph/math",
	"litegraph/math3d",
	"litegraph/math-tools",
	"litegraph/strings",
	"litegraph/lists",
	"litegraph/objects",
	"litegraph/object-tools",
	"litegraph/scripting",
	"litegraph/browser",
	"litegraph/watch",
	"litegraph/interface",
	"litegraph/gltextures",
	"litegraph/glshaders",
	"litegraph/glfx"
]);

/**
 * Pack id of a nunuStudio node type: nunu/<domain>, or nunu/texture for the texture and effect nodes.
 *
 * @method packOf
 * @param {string} type Node type.
 * @return {string} Pack id.
 */
function packOf(type)
{
	const parts = type.split("/");
	return parts[0] === "nunu" && parts.length > 2 ? "nunu/" + parts[1] : "nunu/texture";
}

/**
 * Group the nunuStudio node types into LiteGraph packs, one per domain, and make the game flavour the default.
 *
 * The packs are built in (as LiteGraph's own are), so new nodes carry no pack stamp and saved graphs do not change.
 * Shader graph types stay outside packs, so every flavour offers them in shader graphs.
 *
 * @method registerNunuNodePacks
 */
function registerNunuNodePacks()
{
	const packs = new Map();
	for (const type of getNunuNodeTypes())
	{
		const id = packOf(type);
		if (!packs.has(id))
		{
			packs.set(id, []);
		}
		packs.get(id).push(type);
	}

	for (const [id, nodes] of packs)
	{
		const domain = id.slice("nunu/".length);
		LiteGraph.packs.register({
			id: id,
			version: "1.0.0",
			title: "nunuStudio " + (domainTitles[domain] || domain),
			description: "nunuStudio nodes: " + (domainTitles[domain] || domain) + ".",
			builtin: true,
			nodes: nodes
		});
	}

	LiteGraph.packs.registerFlavor({
		id: "nunu/game",
		title: "nunuStudio game",
		description: "nunuStudio nodes with LiteGraph events, logic, math, strings, lists, objects, scripting, widgets and WebGL textures.",
		packs: gamePacks
	});
	LiteGraph.packs.setDefaultFlavor("nunu/game");
}

export {registerNunuNodePacks};

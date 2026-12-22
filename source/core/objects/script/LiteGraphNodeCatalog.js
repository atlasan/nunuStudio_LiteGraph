import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {renamedNodeTypes, renamedNodeInputs} from "./LiteGraphNodeRenames.js";
import {behaviorPhases} from "./LiteGraphContext.js";

/** nunuStudio node types in registration order (packs group them in this order). */
const nunuTypes = [];

// Runtime capabilities nunuStudio nodes declare. LiteGraph checks registered ones in getMissingCapabilities and the
// palette's supportedOnly; xr and webcam stay unregistered, so authoring them is never hidden.
LiteGraph.registerCapability("scene", {probe: function() { return true; }, description: "a nunuStudio scene"});
LiteGraph.registerCapability("gpu", {probe: function() { return typeof WebGLRenderingContext !== "undefined" || typeof WebGL2RenderingContext !== "undefined"; }, description: "WebGL rendering"});
LiteGraph.registerCapability("code", {probe: function() { return true; }, description: "runs code written in the graph"});
LiteGraph.registerCapability("storage", {probe: function() { return true; }, description: "project save slots"});

// What vendored LiteGraph types need, in the same terms as the nunuStudio catalog.
LiteGraph.declareCapabilities(["texture/", "fx/", "shader::"], ["gpu"]);
LiteGraph.declareCapabilities(["basic/script", "math/formula", "texture/canvas2D", "objects/evaluate"], ["code"]);
LiteGraph.declareCapabilities(["graphics/webcam", "texture/webcam"], ["webcam"]);
LiteGraph.declareCapabilities(["basic/file", "basic/download", "texture/texture", "texture/textureChannels", "network/"], ["network"]);

/**
 * One registration path for stable IDs, discovery metadata and executable nodes.
 *
 * The catalog entry is stored in the LiteGraph definition as def.meta.nunu; its capabilities are the definition's.
 * A node that implements onPhase runs in every engine phase.
 */
function registerNunuNode(type, constructor, definition)
{
	if (nunuTypes.includes(type)) { throw new Error("Duplicate nunu node type: " + type); }
	if (!definition.category || !definition.accepts || !definition.effect) { throw new Error("Incomplete nunu node definition: " + type); }
	const entry = Object.assign({
		type: type,
		title: constructor.title,
		description: constructor.desc,
		since: 1,
		targetTypes: [definition.accepts],
		units: {},
		phase: "frame",
		capabilities: type.startsWith("texture/") || type.startsWith("fx/") ? ["gpu"] : ["scene"],
		deprecated: false
	}, definition);
	const own = constructor.def && typeof constructor.def === "object" ? constructor.def : {};
	const def = Object.assign({}, own, {capabilities: entry.capabilities, meta: Object.assign({}, own.meta, {nunu: entry})});
	if (typeof constructor.prototype.onPhase === "function")
	{
		def.execution = Object.assign({}, own.execution, {phases: behaviorPhases});
	}
	constructor.def = def;
	LiteGraph.registerNodeType(type, constructor);
	nunuTypes.push(type);
}

/**
 * Runtime capabilities a node type uses that the diagnostics bar notes: the definition's, without the scene and the
 * browser environment LiteGraph itself declares.
 *
 * @param {string} type Node type.
 * @return {Array} Capability names.
 */
function nodeCapabilities(type)
{
	const definition = LiteGraph.getNodeDefinition(type);
	return definition ? definition.capabilities.filter(function(capability) { return !environmentCapabilities.has(capability); }) : [];
}

const environmentCapabilities = new Set(["scene", "browser", "dom", "webgl", "midi", "node", "sys"]);

/**
 * Catalog entry of a nunu node type, without building a node.
 *
 * @param {string} type Node type.
 * @return {Object} Frozen catalog entry, or null for types registered outside nunuStudio.
 */
function getNunuNodeDefinition(type)
{
	const definition = LiteGraph.getNodeDefinition(type);
	return definition && definition.meta.nunu || null;
}

// Graphs saved with a renamed type load as the new type.
for (const [oldType, newType] of Object.entries(renamedNodeTypes))
{
	// LiteGraph names replacement fields in snake case.
	const mapping = {old_type: oldType, new_type: newType, auto: true, reason: "Renamed nunuStudio node type"}; // eslint-disable-line camelcase
	if (renamedNodeInputs[oldType])
	{
		mapping.inputs = renamedNodeInputs[oldType];
	}
	LiteGraph.registerNodeReplacement(mapping);
}

/**
 * Every node type registered through registerNunuNode, in registration order.
 *
 * @return {Array} Node types.
 */
function getNunuNodeTypes()
{
	return nunuTypes.slice();
}

/** Portable, detached copies: safe for UI, docs and exported catalog JSON. Ports come from LiteGraph, built once per type. */
function getNunuNodeCatalog()
{
	return nunuTypes.map(function(type)
	{
		const slots = LiteGraph.getNodeSlots(type);
		const ports = function(list) { return list.map(function(port) { return {name: port.name, type: port.type}; }); };
		return JSON.parse(JSON.stringify(Object.assign({}, getNunuNodeDefinition(type), {inputs: ports(slots.inputs), outputs: ports(slots.outputs), properties: slots.properties})));
	}).sort(function(a, b) { return a.category.localeCompare(b.category) || a.title.localeCompare(b.title); });
}

export {registerNunuNode, getNunuNodeDefinition, getNunuNodeTypes, getNunuNodeCatalog, nodeCapabilities};

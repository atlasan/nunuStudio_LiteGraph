import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {renamedNodeTypes, renamedNodeInputs} from "./LiteGraphNodeRenames.js";

const catalog = new Map();
const schemas = new Map();

/** One registration path for stable IDs, discovery metadata and executable nodes. */
function registerNunuNode(type, constructor, definition)
{
	if (catalog.has(type)) { throw new Error("Duplicate nunu node type: " + type); }
	if (!definition.category || !definition.accepts || !definition.effect) { throw new Error("Incomplete nunu node definition: " + type); }
	LiteGraph.registerNodeType(type, constructor);
	catalog.set(type, Object.freeze(Object.assign({
		type: type,
		title: constructor.title,
		description: constructor.desc,
		since: 1,
		targetTypes: [definition.accepts],
		units: {},
		phase: "frame",
		capabilities: type.startsWith("texture/") || type.startsWith("fx/") ? ["gpu"] : ["scene"],
		deprecated: false
	}, definition)));
}

/** Host capability audit includes vendored nodes, not just nunu adapters. */
function nodeCapabilities(type)
{
	const result = new Set(catalog.get(type)?.capabilities || []);
	if (/canvas2D|basic\/script|objects\/evaluate|math\/formula/.test(type)) result.add("code");
	if (/webcam/.test(type)) result.add("webcam");
	if (/network|websocket|file|download|texture\/texture/.test(type)) result.add("network");
	if (/^(texture|fx)\//.test(type) || /^shader::/.test(type)) result.add("gpu");
	return Array.from(result);
}

/**
 * Catalog entry of a nunu node type, without building a node.
 *
 * @param {string} type Node type.
 * @return {Object} Frozen catalog entry, or null for types registered outside nunuStudio.
 */
function getNunuNodeDefinition(type)
{
	return catalog.get(type) || null;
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
	return Array.from(catalog.keys());
}

/** Portable, detached copies: safe for UI, docs and exported catalog JSON. */
function getNunuNodeCatalog()
{
	return Array.from(catalog.values(), function(definition)
	{
		if (!schemas.has(definition.type))
		{
			var node = LiteGraph.createNode(definition.type);
			function ports(list)
			{
				return (list || []).map(function(port) { return {name: port.name, type: port.type}; });
			}
			schemas.set(definition.type, {inputs: ports(node.inputs), outputs: ports(node.outputs), properties: node.properties || {}});
		}
		return JSON.parse(JSON.stringify(Object.assign({}, definition, schemas.get(definition.type))));
	}).sort(function(a, b) { return a.category.localeCompare(b.category) || a.title.localeCompare(b.title); });
}

export {registerNunuNode, getNunuNodeDefinition, getNunuNodeTypes, getNunuNodeCatalog, nodeCapabilities};

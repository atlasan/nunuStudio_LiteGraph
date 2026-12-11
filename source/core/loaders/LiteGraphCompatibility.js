import {LGraph} from "../../lib/litegraph/litegraph.mini.js";

/** Prepare every canonical graph at one project/subtree import boundary, without constructing owners. */
function prepareObjectCompatibility(data, options = {})
{
	const graphs = [];
	const active = new Set();
	const graphField = (parent, key, path) =>
	{
		if (parent[key] !== undefined)
		{
			graphs.push({parent: parent, key: key, data: parent[key], path: path});
		}
	};
	const definition = (value, path) =>
	{
		if (!value || typeof value !== "object")
		{
			return value;
		}
		const copy = Object.assign({}, value);
		graphField(copy, "graph", path + ".graph");
		return copy;
	};
	const visit = (object, path) =>
	{
		if (!object || typeof object !== "object")
		{
			return object;
		}
		if (active.has(object))
		{
			throw new Error("Cyclic project object document");
		}
		active.add(object);
		try
		{
			const copy = Object.assign({}, object);
			if (object.type === "Program" && Array.isArray(object.behaviors))
			{
				copy.behaviors = object.behaviors.map((value, index) =>
				{
					return definition(value, path + ".behaviors[" + index + "]");
				});
			}
			if (object.type === "LiteGraphScript")
			{
				graphField(copy, "graph", path + ".graph");
				if (object.localBehavior)
				{
					copy.localBehavior = definition(object.localBehavior, path + ".localBehavior");
				}
			}
			if (Array.isArray(object.children))
			{
				copy.children = object.children.map((child, index) =>
				{
					return visit(child, path + ".children[" + index + "]");
				});
			}
			return copy;
		}
		finally
		{
			active.delete(object);
		}
	};
	const prepared = visit(data, "$.object");
	const paths = [];
	// Validate all markers before asking a question or allowing resources to be constructed.
	for (const entry of graphs)
	{
		try
		{
			LGraph.prepareCompatibility(entry.data, {compatibilityProfile: options.compatibilityProfile});
		}
		catch (error)
		{
			if (error.code !== "compatibility-required")
			{
				throw error;
			}
			for (const path of error.paths)
			{
				paths.push(entry.path + path.slice(1));
			}
		}
	}
	let profile = options.compatibilityProfile;
	if (paths.length)
	{
		const request = {code: "compatibility-required", profiles: ["legacy", "current"], paths: paths};
		profile = options.resolve ? options.resolve(request) : null;
		if (profile === null || profile === undefined)
		{
			const error = new Error("Choose legacy (pre-node-base) or current (checkpoint) compatibility for this unmarked import");
			Object.assign(error, request);
			throw error;
		}
		profile = LGraph.compatibilityMarker({version: 1, profile: profile}).profile;
	}
	for (const entry of graphs)
	{
		entry.parent[entry.key] = LGraph.prepareCompatibility(entry.data, {compatibilityProfile: profile});
	}
	return prepared;
}

export {prepareObjectCompatibility};

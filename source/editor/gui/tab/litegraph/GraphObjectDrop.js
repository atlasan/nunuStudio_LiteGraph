import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {canBindObject} from "../../../../core/objects/script/LiteGraphContext.js";

/** Whether a node input accepts scene object references. */
function acceptsObject(input)
{
	return Boolean(input) && typeof input.type === "string" && input.type.split(",").includes("nunu_object");
}

/** Objects a Scene Object node may bind: the same objects as its Bind selected scene object menu entry. */
function canReference(script, object)
{
	return Boolean(script && canBindObject(script, object));
}

/**
 * Drop a scene object on a script graph as one undoable step:
 * - on a Scene Object node: rebind it;
 * - on an object input of another node: add a bound Scene Object node to its left and connect it;
 * - anywhere else: add a bound Scene Object node at the drop position.
 *
 * @param {LGraph} graph Graph shown in the canvas, the script's root graph or one of its subgraphs.
 * @param {LiteGraphScript} script Script that owns the graph.
 * @param {Object3D} object Dropped scene object.
 * @param {number[]} position Drop position in graph coordinates.
 * @param {LGraphNode} [target] Node under the drop position.
 * @param {number} [slot] Input slot of the target under the drop position, -1 for none.
 * @return {{ok: boolean, message: string, node?: LGraphNode}}
 */
function dropSceneObject(graph, script, object, position, target = null, slot = -1)
{
	if (!canReference(script, object))
	{
		return {ok: false, message: "Drop an object from this script's scene."};
	}

	const label = object.name || object.type;
	if (target && target.type === "nunu/object/binding")
	{
		graph.transact("bindSceneObject", () => target.setProperty("nunu_uuid", object.uuid));
		return {ok: true, message: "Bound " + target.title + " to " + label + ".", node: target};
	}

	const input = target && target.inputs && slot >= 0 ? target.inputs[slot] || null : null;
	if (input && !acceptsObject(input))
	{
		return {ok: false, message: "Input " + input.name + " of " + target.title + " does not take scene objects."};
	}

	const node = LiteGraph.createNode("nunu/object/binding");
	graph.transact("referenceSceneObject", () =>
	{
		if (input)
		{
			const anchor = target.getConnectionPos(true, slot);
			node.pos = [target.pos[0] - node.size[0] - 60, anchor[1] - node.size[1] / 2];
		}
		else
		{
			node.pos = [position[0], position[1]];
		}
		graph.add(node);
		node.setProperty("nunu_uuid", object.uuid);
		if (input) node.connect(0, target, slot);
	});
	return {ok: true, node,
		message: input ? "Connected " + label + " to " + target.title + " (" + input.name + ")." : "Added a Scene Object node for " + label + "."};
}

export {acceptsObject, canReference, dropSceneObject};

import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";

/** Runtime-only object helpers. A script graph's host (graph.host) is its LiteGraphScript. */
const inputFrames = new WeakMap();

/** Engine phases, in the order a phased scene runs them. Nodes that implement onPhase run in all of them. */
const behaviorPhases = ["ready", "beforePhysics", "afterPhysics", "frame", "late"];
behaviorPhases.forEach(function(name, index)
{
	LiteGraph.registerPhase(name, {order: index * 10, fixed: name === "beforePhysics" || name === "afterPhysics"});
});

// A nested graph can run more than once during the same program input sample.
function firstInputFrame(node, program)
{
	if (!program || node.graph.ancestorsCall || inputFrames.get(node) === program.inputFrame)
	{
		return false;
	}
	inputFrames.set(node, program.inputFrame);
	return true;
}

/**
 * Fire a button-like input's pressed and released events once per input frame. Keyboard, Mouse and Input Action share it,
 * so nested graphs and repeated steps in one frame see each transition once.
 *
 * @param {LGraphNode} node Input node.
 * @param {Program} program Running program, or null.
 * @param {{pressed: boolean, released: boolean}} state Transitions sampled this frame.
 * @param {number} pressedSlot Output fired on press.
 * @param {number} releasedSlot Output fired on release.
 * @param {*} value Value sent with the events.
 */
function emitInputTransitions(node, program, state, pressedSlot, releasedSlot, value)
{
	if (!state || !firstInputFrame(node, program))
	{
		return;
	}
	if (state.pressed)
	{
		node.triggerSlot(pressedSlot, value);
	}
	if (state.released)
	{
		node.triggerSlot(releasedSlot, value);
	}
}

function scriptContext(node)
{
	const graph = node.graph && node.graph.rootGraph;
	const self = node.graph ? node.getHost() : null;
	return {
		self: self,
		script: self,
		owner: self ? (self.ownerUuid ? self.getScene()?.getObjectByProperty("uuid", self.ownerUuid) || null : self.parent) : null,
		scope: self ? self.lifetime : null,
		clock: self ? self.engineTime : 0,
		parent: self ? self.parent : null,
		scene: self ? self.getScene() : null,
		program: self ? self.getProgram() : null,
		graph: graph
	};
}

function canBindObject(script, object)
{
	var scene = script.getScene();
	return Boolean(scene && object && object.isObject3D && scene.getObjectByProperty("uuid", object.uuid) === object);
}

function vectorComponents(value)
{
	if (value && value.isVector3) { value = [value.x, value.y, value.z]; }
	if (!value || value.length !== 3) { return null; }
	var result = Array.from(value);
	return result.every(Number.isFinite) ? result : null;
}

/** Keep static objects in sync too; the engine leaves matrixAutoUpdate off for them. */
function updateObjectMatrix(object)
{
	object.updateMatrix();
	object.matrixWorldNeedsUpdate = true;
}

export {behaviorPhases, scriptContext, canBindObject, vectorComponents, updateObjectMatrix, firstInputFrame, emitInputTransitions};

/* eslint-disable camelcase -- LiteGraph and persisted node APIs. */
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext, vectorComponents, updateObjectMatrix, emitInputTransitions} from "../LiteGraphContext.js";
import {validObject, actionPorts, result} from "./LiteGraphObjectNodes.js";

/** Old projects stored only the done output. Append outcomes without moving it. */
function restoreOutcomes(node)
{
	for (const [index, port] of [[1, ["failed", LiteGraph.EVENT]], [2, ["success", "boolean"]], [3, ["message", "string"]]])
	{
		if (node.outputs.length === index) { node.addOutput(port[0], port[1]); }
	}
}

class NunuContext
{
	constructor()
	{
		this.addOutput("self", "nunu_object");
		this.addOutput("parent", "nunu_object");
		this.addOutput("scene", "nunu_object");
		this.addOutput("program", "object");
	}

	onExecute()
	{
		var context = scriptContext(this);
		this.setOutputData(0, context.self);
		this.setOutputData(1, context.parent);
		this.setOutputData(2, context.scene);
		this.setOutputData(3, context.program);
	}
}
NunuContext.title = "Script Context";
NunuContext.desc = "Objects belonging to this running script, never the editor preview.";

class NunuEvents
{
	constructor()
	{
		this.addOutput("started", LiteGraph.EVENT);
		this.addOutput("update", LiteGraph.EVENT);
		this.addOutput("stopped", LiteGraph.EVENT);
		this.addOutput("resized", LiteGraph.EVENT);
		this.addOutput("app data", LiteGraph.EVENT);
		this.addOutput("delta", "number");
		this.addOutput("time", "number");
		this.addOutput("size", "vec2");
		this.addOutput("data", 0);
	}

	publishTime()
	{
		this.setOutputData(5, this.graph.elapsed_time);
		this.setOutputData(6, this.graph.globaltime);
	}

	onStart()
	{
		this.publishTime();
		this.triggerSlot(0);
	}

	onExecute()
	{
		this.publishTime();
		this.triggerSlot(1, this.graph.elapsed_time);
	}

	onStop()
	{
		this.triggerSlot(2);
	}

	onResize(width, height)
	{
		this.setOutputData(7, [width, height]);
		this.triggerSlot(3, [width, height]);
	}

	onAppData(data)
	{
		this.setOutputData(8, data);
		this.triggerSlot(4, data);
	}
}
NunuEvents.title = "Scene Events";
NunuEvents.desc = "Engine lifecycle: started, update once per frame, stopped, resized and app data; delta and time are seconds. " +
	"Ready and Frame Tick give the same start and update with an interval, and the physics and late phases.";

class NunuKeyboard
{
	constructor()
	{
		this.properties = {key: 32};
		this.addWidget("number", "key code", 32, null, {property: "key", precision: 0, step: 1, min: 0, max: 255});
		this.addOutput("down", "boolean");
		this.addOutput("pressed", LiteGraph.EVENT);
		this.addOutput("released", LiteGraph.EVENT);
	}

	samplePreviewInput(program)
	{
		const key = Number(this.properties.key);
		this.setOutputData(0, Boolean(program.keyboard && program.keyboard.keyPressed(key)));
	}

	onExecute()
	{
		const program = scriptContext(this).program;
		const keyboard = program ? program.keyboard : null;
		const key = Number(this.properties.key);
		const valid = Number.isInteger(key) && key >= 0 && key <= 255 && keyboard;
		emitInputTransitions(this, program, valid ? {pressed: keyboard.keyJustPressed(key), released: keyboard.keyJustReleased(key)} : null, 1, 2, key);
	}
}
NunuKeyboard.title = "Keyboard";
NunuKeyboard.desc = "Read one key directly from nunuStudio's frame-synchronized input. 32 = Space, 65 = A, 87 = W. " +
	"For controls players can rebind, or a gamepad, use Input Action.";

class NunuMouse
{
	constructor()
	{
		this.properties = {button: 0};
		this.addWidget("number", "button", 0, null, {property: "button", precision: 0, step: 1, min: 0, max: 4});
		this.addOutput("position", "vec2");
		this.addOutput("delta", "vec2");
		this.addOutput("wheel", "number");
		this.addOutput("down", "boolean");
		this.addOutput("pressed", LiteGraph.EVENT);
		this.addOutput("released", LiteGraph.EVENT);
	}

	samplePreviewInput(program)
	{
		var mouse = program.mouse;
		var button = Number(this.properties.button);
		var valid = Number.isInteger(button) && button >= 0 && button < 5;
		this.setOutputData(0, mouse ? [mouse.position.x, mouse.position.y] : [0, 0]);
		this.setOutputData(1, mouse ? [mouse.delta.x, mouse.delta.y] : [0, 0]);
		this.setOutputData(2, mouse ? mouse.wheel : 0);
		this.setOutputData(3, Boolean(valid && mouse && mouse.buttonPressed(button)));
	}

	onExecute()
	{
		const {program} = scriptContext(this);
		const mouse = program ? program.mouse : null;
		const button = Number(this.properties.button);
		const valid = Number.isInteger(button) && button >= 0 && button < 5 && mouse;
		emitInputTransitions(this, program, valid ? {pressed: mouse.buttonJustPressed(button), released: mouse.buttonJustReleased(button)} : null, 4, 5, button);
	}
}
NunuMouse.title = "Mouse";
NunuMouse.desc = "Read the running program's mouse; position and movement use canvas pixels. " +
	"For rebindable buttons, use Input Action; to hover or click an object, use Pointer.";

class NunuGetTransform
{
	constructor()
	{
		this.addInput("object", "nunu_object,object");
		this.addOutput("position", "vec3");
		this.addOutput("rotation", "vec3");
		this.addOutput("scale", "vec3");
		this.addOutput("visible", "boolean");
	}

	onExecute()
	{
		var object = this.getInputData(0);
		if (!validObject(this, object)) { object = null; }
		for (var i = 0; i < 3; i++)
		{
			var value = object ? object[["position", "rotation", "scale"][i]] : null;
			this.setOutputData(i, value ? [value.x, value.y, value.z] : null);
		}
		this.setOutputData(3, object ? object.visible : false);
	}
}
NunuGetTransform.title = "Get Transform";
NunuGetTransform.desc = "Read local position, Euler rotation in radians, scale and visibility.";

/** Local transform fields the transform nodes write, in input order. */
const transformFields = ["position", "rotation", "scale"];

/**
 * Write local transform values to an object as one change. Every given value is checked before any is written, so an
 * invalid value leaves the object unchanged. Set Transform and the Set Position, Set Rotation and Set Scale nodes share it.
 *
 * @param {Object3D} object Object in the script's scene.
 * @param {Object} values Fields to write: position, rotation (Euler radians) and scale as three finite numbers, and visible
 * as a boolean. Fields that are not given stay unchanged.
 * @return {string} Why nothing was written, or an empty string when the values were written.
 */
function writeTransform(object, values)
{
	const vectors = {};
	for (const field of transformFields)
	{
		if (!Object.hasOwn(values, field))
		{
			continue;
		}
		vectors[field] = vectorComponents(values[field]);
		if (vectors[field] === null)
		{
			return "Transform vectors must contain three finite numbers.";
		}
	}
	if (Object.hasOwn(values, "visible") && typeof values.visible !== "boolean")
	{
		return "Visibility must be a boolean.";
	}
	for (const field of Object.keys(vectors))
	{
		object[field].fromArray(vectors[field]);
	}
	if (Object.hasOwn(values, "visible"))
	{
		object.visible = values.visible;
	}
	updateObjectMatrix(object);
	return "";
}

class NunuSetTransform
{
	constructor()
	{
		actionPorts(this);
		for (const field of transformFields)
		{
			this.addInput(field, "vec3");
		}
		this.addInput("visible", "boolean");
	}

	onConfigure() { restoreOutcomes(this); }

	onAction(action, param, options)
	{
		const object = this.getInputData(1);
		if (!validObject(this, object)) { result(this, false, "Choose an object in this script's scene.", null, options); return; }
		// Only connected inputs change the transform; a connected input without a value is an error.
		const values = {};
		transformFields.concat("visible").forEach((field, index) =>
		{
			if (this.isInputConnected(index + 2))
			{
				const value = this.getInputData(index + 2);
				values[field] = value === undefined ? null : value;
			}
		});
		const message = writeTransform(object, values);
		result(this, message === "", message, message === "" ? object : null, options);
	}
}
NunuSetTransform.title = "Set Transform";
NunuSetTransform.desc = "On apply, set connected local transform values. Rotation is radians; unconnected fields stay unchanged. " +
	"To keep one field following a value every step, use Set Position, Set Rotation or Set Scale.";

/**
 * A small node that keeps one transform field of an object following a vector every step its inputs have values.
 *
 * @param {string} field Transform field: position, rotation or scale.
 * @param {string} title Node title.
 * @param {string} description What the vector means.
 * @return {Function} Node class.
 */
function transformFieldNode(field, title, description)
{
	class SetTransformField
	{
		constructor()
		{
			this.addInput("object", "nunu_object,object");
			this.addInput(field, "vec3");
			this.addOutput("success", "boolean");
			this.addOutput("message", "string");
		}

		onExecute()
		{
			const object = this.getInputData(0);
			const value = this.getInputData(1);
			const message = validObject(this, object) ? writeTransform(object, {[field]: value === undefined ? null : value}) : "Use an object in this scene and a finite vec3.";
			this.setOutputData(0, message === "");
			this.setOutputData(1, message);
		}
	}
	SetTransformField.title = title;
	SetTransformField.desc = description + " Writes every step; for several fields at once on an event, use Set Transform.";
	return SetTransformField;
}

function motionNode(rotation)
{
	class Motion
	{
		constructor()
		{
			actionPorts(this);
			this.properties = {velocity: rotation ? [0, 1, 0] : [1, 0, 0]};
			this.addInput("velocity", "vec3");
			this.addInput("delta", "number");
			var self = this;
			for (var index = 0; index < 3; index++)
			{
				(function(axis)
				{
					self.addWidget("number", ["X", "Y", "Z"][axis] + (rotation ? " rad/s" : " units/s"), self.properties.velocity[axis], function(value)
					{
						var velocity = self.properties.velocity.slice();
						velocity[axis] = value;
						self.setProperty("velocity", velocity);
					}, {precision: 2, step: 0.1});
				})(index);
			}
		}

		onPropertyChanged(name, value)
		{
			if (name === "velocity" && value && value.length === 3)
			{
				for (var index = 0; index < 3; index++) { this.widgets[index].value = value[index]; }
			}
		}

		onConfigure()
		{
			restoreOutcomes(this);
			this.onPropertyChanged("velocity", this.properties.velocity);
		}

		onAction(action, param, options)
		{
			var object = this.getInputData(1);
			var velocity = vectorComponents(this.getInputOrProperty("velocity"));
			var delta = this.isInputConnected(3) ? this.getInputData(3) : this.graph.elapsed_time;
			if (!validObject(this, object) || !velocity || !Number.isFinite(delta) || delta < 0) { result(this, false, "Use an object in this scene, finite velocity and non-negative finite delta.", null, options); return; }
			var target = rotation ? object.rotation : object.position;
			const next = [target.x + velocity[0] * delta, target.y + velocity[1] * delta, target.z + velocity[2] * delta];
			if (!next.every(Number.isFinite)) { result(this, false, "Motion would produce a non-finite transform.", null, options); return; }
			target.set(next[0], next[1], next[2]);
			updateObjectMatrix(object);
			result(this, true, "", object, options);
		}
	}
	Motion.size = [260, 190];
	Motion.title = rotation ? "Rotate" : "Translate";
	Motion.desc = "On apply, integrate velocity using delta seconds (engine delta if unconnected). " + (rotation ? "Local Euler rotation, radians/sec." : "Position in parent axes, units/sec.");
	return Motion;
}

registerNunuNode("nunu/script/context", NunuContext, {category: "Scene", accepts: "Object3D", effect: "read"});
registerNunuNode("nunu/script/events", NunuEvents, {category: "Lifecycle", accepts: "Program", effect: "events"});
registerNunuNode("nunu/input/keyboard", NunuKeyboard, {category: "Input", accepts: "Program", effect: "read"});
registerNunuNode("nunu/input/mouse", NunuMouse, {category: "Input", accepts: "Program", effect: "read"});
registerNunuNode("nunu/transform/get", NunuGetTransform, {category: "Transforms", accepts: "Object3D", effect: "read"});
registerNunuNode("nunu/transform/set", NunuSetTransform, {category: "Transforms", accepts: "Object3D", effect: "write"});
registerNunuNode("nunu/transform/position_set", transformFieldNode("position", "Set Position", "Set a scene object's local position from a three-component vector."), {category: "Transforms", accepts: "Object3D", effect: "write"});
registerNunuNode("nunu/transform/rotation_set", transformFieldNode("rotation", "Set Rotation", "Set a scene object's local Euler rotation, in radians, from a three-component vector."), {category: "Transforms", accepts: "Object3D", effect: "write"});
registerNunuNode("nunu/transform/scale_set", transformFieldNode("scale", "Set Scale", "Set a scene object's local scale from a three-component vector."), {category: "Transforms", accepts: "Object3D", effect: "write"});
registerNunuNode("nunu/transform/translate", motionNode(false), {category: "Transforms", accepts: "Object3D", effect: "write"});
registerNunuNode("nunu/transform/rotate", motionNode(true), {category: "Transforms", accepts: "Object3D", effect: "write"});

import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext, vectorComponents} from "../LiteGraphContext.js";

function context(node)
{
	const value = scriptContext(node);
	const runtime = value.scene?.behaviorRuntime;
	if (!runtime?.controls || runtime.closed || !value.scope || value.scope.closed) throw new Error("Control operations require a running behavior in a scene.");
	return {...value, runtime};
}

function ports(node)
{
	node.mode = LiteGraph.ON_EVENT;
	node.addInput("apply", LiteGraph.ACTION);
	node.addOutput("done", LiteGraph.EVENT);
	node.addOutput("failed", LiteGraph.EVENT);
	node.addOutput("message", "string");
}

function failed(node, error, options)
{
	node.operationError = error.message;
	node.setOutputData(2, error.message);
	node.triggerSlot(1, error.message, null, options);
}

class Possess
{
	static get title() {return "Possess Controllable";}
	static get desc() {return "Transfer player or AI ownership, optionally hand off the active camera. Stop and target removal release possession and held commands.";}
	constructor()
	{
		ports(this);
		this.addInput("controller", "nunu_object");
		this.addInput("target", "nunu_object");
		this.addInput("release", LiteGraph.ACTION);
		this.addInput("camera", "nunu_object");
		this.addOutput("target", "nunu_object");
		this.properties = {motor: "simple"};
		this.addWidget("combo", "motor", "simple", null, {property: "motor", values: ["simple", "rigidbody"]});
	}

	onAction(action, param, options)
	{
		try
		{
			const {runtime, scope, owner} = context(this);
			const controller = this.isInputConnected(1) ? this.getInputData(1) : owner;
			if (action === "release") runtime.controls.release(controller);
			else
			{
				const camera = this.getInputData(4);
				if (this.isInputConnected(4) && !camera) throw new Error("The connected camera is unavailable.");
				runtime.controls.possess(scope, controller, this.getInputData(2), {camera: camera || null, motor: this.properties.motor});
			}
			this.setOutputData(3, runtime.controllers.get(controller)?.target || null);
			this.operationError = null;
			this.setOutputData(2, "");
			this.triggerSlot(0, this.getOutputData(3), null, options);
		}
		catch (error) {failed(this, error, options);}
	}
}

class Move
{
	static get title() {return "Move Controllable";}
	static get desc() {return "Set a retained world-space velocity command in units/second for either player or AI. Send zero when input ends. Motors run once per scene phase.";}
	constructor()
	{
		ports(this);
		this.addInput("controller", "nunu_object");
		this.addInput("velocity", "vec3");
	}

	onAction(action, param, options)
	{
		try
		{
			const {runtime, owner} = context(this);
			const controller = this.isInputConnected(1) ? this.getInputData(1) : owner;
			const velocity = vectorComponents(this.getInputData(2));
			if (!velocity) throw new Error("Use a finite velocity in world units/second.");
			const target = runtime.controls.command(controller, velocity);
			this.operationError = null;
			this.setOutputData(2, "");
			this.triggerSlot(0, target, null, options);
		}
		catch (error) {failed(this, error, options);}
	}
}

registerNunuNode("nunu/behavior/possess", Possess, {category: "Controllers", accepts: "Object3D", effect: "write", capabilities: ["scene"]});
registerNunuNode("nunu/behavior/move", Move, {category: "Controllers", accepts: "Object3D", effect: "write", capabilities: ["scene"]});

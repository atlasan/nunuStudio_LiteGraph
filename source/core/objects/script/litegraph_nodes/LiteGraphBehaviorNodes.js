import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext} from "../LiteGraphContext.js";
import {getBehaviorParameter, resolveBehaviorOwner, getBehaviorVariable, setBehaviorVariable, setRuntimeParameter} from "../BehaviorGraph.js";

class BehaviorOwner
{
	static get title() { return "Get Behavior Owner"; }
	static get desc() { return "The configured receiver of this behavior; defaults to the script's parent."; }
	constructor() { this.addOutput("owner", "nunu_object"); this.addOutput("found", "boolean"); }
	onExecute()
	{
		const script = scriptContext(this).self;
		const owner = script ? resolveBehaviorOwner(script) : null;
		this.setOutputData(0, owner);
		this.setOutputData(1, Boolean(owner));
	}
}

class BehaviorParameter
{
	static get title() { return "Get Parameter"; }
	static get desc() { return "Read an exposed typed parameter, using this instance's override or the shared default."; }
	constructor()
	{
		this.properties = {name: "speed"};
		this.addWidget("text", "parameter", "speed", null, {property: "name"});
		this.addOutput("value", 0);
		this.addOutput("found", "boolean");
	}
	onExecute()
	{
		try
		{
			const script = scriptContext(this).self;
			const value = script ? getBehaviorParameter(script, this.properties.name) : null;
			this.setOutputData(0, value);
			this.setOutputData(1, value !== null);
			this.operationError = null;
		}
		catch (error)
		{
			this.operationError = error.message;
			this.setOutputData(0, null);
			this.setOutputData(1, false);
		}
	}
}

class BehaviorVariable
{
	static get title() { return "Get Variable"; }
	static get desc() { return "Read a runtime variable. Instance is private to this behavior; Owner, Scene and Play Session share values in their respective scopes."; }
	constructor()
	{
		this.properties = {name: "value", scope: "graph", fallback: 0};
		this.addWidget("text", "name", "value", null, {property: "name"});
		this.addWidget("combo", "scope", "graph", null, {property: "scope", values: {graph: "Instance", object: "Owner", scene: "Scene", session: "Play Session"}});
		this.addOutput("value", 0);
	}
	onExecute()
	{
		const script = scriptContext(this).self;
		if (!script) { this.setOutputData(0, null); return; }
		try
		{
			this.setOutputData(0, getBehaviorVariable(script, this.properties.scope, this.properties.name, this.properties.fallback));
			this.operationError = null;
		}
		catch (error) { this.operationError = error.message; this.setOutputData(0, null); }
	}
}

class SetBehaviorVariable
{
	static get title() { return "Set Variable"; }
	static get desc() { return "Write a runtime variable in Instance, Owner, Scene or Play Session scope. Variables reset when their scope ends."; }
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {name: "value", scope: "graph"};
		this.addInput("apply", LiteGraph.ACTION);
		this.addInput("value", 0);
		this.addOutput("done", LiteGraph.EVENT);
		this.addOutput("failed", LiteGraph.EVENT);
		this.addOutput("message", "string");
		this.addWidget("text", "name", "value", null, {property: "name"});
		this.addWidget("combo", "scope", "graph", null, {property: "scope", values: {graph: "Instance", object: "Owner", scene: "Scene", session: "Play Session"}});
	}
	onAction(action, parameter, options)
	{
		try
		{
			const script = scriptContext(this).self;
			if (!script) throw new Error("Behavior is not attached to a scene.");
			const value = this.getInputData(1);
			setBehaviorVariable(script, this.properties.scope, this.properties.name, value);
			this.operationError = null;
			this.setOutputData(2, "");
			this.triggerSlot(0, value, null, options);
		}
		catch (error)
		{
			this.operationError = error.message;
			this.setOutputData(2, error.message);
			this.triggerSlot(1, error.message, null, options);
		}
	}
}

// Host state must refresh for each event call, including Ready before the first frame.
for (const constructor of [BehaviorOwner, BehaviorParameter, BehaviorVariable]) constructor.def = {execution: {pure: "volatile"}};

class SetRuntimeParameter extends SetBehaviorVariable
{
	static get title() { return "Set Runtime Parameter"; }
	static get desc() { return "Change a parameter marked runtime-editable. Graph Debug can apply the change to the authored instance."; }

	constructor()
	{
		super();
		this.widgets.pop();
		delete this.properties.scope;
	}

	onAction(action, param, options)
	{
		try
		{
			const {self} = scriptContext(this);
			const value = this.getInputData(1);
			setRuntimeParameter(self, this.properties.name, value);
			this.operationError = null;
			this.setOutputData(2, "");
			this.triggerSlot(0, value, null, options);
		}
		catch (error)
		{
			this.operationError = error.message;
			this.setOutputData(2, error.message);
			this.triggerSlot(1, error.message, null, options);
		}
	}
}

registerNunuNode("nunu/behavior/owner", BehaviorOwner, {category: "Behavior", accepts: "Object3D", effect: "read"});
registerNunuNode("nunu/behavior/parameter_set", SetRuntimeParameter, {category: "Behavior", accepts: "Behavior", effect: "write"});
registerNunuNode("nunu/behavior/parameter", BehaviorParameter, {category: "Behavior", accepts: "Behavior", effect: "read"});
registerNunuNode("nunu/behavior/variable", BehaviorVariable, {category: "Data", accepts: "Behavior", effect: "read"});
registerNunuNode("nunu/behavior/variable_set", SetBehaviorVariable, {category: "Data", accepts: "Behavior", effect: "write"});

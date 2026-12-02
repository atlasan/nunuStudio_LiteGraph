import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext} from "../LiteGraphContext.js";
import {resolveBehavior} from "../BehaviorGraph.js";

function context(node)
{
	const value = scriptContext(node);
	const runtime = value.scene && value.scene.behaviorRuntime;
	if (!runtime || runtime.closed || !value.scope || value.scope.closed) throw new Error("This operation needs a running behavior in a scene.");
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

function failure(node, error, options)
{
	node.operationError = error.message;
	node.setOutputData(2, error.message);
	node.triggerSlot(1, error.message, null, options);
}

function phaseNode(phase, title)
{
	class Phase
	{
		constructor()
		{
			this.mode = LiteGraph.ON_EVENT;
			this.properties = {enabled: true, interval: 0};
			this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
			this.addWidget("number", "interval seconds", 0, null, {property: "interval", min: 0});
			this.addOutput("tick", LiteGraph.EVENT);
			this.addOutput("delta", "number");
			this.addOutput("time", "number");
			this.elapsed = 0;
		}
		onStart() { this.elapsed = 0; }
		onBehaviorPhase(name, delta)
		{
			if (name !== phase || !this.properties.enabled) return;
			this.elapsed += delta;
			if (this.elapsed < Math.max(0, Number(this.properties.interval) || 0)) return;
			this.setOutputData(1, this.elapsed);
			this.setOutputData(2, this.graph.globaltime);
			this.triggerSlot(0, this.elapsed);
			this.elapsed = 0;
		}
	}
	Phase.title = title;
	Phase.desc = "Engine " + phase + " phase. Physics and late phases require phased scene scheduling.";
	return Phase;
}

for (const [phase, title] of [["ready", "Ready"], ["frame", "Frame Tick"], ["beforePhysics", "Before Physics"], ["afterPhysics", "After Physics"], ["late", "Late Tick"]])
{
	registerNunuNode("nunu/phase/" + phase, phaseNode(phase, title), {category: "Lifecycle", accepts: "Scene", effect: "events", phase});
}

class Delay
{
	static get title() { return "Behavior Delay"; }
	static get desc() { return "Game-time delay, cancelled on Stop or owner removal. A new apply replaces the pending delay."; }
	constructor()
	{
		ports(this);
		this.addInput("cancel", LiteGraph.ACTION);
		this.addInput("seconds", "number");
		this.addOutput("cancelled", LiteGraph.EVENT);
		this.properties = {seconds: 1};
		this.addWidget("number", "seconds", 1, null, {property: "seconds", min: 0});
		this.cancel = null;
	}
	onAction(action, param, options)
	{
		try
		{
			if (this.cancel) { this.cancel(); this.cancel = null; }
			if (action === "cancel") return;
			const {runtime, scope} = context(this);
			this.cancel = runtime.delay(scope, Number(this.getInputOrProperty("seconds")), () =>
			{
				this.cancel = null;
				this.triggerSlot(0, param, null, options);
			}, () => { if (!scope.closed) this.triggerSlot(3, null); });
			this.operationError = null;
		}
		catch (error) { failure(this, error, options); }
	}
	onStop() { if (this.cancel) this.cancel(); this.cancel = null; }
	onRemoved() { this.onStop(); }
}

class EmitEvent
{
	static get title() { return "Emit Behavior Event"; }
	static get desc() { return "Queue a scene-scoped event for the next scheduler boundary. Listeners are owned by their running behavior."; }
	constructor()
	{
		ports(this);
		this.addInput("value", 0);
		this.properties = {name: "interact"};
		this.addWidget("text", "event", "interact", null, {property: "name"});
	}
	onAction(action, param, options)
	{
		try
		{
			const {runtime, self} = context(this);
			if (!runtime.emit(this.properties.name, this.isInputConnected(1) ? this.getInputData(1) : param, self)) throw new Error("Event was rejected: check its name and queue limit.");
			this.operationError = null;
			this.triggerSlot(0, param, null, options);
		}
		catch (error) { failure(this, error, options); }
	}
}

class ReceiveEvent
{
	static get title() { return "On Behavior Event"; }
	static get desc() { return "Listen to a queued scene event; stop automatically removes this subscription."; }
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {name: "interact"};
		this.addWidget("text", "event", "interact", null, {property: "name"});
		this.addOutput("received", LiteGraph.EVENT);
		this.addOutput("value", 0);
		this.addOutput("sender", "nunu_object");
	}
	onStart()
	{
		const {runtime, scope} = context(this);
		this.unsubscribe = runtime.subscribe(scope, this.properties.name, (value, sender) =>
		{
			this.setOutputData(1, value);
			this.setOutputData(2, sender);
			this.triggerSlot(0, value);
		});
	}
	onStop() { if (this.unsubscribe) this.unsubscribe(); this.unsubscribe = null; }
	onRemoved() { this.onStop(); }
}

class State
{
	static get title() { return "Behavior State"; }
	static get desc() { return "An isolated state with entered, exited and active tick flows. Transition through the enter and exit ports."; }
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {initial: false, name: "Idle"};
		this.addWidget("text", "state", "Idle", null, {property: "name"});
		this.addWidget("toggle", "initial", false, null, {property: "initial"});
		this.addInput("enter", LiteGraph.ACTION);
		this.addInput("exit", LiteGraph.ACTION);
		this.addInput("guard", "boolean");
		this.addOutput("entered", LiteGraph.EVENT);
		this.addOutput("exited", LiteGraph.EVENT);
		this.addOutput("tick", LiteGraph.EVENT);
		this.addOutput("active", "boolean");
	}
	onStart() { this.active = false; this.setOutputData(3, false); }
	onBehaviorPhase(phase, delta)
	{
		if (phase === "ready" && this.properties.initial) this.onAction("enter");
		if (phase === "frame" && this.active) this.triggerSlot(2, delta);
	}
	onAction(action, param, options)
	{
		const next = action === "enter";
		if (next && this.isInputConnected(2) && !this.getInputData(2)) return;
		if (next === this.active) return;
		this.active = next;
		this.setOutputData(3, next);
		this.triggerSlot(next ? 0 : 1, param, null, options);
	}
}

class ChangeScene
{
	static get title() { return "Change Scene Safely"; }
	static get desc() { return "Change scenes after the current update finishes, outside active graph dispatch."; }
	constructor()
	{
		ports(this);
		this.properties = {scene: ""};
		this.addWidget("text", "scene name", "", null, {property: "scene"});
	}
	onAction(action, param, options)
	{
		try
		{
			const {runtime, program} = context(this);
			const target = program.children.find((child) => child.isScene && (child.uuid === this.properties.scene || child.name === this.properties.scene));
			if (!target) throw new Error("Choose a scene in this project.");
			runtime.pendingScene = target;
			this.triggerSlot(0, target, null, options);
		}
		catch (error) { failure(this, error, options); }
	}
}

class ExportInterface
{
	static get title() { return "Expose Function Interface"; }
	static get desc() { return "At Ready, expose a synchronous Function node on the behavior owner. Its first data input and output form the interface."; }
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {name: "Interact", functionNode: "", input: "number", output: "number"};
		for (const name of ["name", "functionNode"]) this.addWidget("text", name, this.properties[name], null, {property: name});
		for (const name of ["input", "output"]) this.addWidget("combo", name, "number", null, {property: name, values: ["boolean", "number", "string", "vec2", "vec3", "vec4", "object"]});
		this.addOutput("registered", "boolean");
	}
	onBehaviorPhase(phase)
	{
		if (phase !== "ready") return;
		const {runtime, scope, owner} = context(this);
		const id = this.properties.functionNode;
		const fn = this.graph.getNodeById(/^\d+$/.test(id) ? Number(id) : id);
		if (!fn || fn.type !== "graph/function") throw new Error("Choose a Function node ID in this graph.");
		this.removeInterface = runtime.registerInterface(scope, owner, this.properties.name, this.properties, (value) =>
		{
			const read = fn.getInputData;
			fn.getInputData = function(slot, ...args) { return slot === 1 ? value : read.call(this, slot, ...args); };
			try
			{
				if (fn.call() === false) throw new Error("Interface function has no definition.");
				return fn.getOutputData(1);
			}
			finally { fn.getInputData = read; }
		});
		this.setOutputData(0, true);
	}
	onStop() { if (this.removeInterface) this.removeInterface(); this.removeInterface = null; this.setOutputData(0, false); }
	onRemoved() { this.onStop(); }
}

class CallInterface
{
	static get title() { return "Call Behavior Interface"; }
	static get desc() { return "Call a declared synchronous interface on a live scene object. Unsupported targets and invalid types fail explicitly."; }
	constructor()
	{
		ports(this);
		this.properties = {name: "Interact"};
		this.addWidget("text", "interface", "Interact", null, {property: "name"});
		this.addInput("target", "nunu_object");
		this.addInput("value", 0);
		this.addOutput("result", 0);
	}
	onAction(action, param, options)
	{
		try
		{
			const {runtime} = context(this);
			const value = runtime.callInterface(this.getInputData(1), this.properties.name, this.getInputData(2));
			this.setOutputData(3, value);
			this.operationError = null;
			this.triggerSlot(0, value, null, options);
		}
		catch (error) { this.setOutputData(3, null); failure(this, error, options); }
	}
}

class Tween
{
	static get title() { return "Behavior Tween"; }
	static get desc() { return "Cancellable scalar timeline in game seconds. Update carries the current value; completion and cancellation are separate flows."; }
	constructor()
	{
		ports(this);
		this.properties = {from: 0, to: 1, seconds: 1};
		this.addInput("cancel", LiteGraph.ACTION);
		this.addInput("from", "number");
		this.addInput("to", "number");
		this.addInput("seconds", "number");
		this.addOutput("update", LiteGraph.EVENT);
		this.addOutput("value", "number");
		this.addOutput("cancelled", LiteGraph.EVENT);
		for (const name of ["from", "to", "seconds"]) this.addWidget("number", name, this.properties[name], null, {property: name});
	}
	onAction(action, param, options)
	{
		try
		{
			if (this.forget) this.forget();
			if (action === "cancel") { this.active = false; this.triggerSlot(5); return; }
			const {scope} = context(this);
			const [from, to, seconds] = ["from", "to", "seconds"].map((name) => this.getInputOrProperty(name));
			if (![from, to, seconds].every(Number.isFinite) || seconds < 0 || !Number.isFinite(to - from)) throw new Error("Tween requires finite endpoints and nonnegative seconds.");
			this.from = from; this.to = to; this.seconds = seconds; this.elapsed = 0; this.active = true;
			this.forget = scope.add(() => { this.active = false; });
			this.operationError = null;
			this.onBehaviorPhase("frame", 0);
		}
		catch (error) { this.active = false; failure(this, error, options); }
	}
	onBehaviorPhase(phase, delta)
	{
		if (phase !== "frame" || !this.active) return;
		this.elapsed += delta;
		const progress = this.seconds === 0 ? 1 : Math.min(1, this.elapsed / this.seconds);
		const value = this.from + (this.to - this.from) * progress;
		this.setOutputData(4, value);
		this.triggerSlot(3, value);
		if (progress === 1)
		{
			this.active = false;
			if (this.forget) this.forget();
			this.forget = null;
			this.triggerSlot(0, value);
		}
	}
	onStop() { this.active = false; if (this.forget) this.forget(); this.forget = null; }
	onRemoved() { this.onStop(); }
}

class StateMachine
{
	static get title() { return "Behavior State Machine"; }
	static get desc() { return "Run one declared state at a time. Use the transition input and an optional boolean guard."; }

	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {name: "Movement"};
		this.addWidget("text", "machine", "Movement", null, {property: "name"});
		this.addInput("transition", LiteGraph.ACTION);
		this.addInput("target", "string");
		this.addInput("guard", "boolean");
		this.addOutput("entered", LiteGraph.EVENT);
		this.addOutput("exited", LiteGraph.EVENT);
		this.addOutput("tick", LiteGraph.EVENT);
		this.addOutput("active", "string");
		this.addOutput("rejected", LiteGraph.EVENT);
	}

	onBehaviorPhase(phase, delta)
	{
		if (phase === "ready")
		{
			const {self} = context(this);
			this.machine = resolveBehavior(self, false)?.stateMachines?.find((machine) => machine.name === this.properties.name);
			if (!this.machine) throw new Error("Declare state machine " + this.properties.name + " on this behavior.");
			this.activeState = this.machine.initial;
			this.setOutputData(3, this.activeState);
			this.triggerSlot(0, this.machine.initial);
		}
		else if (phase === "frame" && this.machine)
		{
			this.triggerSlot(2, {state: this.activeState, delta});
		}
	}

	onAction(action, param, options)
	{
		const from = this.activeState;
		const to = this.isInputConnected(1) ? this.getInputData(1) : param;
		if (this.transitioning || this.isInputConnected(2) && this.getInputData(2) !== true ||
			!this.machine?.transitions.some((edge) => edge.from === from && edge.to === to))
		{
			if (!this.transitioning) this.triggerSlot(4, to, null, options);
			return;
		}
		this.transitioning = true;
		try
		{
			this.triggerSlot(1, from, null, options);
			this.activeState = to;
			this.setOutputData(3, to);
			this.triggerSlot(0, to, null, options);
		}
		finally { this.transitioning = false; }
	}

	onStop() { this.machine = null; this.activeState = null; this.setOutputData(3, null); }
}

for (const [type, constructor, category] of [
	["delay", Delay, "Flow"], ["emit", EmitEvent, "Events"], ["receive", ReceiveEvent, "Events"],
	["state", State, "Flow"], ["state_machine", StateMachine, "Flow"],
	["interface", ExportInterface, "Events"], ["call", CallInterface, "Events"], ["tween", Tween, "Flow"],
	["scene", ChangeScene, "Scene"]])
{
	registerNunuNode("nunu/behavior/" + type, constructor, {category, accepts: "Scene", effect: category === "Events" ? "events" : "write", capabilities: ["scene"]});
}

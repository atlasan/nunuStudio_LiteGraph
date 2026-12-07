import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext, emitInputTransitions} from "../LiteGraphContext.js";

class InputAction
{
	constructor()
	{
		this.properties = {action: "Interact", context: ""};
		this.addOutput("value", "boolean,number,vec2");
		this.addOutput("down", "boolean");
		this.addOutput("pressed", LiteGraph.EVENT);
		this.addOutput("released", LiteGraph.EVENT);
		this.addInput("action name", "string");
		this.addWidget("text", "action", "Interact", null, {property: "action"});
		this.addWidget("text", "context (optional)", "", null, {property: "context"});
	}

	samplePreviewInput(program)
	{
		const action = this.isInputConnected(0) ? this.getInputData(0) : this.properties.action;
		const state = typeof action === "string" ? program.inputActions?.read(action, this.properties.context) : null;
		this.setOutputData(0, state?.value ?? false);
		this.setOutputData(1, state?.down ?? false);
		return state;
	}

	onExecute()
	{
		const {program} = scriptContext(this);
		if (!program) return;
		const state = this.samplePreviewInput(program);
		emitInputTransitions(this, program, state, 2, 3, state ? state.value : undefined);
	}
}
InputAction.title = "Input Action";
InputAction.desc = "Read a named boolean, scalar or vector action from the program's shared input frame. " +
	"Actions are bound to keys, buttons and gamepads in the project's input mappings; for one fixed key or the mouse position, use Keyboard or Mouse.";

class InputContext
{
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {context: "Gameplay", enabled: true};
		this.addInput("apply", LiteGraph.ACTION);
		this.addInput("enabled", "boolean");
		this.addOutput("done", LiteGraph.EVENT);
		this.addOutput("failed", LiteGraph.EVENT);
		this.addOutput("success", "boolean");
		this.addOutput("message", "string");
		this.addWidget("text", "context", "Gameplay", null, {property: "context"});
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
	}

	onAction(action, param, options)
	{
		const {program} = scriptContext(this);
		const enabled = this.isInputConnected(1) ? this.getInputData(1) : this.properties.enabled;
		const success = Boolean(program?.inputActions?.setContext(this.properties.context, enabled));
		const message = success ? "" : "Choose an existing input context and a boolean enabled value.";
		this.operationError = success ? null : message;
		this.setOutputData(2, success);
		this.setOutputData(3, message);
		this.triggerSlot(success ? 0 : 1, success ? this.properties.context : message, null, options);
	}
}
InputContext.title = "Set Input Context";
InputContext.desc = "Enable or disable an authored mapping context on the next input sample. Higher-priority consuming contexts suppress lower mappings.";

registerNunuNode("nunu/input/action", InputAction, {category: "Input", accepts: "Program", effect: "read"});
registerNunuNode("nunu/input/context", InputContext, {category: "Input", accepts: "Program", effect: "write"});

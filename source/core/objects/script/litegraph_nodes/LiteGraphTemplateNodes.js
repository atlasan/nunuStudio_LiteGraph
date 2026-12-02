import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext} from "../LiteGraphContext.js";
import {LifetimeScope} from "../BehaviorRuntime.js";
import {instantiateTemplate, destroyTemplate} from "../BehaviorTemplates.js";

function ports(node)
{
	node.mode = LiteGraph.ON_EVENT;
	node.addInput("apply", LiteGraph.ACTION);
	node.addOutput("done", LiteGraph.EVENT);
	node.addOutput("failed", LiteGraph.EVENT);
	node.addOutput("success", "boolean");
	node.addOutput("message", "string");
}

function report(node, success, value, options)
{
	node.operationError = success ? null : value;
	node.setOutputData(2, success);
	node.setOutputData(3, success ? "" : value);
	node.triggerSlot(success ? 0 : 1, value, null, options);
}

class InstantiateTemplate
{
	static get title() {return "Instantiate Template";}
	static get desc() {return "Create an owned authored subtree with isolated LiteGraph behaviors, physics, basic cameras and audio. Done fires after Ready. Stop or node removal cancels pending instances and removes live ones. Unsupported object types fail explicitly.";}
	constructor()
	{
		ports(this);
		this.addInput("source", "nunu_object");
		this.addInput("offset", "vec3");
		this.addOutput("object", "nunu_object");
		this.properties = {limit: 16, offset: [0, 0, 0]};
		this.addWidget("number", "live instance limit", 16, null, {property: "limit", min: 1, max: 128, precision: 0});
		this.scope = null;
		this.forget = null;
	}

	onAction(action, param, options)
	{
		const {self, scope} = scriptContext(this);
		if (!self || !scope || scope.closed) {report(this, false, "Templates require a running visual script.", options); return;}
		if (!this.scope || this.scope.closed)
		{
			this.scope = new LifetimeScope();
			const owned = this.scope;
			this.forget = scope.add(() => owned.dispose());
		}
		const taskScope = this.scope;
		instantiateTemplate(self, this.getInputData(1), {offset: this.isInputConnected(2) ? this.getInputData(2) : this.properties.offset,
			limit: this.properties.limit, scope: taskScope}).then((object) =>
		{
			if (taskScope.closed || this.scope !== taskScope) return;
			this.setOutputData(4, object);
			report(this, true, object, options);
		}).catch((error) =>
		{
			if (!taskScope.closed && this.scope === taskScope) report(this, false, error.message, options);
		});
	}

	onStop()
	{
		if (this.scope) this.scope.dispose();
		if (this.forget) this.forget();
		this.scope = this.forget = null;
		this.setOutputData(4, null);
	}
	onRemoved() {this.onStop();}
}

class DestroyTemplate
{
	static get title() {return "Destroy Template";}
	static get desc() {return "Remove only a template root owned by this script, disposing instance state in reverse initialization order while retaining shared project assets.";}
	constructor()
	{
		ports(this);
		this.addInput("object", "nunu_object");
	}
	onAction(action, param, options)
	{
		try
		{
			destroyTemplate(scriptContext(this).self, this.getInputData(1));
			report(this, true, null, options);
		}
		catch (error) {report(this, false, error.message, options);}
	}
}

registerNunuNode("nunu/objects/instantiate", InstantiateTemplate, {category: "Lifecycle", accepts: "Object3D", effect: "write", capabilities: ["scene", "audio", "gpu"]});
registerNunuNode("nunu/objects/destroy_template", DestroyTemplate, {category: "Lifecycle", accepts: "Owned Template", effect: "write", capabilities: ["scene"]});

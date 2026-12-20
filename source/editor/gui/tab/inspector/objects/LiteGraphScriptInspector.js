import {renderBehaviorDeclarations} from "../../../form-snippet/BehaviorDeclarations.js";
import {ObjectInspector} from "./ObjectInspector.js";
import {ButtonText} from "../../../../components/buttons/ButtonText.js";
import {Component} from "../../../../components/Component.js";
import {Action} from "../../../../history/action/Action.js";
import {Editor} from "../../../../Editor.js";
import {Locale} from "../../../../locale/LocaleManager.js";
import {LiteGraphEditor} from "../../litegraph/LiteGraphEditor.js";
import {parameterTypes, resolveBehavior, createBehavior, attachBehavior, makeBehaviorLocal, setBehaviorOverride, validateBehavior} from "../../../../../core/objects/script/BehaviorGraph.js";

/**
 * Snapshot of what an inspector edit can change, for undo.
 *
 * Holds the script and the project's definitions. Only Update Definition rewrites other scripts, so only that edit
 * asks for the graphs of the other instances of the script's definition.
 *
 * @param {LiteGraphScript} script Script being edited.
 * @param {boolean} shared Whether to include the other instances of the script's definition.
 * @return {string} The snapshot, as JSON.
 */
function stateOf(script, shared)
{
	const instances = [];
	if (shared && script.behaviorId)
	{
		script.getProgram().traverse((object) =>
		{
			if (object !== script && object.type === "LiteGraphScript" && object.behaviorId === script.behaviorId) instances.push({uuid: object.uuid, graph: object.graph.serialize()});
		});
	}
	return JSON.stringify({definitions: script.getProgram().behaviors || [], behaviorId: script.behaviorId || "", overrides: script.behaviorOverrides || {},
		referenceRemap: script.behaviorReferenceRemap || {}, instances, ownerUuid: script.ownerUuid || "", tickEnabled: script.tickEnabled, tickInterval: script.tickInterval, localBehavior: script.localBehavior || null, graph: script.graph.serialize()});
}

class BehaviorEdit extends Action
{
	constructor(script, before, after) { super(); this.script = script; this.before = before; this.after = after; }
	restore(state)
	{
		const data = JSON.parse(state);
		this.script.getProgram().behaviors = data.definitions;
		this.script.behaviorId = data.behaviorId;
		this.script.behaviorOverrides = data.overrides;
		this.script.behaviorReferenceRemap = data.referenceRemap || {};
		this.script.ownerUuid = data.ownerUuid;
		this.script.localBehavior = data.localBehavior;
		this.script.tickEnabled = data.tickEnabled;
		this.script.tickInterval = data.tickInterval;
		for (const instance of data.instances || [])
		{
			const target = this.script.getProgram().getObjectByProperty("uuid", instance.uuid);
			if (target?.type === "LiteGraphScript") target.graph.configure(instance.graph);
		}
		this.script.graph.configure(data.graph);
		Editor.updateObjectsViewsGUI();
		Editor.gui.inspector.updateValues();
	}
	apply() { this.restore(this.after); }
	revert() { this.restore(this.before); }
}

/** Exposed parameters and bindings are project-history edits, never runtime mutation. */
class LiteGraphScriptInspector extends ObjectInspector
{
	constructor(parent, object)
	{
		super(parent, object);
		this.openGraph = new ButtonText(this.form);
		this.openGraph.setText(Locale.openGraph);
		this.openGraph.setAltText(Locale.openGraphHint);
		this.openGraph.size.set(120, 22);
		this.openGraph.setOnClick(() => LiteGraphEditor.open(this.object));
		this.form.add(this.openGraph);
		this.form.nextRow();
		this.behaviorPanel = new Component(this.form);
		this.behaviorPanel.element.classList.add("behavior-inspector");
		this.behaviorPanel.element.style.cssText += ";overflow:auto;font-size:12px;color:var(--color-light);";
		this.behaviorPanel.size.set(0, 560);
		this.form.add(this.behaviorPanel);
		this.form.nextRow();
		this.signature = "";
		this.definitionSection = null;
		this.renderBehavior();
	}

	/**
	 * Apply an inspector change as one undoable edit.
	 *
	 * @method edit
	 * @param {Function} callback Makes the change; an error is shown instead of recorded.
	 * @param {boolean} shared True when the change also rewrites the other instances of the script's definition.
	 */
	edit(callback, shared = false)
	{
		const before = stateOf(this.object, shared);
		try
		{
			callback();
			const after = stateOf(this.object, shared);
			if (before !== after) Editor.addAction(new BehaviorEdit(this.object, before, after), {alreadyApplied: true});
			this.signature = "";
			this.renderBehavior();
			Editor.updateObjectsViewsGUI();
		}
		catch (error) { this.message.textContent = error.message; }
	}

	renderBehavior()
	{
		const script = this.object;
		const definitions = script.getProgram()?.behaviors || [];
		const signature = JSON.stringify([script.uuid, definitions, script.behaviorId, script.behaviorOverrides, script.ownerUuid, script.localBehavior, script.tickEnabled, script.tickInterval]);
		if (signature === this.signature) return;
		this.signature = signature;
		const panel = this.behaviorPanel.element;
		panel.replaceChildren();
		const heading = document.createElement("h3");
		heading.textContent = Locale.behaviorHeading;
		panel.appendChild(heading);
		let section = panel;
		const disclosure = (title, state) =>
		{
			const details = document.createElement("details");
			details.style.margin = "10px 0";
			details.open = this[state] === true;
			details.ontoggle = () => { if (details.isConnected) this[state] = details.open; };
			const summary = document.createElement("summary");
			summary.textContent = title;
			details.appendChild(summary);
			panel.appendChild(details);
			return details;
		};
		const add = (label, element) =>
		{
			const row = document.createElement("label");
			row.style.cssText = "display:flex;gap:6px;align-items:center;margin:6px 0;";
			const title = document.createElement("span");
			title.textContent = label;
			row.append(title, element);
			element.setAttribute("aria-label", label);
			element.style.cssText += ";min-width:0;flex:1;background:var(--box-color);color:var(--color-light);";
			section.appendChild(row);
			return element;
		};
		const button = (label, callback, shared = false) =>
		{
			const element = document.createElement("button");
			element.type = "button";
			element.textContent = label;
			element.style.cssText = "margin:3px;padding:4px;";
			element.onclick = () => this.edit(callback, shared);
			section.appendChild(element);
			return element;
		};
		const input = (label, value) =>
		{
			const element = document.createElement("input");
			element.type = "text";
			element.value = value;
			return add(label, element);
		};
		const select = add(Locale.behaviorDefinition, document.createElement("select"));
		for (const definition of [{id: "", name: Locale.behaviorLocalGraph}, ...definitions])
		{
			const option = document.createElement("option");
			option.value = definition.id;
			option.textContent = definition.name;
			select.appendChild(option);
		}
		select.value = script.behaviorId || "";
		select.onchange = () => this.edit(() => select.value ? attachBehavior(script, select.value) : makeBehaviorLocal(script));
		const name = input(Locale.behaviorNewName, script.name);
		button(Locale.behaviorCreate, () => createBehavior(script, name.value || script.name));
		if (script.behaviorId)
		{
			button(Locale.behaviorMakeLocal, () => makeBehaviorLocal(script));
			button(Locale.behaviorUpdateDefinition, () =>
			{
				const definition = resolveBehavior(script);
				const replacement = Object.assign({}, definition, {graph: script.graph.serialize()});
				validateBehavior(replacement);
				script.getProgram().behaviors = definitions.map((entry) => entry.id === definition.id ? replacement : entry);
				script.getProgram().traverse((object) =>
				{
					if (object !== script && object.type === "LiteGraphScript" && object.behaviorId === definition.id) object.graph.configure(JSON.parse(JSON.stringify(replacement.graph)));
				});
			}, true);
		}
		let definition;
		try { definition = resolveBehavior(script); } catch (error) { definition = null; }
		if (definition)
		{
			if (definition.parameters?.length)
			{
				const legend = document.createElement("h4");
				legend.textContent = Locale.behaviorInstanceParameters;
				panel.appendChild(legend);
			}
			for (const parameter of definition.parameters || [])
			{
				const label = parameter.label || parameter.name;
				const overridden = Object.hasOwn(script.behaviorOverrides || {}, parameter.name);
				const value = overridden ? script.behaviorOverrides[parameter.name] : parameter.default;
				let field;
				if (parameter.type === "object" || parameter.type === "asset")
				{
					field = document.createElement("select");
					const options = [{uuid: "", name: Locale.behaviorNone}];
					if (parameter.type === "object") script.getScene()?.traverse((object) => { if (!parameter.targetType || object.type === parameter.targetType) options.push(object); });
					else for (const library of ["textures", "materials", "geometries", "images", "videos", "audio", "fonts", "resources"]) options.push(...Object.values(script.getProgram()[library] || {}));
					for (const object of options)
					{
						const option = document.createElement("option"); option.value = object.uuid; option.textContent = object.name || object.type || object.uuid; field.appendChild(option);
					}
					field.value = value || "";
					field.onchange = () => this.edit(() => setBehaviorOverride(script, parameter.name, field.value || null));
				}
				else
				{
					field = document.createElement("input");
					field.type = parameter.type === "boolean" ? "checkbox" : parameter.type === "number" ? "number" : "text";
					field.step = "any";
					if (parameter.type === "boolean") field.checked = value;
					else field.value = parameter.type === "string" ? value : JSON.stringify(value);
					field.onchange = () => this.edit(() => setBehaviorOverride(script, parameter.name,
						parameter.type === "boolean" ? field.checked : parameter.type === "number" ? field.valueAsNumber :
							parameter.type === "string" ? field.value : JSON.parse(field.value)));
				}
				add(label + " " + (overridden ? Locale.behaviorOverridden : Locale.behaviorDefaulted), field);
				if (parameter.description) field.title = parameter.description;
				if (overridden) button(Locale.behaviorReset + " " + label, () => { const overrides = Object.assign({}, script.behaviorOverrides); delete overrides[parameter.name]; script.behaviorOverrides = overrides; });
			}
			section = disclosure(Locale.behaviorEditShared, "definitionExpanded");
			this.definitionSection = section;
			renderBehaviorDeclarations(section, definition, (key, change) => this.edit(() =>
			{
				const values = JSON.parse(JSON.stringify(definition[key] || []));
				change(values);
				const replacement = {...definition, [key]: values};
				validateBehavior(replacement);
				if (script.behaviorId) script.getProgram().behaviors = definitions.map((entry) => entry.id === definition.id ? replacement : entry);
				else script.localBehavior = replacement;
			}));
			for (const parameter of definition.parameters || [])
			{
				const label = parameter.label || parameter.name;
				if (!["object", "asset"].includes(parameter.type))
				{
					const editable = add(Locale.behaviorAllowRuntimeEdits + " " + label, document.createElement("input"));
					editable.type = "checkbox";
					editable.checked = parameter.runtimeEditable === true;
					editable.onchange = () => this.edit(() =>
					{
						const replacement = {...definition, parameters: definition.parameters.map((entry) =>
							entry === parameter ? {...entry, runtimeEditable: editable.checked} : entry)};
						if (script.behaviorId) script.getProgram().behaviors = definitions.map((entry) => entry.id === definition.id ? replacement : entry);
						else script.localBehavior = replacement;
					});
				}
				const defaultField = input(label + " " + Locale.behaviorSharedDefault, parameter.type === "string" ? parameter.default : JSON.stringify(parameter.default));
				defaultField.onchange = () => this.edit(() =>
				{
					const value = parameter.type === "string" ? defaultField.value : JSON.parse(defaultField.value);
					const replacement = Object.assign({}, definition, {parameters: definition.parameters.map((entry) => entry.name === parameter.name ? Object.assign({}, entry, {default: value}) : entry)});
					validateBehavior(replacement);
					if (script.behaviorId) script.getProgram().behaviors = definitions.map((entry) => entry.id === definition.id ? replacement : entry);
					else script.localBehavior = replacement;
				});
			}
			const parameterName = input(Locale.behaviorParameterName, "speed");
			const parameterType = add(Locale.behaviorParameterType, document.createElement("select"));
			for (const type of parameterTypes)
			{
				const option = document.createElement("option"); option.value = type; option.textContent = type; parameterType.appendChild(option);
			}
			parameterType.value = "number";
			const parameterDefault = input(Locale.behaviorParameterDefault, "1");
			button(Locale.behaviorAddParameter, () =>
			{
				const type = parameterType.value;
				const replacement = Object.assign({}, definition, {parameters: [...(definition.parameters || []), {name: parameterName.value, type,
					default: type === "string" ? parameterDefault.value : JSON.parse(parameterDefault.value)}]});
				validateBehavior(replacement);
				if (script.behaviorId) script.getProgram().behaviors = definitions.map((entry) => entry.id === definition.id ? replacement : entry);
				else script.localBehavior = replacement;
			});
		}
		section = disclosure(Locale.behaviorRuntimeSettings, "runtimeExpanded");
		const tickEnabled = add(Locale.behaviorTickEnabled, document.createElement("input"));
		tickEnabled.type = "checkbox"; tickEnabled.checked = script.tickEnabled !== false;
		tickEnabled.onchange = () => this.edit(() => { script.tickEnabled = tickEnabled.checked; });
		const tickInterval = input(Locale.behaviorTickInterval, script.tickInterval || 0);
		tickInterval.type = "number"; tickInterval.min = "0"; tickInterval.step = "0.01";
		tickInterval.onchange = () => this.edit(() =>
		{
			const value = Number(tickInterval.value);
			if (!Number.isFinite(value) || value < 0) throw new Error(Locale.behaviorTickIntervalInvalid);
			script.tickInterval = value;
		});
		const owner = add(Locale.behaviorOwner, document.createElement("select"));
		const ownerOptions = [{uuid: "", name: Locale.behaviorScriptParent}];
		script.getScene()?.traverse((object) => { if (object !== script && object !== script.getScene()) ownerOptions.push(object); });
		for (const object of ownerOptions)
		{
			const option = document.createElement("option"); option.value = object.uuid; option.textContent = object.name || object.type; owner.appendChild(option);
		}
		owner.value = script.ownerUuid || "";
		owner.onchange = () => this.edit(() => { script.ownerUuid = owner.value; });
		this.message = document.createElement("output");
		this.message.setAttribute("role", "status");
		this.message.style.cssText = "display:block;margin:6px;white-space:normal;";
		panel.appendChild(this.message);
		try
		{
			if (script.behaviorId) resolveBehavior(script);
			this.message.textContent = script.behaviorId ? Locale.behaviorSharedMessage : Locale.behaviorLocalMessage;
		}
		catch (error) { this.message.textContent = error.message; }
	}

	/**
	 * Open and reveal the declarations of the script's behavior definition.
	 *
	 * @method showDefinition
	 */
	showDefinition()
	{
		this.definitionExpanded = true;
		if (this.definitionSection !== null && this.definitionSection.isConnected)
		{
			this.definitionSection.open = true;
			this.definitionSection.scrollIntoView({block: "nearest"});
		}
	}

	updateInspector()
	{
		super.updateInspector();
		if (this.behaviorPanel) this.renderBehavior();
	}
}

export {LiteGraphScriptInspector};

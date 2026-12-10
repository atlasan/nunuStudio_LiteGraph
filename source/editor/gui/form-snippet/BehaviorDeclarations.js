import {variableTypes} from "../../../core/objects/script/BehaviorGraph.js";
import {Locale} from "../../locale/LocaleManager.js";

const defaults = {boolean: false, number: 0, string: "", vec2: [0, 0], vec3: [0, 0, 0], vec4: [0, 0, 0, 0]};
// Locale keys of the value type names
const typeNames = {boolean: "behaviorTypeBoolean", number: "behaviorTypeNumber", string: "behaviorTypeText", vec2: "behaviorTypeVector2", vec3: "behaviorTypeVector3", vec4: "behaviorTypeVector4", object: "behaviorTypeObject", asset: "behaviorTypeAsset"};

function renderBehaviorDeclarations(section, definition, update)
{
	const add = (parent, tag, title) =>
	{
		const node = document.createElement(tag);
		if (title !== undefined) node.textContent = title;
		parent.appendChild(node);
		return node;
	};
	const edit = (parent, title, initial = "", options) =>
	{
		const label = add(parent, "label", title);
		label.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;margin:6px 0;";
		const field = add(label, options ? "select" : "input");
		field.setAttribute("aria-label", title);
		field.style.cssText = "width:52%;background:var(--box-color);color:var(--color-light);";
		if (options) for (const value of options) {const option = add(field, "option", Object.hasOwn(typeNames, value) ? Locale[typeNames[value]] : value); option.value = value;}
		field.value = initial;
		return field;
	};
	const button = (parent, title, run) =>
	{
		const node = add(parent, "button", title);
		node.type = "button";
		node.onclick = run;
	};
	const group = (title, description) =>
	{
		const panel = add(section, "section");
		add(panel, "h4", title);
		add(panel, "p", description);
		return panel;
	};
	const variables = group(Locale.behaviorVariables, Locale.behaviorVariablesHint);
	(definition.variables || []).forEach((variable, index) =>
	{
		const item = add(variables, "div");
		add(item, "strong", variable.name + " · " + Locale[typeNames[variable.type]]);
		const initial = edit(item, Locale.behaviorInitialValueFor + " " + variable.name, variable.type === "string" ? variable.default : JSON.stringify(variable.default));
		button(item, Locale.behaviorSaveInitialValue, () => update("variables", (values) => {
			values[index].default = variable.type === "string" ? initial.value : JSON.parse(initial.value);
		}));
		button(item, Locale.behaviorRemove + " " + variable.name, () => update("variables", (values) => values.splice(index, 1)));
	});
	const variableName = edit(variables, Locale.behaviorNewVariableName, "");
	const variableType = edit(variables, Locale.behaviorVariableType, "boolean", variableTypes);
	button(variables, Locale.behaviorAddVariable, () => update("variables", (values) =>
		values.push({name: variableName.value.trim(), type: variableType.value, default: defaults[variableType.value]})));

	const events = group(Locale.behaviorEvents, Locale.behaviorEventsHint);
	for (const [index, event] of (definition.events || []).entries())
	{
		const item = add(events, "div");
		const eventType = edit(item, event.name + " " + Locale.behaviorPayload, event.type, [...variableTypes, "object", "asset"]);
		eventType.onchange = () => update("events", (values) => {values[index].type = eventType.value;});
		button(item, Locale.behaviorRemoveEvent + " " + event.name, () => update("events", (values) => values.splice(index, 1)));
	}
	const eventName = edit(events, Locale.behaviorNewEventName, "");
	const eventType = edit(events, Locale.behaviorEventPayload, "string", [...variableTypes, "object", "asset"]);
	button(events, Locale.behaviorDeclareEvent, () => update("events", (values) => values.push({name: eventName.value.trim(), type: eventType.value})));

	const machines = group(Locale.behaviorMachines, Locale.behaviorMachinesHint);
	for (const [index, machine] of (definition.stateMachines || []).entries())
	{
		const item = add(machines, "section");
		add(item, "strong", machine.name);
		const modify = (operation) => update("stateMachines", (list) => operation(list[index]));
		const initial = edit(item, Locale.behaviorInitialStateFor + " " + machine.name, machine.initial, machine.states);
		initial.onchange = () => modify((value) => {value.initial = initial.value;});
		for (const state of machine.states)
		{
			if (state === machine.initial) continue;
			button(item, Locale.behaviorRemoveState + " " + state, () => modify((value) =>
			{
				value.states = value.states.filter((entry) => entry !== state);
				value.transitions = value.transitions.filter(({from, to}) => from !== state && to !== state);
			}));
		}
		const stateName = edit(item, Locale.behaviorNewStateIn + " " + machine.name);
		button(item, Locale.behaviorAddState, () => modify((value) => value.states.push(stateName.value.trim())));
		for (const [edgeIndex, edge] of machine.transitions.entries())
			button(item, Locale.behaviorRemove + " " + edge.from + " → " + edge.to, () => modify((value) => value.transitions.splice(edgeIndex, 1)));
		const from = edit(item, Locale.behaviorFromStateIn + " " + machine.name, machine.initial, machine.states);
		const to = edit(item, Locale.behaviorToStateIn + " " + machine.name, machine.states[1] || machine.initial, machine.states);
		button(item, Locale.behaviorAddTransition, () => modify((value) =>
		{
			if (value.transitions.some((edge) => edge.from === from.value && edge.to === to.value)) throw new Error(Locale.behaviorTransitionExists);
			value.transitions.push({from: from.value, to: to.value});
		}));
		button(item, Locale.behaviorRemoveMachine + " " + machine.name, () => update("stateMachines", (values) => values.splice(index, 1)));
	}
	const machineName = edit(machines, Locale.behaviorNewMachineName);
	button(machines, Locale.behaviorAddMachine, () => update("stateMachines", (values) =>
		values.push({name: machineName.value.trim(), initial: "Idle", states: ["Idle"], transitions: []})));
}
export {renderBehaviorDeclarations};

import {variableTypes} from "../../../core/objects/script/BehaviorGraph.js";

const defaults = {boolean: false, number: 0, string: "", vec2: [0, 0], vec3: [0, 0, 0], vec4: [0, 0, 0, 0]};
const names = {boolean: "Boolean", number: "Number", string: "Text", vec2: "Vector 2", vec3: "Vector 3", vec4: "Vector 4", object: "Object", asset: "Asset"};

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
		if (options) for (const value of options) {const option = add(field, "option", Object.hasOwn(names, value) ? names[value] : value); option.value = value;}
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
	const variables = group("Instance variables", "Mutable state with an initial value. Each attached behavior gets its own copy when Run starts.");
	(definition.variables || []).forEach((variable, index) =>
	{
		const item = add(variables, "div");
		add(item, "strong", variable.name + " · " + names[variable.type]);
		const initial = edit(item, "Initial value for " + variable.name, variable.type === "string" ? variable.default : JSON.stringify(variable.default));
		button(item, "Save initial value", () => update("variables", (values) => {
			values[index].default = variable.type === "string" ? initial.value : JSON.parse(initial.value);
		}));
		button(item, "Remove " + variable.name, () => update("variables", (values) => values.splice(index, 1)));
	});
	const variableName = edit(variables, "New variable name", "");
	const variableType = edit(variables, "Variable type", "boolean", variableTypes);
	button(variables, "Add instance variable", () => update("variables", (values) =>
		values.push({name: variableName.value.trim(), type: variableType.value, default: defaults[variableType.value]})));

	const events = group("Scene events", "Queued notifications shared by behaviors in this scene. The payload type applies to every sender and listener.");
	for (const [index, event] of (definition.events || []).entries())
	{
		const item = add(events, "div");
		const eventType = edit(item, event.name + " payload", event.type, [...variableTypes, "object", "asset"]);
		eventType.onchange = () => update("events", (values) => {values[index].type = eventType.value;});
		button(item, "Remove event " + event.name, () => update("events", (values) => values.splice(index, 1)));
	}
	const eventName = edit(events, "New event name", "");
	const eventType = edit(events, "Event payload", "string", [...variableTypes, "object", "asset"]);
	button(events, "Declare scene event", () => update("events", (values) => values.push({name: eventName.value.trim(), type: eventType.value})));

	const machines = group("State machines", "Choose an initial state and list allowed transitions. The State Machine node runs the selected machine.");
	for (const [index, machine] of (definition.stateMachines || []).entries())
	{
		const item = add(machines, "section");
		add(item, "strong", machine.name);
		const modify = (operation) => update("stateMachines", (list) => operation(list[index]));
		const initial = edit(item, "Initial state for " + machine.name, machine.initial, machine.states);
		initial.onchange = () => modify((value) => {value.initial = initial.value;});
		for (const state of machine.states)
		{
			if (state === machine.initial) continue;
			button(item, "Remove state " + state, () => modify((value) =>
			{
				value.states = value.states.filter((entry) => entry !== state);
				value.transitions = value.transitions.filter(({from, to}) => from !== state && to !== state);
			}));
		}
		const stateName = edit(item, "New state in " + machine.name);
		button(item, "Add state", () => modify((value) => value.states.push(stateName.value.trim())));
		for (const [edgeIndex, edge] of machine.transitions.entries())
			button(item, "Remove " + edge.from + " → " + edge.to, () => modify((value) => value.transitions.splice(edgeIndex, 1)));
		const from = edit(item, "From state in " + machine.name, machine.initial, machine.states);
		const to = edit(item, "To state in " + machine.name, machine.states[1] || machine.initial, machine.states);
		button(item, "Add transition", () => modify((value) =>
		{
			if (value.transitions.some((edge) => edge.from === from.value && edge.to === to.value)) throw new Error("That transition already exists.");
			value.transitions.push({from: from.value, to: to.value});
		}));
		button(item, "Remove machine " + machine.name, () => update("stateMachines", (values) => values.splice(index, 1)));
	}
	const machineName = edit(machines, "New machine name");
	button(machines, "Add state machine", () => update("stateMachines", (values) =>
		values.push({name: machineName.value.trim(), initial: "Idle", states: ["Idle"], transitions: []})));
}
export {renderBehaviorDeclarations};

const devices = {
	keyboard: ["key"], mouse: ["button", "axis", "target"], gamepad: ["pad", "button", "axis"],
	touch: ["axis"], xr: ["hand", "action", "axis"]
};
const buttonNames = {mouse: ["Left click", "Middle click", "Right click"], gamepad: {4: "Left bumper (LB)", 5: "Right bumper (RB)"}};
const has = (value) => value !== undefined;

function element(tag, parent, text)
{
	const result = document.createElement(tag);
	if (text) result.textContent = text;
	parent.appendChild(result);
	return result;
}

function control(parent, label, value, change, options, type = "text")
{
	const row = element("label", parent, label);
	row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;margin:6px 0;";
	const field = element(options ? "select" : "input", row);
	field.setAttribute("aria-label", label);
	field.style.cssText = "max-width:56%;min-width:0;background:var(--box-color);color:var(--color-light);";
	if (options)
	{
		for (const [key, title] of options)
		{
			const option = element("option", field, title);
			option.value = key;
		}
	}
	else { field.type = type; field.step = "any"; }
	if (type === "checkbox") field.checked = value;
	else field.value = value ?? "";
	field.onchange = () => change(type === "checkbox" ? field.checked : type === "number" && field.value ? field.valueAsNumber : field.value);
	return field;
}

function button(parent, title, action)
{
	const item = element("button", parent, title);
	item.type = "button";
	item.onclick = action;
	return item;
}

function nextName(list, base)
{
	let name = base, index = 2;
	while (list.some((item) => item.name === name)) name = base + " " + index++;
	return name;
}

class InputMappingPanel
{
	constructor(panel, program, apply)
	{
		this.panel = panel;
		this.program = program;
		this.apply = apply;
		this.selection = [0, 0];
		this.panel.classList.add("input-mapping-panel");
	}

	show(context, action)
	{
		const mappings = this.program.inputActions.toJSON();
		const index = mappings.findIndex((entry) => context ? entry.name === context : entry.actions.some((item) => item.name === action));
		if (index >= 0) this.selection = [index, Math.max(0, mappings[index].actions.findIndex((item) => item.name === action))];
		this.render();
		this.panel.scrollIntoView({block: "nearest"});
		this.panel.querySelector("select")?.focus({preventScroll: true});
	}

	render()
	{
		const mappings = this.program.inputActions.toJSON();
		this.panel.replaceChildren();
		element("strong", this.panel, "Input mappings");
		element("p", this.panel, "Map physical controls here. Graphs listen to action names.");
		this.selection[0] = Math.max(0, Math.min(this.selection[0], mappings.length - 1));
		const context = mappings[this.selection[0]];
		const status = element("output", this.panel);
		status.setAttribute("role", "status");
		const save = (edit) =>
		{
			try { edit(); this.apply(mappings); this.render(); }
			catch (error) {status.textContent = error.message;}
		};
		const update = (object, key) => (value) => save(() => { object[key] = value; });
		if (context)
		{
			control(this.panel, "Input context", this.selection[0], (value) => {this.selection = [Number(value), 0]; this.render();},
				mappings.map((entry, index) => [index, entry.name]));
		}
		button(this.panel, "Add context", () => save(() => {
			this.selection = [mappings.length, 0];
			mappings.push({name: nextName(mappings, "Gameplay"), actions: []});
		}));
		if (!context) return;
		const settings = element("details", this.panel);
		element("summary", settings, "Context settings");
		control(settings, "Context name", context.name, update(context, "name"));
		control(settings, "Priority", context.priority, update(context, "priority"), null, "number");
		control(settings, "Enabled at start", context.enabled, update(context, "enabled"), null, "checkbox");
		control(settings, "Consume inputs", context.consume, update(context, "consume"), null, "checkbox");
		button(settings, "Remove context", () => save(() => mappings.splice(this.selection[0], 1)));
		this.selection[1] = Math.max(0, Math.min(this.selection[1], context.actions.length - 1));
		const action = context.actions[this.selection[1]];
		if (action)
		{
			control(this.panel, "Mapped action", this.selection[1], (value) => {this.selection[1] = Number(value); this.render();},
				context.actions.map((entry, index) => [index, entry.name]));
		}
		button(this.panel, "Add action", () => save(() => {
			this.selection[1] = context.actions.length;
			context.actions.push({name: nextName(context.actions, "Action"), type: "boolean", bindings: []});
		}));
		if (!action) return;
		const actionSettings = element("details", this.panel);
		element("summary", actionSettings, "Action settings");
		control(actionSettings, "Action name", action.name, update(action, "name"));
		control(actionSettings, "Value type", action.type, update(action, "type"), [["boolean", "Button"], ["number", "Scalar"], ["vec2", "2D vector"]]);
		control(actionSettings, "Deadzone", action.deadzone, update(action, "deadzone"), null, "number");
		control(actionSettings, "Sensitivity", action.sensitivity, update(action, "sensitivity"), null, "number");
		control(actionSettings, "Consume action input", action.consume, update(action, "consume"), null, "checkbox");
		button(actionSettings, "Remove action", () => save(() => context.actions.splice(this.selection[1], 1)));
		action.bindings.forEach((binding, index) =>
		{
			const card = element("details", this.panel);
			const key = binding.key;
			const controlName = key >= 48 && key <= 90 ? String.fromCharCode(key) :
				has(key) ? "Key " + key : has(binding.button) ? buttonNames[binding.device]?.[binding.button] || "Button " + binding.button :
					has(binding.axis) ? "Axis " + binding.axis : binding.action || "Contact";
			const target = binding.target && this.program.getObjectByProperty("uuid", binding.target);
			element("summary", card, binding.device.toUpperCase() + " · " + controlName + (binding.target ? " · " + (target?.name || "Missing target") : ""));
			for (const name of devices[binding.device])
			{
				if (name === "target")
				{
					if (action.type !== "boolean" || has(binding.axis)) continue;
					const objects = [["", "Anywhere on canvas"]];
					this.program.traverse((object) => {if (!object.isScene && object !== this.program) objects.push([object.uuid, object.name || object.type]);});
					if (binding.target && !target) objects.push([binding.target, "Missing target"]);
					control(card, "Click target", binding.target, (value) => save(() => {if (value) binding.target = value; else delete binding.target;}), objects);
				}
				else
				{
					const choices = name === "hand" ? [["left", "Left"], ["right", "Right"], ["none", "Unspecified"]] :
						name === "action" ? [["", "None"], ["select", "Select"], ["squeeze", "Squeeze"]] :
							name === "axis" && ["mouse", "touch"].includes(binding.device) ?
								[["", "None"], ["x", "X"], ["y", "Y"], ...(binding.device === "mouse" ? [["wheel", "Wheel"]] : [])] : null;
					control(card, name[0].toUpperCase() + name.slice(1), binding[name], (value) => save(() =>
					{
						if (value === "") delete binding[name];
						else
						{
							binding[name] = value;
							if (name === "axis" && binding.device !== "touch") {delete binding.button; delete binding.action; delete binding.target;}
							if (name === "button" || name === "action") delete binding.axis;
						}
					}), choices, choices ? "text" : "number");
				}
			}
			if (action.type === "vec2") control(card, "Component", binding.component ?? 0, (value) => update(binding, "component")(Number(value)), [[0, "X"], [1, "Y"]]);
			control(card, "Scale", binding.scale ?? 1, update(binding, "scale"), null, "number");
			button(card, "Remove binding", () => save(() => action.bindings.splice(index, 1)));
		});
		const newDevice = control(this.panel, "New binding device", "keyboard", () => {}, Object.keys(devices).map((name) => [name, name]));
		button(this.panel, "Add binding", () => save(() =>
		{
			const device = newDevice.value;
			action.bindings.push({device, ...{keyboard: {key: 69}, mouse: {button: 0}, gamepad: {button: 0}, touch: {}, xr: {hand: "right", action: "select"}}[device]});
		}));
	}
}
export {InputMappingPanel};

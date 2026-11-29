import {effects} from "./FXStackEffects.js";
import {scriptContext} from "../LiteGraphContext.js";

export function editFXStack(node, canvas)
{
	const rect = canvas.canvas.getBoundingClientRect();
	const dialog = canvas.createDialog("", {position: [rect.left + 36, rect.top + 36], closeOnLeave: false});
	dialog.modified();
	dialog.style.maxWidth = "min(520px, 75vw)";
	const heading = document.createElement("strong");
	heading.textContent = "Edit FX Stack";
	const list = document.createElement("div");
	list.style.maxHeight = "45vh";
	list.style.overflowY = "auto";
	const addEffect = document.createElement("select");
	addEffect.setAttribute("aria-label", "Effect to add");
	for (const [key, effect] of Object.entries(effects))
	{
		const option = document.createElement("option");
		option.textContent = effect.name;
		option.value = key;
		addEffect.append(option);
	}
	const draft = node.serializeStack();
	const {program} = scriptContext(node);
	const assetList = document.createElement("datalist");
	assetList.id = "fx-stack-textures-" + node.id + "-" + Math.random().toString(36).slice(2);
	for (const name of new Set(Object.values(program && program.textures || {}).map((asset) => asset.name).filter(Boolean)))
	{
		const option = document.createElement("option");
		option.value = name;
		assetList.append(option);
	}
	const button = (label, action) =>
	{
		const element = document.createElement("button");
		element.type = "button";
		element.textContent = label;
		element.onclick = action;
		return element;
	};
	const input = (parent, name, value, change, options = {}) =>
	{
		const label = document.createElement("label");
		label.style.display = "block";
		const field = document.createElement("input");
		field.setAttribute("aria-label", name);
		const kind = typeof value;
		field.type = kind === "number" ? "number" : kind === "boolean" ? "checkbox" : "text";
		if (options.type === "sampler2D") field.setAttribute("list", assetList.id);
		if (kind === "boolean") field.checked = value;
		else field.value = value;
		if (kind === "number")
		{
			field.step = options.step || "any";
			if (options.min !== undefined) field.min = options.min;
			if (options.max !== undefined) field.max = options.max;
		}
		field.onchange = () =>
		{
			if (kind === "number" && !Number.isFinite(field.valueAsNumber)) return;
			change(kind === "number" ? field.valueAsNumber : kind === "boolean" ? field.checked : field.value);
		};
		label.append(name, " ", field);
		parent.append(label);
	};
	const redraw = () =>
	{
		list.replaceChildren();
		draft.fx.forEach((fx, index) =>
		{
			const panel = document.createElement("fieldset");
			const title = document.createElement("legend");
			const supported = Object.prototype.hasOwnProperty.call(effects, fx.name);
			const effect = supported ? effects[fx.name] : null;
			title.textContent = effect ? effect.name : fx.name + " (unavailable)";
			const move = (offset) =>
			{
				const target = index + offset;
				[draft.fx[index], draft.fx[target]] = [draft.fx[target], draft.fx[index]];
				redraw();
			};
			const up = button("Move up", () => move(-1));
			const down = button("Move down", () => move(1));
			up.disabled = index === 0;
			down.disabled = index === draft.fx.length - 1;
			panel.append(title, up, down, button("Remove", () => { draft.fx.splice(index, 1); redraw(); }));
			for (const [name, setting] of Object.entries(effect && effect.uniforms || {}))
			{
				const value = fx[name] ?? setting.value;
				const label = name.replace(/_/g, " ");
				if (Array.isArray(value))
				{
					const vector = value.slice();
					vector.forEach((component, i) => input(panel, label + " " + (setting.type.startsWith("color") ?
						"RGBA"[i] : "XYZW"[i]), component, (next) => { vector[i] = next; fx[name] = vector; }, setting));
				}
				else input(panel, label, value, (next) => { fx[name] = next; }, setting);
			}
			list.append(panel);
		});
	};
	dialog.append(heading, list, addEffect, assetList, button("Add effect", () => { draft.fx.push({name: addEffect.value}); redraw(); }));
	input(dialog, "FXAA", draft.apply_fxaa, (value) => { draft.apply_fxaa = value; });
	dialog.append(button("Apply stack", () =>
	{
		node.graph.transact("editFXStack", () => node.configureStack(draft));
		canvas.setDirty(true, true);
		dialog.close();
	}), button("Cancel", () => dialog.close()));
	dialog.addEventListener("keydown", (event) =>
	{
		event.stopPropagation();
		if (event.key === "Escape") dialog.close();
	});
	redraw();
	addEffect.focus();
}

import {Raycaster, Vector2} from "three";
import {ActionDevices} from "./ActionDevices.js";

const actionTypes = new Set(["boolean", "number", "vec2"]);
const devices = new Set(["keyboard", "mouse", "gamepad", "touch", "xr"]);
const emptyState = Object.freeze({value: false, down: false, pressed: false, released: false, frame: -1, context: ""});
const copy = (value) => JSON.parse(JSON.stringify(value));
const magnitude = (value) => Array.isArray(value) ? Math.hypot(...value) : Math.abs(Number(value));
const safeInteger = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

/**
 * Project-owned, frame-sampled input actions. Context consumption is resolved before
 * graph execution, so all listeners see identical immutable values and transitions.
 * Runtime context changes and remapping are intentionally not saved as authored defaults.
 */
class InputActions
{
	constructor(contexts = [])
	{
		this.frame = -1;
		this.states = new Map();
		this.selected = new Map();
		this.devices = new ActionDevices();
		this.clickHits = new Map();
		this.pointerRay = new Raycaster();
		this.pointer = new Vector2();
		this.configure(contexts);
	}

	configure(contexts)
	{
		if (!Array.isArray(contexts) || contexts.length > 64) throw new Error("Input actions require an array of at most 64 contexts.");
		const names = new Set();
		const normalized = contexts.map((context) =>
		{
			if (!context || typeof context.name !== "string" || !context.name || names.has(context.name)) throw new Error("Input context names must be nonempty and unique.");
			names.add(context.name);
			if (context.enabled !== undefined && typeof context.enabled !== "boolean" || context.consume !== undefined && typeof context.consume !== "boolean") throw new Error("Input context enabled and consume flags must be boolean.");
			if (context.priority !== undefined && !Number.isFinite(context.priority)) throw new Error("Input context priority must be finite.");
			if (!Array.isArray(context.actions) || context.actions.length > 256) throw new Error("Input contexts require at most 256 actions.");
			const actions = new Set();
			return {name: context.name, priority: context.priority ?? 0, enabled: context.enabled !== false, consume: context.consume === true,
				actions: context.actions.map((action) =>
				{
					if (!action || typeof action.name !== "string" || !action.name || actions.has(action.name) || !actionTypes.has(action.type)) throw new Error("Input actions require unique names and boolean, number or vec2 types.");
					actions.add(action.name);
					if (action.consume !== undefined && typeof action.consume !== "boolean") throw new Error("Input action consume flag must be boolean.");
					const deadzone = action.deadzone ?? 0.15;
					const sensitivity = action.sensitivity ?? 1;
					if (!Number.isFinite(deadzone) || deadzone < 0 || deadzone >= 1 || !Number.isFinite(sensitivity)) throw new Error("Use a deadzone from 0 to less than 1 and finite sensitivity.");
					return {name: action.name, type: action.type, deadzone, sensitivity, consume: action.consume === true, bindings: InputActions.validateBindings(action.bindings, action.type)};
				})};
		});
		this.defaults = copy(normalized);
		this.contexts = normalized;
		this.refreshDevices();
		this.releasePending = this.states.size > 0;
	}

	static validateBindings(bindings, type)
	{
		if (!Array.isArray(bindings) || bindings.length > 32) throw new Error("Use at most 32 bindings per input action.");
		return bindings.map((binding) =>
		{
			if (!binding || !devices.has(binding.device) || binding.scale !== undefined && !Number.isFinite(binding.scale)) throw new Error("Invalid input binding device or scale.");
			if (binding.component !== undefined && (!safeInteger(binding.component, 1) || type !== "vec2")) throw new Error("Only vec2 bindings accept component 0 or 1.");
			if (binding.device === "keyboard" && !safeInteger(binding.key, 255)) throw new Error("Keyboard bindings need a key code from 0 to 255.");
			if (binding.device === "mouse" && !safeInteger(binding.button, 4) && !["x", "y", "wheel"].includes(binding.axis)) throw new Error("Mouse bindings need a button or x, y or wheel axis.");
			if (binding.target !== undefined && (type !== "boolean" || binding.device !== "mouse" || binding.axis !== undefined ||
				!safeInteger(binding.button, 4) || typeof binding.target !== "string" || !binding.target))
			{
				throw new Error("A click target requires a mouse button and a boolean action.");
			}
			if (binding.device === "gamepad" && (!safeInteger(binding.pad ?? 0, 15) || !safeInteger(binding.button, 127) && !safeInteger(binding.axis, 31))) throw new Error("Gamepad bindings need a valid pad and button or axis.");
			if (binding.device === "touch" && binding.axis !== undefined && !["x", "y"].includes(binding.axis)) throw new Error("Touch bindings use contact or an x/y axis.");
			if (binding.device === "xr" && (!["left", "right", "none"].includes(binding.hand) ||
				!safeInteger(binding.axis, 31) && !["select", "squeeze"].includes(binding.action))) throw new Error("XR bindings need a hand and a select, squeeze or axis input.");
			return copy(binding);
		});
	}

	/** Runtime-only context change. Held lower-priority actions release on the next sample. */
	setContext(name, enabled, priority)
	{
		const context = this.contexts.find((item) => item.name === name);
		if (!context || typeof enabled !== "boolean" || priority !== undefined && !Number.isFinite(priority)) return false;
		context.enabled = enabled;
		if (priority !== undefined) context.priority = priority;
		return true;
	}

	remap(contextName, actionName, bindings)
	{
		const action = this.contexts.find((item) => item.name === contextName)?.actions.find((item) => item.name === actionName);
		if (!action) return false;
		action.bindings = InputActions.validateBindings(bindings, action.type);
		this.refreshDevices();
		return true;
	}

	refreshDevices()
	{
		this.deviceKinds = new Set();
		for (const context of this.contexts)
		{
			for (const action of context.actions)
			{
				for (const binding of action.bindings) this.deviceKinds.add(binding.device);
			}
		}
	}

	/** Preserve the old sample until the next sample publishes released transitions. */
	reset()
	{
		this.releasePending = true;
		this.devices.clearTouch();
	}

	/** Raycast once on a sampled click. Match the first visible hit and its ancestors. */
	clickedObject(program, button)
	{
		if (this.clickHits.has(button)) return this.clickHits.get(button);
		const mouse = program.mouse;
		const scene = program.scene;
		const camera = scene?.cameras[0] || scene?.defaultCamera;
		const canvas = program.canvas;
		let hit = null;
		if (camera && canvas && mouse?.buttonJustPressed(button) && mouse.insideCanvas())
		{
			const rect = canvas.getBoundingClientRect();
			const viewport = camera.viewport?.viewport;
			const width = camera.viewport?.width || canvas.width;
			const height = camera.viewport?.height || canvas.height;
			if (viewport && rect.width && rect.height && viewport.z && viewport.w)
			{
				const x = mouse.position.x / rect.width * width;
				const y = height - mouse.position.y / rect.height * height;
				if (x >= viewport.x && x <= viewport.x + viewport.z && y >= viewport.y && y <= viewport.y + viewport.w)
				{
					this.pointer.set(2 * (x - viewport.x) / viewport.z - 1, 2 * (y - viewport.y) / viewport.w - 1);
					scene.updateMatrixWorld(true);
					this.pointerRay.setFromCamera(this.pointer, camera);
					hit = this.pointerRay.intersectObjects(scene.children, true).find(({object}) =>
					{
						for (let parent = object; parent; parent = parent.parent) if (!parent.visible) return false;
						return true;
					})?.object || null;
				}
			}
		}
		this.clickHits.set(button, hit);
		return hit;
	}

	bindingValue(binding, program, gamepads)
	{
		if (binding.device === "touch" || binding.device === "xr") return this.devices.read(binding);
		const {keyboard, mouse} = program;
		let value = 0;
		let pressed = false;
		let released = false;
		if (binding.device === "keyboard")
		{
			value = keyboard?.keyPressed?.(binding.key) ? 1 : 0;
			pressed = Boolean(keyboard?.keyJustPressed?.(binding.key));
			released = Boolean(keyboard?.keyJustReleased?.(binding.key));
		}
		else if (binding.device === "mouse")
		{
			if (binding.target)
			{
				for (let hit = this.clickedObject(program, binding.button); hit; hit = hit.parent)
				{
					if (hit.uuid === binding.target) { pressed = released = true; break; }
				}
			}
			else if (binding.axis) value = binding.axis === "wheel" ? mouse?.wheel || 0 : mouse?.delta?.[binding.axis] || 0;
			else
			{
				value = mouse?.buttonPressed?.(binding.button) ? 1 : 0;
				pressed = Boolean(mouse?.buttonJustPressed?.(binding.button));
				released = Boolean(mouse?.buttonJustReleased?.(binding.button));
			}
		}
		else
		{
			const pad = gamepads[binding.pad ?? 0];
			if (pad && pad.connected !== false) value = binding.axis !== undefined ? pad.axes?.[binding.axis] || 0 : pad.buttons?.[binding.button]?.value || 0;
		}
		return {value: Number.isFinite(value) ? value : 0, pressed, released};
	}

	bindingKey(binding)
	{
		return `${binding.device}:${binding.hand ?? binding.pad ?? 0}:${binding.axis !== undefined ? "axis:" + binding.axis : "button:" + (binding.key ?? binding.button ?? binding.action)}`;
	}

	sample(program, gamepads)
	{
		if (this.frame === program.inputFrame) return;
		this.frame = program.inputFrame;
		this.clickHits.clear();
		this.devices.setCanvas(this.deviceKinds.has("touch") ? program.canvas : null);
		this.devices.setSession(this.deviceKinds.has("xr") ? program.renderer?.xr?.getSession?.() || null : null);
		const focused = !program.keyboard?.inputTarget || typeof document === "undefined" || document.activeElement === program.keyboard.inputTarget;
		const reset = this.releasePending;
		this.releasePending = false;
		gamepads = gamepads ?? (typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : []);
		const blocked = new Set();
		const next = new Map();
		const selected = new Map();
		for (const context of this.contexts.slice().sort((a, b) => b.priority - a.priority))
		{
			const contextConsumes = new Set();
			for (const action of context.actions)
			{
				const id = JSON.stringify([context.name, action.name]);
				const previous = this.states.get(id);
				let value = action.type === "vec2" ? [0, 0] : 0;
				let tapped = false;
				let tapReleased = false;
				if (context.enabled && !reset)
				{
					for (const binding of action.bindings)
					{
						if (!focused && binding.device !== "xr" && binding.device !== "touch") continue;
						const key = this.bindingKey(binding);
						if (blocked.has(key)) continue;
						const sample = this.bindingValue(binding, program, gamepads);
						if ((context.consume || action.consume) && (!binding.target || sample.pressed)) contextConsumes.add(key);
						const contribution = sample.value * (binding.scale ?? 1) * action.sensitivity;
						if (Array.isArray(value)) value[binding.component ?? 0] += contribution;
						else value += contribution;
						tapped = tapped || sample.pressed;
						tapReleased = tapReleased || sample.released;
					}
				}
				const size = magnitude(value);
				if (size <= action.deadzone) value = Array.isArray(value) ? [0, 0] : 0;
				else if (Array.isArray(value)) value = value.map((part) => part / Math.max(1, size));
				else value = Math.max(-1, Math.min(1, value));
				const down = magnitude(value) > 0;
				if (action.type === "boolean") value = down;
				if (Array.isArray(value)) Object.freeze(value);
				const state = Object.freeze({value, down, pressed: down && !previous?.down || !down && tapped,
					released: Boolean(previous?.down && !down || !down && tapped && tapReleased), frame: this.frame, context: context.name});
				next.set(id, state);
				if (context.enabled && !selected.has(action.name)) selected.set(action.name, state);
			}
			for (const key of contextConsumes) blocked.add(key);
		}
		// A context can disappear or be disabled between frames. Unqualified readers
		// must still observe its release if no enabled context replaced the action.
		for (const [name, previous] of this.selected)
		{
			if (!selected.has(name)) selected.set(name, Object.freeze({...emptyState, value: Array.isArray(previous.value) ? Object.freeze([0, 0]) : typeof previous.value === "boolean" ? false : 0, released: previous.down, frame: this.frame, context: previous.context}));
		}
		this.states = next;
		this.selected = selected;
		this.devices.finishSample();
	}

	read(action, context = "")
	{
		return (context ? this.states.get(JSON.stringify([context, action])) : this.selected.get(action)) || emptyState;
	}

	toJSON()
	{
		return copy(this.defaults);
	}
}

export {InputActions};

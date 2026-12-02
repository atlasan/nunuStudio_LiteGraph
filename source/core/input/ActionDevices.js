/** Browser device listeners for named actions. Program disposal detaches them. */
class ActionDevices
{
	constructor()
	{
		this.contacts = new Map();
		this.xrSources = new Map();
		this.touch = {down: false, pressed: false, released: false, x: 0, y: 0};
		this.canvas = null;
		this.session = null;
	}

	setCanvas(canvas)
	{
		if (canvas === this.canvas) return;
		this.touchListeners?.abort();
		this.clearTouch();
		this.canvas = canvas;
		if (!canvas) return;
		this.touchListeners = new AbortController();
		const {signal} = this.touchListeners;
		for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"])
		{
			canvas.addEventListener(type, (event) => this.pointer(event, type), {signal});
		}
		canvas.addEventListener("blur", () => this.clearTouch(), {signal});
	}

	pointer(event, type)
	{
		if (event.pointerType !== "touch") return;
		if (type === "pointerdown")
		{
			try { this.canvas.setPointerCapture?.(event.pointerId); }
			catch (error) { if (error.name !== "NotFoundError") throw error; }
		}
		else if (!this.contacts.has(event.pointerId)) return;
		const wasDown = this.contacts.size > 0;
		if (type === "pointerdown" || type === "pointermove")
		{
			const rect = this.canvas.getBoundingClientRect();
			const normalize = (coordinate, extent) => extent ? Math.max(-1, Math.min(1, coordinate / extent * 2 - 1)) : 0;
			this.contacts.set(event.pointerId, [normalize(event.clientX - rect.left, rect.width), normalize(event.clientY - rect.top, rect.height)]);
		}
		else this.contacts.delete(event.pointerId);
		const value = this.contacts.values().next().value || [0, 0];
		this.touch.x = value[0];
		this.touch.y = value[1];
		this.touch.down = this.contacts.size > 0;
		this.touch.pressed ||= this.touch.down && !wasDown;
		this.touch.released ||= !this.touch.down && wasDown;
	}

	clearTouch()
	{
		this.contacts.clear();
		Object.assign(this.touch, {down: false, pressed: false, released: false, x: 0, y: 0});
	}

	setSession(session)
	{
		if (this.session === session) return;
		this.xrListeners?.abort();
		this.xrSources.clear();
		this.session = session;
		if (!session) return;
		this.xrListeners = new AbortController();
		const {signal} = this.xrListeners;
		for (const action of ["select", "squeeze"])
		{
			for (const edge of ["start", "end"])
			{
				session.addEventListener(action + edge, ({inputSource}) =>
				{
					if (!inputSource) return;
					const state = this.xrSources.get(inputSource) || {};
					const button = state[action] || {down: false, pressed: false, released: false};
					button.down = edge === "start";
					if (button.down) button.pressed = true;
					else button.released = true;
					state[action] = button;
					this.xrSources.set(inputSource, state);
				}, {signal});
			}
		}
		session.addEventListener("inputsourceschange", (event) =>
		{
			for (const source of event.removed) this.xrSources.delete(source);
		}, {signal});
		session.addEventListener("end", () => this.setSession(null), {signal});
	}

	source(handedness)
	{
		return Array.from(this.session?.inputSources || []).find((source) => source.handedness === handedness);
	}

	read(binding)
	{
		if (binding.device === "touch")
		{
			return binding.axis ? {value: this.touch[binding.axis]} :
				{value: this.touch.down ? 1 : 0, pressed: this.touch.pressed, released: this.touch.released};
		}
		const source = this.source(binding.hand);
		if (binding.axis !== undefined) return {value: source?.gamepad?.axes?.[binding.axis] || 0};
		const button = this.xrSources.get(source)?.[binding.action];
		return {value: button?.down ? 1 : 0, pressed: button?.pressed, released: button?.released};
	}

	finishSample()
	{
		this.touch.pressed = this.touch.released = false;
		for (const state of this.xrSources.values())
		{
			for (const button of Object.values(state)) button.pressed = button.released = false;
		}
	}

	dispose()
	{
		this.setCanvas(null);
		this.setSession(null);
	}
}

export {ActionDevices};

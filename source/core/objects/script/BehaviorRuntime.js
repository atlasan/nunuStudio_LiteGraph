import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {BehaviorControls} from "./BehaviorControls.js";
import {validParameterValue} from "./BehaviorGraph.js";

/** Runtime ownership, game-time tasks and scene-scoped communication. No state is saved here. */
class LifetimeScope
{
	constructor()
	{
		this.closed = false;
		this.cleanups = new Set();
	}

	add(cleanup)
	{
		if (this.closed) { cleanup(); return () => {}; }
		this.cleanups.add(cleanup);
		return () => this.cleanups.delete(cleanup);
	}

	dispose()
	{
		if (this.closed) return;
		this.closed = true;
		const errors = [];
		for (const cleanup of Array.from(this.cleanups).reverse())
		{
			try { cleanup(); } catch (error) { errors.push(error); }
		}
		this.cleanups.clear();
		if (errors.length) console.warn("Behavior cleanup failed", errors);
	}
}

class BehaviorRuntime
{
	constructor(scene)
	{
		this.scene = scene;
		this.time = 0;
		this.paused = false;
		// Phased scheduling: 60 Hz fixed steps, catching up at most five per frame.
		this.stepper = new LiteGraph.FixedStepper({rate: 60, max_steps: 5});
		this.listeners = new Map();
		this.queue = [];
		this.tasks = new Set();
		this.controllers = new Map();
		this.controls = new BehaviorControls(this);
		this.trace = [];
		this.diagnostics = [];
		this.pendingScene = null;
		this.closed = false;
		this.scripts = new Set();
		this.eventTypes = new Map();
		this.interfaces = new Map();
		this.callDepth = 0;
		this.breakpoints = new Map();
		this.breakpointHit = null;
		this.traceNodes = false;
	}

	validValue(type, value)
	{
		return type === "object" ? value === null || this.live(value) : validParameterValue(type, value);
	}

	declareEvent(scope, name, type)
	{
		const previous = this.eventTypes.get(name);
		if (previous && previous.type !== type) throw new Error("Conflicting event declaration: " + name);
		const entry = previous || {type, count: 0};
		entry.count++;
		this.eventTypes.set(name, entry);
		scope.add(() => { if (--entry.count === 0) this.eventTypes.delete(name); });
	}

	registerInterface(scope, target, name, signature, callback)
	{
		if (!this.live(target) || scope.closed || !name || typeof callback !== "function") throw new Error("Interface needs a live target, scope, name and handler.");
		const key = target.uuid + ":" + name;
		if (this.interfaces.has(key)) throw new Error("Interface already registered: " + name);
		const entry = {scope, target, signature, callback};
		this.interfaces.set(key, entry);
		const remove = () => { if (this.interfaces.get(key) === entry) this.interfaces.delete(key); };
		const forget = scope.add(remove);
		return () => { remove(); forget(); };
	}

	callInterface(target, name, value)
	{
		this.prune();
		const entry = target && this.interfaces.get(target.uuid + ":" + name);
		if (!this.live(target) || !entry || entry.scope.closed) throw new Error("Interface target is missing or does not implement " + name + ".");
		if (!this.validValue(entry.signature.input, value)) throw new Error("Invalid interface input: " + name);
		if (this.callDepth >= 32) throw new Error("Interface call depth limit reached (32).");
		this.callDepth++;
		try
		{
			const result = entry.callback(value);
			if (!this.validValue(entry.signature.output, result)) throw new Error("Invalid synchronous interface result: " + name);
			return result;
		}
		finally { this.callDepth--; }
	}

	registerScript(script, scope)
	{
		const entry = {script, scope};
		this.scripts.add(entry);
		scope.add(() => this.scripts.delete(entry));
	}

	prune()
	{
		for (const {script, scope} of Array.from(this.scripts))
		{
			if (!this.live(script) || script.ownerUuid && !this.scene.getObjectByProperty("uuid", script.ownerUuid))
			{
				script.dispose();
				scope.dispose();
			}
		}
	}

	record(kind, script, detail = {})
	{
		this.trace.push({kind, time: this.time, script: script ? script.uuid : null, ...detail});
		if (this.trace.length > 256) this.trace.shift();
	}

	observeNode(script, node, message)
	{
		if (!node || !this.traceNodes) return;
		if (message.status !== "done" && message.kind !== "error") return;
		this.record("node", script, {node: node.getPath(), name: node.title, message: message.message});
	}

	toggleBreakpoint(script, node)
	{
		const path = node.getPath();
		const key = script.uuid + ":" + path;
		if (this.breakpoints.has(key))
		{
			this.breakpoints.get(key)();
			return;
		}
		const stopAtBoundary = () =>
		{
			this.breakpointHit = {script: script.uuid, node: path, name: node.title};
			this.paused = true;
		};
		const offExecute = node.onHook("onAfterExecuteNode", stopAtBoundary);
		const offAction = node.onHook("onAfterActionedNode", stopAtBoundary);
		const cleanup = () => { offExecute(); offAction(); this.breakpoints.delete(key); };
		const forget = script.lifetime.add(cleanup);
		if (!script.lifetime.closed) this.breakpoints.set(key, () => { cleanup(); forget(); });
	}

	diagnose(message)
	{
		if (!this.diagnostics.includes(message))
		{
			this.diagnostics.push(message);
			if (this.diagnostics.length > 64) this.diagnostics.shift();
		}
	}

	subscribe(scope, name, callback)
	{
		if (this.closed || scope.closed || !name || typeof callback !== "function") return () => {};
		const entry = {callback, scope};
		if (!this.listeners.has(name)) this.listeners.set(name, new Set());
		this.listeners.get(name).add(entry);
		const remove = () =>
		{
			const entries = this.listeners.get(name);
			if (entries) { entries.delete(entry); if (!entries.size) this.listeners.delete(name); }
		};
		const forget = scope.add(remove);
		return () => { remove(); forget(); };
	}

	emit(name, value, sender = null)
	{
		if (this.closed || typeof name !== "string" || !name) return false;
		const declared = this.eventTypes.get(name);
		if (declared && !this.validValue(declared.type, value)) { this.diagnose("Event " + name + " expects " + declared.type + "."); return false; }
		if (this.queue.length >= 1024) { this.diagnose("Behavior event queue limit reached (1024)."); return false; }
		this.queue.push({name, value, sender});
		return true;
	}

	boundary()
	{
		this.prune();
		if (this.closed || this.paused) return;
		// Events emitted by a listener remain queued until the next boundary.
		const events = this.queue.splice(0);
		for (const event of events)
		{
			if (event.sender && (!this.live(event.sender) || event.sender.lifetime?.closed)) continue;
			this.record("event", event.sender, {name: event.name});
			for (const listener of Array.from(this.listeners.get(event.name) || []))
			{
				if (this.closed) return;
				if (!listener.scope.closed && this.listeners.get(event.name)?.has(listener))
				{
					try { listener.callback(event.value, event.sender); }
					catch (error) { this.diagnose("Event " + event.name + ": " + error.message); }
				}
			}
		}
	}

	delay(scope, seconds, callback, cancelled = () => {})
	{
		if (this.closed || scope.closed || !Number.isFinite(seconds) || seconds < 0 || this.tasks.size >= 1024)
		{
			throw new Error("Task requires a live scope, finite nonnegative delay and fewer than 1024 pending tasks.");
		}
		const task = {due: this.time + seconds, callback};
		this.tasks.add(task);
		const cancel = () => { if (this.tasks.delete(task)) cancelled(); };
		task.forget = scope.add(cancel);
		return () => { cancel(); task.forget(); };
	}

	advance(delta)
	{
		this.prune();
		if (this.closed || this.paused) return;
		if (!Number.isFinite(delta) || delta < 0) throw new Error("Behavior time requires a finite nonnegative delta.");
		this.time += delta;
		for (const task of Array.from(this.tasks))
		{
			if (this.closed) return;
			if (this.tasks.has(task) && task.due <= this.time)
			{
				this.tasks.delete(task);
				task.forget();
				try { task.callback(); } catch (error) { this.diagnose("Behavior task: " + error.message); }
			}
		}
	}

	live(object)
	{
		return Boolean(object && this.scene.getObjectByProperty("uuid", object.uuid) === object);
	}

	possess(scope, controller, target, options)
	{
		return this.controls.possess(scope, controller, target, options);
	}

	command(controller, command)
	{
		return this.controls.command(controller, command);
	}

	dispose()
	{
		this.closed = true;
		for (const {script} of Array.from(this.scripts)) script.dispose();
		this.controls.dispose();
		for (const entry of Array.from(this.controllers.values())) entry.release();
		this.controllers.clear();
		this.queue.length = 0;
		this.tasks.clear();
		this.listeners.clear();
		this.interfaces.clear();
		this.eventTypes.clear();
		for (const remove of this.breakpoints.values()) remove();
	}
}

/**
 * Start visual scripts, the shared first step of a scene start and a template instance.
 *
 * A script that throws or rejects counts as not started, and onFailure(script, error) is told. Ready is left to the
 * caller, after every script has started.
 *
 * @method startScripts
 * @param {Array} scripts LiteGraph scripts to start.
 * @param {Function} onFailure Called with the script and the error when one fails to start.
 * @return {Array|Promise} Each script's start result (false when it did not start), or a promise of them when one
 * starts asynchronously.
 */
function startScripts(scripts, onFailure)
{
	const fail = (script, error) =>
	{
		onFailure(script, error);
		return false;
	};
	const results = scripts.map((script) =>
	{
		try
		{
			const result = script.startBehavior();
			return result instanceof Promise ? result.catch((error) => {return fail(script, error);}) : result;
		}
		catch (error)
		{
			return fail(script, error);
		}
	});
	return results.some((result) => {return result instanceof Promise;}) ? Promise.all(results) : results;
}

export {LifetimeScope, BehaviorRuntime, startScripts};

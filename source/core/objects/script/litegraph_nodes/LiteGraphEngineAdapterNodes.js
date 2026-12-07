/* eslint-disable camelcase -- persisted LiteGraph node IDs and callbacks. */
import {Box3, Matrix3, Raycaster, Sphere, Vector3} from "three";
import {LGraph, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext, vectorComponents} from "../LiteGraphContext.js";
import {validObject, actionPorts, result, ownMaterialCopies, releaseMaterialNode} from "./LiteGraphObjectNodes.js";

function visible(object)
{
	for (let current = object; current; current = current.parent) { if (!current.visible) return false; }
	return true;
}

function queryRoot(node)
{
	const root = node.isInputConnected(1) ? node.getInputData(1) : scriptContext(node).scene;
	return validObject(node, root) ? root : null;
}

class SceneRaycast
{
	constructor()
	{
		actionPorts(this);
		this.properties = {origin: [0, 0, 0], direction: [0, 0, -1], distance: 100, layers: 4294967295};
		this.addInput("origin", "vec3");
		this.addInput("direction", "vec3");
		this.addInput("distance", "number");
		this.addOutput("hit", "boolean");
		this.addOutput("object", "nunu_object");
		this.addOutput("point", "vec3");
		this.addOutput("distance", "number");
		this.addOutput("normal", "vec3");
		this.addWidget("number", "distance", 100, null, {property: "distance", min: 0});
	}

	onAction(action, param, options)
	{
		this.setOutputData(4, false);
		for (let index = 5; index <= 8; index++) this.setOutputData(index, null);
		const root = queryRoot(this);
		const origin = vectorComponents(this.getInputOrProperty("origin"));
		const direction = vectorComponents(this.getInputOrProperty("direction"));
		const distance = this.getInputOrProperty("distance");
		const layers = this.properties.layers;
		if (!root || !origin || !direction || !Number.isFinite(distance) || distance <= 0 || !Number.isInteger(layers) || layers < 0 || layers > 4294967295)
		{
			result(this, false, "Use a scene root, finite origin/direction, positive distance and a 32-bit layer mask.", null, options); return;
		}
		const vector = new Vector3().fromArray(direction);
		if (vector.lengthSq() < 1e-12 || !Number.isFinite(vector.lengthSq())) { result(this, false, "Ray direction must have a finite non-zero length.", null, options); return; }
		root.updateWorldMatrix(true, true);
		const ray = new Raycaster(new Vector3().fromArray(origin), vector.normalize(), 0, distance);
		ray.layers.mask = layers;
		const hit = ray.intersectObject(root, true).find((entry) => visible(entry.object));
		if (hit)
		{
			this.setOutputData(4, true);
			this.setOutputData(5, hit.object);
			this.setOutputData(6, hit.point.toArray());
			this.setOutputData(7, hit.distance);
			this.setOutputData(8, hit.face ? hit.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld)).toArray() : null);
		}
		result(this, true, "", hit ? hit.object : null, options);
	}
}
SceneRaycast.title = "Scene Raycast";
SceneRaycast.desc = "Query visible render geometry in world space. Optional object input limits the root; layer mask uses Three.js layers. A miss is a successful query with hit=false.";

class OverlapSphere
{
	constructor()
	{
		actionPorts(this);
		this.properties = {center: [0, 0, 0], radius: 1, limit: 128};
		this.addInput("center", "vec3");
		this.addInput("radius", "number");
		this.addOutput("objects", "array");
		this.addOutput("count", "number");
		this.addOutput("truncated", "boolean");
		this.addWidget("number", "radius", 1, null, {property: "radius", min: 0});
	}

	onAction(action, param, options)
	{
		this.setOutputData(4, []); this.setOutputData(5, 0); this.setOutputData(6, false);
		const root = queryRoot(this);
		const center = vectorComponents(this.getInputOrProperty("center"));
		const radius = this.getInputOrProperty("radius");
		const limit = this.properties.limit;
		if (!root || !center || !Number.isFinite(radius) || radius < 0 || !Number.isInteger(limit) || limit < 1 || limit > 128)
		{
			result(this, false, "Use a scene root, finite center, non-negative radius and a limit from 1 to 128.", null, options); return;
		}
		root.updateWorldMatrix(true, true);
		const sphere = new Sphere(new Vector3().fromArray(center), radius);
		const bounds = new Box3();
		const objects = [];
		let truncated = false;
		root.traverse((object) =>
		{
			if (!object.isMesh || !visible(object)) return;
			bounds.setFromObject(object);
			if (bounds.isEmpty() || !bounds.intersectsSphere(sphere)) return;
			if (objects.length < limit) objects.push(object);
			else truncated = true;
		});
		this.setOutputData(4, objects); this.setOutputData(5, objects.length); this.setOutputData(6, truncated);
		result(this, true, "", root, options);
	}
}
OverlapSphere.title = "Overlap Sphere (Bounds)";
OverlapSphere.desc = "Find visible meshes whose world bounding boxes intersect a sphere. This is a conservative render-bounds query, not an exact physics overlap. Returns at most 128 objects.";

function audioObject(node, slot)
{
	const object = node.getInputData(slot);
	return validObject(node, object) && (object.type === "Audio" || object.type === "PositionalAudio") ? object : null;
}

class AudioSettings
{
	constructor()
	{
		actionPorts(this);
		this.properties = {operation: "volume", volume: 1, seconds: 0};
		this.addInput("volume", "number");
		this.addInput("seconds", "number");
		this.addWidget("combo", "operation", "volume", null, {property: "operation", values: ["volume", "seek"]});
		this.addWidget("number", "volume", 1, null, {property: "volume", min: 0});
		this.addWidget("number", "seconds", 0, null, {property: "seconds", min: 0});
	}

	onAction(action, param, options)
	{
		const object = audioObject(this, 1);
		const operation = this.properties.operation;
		const volume = this.getInputOrProperty("volume");
		const seconds = this.getInputOrProperty("seconds");
		if (!object || !["volume", "seek"].includes(operation)) { result(this, false, "Choose an audio emitter and a supported operation.", null, options); return; }
		if (operation === "volume")
		{
			if (!Number.isFinite(volume) || volume < 0 || typeof object.setVolume !== "function") { result(this, false, "Volume must be finite and non-negative.", null, options); return; }
			object.setVolume(volume);
		}
		else
		{
			if (!object.buffer || !Number.isFinite(object.buffer.duration) || !Number.isFinite(seconds) || seconds < 0 || seconds >= object.buffer.duration)
			{
				result(this, false, "Wait for an audio buffer and seek within its duration.", null, options); return;
			}
			const playing = object.isPlaying;
			// A stopped old source must not mark its newly started replacement as ended.
			if (playing && object.source) { object.source.onended = null; object.source.stop(); object.disconnect(); }
			object.isPlaying = false;
			object.startTime = seconds;
			if (playing) object.play();
		}
		result(this, true, "", object, options);
	}
}
AudioSettings.title = "Audio Settings";
AudioSettings.desc = "Set non-negative volume or seek a loaded audio buffer in seconds. Seeking preserves playing/paused state and requires a position before the buffer end.";

function running(node)
{
	const context = scriptContext(node);
	return context.graph && context.graph.status === LGraph.STATUS_RUNNING && context.scope && !context.scope.closed;
}

class AudioState
{
	constructor()
	{
		this.addInput("object", "nunu_object,object");
		for (const [name, type] of [["ready", "boolean"], ["playing", "boolean"], ["duration", "number"], ["volume", "number"], ["loaded", LiteGraph.EVENT], ["ended", LiteGraph.EVENT]]) this.addOutput(name, type);
		this.ready = false;
		this.target = null;
		this.source = null;
		this.detach = null;
	}

	onExecute() { this.sampleRuntimeState(); }

	sampleRuntimeState()
	{
		const object = audioObject(this, 0);
		const ready = Boolean(object && object.buffer);
		if (object !== this.target)
		{
			this.onStop(); this.target = object;
		}
		this.setOutputData(0, ready);
		this.setOutputData(1, Boolean(object && object.isPlaying));
		this.setOutputData(2, ready && Number.isFinite(object.buffer.duration) ? object.buffer.duration : 0);
		this.setOutputData(3, object && Number.isFinite(object.volume) ? object.volume : 0);
		if (ready && !this.ready && running(this)) this.triggerSlot(4, object);
		this.ready = ready;
		const source = object && object.source;
		if (source !== this.source)
		{
			if (this.detach) this.detach();
			this.source = source;
			this.detach = null;
			if (source)
			{
				const previous = source.onended;
				const wrapped = (event) =>
				{
					const natural = object.source === source && object.isPlaying && !object.loop;
					if (typeof previous === "function") previous.call(source, event);
					if (natural && running(this) && validObject(this, object)) this.triggerSlot(5, object);
				};
				source.onended = wrapped;
				this.detach = () => { if (source.onended === wrapped) source.onended = previous; };
			}
		}
	}

	onStop()
	{
		if (this.detach) this.detach();
		this.detach = null; this.source = null; this.target = null; this.ready = false;
	}
	onRemoved() { this.onStop(); }
}
AudioState.title = "Audio State";
AudioState.desc = "Observe buffer readiness, playback, duration, and volume. Loaded fires once per readiness transition; ended reports a natural end of a monitored non-looping source, not Pause or Stop.";

class AnimationState
{
	constructor()
	{
		this.addInput("object", "nunu_object,object");
		for (const [name, type] of [["clips", "array"], ["playing", "boolean"], ["time", "number"], ["completed", LiteGraph.EVENT], ["clip", "string"], ["looped", LiteGraph.EVENT]]) this.addOutput(name, type);
		this.mixer = null;
		this.detach = null;
	}

	onExecute() { this.sampleRuntimeState(); }

	sampleRuntimeState()
	{
		const object = this.getInputData(0);
		const mixer = validObject(this, object) && object.mixer || null;
		const actions = mixer && Array.isArray(mixer._actions) ? mixer._actions : [];
		this.setOutputData(0, actions.map((item) => item.getClip().name));
		this.setOutputData(1, Boolean(mixer && mixer.playing && actions.some((item) => typeof item.isRunning === "function" ? item.isRunning() : item.enabled !== false && !item.paused)));
		this.setOutputData(2, mixer && Number.isFinite(mixer.time) ? mixer.time : 0);
		if (mixer !== this.mixer)
		{
			this.onStop(); this.mixer = mixer;
			if (mixer && typeof mixer.addEventListener === "function")
			{
				const report = (slot, event) =>
				{
					if (!running(this) || !validObject(this, object) || object.mixer !== mixer) return;
					const name = event.action && event.action.getClip().name || "";
					this.setOutputData(4, name); this.triggerSlot(slot, name);
				};
				const finished = (event) => report(3, event);
				const loop = (event) => report(5, event);
				mixer.addEventListener("finished", finished); mixer.addEventListener("loop", loop);
				this.detach = () => { mixer.removeEventListener("finished", finished); mixer.removeEventListener("loop", loop); };
			}
		}
	}

	onStop() { if (this.detach) this.detach(); this.detach = null; this.mixer = null; }
	onRemoved() { this.onStop(); }
}
AnimationState.title = "Animation State";
AnimationState.desc = "Discover clip names and observe live playback, mixer time, completed clips and loop events. Listeners detach on Stop, removal, or target changes.";

class MaterialUniform
{
	constructor()
	{
		actionPorts(this);
		this.properties = {name: "", slot: 0, value: 1, shared: false};
		this.addInput("value", "number,vec2,vec3,vec4");
		this.addWidget("text", "uniform", "", null, {property: "name"});
		this.addWidget("number", "material slot", 0, null, {property: "slot", precision: 0, min: 0});
		this.addWidget("number", "value", 1, null, {property: "value"});
		this.addWidget("toggle", "affect shared material", false, null, {property: "shared"});
	}

	onAction(action, param, options)
	{
		const object = this.getInputData(1);
		const materials = object && object.material ? Array.isArray(object.material) ? object.material : [object.material] : [];
		const slot = this.properties.slot;
		let material = materials[slot];
		const name = this.properties.name;
		const value = this.getInputOrProperty("value");
		const definition = material && Array.isArray(material.uniformDefinitions) && material.uniformDefinitions.find((entry) => entry.name === name);
		if (!validObject(this, object) || !object.isMesh || !Number.isInteger(slot) || slot < 0 || !material || material.type !== "ShaderGraphMaterial" ||
			!definition || !["float", "vec2", "vec3", "vec4"].includes(definition.type) || !material.isUniformValue(definition, value))
		{
			result(this, false, "Choose a mesh slot with a declared numeric Shader Graph uniform and a matching finite value.", null, options); return;
		}
		if (!this.properties.shared) material = ownMaterialCopies(this, object, materials)[slot];
		try
		{
			material.setUniform(name, Array.isArray(value) ? value.slice() : value);
			result(this, true, "", object, options);
		}
		catch (error) { result(this, false, error.message, null, options); }
	}

	onStop() { releaseMaterialNode(this); }
	onRemoved() { releaseMaterialNode(this); }
}
MaterialUniform.title = "Apply Material Uniform";
MaterialUniform.desc = "Set a declared float/vector Shader Graph uniform by name on one material slot. Uses owned per-object copies by default; Stop restores the original material. Texture uniforms use existing texture binding nodes.";

class ActivateCamera
{
	constructor()
	{
		actionPorts(this);
		this.properties = {exclusive: true, active: true};
		this.addWidget("toggle", "exclusive", true, null, {property: "exclusive"});
		this.addWidget("toggle", "active", true, null, {property: "active"});
	}

	onAction(action, param, options)
	{
		const object = this.getInputData(1);
		const scene = scriptContext(this).scene;
		if (!validObject(this, object) || !object.isCamera || typeof object.resize !== "function" || typeof this.properties.active !== "boolean" || typeof this.properties.exclusive !== "boolean")
		{
			result(this, false, "Choose a nunuStudio camera in this scene and boolean activation settings.", null, options); return;
		}
		if (this.properties.active)
		{
			if (this.properties.exclusive) { for (const camera of scene.cameras.slice()) scene.removeCamera(camera); }
			scene.addCamera(object);
			const canvas = scriptContext(this).program.canvas;
			if (canvas) object.resize(canvas.width, canvas.height);
		}
		else scene.removeCamera(object);
		result(this, true, "", object, options);
	}
}
ActivateCamera.title = "Activate Camera";
ActivateCamera.desc = "Activate a scene camera, optionally replacing the active camera list. Deactivate removes only this camera; the scene default is used when no cameras remain.";

function savedData(value)
{
	if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error("Save data must be a plain record of declared scalar/vector fields.");
	const keys = Object.keys(value);
	if (keys.length > 64) throw new Error("Save data supports at most 64 fields.");
	const copy = {};
	for (const key of keys)
	{
		if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) || ["constructor", "prototype", "__proto__"].includes(key)) throw new Error("Save field names must be safe identifiers.");
		const descriptor = Object.getOwnPropertyDescriptor(value, key);
		if (!descriptor || !Object.hasOwn(descriptor, "value")) throw new Error("Save fields cannot be getters.");
		const field = descriptor.value;
		const scalar = field === null || typeof field === "boolean" || typeof field === "number" && Number.isFinite(field) || typeof field === "string" && field.length <= 2048;
		const vector = Array.isArray(field) && field.length >= 2 && field.length <= 4 && field.every(Number.isFinite);
		if (!scalar && !vector) throw new Error("Save fields support finite scalars, strings up to 2048 characters, and numeric vectors of 2–4 components.");
		copy[key] = vector ? field.slice() : field;
	}
	if (JSON.stringify(copy).length > 32768) throw new Error("Save data exceeds 32 KiB.");
	return copy;
}

class SaveSlot
{
	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {operation: "save", slot: "checkpoint", version: 1, data: {}};
		this.addInput("apply", LiteGraph.ACTION);
		this.addInput("data", "object");
		for (const [name, type] of [["done", LiteGraph.EVENT], ["failed", LiteGraph.EVENT], ["success", "boolean"], ["message", "string"], ["data", "object"], ["found", "boolean"]]) this.addOutput(name, type);
		this.addWidget("combo", "operation", "save", null, {property: "operation", values: ["save", "load", "delete"]});
		this.addWidget("text", "slot", "checkpoint", null, {property: "slot"});
		this.addWidget("number", "data version", 1, null, {property: "version", min: 1, precision: 0});
	}

	onAction(action, param, options)
	{
		this.setOutputData(4, null); this.setOutputData(5, false);
		try
		{
			const {program} = scriptContext(this);
			const {slot, version, operation} = this.properties;
			if (!program || !/^[A-Za-z0-9_.-]{1,64}$/.test(slot) || !Number.isSafeInteger(version) || version < 1 || !["save", "load", "delete"].includes(operation)) throw new Error("Choose a safe slot name, positive data version and save/load/delete operation.");
			const key = "nunu:behavior:" + program.uuid + ":" + slot;
			if (operation === "save")
			{
				const data = savedData(this.getInputOrProperty("data"));
				localStorage.setItem(key, JSON.stringify({format: "nunu-behavior-save", version, data}));
				this.setOutputData(4, data); this.setOutputData(5, true);
			}
			else if (operation === "delete") localStorage.removeItem(key);
			else
			{
				const raw = localStorage.getItem(key);
				if (raw !== null)
				{
					if (raw.length > 65536) throw new Error("Saved slot exceeds the supported size.");
					const record = JSON.parse(raw);
					if (!record || record.format !== "nunu-behavior-save" || record.version !== version) throw new Error("Saved data version differs; migrate it explicitly before loading.");
					this.setOutputData(4, savedData(record.data)); this.setOutputData(5, true);
				}
			}
			result(this, true, "", null, options);
		}
		catch (error) { result(this, false, error.message, null, options); }
	}
}
SaveSlot.title = "Save Slot";
SaveSlot.desc = "Explicit versioned browser-local save/load/delete, namespaced by project UUID. Data is a bounded plain record of finite scalars and vectors; live objects and nested records are refused. Version changes require explicit migration.";

for (const [type, constructor, category, accepts, effect, capabilities] of [
	["nunu/query/raycast", SceneRaycast, "Physics", "Object3D", "read", ["scene"]],
	["nunu/query/overlap_sphere", OverlapSphere, "Physics", "Object3D", "read", ["scene"]],
	["nunu/audio/settings", AudioSettings, "Audio", "Audio", "write", ["audio"]],
	["nunu/audio/state", AudioState, "Audio", "Audio", "read", ["audio"]],
	["nunu/animation/state", AnimationState, "Animation", "Animated", "read", ["scene"]],
	["nunu/material/uniform_apply", MaterialUniform, "Materials", "Mesh", "write", ["gpu", "scene"]],
	["nunu/camera/activate", ActivateCamera, "Camera", "Camera", "write", ["scene"]],
	["nunu/save/slot", SaveSlot, "Data", "Program", "write", ["storage"]]
]) registerNunuNode(type, constructor, {category, accepts, effect, capabilities});

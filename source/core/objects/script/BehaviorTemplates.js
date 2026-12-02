import {Group, MathUtils, Matrix4, Object3D, Vector3} from "three";
import {ObjectLoader} from "../../loaders/ObjectLoader.js";
import {ResourceContainer} from "../../resources/ResourceContainer.js";
import {PhysicsObject} from "../physics/PhysicsObject.js";

const supported = new Set(["Group", "Mesh", "Physics", "LiteGraphScript", "PerspectiveCamera", "OrthographicCamera", "Audio", "PositionalAudio"]);
const sessions = new WeakMap();
const ownedParts = new WeakMap();
const containers = new WeakMap();
const cloneData = (value) => JSON.parse(JSON.stringify(value));
const subtreeLimit = 64;
const sceneLimit = 128;

function liveContext(script)
{
	const scene = script?.getScene();
	const program = script?.getProgram();
	const runtime = scene?.behaviorRuntime;
	if (!program || !runtime || runtime.closed || !script.started || !script.lifetime || script.lifetime.closed) throw new Error("Templates require a running visual script and a live scene.");
	return {scene, program, runtime, scope: script.lifetime};
}

function templateObjects(source, script, scene)
{
	if (!source || scene.getObjectByProperty("uuid", source.uuid) !== source || source === scene) throw new Error("Choose an authored template in this scene.");
	const objects = [];
	source.traverse((object) =>
	{
		if (object === script) throw new Error("A template cannot contain its spawning script.");
		if (ownedParts.has(object)) throw new Error("Runtime instances cannot be used as authored templates.");
		if (!supported.has(object.type)) throw new Error("Template object type " + object.type + " is not supported. Use groups, meshes, physics, LiteGraph scripts, basic cameras or audio.");
		if (object !== source && object.locked) throw new Error("Unlock template children before instantiation; locked runtime containers cannot be copied.");
		if (object.isSkinnedMesh || object.isInstancedMesh) throw new Error("Skinned and instanced meshes need a dedicated template adapter.");
		if (object.isCamera && object.composer?.passes?.some((pass) => pass.type !== "Render")) throw new Error("Template cameras currently support the basic render pass; custom camera FX need a lifecycle adapter.");
		if ((object.type === "Audio" || object.type === "PositionalAudio") && !object.audio) throw new Error("Template audio needs an assigned project audio resource.");
		if (object.type === "Physics")
		{
			object.updateWorldMatrix(true, false);
			const scale = object.getWorldScale(new Vector3());
			if ([scale.x, scale.y, scale.z].some((component) => !Number.isFinite(component) || Math.abs(component - 1) > 1e-6)) throw new Error("Template physics requires unit world scale. Bake scale into collision shapes first.");
		}
		object.updateWorldMatrix(true, false);
		if (!object.matrixWorld.elements.every(Number.isFinite)) throw new Error("Template transforms must be finite.");
		objects.push(object);
		if (objects.length > subtreeLimit) throw new Error("Templates support at most " + subtreeLimit + " objects per subtree.");
	});
	return objects;
}

function prepareData(source, uuids)
{
	const data = cloneData(source.toJSON().object);
	const visit = (object) =>
	{
		object.uuid = uuids.get(object.uuid);
		// Default camera composers are allocated by the constructor. Parsing another
		// composer would leak that allocation; custom FX are rejected before this point.
		if (object.type === "PerspectiveCamera" || object.type === "OrthographicCamera") delete object.composer;
		if (object.type === "LiteGraphScript") object.behaviorId = ""; // use its portable local snapshot
		for (const animation of object.animations || [])
		{
			for (const track of animation.tracks || [])
			{
				for (const [old, replacement] of uuids) if (track.name.startsWith(old + ".")) track.name = replacement + track.name.slice(old.length);
			}
		}
		for (const child of object.children || []) visit(child);
	};
	visit(data);
	return data;
}

function disposePart(entry, object)
{
	if (entry.disposed.has(object)) return;
	entry.disposed.add(object);
	try
	{
		// Mesh.dispose owns geometry/material in the regular engine. Template meshes
		// borrow project assets, so dispose only their instance animation state.
		if (object.isMesh) Object3D.prototype.dispose.call(object);
		else entry.disposers.get(object).call(object);
	}
	catch (error) {entry.runtime.diagnose("Template cleanup: " + error.message);}
	finally
	{
		if (object.type === "Physics" && object.world)
		{
			object.world.removeBody(object.body);
			object.world = null;
		}
		if (object.isCamera)
		{
			entry.scene.cameras = entry.scene.cameras.filter((camera) => camera !== object);
			if (object.composer?.writeBuffer) object.composer.dispose();
			object.composer?.copyPass?.material?.dispose();
			object.composer?.copyPass?.quad?.geometry?.dispose();
		}
		if (object.type === "Audio" || object.type === "PositionalAudio")
		{
			for (const node of [object.source, object.panner, object.gain, object.listener?.gain])
			{
				try {node?.disconnect();} catch { /* Already disconnected. */ }
			}
		}
		ownedParts.delete(object);
	}
}

function destroy(entry)
{
	if (entry.closed) return false;
	entry.closed = true;
	entry.cancelReady(new Error("Template instance was cancelled before readiness."));
	entry.forget();
	for (const object of entry.objects.slice().reverse()) disposePart(entry, object);
	if (entry.root.parent) entry.root.parent.remove(entry.root);
	entry.session.entries.delete(entry);
	entry.session.liveNodes -= entry.objects.length;
	if (!entry.container.children.length && entry.container.parent) entry.container.parent.remove(entry.container);
	return true;
}

/**
 * Instantiate an explicitly supported authored subtree. Project assets are borrowed;
 * all object IDs, graph references and behavior state belong to the new instance.
 * Resolves only after every visual script has started and received Ready.
 */
async function instantiateTemplate(script, source, {offset = [0, 0, 0], limit = 16, scope: taskScope = null} = {})
{
	const {scene, program, runtime, scope} = liveContext(script);
	if (!Array.isArray(offset) || offset.length !== 3 || !offset.every(Number.isFinite) || !Number.isInteger(limit) || limit < 1 || limit > 128) throw new Error("Use a finite world offset and an instance limit from 1 to 128.");
	if (taskScope && (taskScope.closed || typeof taskScope.add !== "function")) throw new Error("Template task scope is closed or invalid.");
	const authored = templateObjects(source, script, scene);
	const session = sessions.get(runtime) || {entries: new Set(), liveNodes: 0};
	if (Array.from(session.entries).filter((entry) => entry.script === script).length >= limit || session.liveNodes + authored.length > sceneLimit) throw new Error("Template live limit reached (128 objects per scene); destroy an instance before spawning again.");
	script.updateWorldMatrix(true, false);
	const determinant = script.matrixWorld.determinant();
	if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) throw new Error("Template owner needs an invertible world transform.");
	const uuids = new Map(authored.map((object) => [object.uuid, MathUtils.generateUUID()]));
	const loader = new ObjectLoader();
	for (const library of ResourceContainer.libraries) loader[library] = Object.assign({}, program[library]);
	// Authored meshes can reference resources not yet catalogued in the program.
	for (const object of authored)
	{
		if (object.geometry) loader.geometries[object.geometry.uuid] = object.geometry;
		for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) loader.materials[material.uuid] = material;
		if (object.audio) loader.audio[object.audio.uuid] = object.audio;
	}
	const root = loader.parseObject(prepareData(source, uuids));
	const objects = [];
	root.traverse((object) => objects.push(object));
	let container = containers.get(script);
	if (!container || container.parent !== script)
	{
		container = new Group();
		container.name = "Runtime templates";
		container.locked = true; // runtime instances never enter project serialization
		script.add(container);
		containers.set(script, container);
	}
	source.updateWorldMatrix(true, false);
	const world = source.matrixWorld.clone();
	world.setPosition(new Vector3().setFromMatrixPosition(world).add(new Vector3().fromArray(offset)));
	new Matrix4().copy(script.matrixWorld).invert().multiply(world).decompose(root.position, root.quaternion, root.scale);
	root.updateMatrix();
	container.add(root);
	root.updateWorldMatrix(true, true);
	const entry = {script, scene, runtime, session, root, objects, container, scope, closed: false, disposed: new Set(), disposers: new Map(), forget: () => {}, cancelReady: () => {}};
	const cancelled = new Promise((resolve, reject) => {entry.cancelReady = reject;});
	// Cancellation may precede the Promise.race below if initialization throws.
	cancelled.catch(() => {});
	session.entries.add(entry);
	session.liveNodes += objects.length;
	sessions.set(runtime, session);
	const forgetOwner = scope.add(() => destroy(entry));
	const forgetTask = taskScope ? taskScope.add(() => destroy(entry)) : () => {};
	entry.forget = () => {forgetOwner(); forgetTask();};
	for (const object of objects)
	{
		ownedParts.set(object, entry);
		entry.disposers.set(object, object.dispose);
		object.dispose = () => object === root ? destroy(entry) : disposePart(entry, object);
		const update = object.update;
		object.update = function(delta) {if (entry.ready && !entry.closed && !entry.disposed.has(object)) update.call(this, delta);};
		if (object.type === "Audio" || object.type === "PositionalAudio")
		{
			const setBuffer = object.setBuffer;
			object.setBuffer = function(buffer) {if (!entry.closed && !entry.disposed.has(object)) return setBuffer.call(this, buffer); return this;};
		}
	}
	try
	{
		for (const object of objects) if (object.type === "LiteGraphScript") object.remapReferences(uuids);
		for (const object of objects)
		{
			if (object.type === "LiteGraphScript") continue;
			if (object.type === "Physics")
			{
				const scale = object.getWorldScale(new Vector3());
				if ([scale.x, scale.y, scale.z].some((component) => !Number.isFinite(component) || Math.abs(component - 1) > 1e-6)) throw new Error("Template physics cannot inherit a scaled or sheared owner transform.");
				object.mode = PhysicsObject.WORLD;
			}
			object.initialize();
		}
		const scripts = objects.filter((object) => object.type === "LiteGraphScript");
		for (const object of scripts) object.initialize({deferStart: true});
		const starts = scripts.map((object) => object.startBehavior());
		const results = await Promise.race([Promise.all(starts), cancelled]);
		if (entry.closed || scope.closed || !runtime.live(root) || results.some((result) => result === false)) throw new Error("Template scripts did not start or the instance was removed before readiness.");
		entry.ready = true;
		for (const object of scripts) object.dispatchPhase("ready", 0);
		if (entry.closed || scripts.some((object) => object.lifetime.closed)) throw new Error("Template failed during Ready.");
		return root;
	}
	catch (error)
	{
		destroy(entry);
		throw error;
	}
}

function destroyTemplate(script, root)
{
	const entry = ownedParts.get(root);
	if (!entry || entry.script !== script || entry.root !== root) throw new Error("Destroy accepts only a template root owned by this script.");
	return destroy(entry);
}

function templateStats(scene)
{
	const session = scene?.behaviorRuntime && sessions.get(scene.behaviorRuntime);
	return {instances: session?.entries.size || 0, objects: session?.liveNodes || 0};
}

export {instantiateTemplate, destroyTemplate, templateStats};

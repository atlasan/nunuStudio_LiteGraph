import {Group} from "three";
import {LGraph, LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {scriptContext, canBindObject} from "./LiteGraphContext.js";
import {authoredChildren, releaseSpawns} from "./LiteGraphSpawnContext.js";
import {registerNunuNode, nodeCapabilities} from "./LiteGraphNodeCatalog.js";
import {registerNunuNodePacks} from "./LiteGraphNodePacks.js";
import {LifetimeScope} from "./BehaviorRuntime.js";
import {instantiateBehavior, remapBehaviorReferences, resetBehaviorVariables, resolveBehavior, behaviorDiagnostics} from "./BehaviorGraph.js";
import {releaseScriptMaterials} from "./litegraph_nodes/LiteGraphObjectNodes.js";
import "./litegraph_nodes/LiteGraphBehaviorNodes.js";
import "./litegraph_nodes/LiteGraphActionNodes.js";
import "./litegraph_nodes/LiteGraphSpatialBehaviorNodes.js";
import "./litegraph_nodes/LiteGraphRuntimeNodes.js";
import "./litegraph_nodes/LiteGraphControlNodes.js";
import "./litegraph_nodes/LiteGraphEngineAdapterNodes.js";
import "./litegraph_nodes/LiteGraphVectorNodes.js";
import "./litegraph_nodes/LiteGraphTemplateNodes.js";
import "./litegraph_nodes/LiteGraphXRNodes.js";
import "./litegraph_nodes/LiteGraphEngineNodes.js";
import "./litegraph_nodes/LiteGraphInputNodes.js";
import "./litegraph_nodes/LiteGraphObjectNodes.js";
import "./litegraph_nodes/LiteGraphLifecycleNodes.js";
import "./litegraph_nodes/LiteGraphInteractionNodes.js";
import "./litegraph_nodes/LiteGraphShaderTextureNodes.js";
import "./litegraph_nodes/LiteGraphTextureCompositionNodes.js";
import "./litegraph_nodes/LiteGraphTextureColorNodes.js";
import "./litegraph_nodes/LiteGraphTextureCurve.js";
import "./litegraph_nodes/LiteGraphTextureFilterNodes.js";
import "./litegraph_nodes/LiteGraphTextureBokeh.js";
import "./litegraph_nodes/LiteGraphCanvasTexture.js";
import "./litegraph_nodes/LiteGraphViewportTexture.js";
import "./litegraph_nodes/LiteGraphWebcamTexture.js";
import "./litegraph_nodes/LiteGraphHistogram.js";
import "./litegraph_nodes/LiteGraphMotionBlur.js";
import "./litegraph_nodes/LiteGraphDepthReprojection.js";
import "./litegraph_nodes/LiteGraphSSAO.js";
import "./litegraph_nodes/LiteGraphVolumetricLight.js";
import "./litegraph_nodes/LiteGraphFXStack.js";
import "./litegraph_nodes/LiteGraphTexturePreview.js";
import "./litegraph_nodes/LiteGraphTextureStatisticsNodes.js";
import "./litegraph_nodes/LiteGraphTextureUploadNodes.js";
import "./litegraph_nodes/LiteGraphTextureNoise.js";
import "./litegraph_nodes/LiteGraphTextureGlow.js";
import "./litegraph_nodes/LiteGraphDepthTextureNodes.js";
import "./litegraph_nodes/LiteGraphDepthEffects.js";

/**
 * One diagnostics note for the nodes of a graph that need a runtime capability, such as audio or gpu.
 *
 * Names up to four distinct node titles, then how many more.
 *
 * @param {string} capability Capability name.
 * @param {Array} nodes Nodes that need it.
 * @return {string} The note.
 */
function capabilityNote(capability, nodes)
{
	const titles = Array.from(new Set(nodes.map((node) => {return node.title || node.type;})));
	const named = titles.slice(0, 4).join(", ");
	return "Uses " + capability + ": " + named + (titles.length > 4 ? " and " + (titles.length - 4) + " more" : "") + ".";
}

function getSceneObject(node, uuid)
{
	const {scene} = scriptContext(node);
	return uuid && scene ? scene.getObjectByProperty("uuid", uuid) : undefined;
}

class NunuObject
{
	static get title() {return "Scene Object";}
	static get desc() {return "Resolve a scene object by its saved UUID.";}

	constructor()
	{
		this.addOutput("object", "nunu_object");
		this.addOutput("found", "boolean");
		this.addProperty("nunu_uuid", "", "string");
	}

	getTitle()
	{
		const object = getSceneObject(this, this.properties.nunu_uuid);
		if (this.title && this.title !== NunuObject.title) return this.title;
		return object ? (object.name || object.type) : this.properties.nunu_uuid ? "Missing Scene Object" : "Unassigned Scene Object";
	}

	onDrawForeground(ctx)
	{
		if (this.flags.collapsed) return;
		const object = getSceneObject(this, this.properties.nunu_uuid);
		const type = object?.isCamera ? "camera" : object?.isLight ? "light" : object?.type === "Physics" ? "physics" :
			object?.isMesh ? "mesh" : object?.type === "TextSprite" ? "text" : "object";
		const colors = {camera: "#7fbaff", light: "#ffcf72", physics: "#edac76", mesh: "#6ddac0", text: "#ce9af3", object: "#88bfa9"};
		ctx.save();
		ctx.fillStyle = object ? colors[type] : this.properties.nunu_uuid ? "#ff7575" : "#aaa5aa";
		ctx.fillRect(0, 3, 3, Math.max(12, this.size[1] - 6));
		ctx.restore();
	}

	onExecute()
	{
		const object = getSceneObject(this, this.properties.nunu_uuid) ?? null;
		this.setOutputData(0, object);
		this.setOutputData(1, object !== null);
	}

	bindObject(object)
	{
		const {self} = scriptContext(this);
		if (!self || !canBindObject(self, object))
		{
			return false;
		}

		this.setProperty("nunu_uuid", object.uuid);
		return true;
	}
}

registerNunuNode("nunu/object/binding", NunuObject, {category: "Scene", accepts: "Object3D", effect: "read"});
// Every nunuStudio node type is registered by now: group them into packs and offer the game flavour.
registerNunuNodePacks();

/** Call a function for every node of a graph and its subgraphs, function bodies included. */
function visitNodes(graph, callback)
{
	graph.visitNodes(function(node) { callback(node); }, {descend: "all"});
}

/** Publish input values before event nodes can dispatch actions in this step. */
function sampleInputs(graph, program)
{
	if (!program) return;
	visitNodes(graph, (node) =>
	{
		if (node.mode === LiteGraph.ALWAYS && node.samplePreviewInput) node.samplePreviewInput(program);
	});
}

/**
 * A scene object whose behavior is driven by a saved LiteGraph document.
 * @class LiteGraphScript
 * @extends Group
 */
class LiteGraphScript extends Group
{
	constructor(data, graphVersion = 1, compatibilityOptions = {})
	{
		super();

		this.type = "LiteGraphScript";
		this.name = "LiteGraph Script";
		this.graphVersion = graphVersion;
		this.compatibilityOptions = compatibilityOptions;
		this.engineTime = 0;
		this.viewportSize = null;
		this.behaviorId = "";
		this.behaviorOverrides = {};
		this.localBehavior = null;
		this.ownerUuid = "";
		this.behaviorReferenceRemap = {};
		this.tickEnabled = true;
		this.tickInterval = 0;
		this.tickElapsed = 0;
		this.lifetime = new LifetimeScope();
		this.started = false;
		this.graph = this.createGraph(data);
		this.addEventListener("removed", () => { if (this.started) this.dispose(); });
	}

	createGraph(data)
	{
		const graph = new LGraph();
		graph.unmarkedCompatibilityProfile = this.compatibilityOptions.compatibilityProfile;
		graph.compatibilityResolver = this.compatibilityOptions.resolve;
		graph.host = this;
		// Play runs a clone of the project whose scripts keep their UUID: LiteGraph's Trace panel records that copy too.
		graph.isRunningCopy = (other) => {return other.host?.uuid === this.uuid;};
		// A breakpoint pauses one graph; the scene stands still with it, and steps and goes on with it.
		const runtime = () => {return this.graph === graph ? this.getScene()?.behaviorRuntime : null;};
		let paused = null;
		const goOn = () =>
		{
			const host = paused;
			paused = null;
			if (host) host.paused = false;
		};
		graph.events.on("graph-paused", () =>
		{
			paused = runtime();
			if (paused) paused.paused = true;
		});
		graph.events.on("graph-resumed", goOn);
		graph.events.on("graph-stopped", goOn);
		graph.debugStep = () => {runtime()?.step();};
		// Graph time is engine time: time nodes and nested graphs read the same simulation clock.
		graph.setClock({now: () => this.engineTime * 1000});
		graph.events.on("execution-state", ({detail}) =>
		{
			this.getScene()?.behaviorRuntime?.observeNode(this, detail.node, detail.message);
		});
		// One diagnostics store per script graph (LiteGraph C4), read before loading so the load reports into it. It
		// collects node errors (phase errors included), dropped events, dropped links, missing nodes, execution checks and
		// missing capabilities; this script adds what only nunuStudio knows as the "nunu" source, once loaded (below).
		const diagnostics = graph.diagnostics;
		graph.events.on("node-error", ({detail}) =>
		{
			if (this.graph !== graph) return;
			if (detail.node && LiteGraph.phases.has(detail.phase))
			{
				const message = detail.error instanceof Error ? detail.error.message : String(detail.error);
				this.getScene()?.behaviorRuntime?.diagnose(this.name + ": " + message);
			}
			// Under the stop policy any node error stops the script, also one from an event outside a step.
			if (detail.policy === "stop" && graph.status === LGraph.STATUS_RUNNING)
			{
				graph.stop({dropQueued: true, reason: "error", error: detail.error, node: detail.node});
			}
		});
		// Execution and phase errors stop the graph once. Release what it owns and report it where the project's other
		// script errors appear.
		graph.events.on("graph-stopped", ({detail}) =>
		{
			if (this.graph !== graph || detail.reason !== "error") return;
			this.releaseAfterError(detail.node, detail.error);
		});
		if (data !== undefined)
		{
			// Validate first and configure the repaired copy: the loader may reuse its input when cloning a project
			// for Play, and a refused document is reported once, by the error below.
			const result = LiteGraph.validateGraphData(data, {repair: true});
			if (!result.ok)
			{
				const issue = result.report.issues.find((entry) => entry.severity === "error");
				throw new Error("Invalid LiteGraph script: " + (issue ? issue.message : "graph validation failed"));
			}
			// Renamed node types load as their new types; the store lists each link a rename could not place.
			graph.configure(result.data);
			// What validation repaired stays in the store until the project is saved and reopened.
			for (const {code, message} of result.report.issues)
			{
				diagnostics.report({source: "load", code: code || "repaired", key: message, severity: "info", message: "Repaired when loaded: " + message});
			}
		}
		diagnostics.setProvider("nunu", () => this.hostDiagnostics(graph));
		return graph;
	}

	initialize(options = {})
	{
		super.initialize();
		if (this.started)
		{
			try
			{
				this.graph.stop({dropQueued: true});
			}
			finally
			{
				try
				{
					this.graph.releaseResources();
				}
				finally
				{
					this.lifetime.dispose();
				}
			}
		}
		this.started = false;
		this.startResult = undefined;
		this.lifetime.dispose();
		this.lifetime = new LifetimeScope();
		this.getScene()?.behaviorRuntime?.registerScript(this, this.lifetime);
		resetBehaviorVariables(this);
		this.tickElapsed = 0;
		try
		{
			if (this.behaviorId)
			{
				this.graph.stop({dropQueued: true});
				this.graph.releaseResources();
				this.graph = this.createGraph(instantiateBehavior(this));
			}
			for (const event of resolveBehavior(this)?.events || []) this.getScene()?.behaviorRuntime?.declareEvent(this.lifetime, event.name, event.type);
		}
		catch (error)
		{
			this.getScene()?.behaviorRuntime?.diagnose(this.name + ": " + error.message);
			this.lifetime.dispose();
			return false;
		}
		if (options.deferStart || this.behaviorId || this.getScene()?.behaviorScheduling === "phased") return;
		return this.startBehavior();
	}

	startBehavior()
	{
		if (this.lifetime.closed) return false;
		if (this.started) return this.startResult;
		this.started = true;
		const graph = this.graph;
		const lifetime = this.lifetime;
		if (this.graphVersion !== 1)
		{
			throw new Error("Unsupported visual script version " + this.graphVersion);
		}
		this.engineTime = 0;
		const blocked = this.graph.getExecutionBlockReason();
		if (blocked)
		{
			console.warn("nunuStudio: LiteGraph script \"" + this.name + "\" does not run. " + blocked);
			return false;
		}
		const started = this.graph.start(0, {manual: true});
		const resize = () =>
		{
			if (this.viewportSize !== null && graph.status === LGraph.STATUS_RUNNING && this.graph === graph && this.lifetime === lifetime)
			{
				graph.sendEventToAllNodes("onResize", this.viewportSize, null);
			}
		};
		if (started instanceof Promise)
		{
			this.startResult = started.then((running) =>
			{
				if (lifetime.closed || this.graph !== graph || this.lifetime !== lifetime) { graph.stop({dropQueued: true}); return false; }
				if (running) resize();
				return running;
			});
			return this.startResult;
		}
		resize();
		return started;
	}

	dispatchPhase(phase, delta)
	{
		if (this.graph.status !== LGraph.STATUS_RUNNING || this.lifetime.closed || phase !== "ready" && !this.tickEnabled) return;
		const phaseTime = phase === "beforePhysics" || phase === "afterPhysics" ? this.getScene()?.behaviorRuntime?.stepper.time || 0 : this.engineTime;
		sampleInputs(this.graph, this.getProgram());
		try
		{
			this.graph.runPhase(phase, {dt: delta, time: phaseTime});
		}
		catch (error)
		{
			// The graph has stopped and released its resources (graph-stopped); the scene keeps running.
		}
	}

	/**
	 * Release what a failed graph owns and report the failure.
	 *
	 * Runs once, on graph-stopped, whether a node failed while LiteGraph stepped the graph or during a scene phase.
	 * Disposes the script lifetime, removes spawned objects and restores owned material copies.
	 *
	 * @method releaseAfterError
	 * @param {LGraphNode} node Node that failed, when known.
	 * @param {*} error Value the node threw.
	 */
	releaseAfterError(node, error)
	{
		try
		{
			this.graph.releaseResources();
		}
		catch (cleanupError)
		{
			console.error("nunuStudio: Visual script resource cleanup failed.", cleanupError);
		}
		this.lifetime.dispose();
		releaseScriptMaterials(this);
		releaseSpawns(this);
		this.getScene()?.behaviorRuntime?.record("error", this, {node: node?.id, message: String(error)});
		const label = node ? " node " + (node.title || node.type) + " (" + node.id + ")" : "";
		console.error("nunuStudio: LiteGraph script \"" + this.name + "\"" + label + " stopped: " + (error instanceof Error ? error.message : error), error);
	}

	getProgram()
	{
		for (let parent = this.parent; parent !== null; parent = parent.parent)
		{
			if (parent.type === "Program")
			{
				return parent;
			}
		}
		return null;
	}

	resize(width, height)
	{
		this.viewportSize = [width, height];
		if (this.graph.status === LGraph.STATUS_RUNNING)
		{
			this.graph.sendEventToAllNodes("onResize", this.viewportSize, null);
		}
	}

	appData(data)
	{
		if (this.graph.status === LGraph.STATUS_RUNNING)
		{
			this.graph.sendEventToAllNodes("onAppData", [data], null);
		}
	}

	update(delta)
	{
		if (this.graph.status === LGraph.STATUS_RUNNING && !this.lifetime.closed)
		{
			const step = Number.isFinite(delta) && delta >= 0 ? delta : 0;
			this.engineTime += step;
			this.tickElapsed += step;
			visitNodes(this.graph, (node) => { if (node.sampleRuntimeState) node.sampleRuntimeState(); });
			if (!this.tickEnabled || this.tickElapsed < this.tickInterval) { super.update(delta); return; }
			const tick = this.tickElapsed;
			this.tickElapsed = 0;
			this.dispatchPhase("frame", tick);
			if (this.graph.status !== LGraph.STATUS_RUNNING || this.lifetime.closed) return;
			const begin = performance.now();
			sampleInputs(this.graph, this.getProgram());
			// One step on engine time: every nested graph reads this tick and time.
			this.graph.step({dt: tick, time: this.engineTime, fixed_dt: tick});
			const duration = performance.now() - begin;
			let nodes = 0;
			this.graph.visitNodes(() => { nodes++; });
			this.getScene()?.behaviorRuntime?.record("tick", this, {duration, nodes});
		}
		super.update(delta);
	}

	dispose()
	{
		try
		{
			this.graph.stop({dropQueued: true});
		}
		finally
		{
			try
			{
				// Owner disposal releases resources even when legacy ordinary Stop retains them.
				this.graph.releaseResources();
			}
			finally
			{
				this.started = false;
				this.lifetime.dispose();
				releaseScriptMaterials(this);
				releaseSpawns(this);
				super.dispose();
			}
		}
	}

	/**
	 * Point Scene Object nodes at the copies made by a paste. References to objects outside the pasted selection keep their UUIDs.
	 *
	 * @param {Map<string, string>} uuids Original UUID to new UUID.
	 */
	remapReferences(uuids)
	{
		remapBehaviorReferences(this, uuids);
		visitNodes(this.graph, (node) =>
		{
			const uuid = node.properties && node.properties.nunu_uuid;
			if (uuids.has(uuid))
			{
				node.properties.nunu_uuid = uuids.get(uuid);
			}
		});
	}

	/**
	 * The script graph's diagnostics (LiteGraph's store, C4), most severe first, with this host's checks rerun first since
	 * the scene can change without the graph. Entries carry severity, message, code, source, path and, for a node, node.
	 *
	 * @return {Object[]} Store entries.
	 */
	getDiagnostics()
	{
		const store = this.graph.diagnostics;
		store.refresh("nunu");
		return store.list();
	}

	/**
	 * The diagnostics only nunuStudio knows, for the "nunu" source of the graph's diagnostics store: behavior bindings,
	 * Scene Object bindings, node operation errors, legacy execution metadata and one note per runtime capability the
	 * graph uses (with the nodes that use it). LiteGraph reruns it after each graph change; the editor reruns it when it
	 * shows the bar, since the scene can change without the graph.
	 *
	 * @param {LGraph} graph The script's graph.
	 * @return {Object[]} Store entries.
	 */
	hostDiagnostics(graph)
	{
		const entries = [];
		const model = graph.execution?.model;
		if (model && !graph.config.execution)
		{
			entries.push({code: "legacy-execution-metadata", severity: "warning", path: null, message: "Execution model metadata belongs in config.execution; this document uses legacy execution.",
				data: {model}, fix: {label: "Apply execution model: " + model, run: () => graph.setExecutionModel(model)}});
		}
		for (const [index, issue] of behaviorDiagnostics(this).entries())
		{
			entries.push({code: "behavior", key: String(index), severity: issue.severity, path: null, message: issue.message});
		}
		const scene = this.getScene();
		// Nodes by what they need from the runtime, for one note per capability
		const users = new Map();
		visitNodes(graph, (node) =>
		{
			if (node.operationError) entries.push({code: "operation-error", severity: "error", node, message: node.operationError});
			for (const capability of nodeCapabilities(node.type))
			{
				if (capability === "scene") continue;
				if (!users.has(capability)) users.set(capability, []);
				users.get(capability).push(node);
			}
			if (node.type !== "nunu/object/binding") return;
			if (!node.properties.nunu_uuid)
			{
				entries.push({code: "unbound-object", severity: "warning", node, message: (node.title || "Scene Object") + " is not bound to an object."});
			}
			else if (scene && !scene.getObjectByProperty("uuid", node.properties.nunu_uuid))
			{
				entries.push({code: "missing-object", severity: "warning", node, message: (node.title || "Scene Object") + " refers to an object that is not in this scene."});
			}
		});
		for (const [capability, nodes] of users)
		{
			entries.push({code: "uses-capability", key: capability, severity: "info", node: nodes[0], nodes, paths: nodes.map((node) => node.getPath()), message: capabilityNote(capability, nodes)});
		}
		return entries;
	}

	toJSON(meta)
	{
		const children = authoredChildren(this);
		const view = children === this.children ? this : Object.assign(Object.create(this), {children});
		const data = super.toJSON.call(view, meta);
		data.object.graph = this.graph.serialize();
		data.object.graphVersion = this.graphVersion;
		data.object.behaviorId = this.behaviorId;
		data.object.behaviorOverrides = JSON.parse(JSON.stringify(this.behaviorOverrides));
		let definition = this.localBehavior;
		try { definition = resolveBehavior(this) || definition; } catch { /* Preserve unresolved data for repair. */ }
		data.object.localBehavior = definition ? JSON.parse(JSON.stringify(definition)) : null;
		data.object.ownerUuid = this.ownerUuid;
		data.object.behaviorReferenceRemap = {...this.behaviorReferenceRemap};
		data.object.tickEnabled = this.tickEnabled;
		data.object.tickInterval = this.tickInterval;
		return data;
	}
}

export {LiteGraphScript};

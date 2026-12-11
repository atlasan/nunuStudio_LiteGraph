import {Group} from "three";
import {LGraph, LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";
import {owners, scriptContext, canBindObject} from "./LiteGraphContext.js";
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

/** What loading changed in each graph, as diagnostics shown until the project is saved and reopened. */
const loadIssues = new WeakMap();

/** Call a function for every node of a graph and its subgraphs. */
function visitNodes(graph, callback)
{
	for (const node of graph._nodes)
	{
		callback(node);
		if (node.subgraph && node.subgraph !== graph)
		{
			visitNodes(node.subgraph, callback);
		}
	}
}

function setGraphFrame(graph, time, delta, program)
{
	graph.starttime = 0;
	graph.last_update_time = (time - delta) * 1000;
	graph.globaltime = time;
	graph.elapsed_time = delta;
	graph.fixedtime_lapse = delta;
	for (const node of graph._nodes)
	{
		// Publish input values before event nodes can dispatch actions in this step.
		if (program && node.mode === LiteGraph.ALWAYS && node.samplePreviewInput)
		{
			node.samplePreviewInput(program);
		}
		if (node.subgraph)
		{
			setGraphFrame(node.subgraph, time, delta, program);
		}
	}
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
		owners.set(graph, this);
		graph.events.on("execution-state", ({detail}) =>
		{
			this.getScene()?.behaviorRuntime?.observeNode(this, detail.node, detail.message);
		});
		// Execution errors stop the graph. Report them where the project's other script errors appear.
		graph.events.on("node-error", ({detail}) =>
		{
			if (this.graph !== graph) return;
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
			// Renamed node types load as their new types; a slot the rename cannot place loses its link.
			const dropped = [];
			graph.events.on("configured", ({detail}) =>
			{
				for (const entry of detail.replaced || [])
				{
					for (const link of entry.dropped)
					{
						dropped.push({severity: "warning", message: "Link dropped when loading: " + entry.from + " became " + entry.to + ", which has no " + link.kind + " named " + link.name + "."});
					}
				}
			}, {once: true});
			graph.configure(result.data);
			loadIssues.set(graph, result.report.issues.map(({message}) => {return {severity: "info", message: "Repaired when loaded: " + message};}).concat(dropped));
		}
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
		setGraphFrame(this.graph, 0, 0);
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
		const phaseTime = phase === "beforePhysics" || phase === "afterPhysics" ? this.getScene()?.behaviorRuntime?.fixedTime || 0 : this.engineTime;
		setGraphFrame(this.graph, phaseTime, delta, this.getProgram());
		const visit = (graph) =>
		{
			for (const node of graph._nodes)
			{
				if (this.graph.status !== LGraph.STATUS_RUNNING || this.lifetime.closed) return;
				if (node.mode === LiteGraph.NEVER) continue;
				if (node.onBehaviorPhase)
				{
					try { node.onBehaviorPhase(phase, delta); }
					catch (error)
					{
						node.operationError = error instanceof Error ? error.message : String(error);
						this.getScene()?.behaviorRuntime?.diagnose(this.name + ": " + node.operationError);
						this.graph.stop({dropQueued: true});
						this.releaseAfterError(node, error);
					}
				}
				if (node.subgraph && node.type !== "graph/function" && node.enabled !== false && node.properties?.enabled !== false) visit(node.subgraph);
			}
		};
		visit(this.graph);
	}

	/**
	 * Release what a failed graph owns and report the failure.
	 *
	 * Runs once the graph has stopped, whether a node failed while LiteGraph stepped the graph or during a scene phase.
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
			setGraphFrame(this.graph, this.engineTime, tick, this.getProgram());
			// Time nodes and nested graphs read the same simulation clock during this frame.
			const previousClock = LiteGraph.getTime;
			LiteGraph.getTime = () => this.engineTime * 1000;
			try
			{
				this.dispatchPhase("frame", tick);
				if (this.graph.status !== LGraph.STATUS_RUNNING || this.lifetime.closed) return;
				const begin = performance.now();
				this.graph.processCallbackHandlers("onBeforeStep", {def_cb: this.graph.onBeforeStep});
				this.graph.runStep();
				this.graph.globaltime = this.engineTime;
				this.graph.processCallbackHandlers("onAfterStep", {def_cb: this.graph.onAfterStep});
				this.getScene()?.behaviorRuntime?.record("tick", this, {duration: performance.now() - begin, nodes: this.graph._nodes.length});
			}
			finally
			{
				LiteGraph.getTime = previousClock;
			}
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
	 * Problems that keep the graph from running as authored, without running it, and one note per runtime capability
	 * the graph needs (with the nodes that need it).
	 *
	 * @return {{severity: string, message: string, node?: LGraphNode, nodes?: LGraphNode[]}[]}
	 */
	getDiagnostics()
	{
		const issues = [];
		if (this.graph.execution?.model && !this.graph.config.execution)
		{
			issues.push({severity: "warning", message: "Execution model metadata belongs in config.execution; this document uses legacy execution."});
		}
		issues.push(...behaviorDiagnostics(this));
		const blocked = this.graph.getExecutionBlockReason();
		if (blocked)
		{
			issues.push({severity: "error", message: blocked});
		}
		for (const {type, count} of this.graph.getMissingNodes())
		{
			issues.push({severity: "error", message: "Unavailable node type " + type + (count > 1 ? " (" + count + " nodes)" : "") + "."});
		}
		const scene = this.getScene();
		// Nodes by what they need from the runtime, for one note per capability
		const users = new Map();
		visitNodes(this.graph, (node) =>
		{
			if (node.operationError) issues.push({severity: "error", node, message: node.operationError});
			for (const capability of nodeCapabilities(node.type))
			{
				if (capability === "scene") continue;
				if (!users.has(capability)) users.set(capability, []);
				users.get(capability).push(node);
			}
			if (node.type !== "nunu/object/binding") return;
			if (!node.properties.nunu_uuid)
			{
				issues.push({severity: "warning", node, message: (node.title || "Scene Object") + " is not bound to an object."});
			}
			else if (scene && !scene.getObjectByProperty("uuid", node.properties.nunu_uuid))
			{
				issues.push({severity: "warning", node, message: (node.title || "Scene Object") + " refers to an object that is not in this scene."});
			}
		});
		for (const [capability, nodes] of users)
		{
			issues.push({severity: "info", node: nodes[0], nodes, message: capabilityNote(capability, nodes)});
		}
		issues.push(...(loadIssues.get(this.graph) ?? []));
		return issues;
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

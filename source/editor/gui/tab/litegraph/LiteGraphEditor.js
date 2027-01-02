import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {FileSystem} from "../../../../core/FileSystem.js";
import {Editor} from "../../../Editor.js";
import {Global} from "../../../Global.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";
import {Locale} from "../../../locale/LocaleManager.js";
import {DragBuffer} from "../../DragBuffer.js";
import {GraphCanvasTab} from "./GraphCanvasTab.js";
import {GraphNodePalette} from "./GraphNodePalette.js";
import {recordGraphHistory} from "./GraphHistory.js";
import {dropSceneObject} from "./GraphObjectDrop.js";
import {resolveBehavior, getBehaviorParameter} from "../../../../core/objects/script/BehaviorGraph.js";
import {LiteGraphScriptInspector} from "../inspector/objects/LiteGraphScriptInspector.js";
import {ProgramInspector} from "../inspector/objects/ProgramInspector.js";
import {SceneEditor} from "../scene-editor/SceneEditor.js";

function graphChanges(before, after)
{
	const beforeNodes = new Map((before.nodes || []).map((node) => [node.id, JSON.stringify(node)]));
	const afterNodes = new Map((after.nodes || []).map((node) => [node.id, JSON.stringify(node)]));
	const added = [...afterNodes.keys()].filter((id) => !beforeNodes.has(id)).length;
	const removed = [...beforeNodes.keys()].filter((id) => !afterNodes.has(id)).length;
	const changed = [...afterNodes].filter(([id, value]) => beforeNodes.has(id) && beforeNodes.get(id) !== value).length;
	const links = (data) => new Set(Object.values(data.links || []).map((link) => JSON.stringify(link)));
	const previousLinks = links(before);
	const nextLinks = links(after);
	const rewired = [...previousLinks].filter((link) => !nextLinks.has(link)).length +
		[...nextLinks].filter((link) => !previousLinks.has(link)).length;
	return `${added} node(s) added, ${removed} removed, ${changed} changed, ${rewired} link change(s).`;
}

class LiteGraphEditor extends GraphCanvasTab
{
	constructor(parent, closeable, container, index)
	{
		super(parent, closeable, container, index, Locale.liteGraphScript, Global.FILE_PATH + "icons/script/workflow.png", "litegraph-script-editor");

		this.script = null;
		this.graph = null;
		this.stopRecording = null;
		this.stopStatus = null;
		this.message = "";
		// LiteGraph selects a node before opening its menu. Preserve the explorer
		// selection for Bind Selected; only a normal graph selection reveals it.
		this.graphCanvas.onSelectionChange = (selected, info) =>
		{
			const nodes = Object.values(selected || {});
			if (info?.reason !== "context-menu" && nodes.length === 1 && nodes[0].type === "nunu/object/binding") this.findBoundObject(nodes[0]);
		};
		// A breakpoint stopped Play: show the graph, as LiteGraph shows the node in it.
		this.graphCanvas.events.on("debug-paused", () =>
		{
			if (LiteGraph.settings.get("LiteGraph.Debug.FollowStop") && !this.isSelected()) this.select();
		});
		this.palette = new GraphNodePalette(this.element, this.graphCanvas);
		this.paletteButton = this.addToolbarButton(Locale.nodePalette, Locale.nodePaletteHint, () => this.togglePalette());
		this.paletteButton.setAttribute("aria-pressed", String(this.palette.isOpen()));
		// Toolbar groups: files, then subgraphs and definitions, then the diagnostics filter; Options and Keys sit at the end.
		for (const group of [
			[
				[Locale.importGraph, Locale.importGraphHint, () => this.importGraph()],
				[Locale.exportGraph, Locale.exportScriptGraphHint, () => this.exportGraph()]
			],
			[
				[Locale.extractSubgraph, Locale.extractSubgraphHint, () => this.extractSubgraph()],
				[Locale.addFunctionCall, Locale.addFunctionCallHint, () => this.addFunctionCall()],
				[Locale.compareDefinition, Locale.compareDefinitionHint, () => this.compareDefinition()]
			]
		])
		{
			this.addToolbarSeparator();
			for (const [label, title, action] of group)
			{
				this.addToolbarButton(label, title, action);
			}
		}
		this.addToolbarSeparator();
		this.diagnosticFilter = document.createElement("input");
		this.diagnosticFilter.type = "search";
		this.diagnosticFilter.placeholder = Locale.findGraphReferences;
		this.diagnosticFilter.title = Locale.findGraphReferencesLabel;
		this.diagnosticFilter.setAttribute("aria-label", Locale.findGraphReferencesLabel);
		this.diagnosticFilter.addEventListener("input", () => this.updateStatus());
		this.toolbar.appendChild(this.diagnosticFilter);
		this.addGraphToolbarButtons();
		this.status = this.addStatusBar();
		this.status.classList.add("litegraph-script-status");
		this.removeBindingMenu = LiteGraph.menus.register("node", ({canvas, node}) =>
		{
			if (canvas !== this.graphCanvas || this.script === null)
			{
				return [];
			}

			if (node.type === "nunu/input/action" || node.type === "nunu/input/context")
			{
				return [{content: Locale.findInputMapping, callback: () =>
				{
					const program = this.script.getProgram();
					if (!program) return;
					Editor.selectObject(program);
					const inspector = Editor.gui.inspector?.panel;
					if (inspector instanceof ProgramInspector && inspector.object === program)
					{
						inspector.showInputMapping(node.properties.context, this.mappedAction(node));
					}
				}}];
			}
			const kind = {"nunu/behavior/variable": "variables", "nunu/behavior/variable_set": "variables",
				"nunu/behavior/emit": "events", "nunu/behavior/receive": "events", "nunu/behavior/state_machine": "stateMachines"}[node.type];
			if (kind)
			{
				let definitions = [];
				try
				{
					definitions = resolveBehavior(this.script, false)?.[kind] || [];
					if (kind === "events")
					{
						const names = new Map(definitions.map((entry) => [entry.name, entry]));
						this.script.getScene()?.traverse((object) =>
						{
							if (object.type !== "LiteGraphScript") return;
							try { for (const event of resolveBehavior(object, false)?.events || []) names.set(event.name, event); } catch { /* Missing definitions appear in diagnostics. */ }
						});
						definitions = [...names.values()];
					}
				}
				catch { /* The inspector explains the missing definition. */ }
				return [{content: Locale.editBehaviorDeclarations, callback: () =>
				{
					Editor.selectObject(this.script);
					const inspector = Editor.gui.inspector?.panel;
					if (inspector instanceof LiteGraphScriptInspector && inspector.object === this.script)
					{
						inspector.showDefinition();
					}
				}}, ...definitions.slice(0, 30).map(({name}) => ({
					content: Locale.useDeclaration + " " + name,
					callback: () => node.graph.transact("bindDeclaration", () =>
					{
						node.setProperty("name", name);
						if (kind === "variables") node.setProperty("scope", "graph");
						canvas.setDirty(true, true);
					})
				}))];
			}
			if (node.type !== "nunu/object/binding") return [];

			const object = Editor.selection[0];
			const scene = this.script.getScene();
			return [{
				content: Locale.findBoundObject,
				disabled: !this.boundObject(node),
				callback: () => this.findBoundObject(node)
			}, {
				content: Locale.focusBoundObject,
				disabled: !this.boundObject(node),
				callback: () => this.focusBoundObject(node)
			}, {
				content: Locale.bindSelectedSceneObject,
				disabled: !object || !scene || scene.getObjectByProperty("uuid", object.uuid) !== object,
				callback: () => node.graph.transact("bindSceneObject", () =>
				{
					if (node.bindObject(object))
					{
						canvas.setDirty(true, true);
					}
				})
			}];
		});

		// Scene tree drags carry the object UUID. Handle them before LiteGraph's own file drop.
		this.canvas.element.addEventListener("dragover", (event) =>
		{
			if (this.script !== null && this.draggedObject(event) !== null)
			{
				event.preventDefault();
				event.dataTransfer.dropEffect = "link";
			}
		}, true);
		this.canvas.element.addEventListener("drop", (event) =>
		{
			const object = this.script !== null ? this.draggedObject(event) : null;
			if (object !== null)
			{
				event.preventDefault();
				event.stopImmediatePropagation();
				this.dropObject(object, event);
			}
		}, true);
	}

	/**
	 * Open a script in its graph editor, reusing the tab that already shows it.
	 *
	 * @static
	 * @method open
	 * @param {LiteGraphScript} script Script to edit.
	 * @return {LiteGraphEditor} The selected tab.
	 */
	static open(script)
	{
		let tab = Editor.gui.tab.getTab(LiteGraphEditor, script);
		if (tab === null)
		{
			tab = Editor.gui.tab.addTab(LiteGraphEditor, true);
			tab.attach(script);
		}
		tab.select();
		return tab;
	}

	mappedAction(node)
	{
		if (node.type !== "nunu/input/action") return "";
		if (!node.isInputConnected(0)) return node.properties.action;
		const source = node.getInputNode(0);
		if (source?.type !== "nunu/behavior/parameter") return "";
		try { return getBehaviorParameter(this.script, source.properties.name); }
		catch { return ""; }
	}

	boundObject(node)
	{
		const uuid = node.properties.nunu_uuid;
		return uuid ? this.script?.getScene()?.getObjectByProperty("uuid", uuid) : null;
	}

	findBoundObject(node)
	{
		const target = this.boundObject(node);
		if (target && Editor.selection[0] !== target) Editor.selectObject(target);
		else if (target) target.gui?.node?.expandToRoot();
	}

	/**
	 * Select a Scene Object node's object and frame it in the scene editor, opening that tab if needed.
	 *
	 * @method focusBoundObject
	 * @param {LGraphNode} node Scene Object node.
	 */
	focusBoundObject(node)
	{
		const target = this.boundObject(node);
		const scene = this.script?.getScene();
		if (!target || !scene) return;
		Editor.selectObject(target);
		let tab = Editor.gui.tab.getTab(SceneEditor, scene);
		if (tab === null)
		{
			tab = Editor.gui.tab.addTab(SceneEditor, true);
			tab.attach(scene);
		}
		tab.select();
		tab.controls.focusObject(target);
	}

	/**
	 * Highlight the Scene Object nodes bound to the objects selected in the scene.
	 *
	 * @method highlightSelection
	 * @param {boolean} reveal Bring the nodes into view when none is on screen and the selection did not come from this graph.
	 */
	highlightSelection(reveal)
	{
		const canvas = this.graphCanvas;
		const uuids = new Set(Editor.selection.map((object) => object.uuid));
		const nodes = canvas.graph && uuids.size > 0 ? canvas.graph._nodes.filter((node) => node.type === "nunu/object/binding" && uuids.has(node.properties.nunu_uuid)) : [];
		canvas.setHighlight(LiteGraphEditor.SELECTION_HIGHLIGHT, nodes);
		if (!reveal || nodes.length === 0 || !this.isSelected()) return;
		const fromGraph = nodes.some((node) => canvas.selected_nodes?.[node.id]);
		const onScreen = canvas.visible_area?.[2] > 0 && nodes.some((node) => LiteGraph.overlapBounding(canvas.visible_area, node.getBounding()));
		if (!fromGraph && !onScreen) canvas.revealNodes(nodes);
	}

	attach(script)
	{
		this.script = script;
		this.message = "";
		this.bindGraph(script.graph);
		this.updateMetadata();
	}

	/** Show a graph and record its edits in the project history. */
	bindGraph(graph)
	{
		if (this.stopRecording) this.stopRecording();
		if (this.stopStatus) this.stopStatus();
		if (this.stopDiagnostics) this.stopDiagnostics();
		this.graph = graph;
		this.graphCanvas.setGraph(graph);
		this.stopRecording = recordGraphHistory(graph, this.graphCanvas).stop;
		// Rebinding a node or loading a graph changes which nodes match the scene selection.
		this.stopStatus = graph.events.on("graph-changed", () =>
		{
			this.updateStatus();
			this.highlightSelection(false);
		});
		// The bar follows the graph's diagnostics store, also for what happens while the graph runs.
		this.stopDiagnostics = graph.events.on("diagnostics-changed", () => this.updateStatus());
		this.highlightSelection(false);
		this.updateStatus();
	}

	unbindGraph()
	{
		if (this.stopRecording) this.stopRecording();
		if (this.stopStatus) this.stopStatus();
		if (this.stopDiagnostics) this.stopDiagnostics();
		this.stopRecording = this.stopStatus = this.stopDiagnostics = null;
		this.graph = null;
	}

	isAttached(script)
	{
		return this.script === script;
	}

	updateMetadata()
	{
		if (this.script !== null)
		{
			// Like the script editor, close when the script left the project (deleted, or its creation undone).
			if (this.script.parent === null)
			{
				this.close();
				return;
			}
			this.setName(this.script.name);
			// Import and its undo replace the script's graph object.
			if (this.graph !== this.script.graph)
			{
				this.message = "";
				this.bindGraph(this.script.graph);
				this.graphCanvas.recenter();
			}
			this.updateStatus();
		}
	}

	updateSelection()
	{
		this.highlightSelection(true);
		this.updateStatus();
	}

	/** Show the last action's message, then the script graph's diagnostics store. */
	updateStatus()
	{
		if (this.script === null) return;
		const store = this.script.graph.diagnostics;
		const issues = this.script.getDiagnostics().map((entry) =>
		{
			const node = store.nodeOf(entry);
			const nodes = entry.nodes || (entry.paths ? entry.paths.map((path) => {return this.script.graph.resolvePath(path);}).filter(Boolean) : null);
			return {severity: entry.severity, message: entry.message, node, nodes, fix: entry.fix, code: entry.code, data: entry.data};
		});
		const filter = this.diagnosticFilter.value.toLowerCase();
		if (filter)
		{
			const visit = (graph) =>
			{
				for (const node of graph._nodes)
				{
					if (JSON.stringify([node.title, node.type, node.properties]).toLowerCase().includes(filter)) issues.push({severity: "info", node, message: Locale.graphReference + ": " + node.title});
					if (node.subgraph) visit(node.subgraph);
				}
			};
			visit(this.graph);
		}
		this.status.replaceChildren();
		if (this.message) this.status.appendChild(document.createTextNode(this.message + "\n"));
		for (const {severity, message, node, nodes, fix, code, data} of issues)
		{
			if (filter && !message.toLowerCase().includes(filter) && !JSON.stringify(node?.properties || {}).toLowerCase().includes(filter)) continue;
			const entry = document.createElement(node ? "button" : "div");
			entry.textContent = (severity === "error" ? Locale.error + ": " : severity === "warning" ? Locale.warning + ": " : "") + message;
			if (node) entry.onclick = () =>
			{
				if (this.graphCanvas.graph !== node.graph) this.graphCanvas.setGraph(node.graph);
				// A note about several nodes selects those in the same graph as the first
				this.graphCanvas.selectNodes(nodes ? nodes.filter((other) => {return other.graph === node.graph;}) : [node]);
				this.graphCanvas.centerOnNode(node);
			};
			this.status.appendChild(entry);
			if (fix && fix.run && !filter)
			{
				const button = document.createElement("button");
				const legacy = code === "legacy-execution-metadata";
				button.textContent = legacy ? Locale.applyExecutionModel + ": " + data.model : fix.label;
				button.onclick = () =>
				{
					try
					{
						fix.run();
						this.setMessage(legacy ? Locale.appliedExecutionModel + " " + data.model + "." : fix.label + ".");
					}
					catch (error) { this.setMessage(error.message); }
				};
				this.status.appendChild(button);
			}
		}
	}

	compareDefinition()
	{
		try
		{
			const definition = this.script.behaviorId && resolveBehavior(this.script);
			this.setMessage(definition ? graphChanges(definition.graph, this.graph.serialize()) : Locale.attachBehaviorToCompare);
		}
		catch (error) { this.setMessage(error.message); }
	}

	extractSubgraph()
	{
		try
		{
			const node = this.graphCanvas.graph.convertToSubgraph(Object.values(this.graphCanvas.selected_nodes || {}));
			if (!node) { this.setMessage(Locale.selectNodesToExtract); return; }
			this.graphCanvas.selectNode(node);
			this.setMessage(Locale.extractedSubgraph);
		}
		catch (error) { this.setMessage(error.message); }
	}

	addFunctionCall()
	{
		const source = Object.values(this.graphCanvas.selected_nodes || {}).find((node) => node.subgraph);
		if (!source) { this.setMessage(Locale.selectSubgraphDefinition); return; }
		const graph = this.graphCanvas.graph;
		try
		{
			graph.transact("addFunctionCall", () =>
			{
				graph.rootGraph.registerSubgraphDefinitions({sync: true});
				const node = LiteGraph.createNode("graph/function");
				graph.add(node);
				node.pos = [source.pos[0] + source.size[0] + 60, source.pos[1]];
				if (!node.setDefinition(source.properties.subgraph_id)) throw new Error(Locale.subgraphNotCallable);
				this.graphCanvas.selectNode(node);
			}, {rollback: true});
			this.setMessage(Locale.functionCallAdded);
		}
		catch (error) { this.setMessage(error.message); }
	}

	setMessage(message)
	{
		this.message = message;
		this.updateStatus();
	}

	/** The scene object carried by a scene tree drag, or null for any other drag. */
	draggedObject(event)
	{
		if (event.type === "drop")
		{
			const uuid = event.dataTransfer.getData("uuid");
			const object = uuid ? DragBuffer.get(uuid) : null;
			return object && object.isObject3D ? object : null;
		}
		return DragBuffer.buffer.find((item) => item && item.isObject3D) || null;
	}

	dropObject(object, event)
	{
		const canvas = this.graphCanvas;
		const position = canvas.convertEventToCanvasOffset(event);
		const target = canvas.graph.getNodeOnPos(position[0], position[1], canvas.visible_nodes);
		const slot = target ? canvas.isOverNodeInput(target, position[0], position[1]) : -1;
		const outcome = dropSceneObject(canvas.graph, this.script, object, position, target, slot);
		if (outcome.node) canvas.selectNode(outcome.node);
		canvas.setDirty(true, true);
		this.canvas.element.focus();
		this.setMessage(outcome.message);
	}

	importGraph()
	{
		const {script} = this;
		const {program} = Editor;
		const current = () => this.script === script && Editor.program === program && script.getProgram() === program;
		FileSystem.chooseFile(async ([file]) =>
		{
			if (!file || !current()) return;
			try
			{
				const data = JSON.parse(await file.text());
				if (!current()) return;
				if (!data || !Array.isArray(data.nodes)) throw new Error(Locale.graphFileNeedsNodes);
				if (data.type === 2) throw new Error(Locale.importShaderGraphFromAssets);
				const graph = script.createGraph(data);
				Editor.addAction(new ChangeAction(script, "graph", graph));
				this.setMessage(Locale.importedGraph + " " + file.name);
			}
			catch (error)
			{
				if (current()) this.setMessage(Locale.graphImportFailed + " " + error.message);
			}
		}, ".json");
	}

	exportGraph()
	{
		const data = JSON.stringify(this.script.graph.serialize({format: "inline"}), null, 2);
		this.saveGraphFile(this.script.name, "LiteGraph Script", data);
	}

	activate()
	{
		super.activate();
		this.graphCanvas.startRendering();
	}

	deactivate()
	{
		this.graphCanvas.stopRendering();
		super.deactivate();
	}

	/**
	 * Show or hide the node palette.
	 *
	 * @method togglePalette
	 */
	togglePalette()
	{
		this.palette.setOpen(!this.palette.isOpen());
		this.paletteButton.setAttribute("aria-pressed", String(this.palette.isOpen()));
	}

	destroy()
	{
		this.unbindGraph();
		this.script = null;
		this.removeBindingMenu();
		this.palette.destroy();
		super.destroy();
	}
}

/**
 * Owner of the highlight that marks the Scene Object nodes bound to the scene selection.
 *
 * @static
 * @attribute SELECTION_HIGHLIGHT
 * @type {string}
 */
LiteGraphEditor.SELECTION_HIGHLIGHT = "nunu.scene-selection";

export {LiteGraphEditor};

import {LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import "../../../../lib/litegraph/litegraph.css";
import {FileSystem} from "../../../../core/FileSystem.js";
import {Canvas} from "../../../components/Canvas.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";
import {Editor} from "../../../Editor.js";
import {Global} from "../../../Global.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";
import {Locale} from "../../../locale/LocaleManager.js";
import {DragBuffer} from "../../DragBuffer.js";
import {recordGraphHistory} from "./GraphHistory.js";
import {dropSceneObject} from "./GraphObjectDrop.js";
import {resolveBehavior, getBehaviorParameter} from "../../../../core/objects/script/BehaviorGraph.js";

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

class LiteGraphEditor extends TabComponent
{
	constructor(parent, closeable, container, index)
	{
		super(parent, closeable, container, index, Locale.liteGraphScript, Global.FILE_PATH + "icons/script/workflow.png");

		this.element.classList.add("litegraph", "litegraph-script-editor");
		this.script = null;
		this.graph = null;
		this.stopRecording = null;
		this.stopStatus = null;
		this.message = "";
		this.canvas = new Canvas(this);
		this.graphCanvas = new LGraphCanvas(this.canvas.element, null, {skip_render: true});
		// LiteGraph selects a node before opening its menu. Preserve the explorer
		// selection for Bind Selected; only a normal graph selection reveals it.
		let openingMenu = false;
		this.canvas.element.addEventListener("pointerdown", (event) =>
		{
			if (event.button !== 2) return;
			openingMenu = true;
			queueMicrotask(() => { openingMenu = false; });
		}, true);
		this.graphCanvas.onSelectionChange = (selected) =>
		{
			const nodes = Object.values(selected || {});
			if (!openingMenu && nodes.length === 1 && nodes[0].type === "nunu/object") this.findBoundObject(nodes[0]);
		};
		const toolbar = document.createElement("div");
		toolbar.className = "litegraph-script-toolbar";
		this.element.appendChild(toolbar);
		for (const [label, title, action] of [
			["Import Graph", "Replace this script’s graph from a .GRAPH.json file. You can undo the import.", () => this.importGraph()],
			["Export Graph", "Download this script’s graph as .GRAPH.json", () => this.exportGraph()],
			["Extract Subgraph", "Encapsulate selected nodes, preserving their connections, as one undoable edit.", () => this.extractSubgraph()],
			["Add Function Call", "Create a synchronous call to the selected subgraph definition.", () => this.addFunctionCall()],
			["Compare Definition", "Summarize differences from the shared behavior definition.", () => this.compareDefinition()]
		])
		{
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = label;
			button.title = title;
			button.addEventListener("click", action);
			toolbar.appendChild(button);
		}
		this.diagnosticFilter = document.createElement("input");
		this.diagnosticFilter.type = "search";
		this.diagnosticFilter.placeholder = "Find references / diagnostics";
		this.diagnosticFilter.setAttribute("aria-label", "Find references and diagnostics");
		this.diagnosticFilter.addEventListener("input", () => this.updateStatus());
		toolbar.appendChild(this.diagnosticFilter);
		this.status = document.createElement("div");
		this.status.className = "litegraph-script-status";
		this.status.setAttribute("role", "status");
		this.element.appendChild(this.status);
		this.removeBindingMenu = LiteGraph.menus.register("node", ({canvas, node}) =>
		{
			if (canvas !== this.graphCanvas || this.script === null)
			{
				return [];
			}

			if (node.type === "nunu/input/action" || node.type === "nunu/input/context")
			{
				return [{content: "Find input mapping in Project Explorer", callback: () =>
				{
					const program = this.script.getProgram();
					if (!program) return;
					Editor.selectObject(program);
					document.querySelector(".input-mapping-panel")?.dispatchEvent(new CustomEvent("show-input-mapping", {
						detail: {context: node.properties.context, action: this.mappedAction(node)}
					}));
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
				return [{content: "Edit behavior declarations", callback: () =>
				{
					Editor.selectObject(this.script);
					const panel = document.querySelector(".behavior-inspector");
					const summary = [...(panel?.querySelectorAll("summary") || [])].find((item) => item.textContent === "Edit shared definition");
					if (summary) {summary.parentElement.open = true; summary.scrollIntoView({block: "nearest"});}
				}}, ...definitions.slice(0, 30).map(({name}) => ({
					content: "Use " + name,
					callback: () => node.graph.transact("bindDeclaration", () =>
					{
						node.setProperty("name", name);
						if (kind === "variables") node.setProperty("scope", "graph");
						canvas.setDirty(true, true);
					})
				}))];
			}
			if (node.type !== "nunu/object") return [];

			const object = Editor.selection[0];
			const scene = this.script.getScene();
			return [{
				content: "Find bound object in Project Explorer",
				disabled: !this.boundObject(node),
				callback: () => this.findBoundObject(node)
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
		this.graph = graph;
		this.graphCanvas.setGraph(graph);
		this.stopRecording = recordGraphHistory(graph, this.graphCanvas).stop;
		this.stopStatus = graph.events.on("graph-changed", () => this.updateStatus());
		this.updateStatus();
	}

	unbindGraph()
	{
		if (this.stopRecording) this.stopRecording();
		if (this.stopStatus) this.stopStatus();
		this.stopRecording = this.stopStatus = null;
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
		this.updateStatus();
	}

	/** Show the last action's message, then whatever keeps the graph from running as authored. */
	updateStatus()
	{
		if (this.script === null) return;
		const issues = this.script.getDiagnostics();
		const filter = this.diagnosticFilter.value.toLowerCase();
		if (filter)
		{
			const visit = (graph) =>
			{
				for (const node of graph._nodes)
				{
					if (JSON.stringify([node.title, node.type, node.properties]).toLowerCase().includes(filter)) issues.push({severity: "info", node, message: "Reference: " + node.title});
					if (node.subgraph) visit(node.subgraph);
				}
			};
			visit(this.graph);
		}
		this.status.replaceChildren();
		if (this.message) this.status.appendChild(document.createTextNode(this.message + "\n"));
		for (const {severity, message, node} of issues)
		{
			if (filter && !message.toLowerCase().includes(filter) && !JSON.stringify(node?.properties || {}).toLowerCase().includes(filter)) continue;
			const entry = document.createElement(node ? "button" : "div");
			entry.textContent = (severity === "error" ? "Error: " : severity === "warning" ? "Warning: " : "") + message;
			if (node) entry.onclick = () =>
			{
				if (this.graphCanvas.graph !== node.graph) this.graphCanvas.setGraph(node.graph);
				this.graphCanvas.selectNode(node);
				this.graphCanvas.centerOnNode(node);
			};
			this.status.appendChild(entry);
		}
		const model = this.graph.execution?.model;
		if (!filter && model && !this.graph.config.execution)
		{
			const migrate = document.createElement("button");
			migrate.textContent = "Apply execution model: " + model;
			migrate.onclick = () =>
			{
				try { this.graph.setExecutionModel(model); this.setMessage("Applied execution model " + model + "."); }
				catch (error) { this.setMessage(error.message); }
			};
			this.status.appendChild(migrate);
		}
	}

	compareDefinition()
	{
		try
		{
			const definition = this.script.behaviorId && resolveBehavior(this.script);
			this.setMessage(definition ? graphChanges(definition.graph, this.graph.serialize()) : "Attach a shared behavior to compare its definition.");
		}
		catch (error) { this.setMessage(error.message); }
	}

	extractSubgraph()
	{
		try
		{
			const node = this.graphCanvas.graph.convertToSubgraph(Object.values(this.graphCanvas.selected_nodes || {}));
			if (!node) { this.setMessage("Select nodes to extract first."); return; }
			this.graphCanvas.selectNode(node);
			this.setMessage("Extracted subgraph. Select it and Add Function Call to reuse its definition.");
		}
		catch (error) { this.setMessage(error.message); }
	}

	addFunctionCall()
	{
		const source = Object.values(this.graphCanvas.selected_nodes || {}).find((node) => node.subgraph);
		if (!source) { this.setMessage("Select a subgraph definition first."); return; }
		const graph = this.graphCanvas.graph;
		try
		{
			graph.transact("addFunctionCall", () =>
			{
				graph.rootGraph.registerSubgraphDefinitions({sync: true});
				const node = LiteGraph.createNode("graph/function");
				graph.add(node);
				node.pos = [source.pos[0] + source.size[0] + 60, source.pos[1]];
				if (!node.setDefinition(source.properties.subgraph_id)) throw new Error("This subgraph cannot be called here.");
				this.graphCanvas.selectNode(node);
			}, {rollback: true});
			this.setMessage("Function call added. Connect its call input to the flow that should invoke it.");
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
				if (!data || !Array.isArray(data.nodes)) throw new Error("Choose a LiteGraph graph file with a nodes array.");
				if (data.type === 2) throw new Error("Import material shader graphs from Assets → Import → Shader Graph.");
				const graph = script.createGraph(data);
				Editor.addAction(new ChangeAction(script, "graph", graph));
				this.setMessage("Imported " + file.name);
			}
			catch (error)
			{
				if (current()) this.setMessage("Could not import the graph. " + error.message);
			}
		}, ".json");
	}

	exportGraph()
	{
		const data = JSON.stringify(this.script.graph.serialize({format: "inline"}), null, 2);
		const name = this.script.name.trim().replace(/[\\/:*?"<>|]/g, "-") || "LiteGraph Script";
		const filename = name + ".GRAPH.json";
		if (FileSystem.fs)
		{
			FileSystem.chooseFile((files) =>
			{
				if (files.length) FileSystem.writeFile(files[0].path, data);
			}, ".json", filename);
		}
		else FileSystem.writeFile(filename, data);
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

	updateSize()
	{
		super.updateSize();
		this.canvas.size.copy(this.size);
		this.canvas.updateInterface();
		this.graphCanvas.setDirty(true, true);
	}

	destroy()
	{
		this.unbindGraph();
		this.script = null;
		this.removeBindingMenu();
		this.graphCanvas.dispose();
		super.destroy();
	}
}

export {LiteGraphEditor};

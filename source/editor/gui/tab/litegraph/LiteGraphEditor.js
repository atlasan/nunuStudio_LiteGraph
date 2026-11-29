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
		const toolbar = document.createElement("div");
		toolbar.className = "litegraph-script-toolbar";
		this.element.appendChild(toolbar);
		for (const [label, title, action] of [
			["Import Graph", "Replace this script’s graph from a .GRAPH.json file. You can undo the import.", () => this.importGraph()],
			["Export Graph", "Download this script’s graph as .GRAPH.json", () => this.exportGraph()]
		])
		{
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = label;
			button.title = title;
			button.addEventListener("click", action);
			toolbar.appendChild(button);
		}
		this.status = document.createElement("div");
		this.status.className = "litegraph-script-status";
		this.status.setAttribute("role", "status");
		this.element.appendChild(this.status);
		this.removeBindingMenu = LiteGraph.menus.register("node", ({canvas, node}) =>
		{
			if (canvas !== this.graphCanvas || this.script === null || node.type !== "nunu/object")
			{
				return [];
			}

			const object = Editor.selection[0];
			const scene = this.script.getScene();
			return [{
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
		const lines = issues.map(({severity, message}) => (severity === "error" ? "Error: " : severity === "warning" ? "Warning: " : "") + message);
		if (this.message) lines.unshift(this.message);
		this.status.textContent = lines.join("\n");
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

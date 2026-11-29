import {LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import "../../../../lib/litegraph/litegraph.css";
import {FileSystem} from "../../../../core/FileSystem.js";
import {Canvas} from "../../../components/Canvas.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";
import {Editor} from "../../../Editor.js";
import {Global} from "../../../Global.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";
import {Locale} from "../../../locale/LocaleManager.js";

class LiteGraphEditor extends TabComponent
{
	constructor(parent, closeable, container, index)
	{
		super(parent, closeable, container, index, Locale.liteGraphScript, Global.FILE_PATH + "icons/script/workflow.png");

		this.element.classList.add("litegraph", "litegraph-script-editor");
		this.script = null;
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
	}

	attach(script)
	{
		this.script = script;
		this.graphCanvas.setGraph(script.graph);
		this.updateMetadata();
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
			if (this.graphCanvas.getTopGraph() !== this.script.graph)
			{
				this.graphCanvas.setGraph(this.script.graph);
				this.graphCanvas.recenter();
				this.status.textContent = "";
			}
		}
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
				const missing = graph.getMissingNodes().map(({type}) => type);
				Editor.addAction(new ChangeAction(script, "graph", graph));
				this.status.textContent = missing.length ?
					"Imported " + file.name + ". Unavailable nodes: " + missing.join(", ") : "Imported " + file.name;
			}
			catch (error)
			{
				if (current()) this.status.textContent = "Could not import the graph. " + error.message;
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
		this.script = null;
		this.removeBindingMenu();
		this.graphCanvas.dispose();
		super.destroy();
	}
}

export {LiteGraphEditor};

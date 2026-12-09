import {LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import "../../../../lib/litegraph/litegraph.css";
import {FileSystem} from "../../../../core/FileSystem.js";
import {Canvas} from "../../../components/Canvas.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";

// The editor keeps LiteGraph's settings between sessions: node favourites and search history, the pack flavour and tunings.
LiteGraph.persistPlatformState();

/**
 * Base for editor tabs that show a LiteGraph graph on a canvas, such as the LiteGraph script and Shader Graph editors.
 *
 * Owns the canvas, the LiteGraph canvas and the toolbar, keeps them sized with the tab and disposes them with it.
 *
 * @class GraphCanvasTab
 * @extends {TabComponent}
 * @param {Component} parent Parent element.
 * @param {boolean} closeable If the tab can be closed.
 * @param {TabContainer} container Container for this tab.
 * @param {number} index Index of the tab.
 * @param {string} title Tab title.
 * @param {string} icon Tab icon.
 * @param {string} className CSS class that identifies the editor.
 */
class GraphCanvasTab extends TabComponent
{
	constructor(parent, closeable, container, index, title, icon, className)
	{
		super(parent, closeable, container, index, title, icon);

		this.element.classList.add("litegraph", className);

		/**
		 * Canvas the graph is drawn on.
		 *
		 * @attribute canvas
		 * @type {Canvas}
		 */
		this.canvas = new Canvas(this);

		/**
		 * LiteGraph canvas that edits the graph.
		 *
		 * @attribute graphCanvas
		 * @type {LGraphCanvas}
		 */
		// LiteGraph names its options in snake case.
		this.graphCanvas = new LGraphCanvas(this.canvas.element, null, {skip_render: true}); // eslint-disable-line camelcase

		/**
		 * Toolbar shown over the top right of the graph.
		 *
		 * @attribute toolbar
		 * @type {Element}
		 */
		this.toolbar = document.createElement("div");
		this.toolbar.className = "graph-tab-toolbar";
		this.element.appendChild(this.toolbar);
	}

	/**
	 * Add a button to the toolbar.
	 *
	 * @method addToolbarButton
	 * @param {string} label Button text.
	 * @param {string} title Tooltip that explains the action.
	 * @param {Function} onClick Called when the button is clicked.
	 * @return {Element} The button.
	 */
	addToolbarButton(label, title, onClick)
	{
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = label;
		button.title = title;
		button.addEventListener("click", onClick);
		this.toolbar.appendChild(button);
		return button;
	}

	/**
	 * Save graph data as a .GRAPH.json file named after a project asset.
	 *
	 * Desktop builds ask where to save; the browser downloads the file.
	 *
	 * @method saveGraphFile
	 * @param {string} name Asset name used for the file name.
	 * @param {string} fallback File name used when the asset name is empty.
	 * @param {string} data Serialized graph.
	 * @param {string} suffix Text added after the name, before the extension.
	 */
	saveGraphFile(name, fallback, data, suffix = "")
	{
		const filename = (name.trim().replace(/[\\/:*?"<>|]/g, "-") || fallback) + suffix + ".GRAPH.json";
		if (FileSystem.fs)
		{
			FileSystem.chooseFile(function(files)
			{
				if (files.length)
				{
					FileSystem.writeFile(files[0].path, data);
				}
			}, ".json", filename);
		}
		else
		{
			FileSystem.writeFile(filename, data);
		}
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
		this.graphCanvas.dispose();
		super.destroy();
	}
}

export {GraphCanvasTab};

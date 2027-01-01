import {LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import "../../../../lib/litegraph/litegraph.css";
import {registerBundledExtensions} from "../../../../lib/litegraph/litegraph.extensions.mini.js";
import {FileSystem} from "../../../../core/FileSystem.js";
import {Canvas} from "../../../components/Canvas.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";
import {Locale} from "../../../locale/LocaleManager.js";

// The editor keeps LiteGraph's settings between sessions: node favourites and search history, the pack flavour and tunings.
LiteGraph.persistPlatformState();

// Editor-only LiteGraph extensions: reroutes, link tools, keyboard helper, node pin and the others; the runtime does not load them.
// Play and Stop run the graph, so the graph status chip is left out, and removing "unused" subgraph definitions could drop shared behavior definitions.
registerBundledExtensions({except: ["litegraph.graph_status", "litegraph.subgraph_tools"]});

// A link released on empty canvas opens a menu to add or search for a compatible node (with Shift, the search box).
// What it opens is set by LiteGraph.LinkRelease.Action in Options; LiteGraph keeps both off unless the host turns them on.
LiteGraph.release_link_on_empty_shows_menu = true; // eslint-disable-line camelcase

// nunuStudio defaults for LiteGraph settings. A value the user changed in Options still wins.
// LiteGraph names its settings file fields in snake case.
LiteGraph.settings.load({
	litegraph_settings: 1, // eslint-disable-line camelcase
	values: {
		// Hold a key and click empty canvas to place a node.
		"LiteGraph.Canvas.QuickNodes": {
			"1": "basic/const",
			"2": "basic/boolean",
			"3": "basic/string",
			"4": "basic/watch",
			"5": "basic/console",
			"6": "nunu/object/binding",
			"7": "nunu/script/events",
			"8": "nunu/input/keyboard",
			"9": "nunu/transform/get"
		},
		// Highlight the selection's links and dim links of other types while connecting.
		"LiteGraph.Canvas.LinkStyles": ["labelled", "spotlight", "dim-by-type"],
		// A link dropped on a widget adds the widget's input and connects it.
		"LiteGraph.Canvas.LinkDropOnWidget": true,
		// A node dropped on a wire is inserted into that link.
		"LiteGraph.Canvas.Reroute.NodeOnWire": "insert",
		// Show each node's mode and a short glow after it runs, useful while a project plays.
		"LiteGraph.Node.PinStyle": "modes",
		// The script editor reports missing node types in its status bar.
		"LiteGraph.Nodes.ShowMissingOnLoad": false
	}
}, {asDefaults: true});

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

		this.element.classList.add("litegraph", "graph-tab", className);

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
		 * Toolbar along the top of the tab, above the graph.
		 *
		 * @attribute toolbar
		 * @type {Element}
		 */
		this.toolbar = document.createElement("div");
		this.toolbar.className = "graph-tab-toolbar";
		this.toolbar.setAttribute("role", "toolbar");
		this.toolbar.setAttribute("aria-label", title);
		this.element.appendChild(this.toolbar);
	}

	/**
	 * Add the toolbar buttons shared by graph editors: LiteGraph's options and settings, and its keyboard shortcuts.
	 *
	 * @method addGraphToolbarButtons
	 */
	addGraphToolbarButtons()
	{
		const spacer = document.createElement("span");
		spacer.className = "graph-tab-toolbar-spacer";
		this.toolbar.appendChild(spacer);
		this.addToolbarButton(Locale.graphOptions, Locale.graphOptionsHint, () => {return this.graphCanvas.showShowGraphOptionsPanel();});
		this.addToolbarButton(Locale.graphShortcuts, Locale.graphShortcutsHint, () => {return this.graphCanvas.showKeyboardShortcuts();});
	}

	/**
	 * Add a separator between groups of toolbar controls.
	 *
	 * @method addToolbarSeparator
	 */
	addToolbarSeparator()
	{
		const separator = document.createElement("span");
		separator.className = "graph-tab-toolbar-separator";
		separator.setAttribute("role", "separator");
		this.toolbar.appendChild(separator);
	}

	/**
	 * Add a status bar over the bottom of the graph, hidden while it is empty.
	 *
	 * @method addStatusBar
	 * @return {Element} The status bar.
	 */
	addStatusBar()
	{
		const status = document.createElement("div");
		status.className = "graph-tab-status";
		status.setAttribute("role", "status");
		this.element.appendChild(status);
		return status;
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
		// The graph starts below the toolbar.
		this.canvas.position.set(0, GraphCanvasTab.TOOLBAR_HEIGHT);
		this.canvas.size.set(this.size.x, Math.max(0, this.size.y - GraphCanvasTab.TOOLBAR_HEIGHT));
		this.canvas.updateInterface();
		this.graphCanvas.setDirty(true, true);
	}

	destroy()
	{
		this.graphCanvas.dispose();
		super.destroy();
	}
}

/**
 * Height of the toolbar in pixels, the same as the Live Graph controls. Keep it in step with .graph-tab-toolbar in style.css.
 *
 * @static
 * @attribute TOOLBAR_HEIGHT
 * @type {number}
 */
GraphCanvasTab.TOOLBAR_HEIGHT = 34;

export {GraphCanvasTab};

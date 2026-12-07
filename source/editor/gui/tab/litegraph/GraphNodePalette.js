import {LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {getNunuNodeDefinition} from "../../../../core/objects/script/LiteGraphNodeCatalog.js";
import {Locale} from "../../../locale/LocaleManager.js";

/**
 * Whether the palette was open when a graph tab last closed it, so new graph tabs open the same way.
 *
 * @type {boolean}
 */
let paletteOpen = false;

/**
 * Node palette for a LiteGraph script tab, drawn over the left side of the graph.
 *
 * Lists the node types a script graph can use from LiteGraph's palette data (LiteGraph.palette): recently used types,
 * nunuStudio nodes grouped by catalog category, and the LiteGraph library grouped by pack. Search, favourites and
 * recents are shared with LiteGraph's search box. Drag an entry onto the graph, or double-click it, to add the node as
 * one undoable edit.
 *
 * @class GraphNodePalette
 * @param {Element} container Element that holds the palette, positioned over the graph canvas.
 * @param {LGraphCanvas} graphCanvas Canvas that receives the nodes.
 */
class GraphNodePalette
{
	constructor(container, graphCanvas)
	{
		this.container = container;
		this.graphCanvas = graphCanvas;
		this.query = "";
		this.favoritesOnly = false;

		/**
		 * Sections the user opened or closed, by key, kept across renders.
		 *
		 * @attribute sections
		 * @type {Map}
		 */
		this.sections = new Map();
		this.renderQueued = false;

		this.element = document.createElement("div");
		this.element.className = "graph-node-palette";
		this.element.hidden = true;
		this.element.setAttribute("role", "region");
		this.element.setAttribute("aria-label", Locale.nodePalette);
		// Keys typed in the palette belong to it, not to the graph or the editor shortcuts.
		this.element.addEventListener("keydown", function(event)
		{
			event.stopPropagation();
		});
		container.appendChild(this.element);

		const header = document.createElement("div");
		header.className = "graph-node-palette-header";
		this.element.appendChild(header);

		this.search = document.createElement("input");
		this.search.type = "search";
		this.search.placeholder = Locale.searchNodes;
		this.search.setAttribute("aria-label", Locale.searchNodes);
		this.search.addEventListener("input", () =>
		{
			this.query = this.search.value.trim();
			this.render();
		});
		header.appendChild(this.search);

		this.favoritesButton = document.createElement("button");
		this.favoritesButton.type = "button";
		this.favoritesButton.title = Locale.favoriteNodesOnly;
		this.favoritesButton.setAttribute("aria-label", Locale.favoriteNodesOnly);
		this.favoritesButton.setAttribute("aria-pressed", "false");
		this.favoritesButton.textContent = "☆";
		this.favoritesButton.addEventListener("click", () =>
		{
			this.favoritesOnly = !this.favoritesOnly;
			this.favoritesButton.textContent = this.favoritesOnly ? "★" : "☆";
			this.favoritesButton.setAttribute("aria-pressed", String(this.favoritesOnly));
			this.render();
		});
		header.appendChild(this.favoritesButton);

		const close = document.createElement("button");
		close.type = "button";
		close.title = Locale.closeNodePalette;
		close.setAttribute("aria-label", Locale.closeNodePalette);
		close.textContent = "✕";
		close.addEventListener("click", () => {return this.setOpen(false);});
		header.appendChild(close);

		this.list = document.createElement("div");
		this.list.className = "graph-node-palette-list";
		this.element.appendChild(this.list);

		// Stars and recents changed in LiteGraph's search box show here too.
		const usage = LiteGraph.nodeSearch && LiteGraph.nodeSearch.usage;
		this.unsubscribe = usage && typeof usage.subscribe === "function" ? usage.subscribe(() => {return this.renderSoon();}) : null;

		this.setOpen(paletteOpen);
	}

	/**
	 * Show or hide the palette. New graph tabs open it the same way.
	 *
	 * @method setOpen
	 * @param {boolean} open Whether the palette is shown.
	 */
	setOpen(open)
	{
		paletteOpen = open;
		this.element.hidden = !open;
		this.container.classList.toggle("graph-node-palette-open", open);
		if (open)
		{
			this.render();
		}
	}

	/**
	 * Whether the palette is shown.
	 *
	 * @method isOpen
	 * @return {boolean} True when the palette is shown.
	 */
	isOpen()
	{
		return !this.element.hidden;
	}

	/**
	 * Whether a node type belongs in this canvas's graph: shader-only types stay in material graphs.
	 *
	 * @method accepts
	 * @param {Object} definition LiteGraph node definition.
	 * @return {boolean} True when the palette offers the type.
	 */
	accepts(definition)
	{
		const constructor = LiteGraph.registered_node_types[definition.type];
		const filter = this.graphCanvas.graph ? this.graphCanvas.graph.filter : undefined;
		return constructor !== undefined && (constructor.filter === undefined || constructor.filter === filter);
	}

	renderSoon()
	{
		if (this.renderQueued)
		{
			return;
		}
		this.renderQueued = true;
		queueMicrotask(() =>
		{
			this.renderQueued = false;
			if (this.isOpen())
			{
				this.render();
			}
		});
	}

	render()
	{
		const palette = LiteGraph.palette;
		this.list.replaceChildren();
		if (!palette || !this.isOpen())
		{
			return;
		}

		let count = 0;
		const add = (parent, definition) =>
		{
			parent.appendChild(this.item(definition));
			count++;
		};

		if (this.query !== "")
		{
			for (const group of palette.searchGroups({query: this.query, favoritesOnly: this.favoritesOnly}))
			{
				const items = group.items.filter((definition) => {return this.accepts(definition);});
				if (items.length === 0)
				{
					continue;
				}
				const parent = group.label ? this.section(this.list, "search:" + group.key, group.label, true) : this.list;
				for (const definition of items)
				{
					add(parent, definition);
				}
			}
		}
		else
		{
			const definitions = palette.list({favoritesOnly: this.favoritesOnly}).filter((definition) => {return this.accepts(definition);});
			if (!this.favoritesOnly)
			{
				const recent = palette.recent().map((type) => {return definitions.find((definition) => {return definition.type === type;});}).filter(Boolean);
				if (recent.length > 0)
				{
					const section = this.section(this.list, "recent", Locale.recentNodes, true);
					for (const definition of recent)
					{
						add(section, definition);
					}
				}
			}

			// nunuStudio nodes by catalog category, then the LiteGraph library by pack and category.
			const engine = new Map();
			const library = new Map();
			for (const definition of definitions)
			{
				const entry = getNunuNodeDefinition(definition.type);
				if (entry !== null)
				{
					this.collect(engine, entry.category, definition);
				}
				else
				{
					const pack = definition.pack ? definition.pack.id : "";
					const manifest = pack !== "" && LiteGraph.packs ? LiteGraph.packs.get(pack) : null;
					const title = manifest && manifest.title ? manifest.title : pack || Locale.otherNodes;
					this.collect(this.collect(library, title, null), definition.category || Locale.otherNodes, definition);
				}
			}
			if (engine.size > 0)
			{
				const section = this.section(this.list, "engine", Locale.nunuStudioNodes, true);
				for (const [category, items] of this.sorted(engine))
				{
					const group = this.section(section, "engine:" + category, category, this.favoritesOnly);
					for (const definition of items)
					{
						add(group, definition);
					}
				}
			}
			if (library.size > 0)
			{
				const section = this.section(this.list, "library", Locale.liteGraphLibrary, this.favoritesOnly);
				for (const [pack, categories] of this.sorted(library))
				{
					const packSection = this.section(section, "library:" + pack, pack, this.favoritesOnly);
					for (const [category, items] of this.sorted(categories))
					{
						const group = this.section(packSection, "library:" + pack + ":" + category, category, this.favoritesOnly);
						for (const definition of items)
						{
							add(group, definition);
						}
					}
				}
			}
		}

		if (count === 0)
		{
			const empty = document.createElement("p");
			empty.className = "graph-node-palette-empty";
			empty.textContent = this.favoritesOnly && this.query === "" ? Locale.noFavoriteNodes : Locale.noMatchingNodes;
			this.list.appendChild(empty);
		}
	}

	/**
	 * Add a definition (or, without one, an empty nested group) to a group of a map, creating the group.
	 *
	 * @method collect
	 * @param {Map} groups Groups by name.
	 * @param {string} name Group name.
	 * @param {Object} definition Definition to add, or null to only create a nested map.
	 * @return {Map|Array} The group.
	 */
	collect(groups, name, definition)
	{
		if (!groups.has(name))
		{
			groups.set(name, definition === null ? new Map() : []);
		}
		const group = groups.get(name);
		if (definition !== null)
		{
			group.push(definition);
		}
		return group;
	}

	sorted(groups)
	{
		return Array.from(groups).sort((a, b) => {return a[0].localeCompare(b[0]);});
	}

	/**
	 * A collapsible section that remembers whether the user opened it.
	 *
	 * @method section
	 * @param {Element} parent Element that holds the section.
	 * @param {string} key Stable key of the section.
	 * @param {string} title Section title.
	 * @param {boolean} open Whether the section starts open.
	 * @return {Element} The section.
	 */
	section(parent, key, title, open)
	{
		const details = document.createElement("details");
		details.className = "graph-node-palette-section";
		details.open = this.query !== "" || (this.sections.has(key) ? this.sections.get(key) : open);
		details.addEventListener("toggle", () =>
		{
			if (details.isConnected && this.query === "")
			{
				this.sections.set(key, details.open);
			}
		});
		const summary = document.createElement("summary");
		summary.textContent = title;
		details.appendChild(summary);
		parent.appendChild(details);
		return details;
	}

	/**
	 * One entry: drag it onto the graph or double-click it to add the node; the star marks a favourite.
	 *
	 * @method item
	 * @param {Object} definition Node definition, with its favourite flag.
	 * @return {Element} The entry.
	 */
	item(definition)
	{
		const favorite = LiteGraph.palette.isFavorite(definition.type);
		const element = document.createElement("div");
		element.className = "graph-node-palette-item";
		element.draggable = true;
		element.dataset.type = definition.type;
		element.title = definition.description ? definition.type + ": " + definition.description : definition.type;

		const star = document.createElement("button");
		star.type = "button";
		star.className = "graph-node-palette-star";
		star.textContent = favorite ? "★" : "☆";
		star.setAttribute("aria-label", (favorite ? Locale.removeFavoriteNode : Locale.addFavoriteNode) + " " + definition.title);
		star.setAttribute("aria-pressed", String(favorite));
		star.addEventListener("click", (event) =>
		{
			event.stopPropagation();
			LiteGraph.palette.toggleFavorite(definition.type);
			this.renderSoon();
		});

		const label = document.createElement("span");
		label.textContent = definition.title;

		element.append(star, label);
		element.addEventListener("dragstart", function(event)
		{
			event.dataTransfer.setData(LGraphCanvas.NODE_DRAG_MIME, definition.type);
			event.dataTransfer.setData("text/plain", definition.type);
			event.dataTransfer.effectAllowed = "copy";
		});
		element.addEventListener("dblclick", () => {return this.insert(definition.type);});
		return element;
	}

	/**
	 * Add a node in the middle of the visible graph as one undoable edit, and select it.
	 *
	 * @method insert
	 * @param {string} type Node type.
	 * @return {LGraphNode} The node, or null when the graph is read-only.
	 */
	insert(type)
	{
		const canvas = this.graphCanvas;
		if (!canvas.graph || canvas.read_only)
		{
			return null;
		}
		const area = canvas.visible_area;
		const node = LiteGraph.palette.insert(canvas, type, [area[0] + area[2] / 2, area[1] + area[3] / 2]);
		this.renderSoon();
		return node;
	}

	destroy()
	{
		if (typeof this.unsubscribe === "function")
		{
			this.unsubscribe();
		}
		this.container.classList.remove("graph-node-palette-open");
		this.element.remove();
	}
}

export {GraphNodePalette};

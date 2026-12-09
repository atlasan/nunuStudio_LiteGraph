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
 * The Packs view picks the LiteGraph flavour (which packs are offered; nunuStudio's default is its game flavour) and
 * turns single packs on or off. The search box and the canvas menu follow the same choice.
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
		 * Whether the palette shows the Packs view instead of the node list.
		 *
		 * @attribute packsView
		 * @type {boolean}
		 */
		this.packsView = false;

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
			this.setPacksView(false);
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

		this.packsButton = document.createElement("button");
		this.packsButton.type = "button";
		this.packsButton.title = Locale.nodePacksHint;
		this.packsButton.setAttribute("aria-label", Locale.nodePacks);
		this.packsButton.setAttribute("aria-pressed", "false");
		this.packsButton.textContent = "▤";
		this.packsButton.addEventListener("click", () => {return this.setPacksView(!this.packsView);});
		header.appendChild(this.packsButton);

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
		// A flavour or pack changed here, in another graph tab or from code.
		this.unsubscribeOffers = LiteGraph.packs && typeof LiteGraph.packs.subscribeOffers === "function" ? LiteGraph.packs.subscribeOffers(() => {return this.renderSoon();}) : null;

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
	 * Show the Packs view (flavour and packs) or the node list.
	 *
	 * @method setPacksView
	 * @param {boolean} packsView Whether the Packs view is shown.
	 */
	setPacksView(packsView)
	{
		this.packsView = packsView;
		this.packsButton.setAttribute("aria-pressed", String(packsView));
		this.render();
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

		if (this.packsView)
		{
			this.renderPacks();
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
			for (const group of palette.searchGroups({query: this.query, favoritesOnly: this.favoritesOnly, graph: this.graphCanvas.graph}))
			{
				const items = group.items;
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
			// With the graph, LiteGraph leaves out types that belong to other graphs, such as shader nodes.
			const definitions = palette.list({favoritesOnly: this.favoritesOnly, graph: this.graphCanvas.graph});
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
	 * The Packs view: the flavour, then every pack with a switch. A pack changed from the flavour is marked, and Reset
	 * goes back to the flavour.
	 *
	 * @method renderPacks
	 */
	renderPacks()
	{
		const packs = LiteGraph.packs;
		const flavorRow = document.createElement("label");
		flavorRow.className = "graph-node-packs-flavor";
		flavorRow.append(Locale.nodeFlavor + " ");
		const flavor = document.createElement("select");
		const active = packs.activeFlavor();
		for (const entry of packs.listFlavors())
		{
			const option = document.createElement("option");
			option.value = entry.id;
			option.textContent = entry.title;
			option.title = entry.description;
			option.selected = active !== null && entry.id === active.id;
			flavor.appendChild(option);
		}
		flavor.title = active ? active.description : "";
		flavor.addEventListener("change", () => {return LiteGraph.settings.set("LiteGraph.Packs.Flavor", flavor.value);});
		flavorRow.appendChild(flavor);
		this.list.appendChild(flavorRow);

		const offers = packs.describeOffers();
		const engine = offers.filter((offer) => {return offer.id.startsWith("nunu/");});
		const library = offers.filter((offer) => {return !offer.id.startsWith("nunu/");});
		for (const [key, title, group] of [["packs:engine", Locale.nunuStudioNodes, engine], ["packs:library", Locale.liteGraphLibrary, library]])
		{
			if (group.length === 0)
			{
				continue;
			}
			const section = this.section(this.list, key, title, true);
			for (const offer of group.sort((a, b) => {return a.title.localeCompare(b.title);}))
			{
				section.appendChild(this.packRow(offer));
			}
		}

		if (offers.some((offer) => {return offer.tuned !== null;}))
		{
			const reset = document.createElement("button");
			reset.type = "button";
			reset.className = "graph-node-packs-reset";
			reset.textContent = Locale.resetNodePacks;
			reset.addEventListener("click", () => {return LiteGraph.settings.reset("LiteGraph.Packs.Tunings");});
			this.list.appendChild(reset);
		}
	}

	/**
	 * One pack in the Packs view: a switch, its title and how many node types it has.
	 *
	 * @method packRow
	 * @param {Object} offer Pack offer from LiteGraph.packs.describeOffers().
	 * @return {Element} The row.
	 */
	packRow(offer)
	{
		const row = document.createElement("label");
		row.className = "graph-node-packs-item";
		row.classList.toggle("graph-node-packs-tuned", offer.tuned !== null);
		row.title = (offer.description ? offer.description + " " : "") + (offer.tuned !== null ? Locale.nodePackTuned : "");

		const toggle = document.createElement("input");
		toggle.type = "checkbox";
		toggle.checked = offer.offered;
		toggle.addEventListener("change", () => {return LiteGraph.packs.setOffered(offer.id, toggle.checked);});

		const title = document.createElement("span");
		title.textContent = offer.title.replace(/^nunuStudio /, "");
		const count = document.createElement("span");
		count.className = "graph-node-packs-count";
		count.textContent = String(offer.types);

		row.append(toggle, title, count);
		return row;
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
		if (typeof this.unsubscribeOffers === "function")
		{
			this.unsubscribeOffers();
		}
		this.container.classList.remove("graph-node-palette-open");
		this.element.remove();
	}
}

export {GraphNodePalette};

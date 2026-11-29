import {LGraph, LGraphCanvas, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import "../../../../lib/litegraph/litegraph.css";
import {FileSystem} from "../../../../core/FileSystem.js";
import {attributeNodeType, meshAttributes, outputType, shaderNodes, textureUniforms, uniformNodeType, uniformTypes, vertexOffsetType} from "../../../../core/materials/ShaderGraphMaterial.js";
import {Global} from "../../../Global.js";
import {Editor} from "../../../Editor.js";
import {ActionBundle} from "../../../history/action/ActionBundle.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";
import {graphMaterialAssignment} from "../../../history/action/GraphMaterialAssignment.js";
import {Canvas} from "../../../components/Canvas.js";
import {TabComponent} from "../../../components/tabs/TabComponent.js";

const sourceType = (type) => textureUniforms[type] || type;
const valueTypes = uniformTypes.filter((type) => !Object.hasOwn(textureUniforms, type));
const outputTypes = new Set(uniformTypes.map(sourceType));

function createShaderNode({type, definition, properties}, position)
{
	const node = LiteGraph.createNode(type);
	if (position) node.pos = position.slice();
	for (const [name, value] of Object.entries(properties || {})) node.setProperty(name, value);
	if (definition)
	{
		node.setProperty("name", definition.name);
		node.setProperty("type", definition.type);
		node.outputs[0].type = sourceType(definition.type);
	}
	return node;
}

class ShaderGraphEditor extends TabComponent
{
	constructor(parent, closeable, container, index)
	{
		super(parent, closeable, container, index, "Shader Graph", Global.FILE_PATH + "icons/script/workflow.png");
		this.element.classList.add("litegraph", "shader-graph-editor");
		this.canvas = new Canvas(this);
		this.graphCanvas = new LGraphCanvas(this.canvas.element, null, {skip_render: true});
		this.graphCanvas.allow_searchbox = false;
		this.graphCanvas.onSearchBox = (_results, query) =>
		{
			const terms = query.trim().toLowerCase().split(/\s+/);
			return Array.from(this.searchEntries, ([label, {type}]) => ({label, text: (label + " " + type).toLowerCase()}))
				.filter(({text}) => terms.every((term) => text.includes(term)))
				.map(({label}) => label);
		};
		this.graphCanvas.onSearchBoxSelection = (label, event) =>
		{
			const entry = this.searchEntries.get(label);
			if (!entry) return true;
			const position = this.graphCanvas.convertEventToCanvasOffset(event);
			if (entry.uniformTypes)
			{
				const {node, slot, input} = this.searchConnection;
				// LiteGraph restores focus to the canvas as the picker closes.
				queueMicrotask(() => this.openUniforms({connection: {node, slot, input}, position, types: entry.uniformTypes}));
			}
			else this.addNode(entry, position, this.searchConnection);
			return true;
		};
		let movingLink = false;
		this.graphCanvas.events.on("link-drag-end", ({detail}) =>
		{
			movingLink = detail.moving || !!detail.reroute;
		});
		this.graphCanvas.events.on("link-dropped-on-empty", (event) =>
		{
			if (movingLink) return;
			const {input, output, node, slot} = event.detail;
			const resolvedType = output && this.material.resolveOutputType(node, slot);
			const knownOutput = outputTypes.has(resolvedType);
			if ((input && input.link === null) || knownOutput)
			{
				event.preventDefault();
				this.openNodeSearch({...event.detail, resolvedType});
			}
		});
		const getOptions = this.graphCanvas.getCanvasMenuOptions.bind(this.graphCanvas);
		this.graphCanvas.getCanvasMenuOptions = (...args) =>
		{
			const canvas = this.graphCanvas;
			const position = canvas.graph_mouse.slice();
			const addNode = (type, definition) => this.addNode({type, definition}, position);
			const unavailable = ["Search", "Insert subgraph", "Convert selection to subgraph"];
			return getOptions(...args).filter((item) => !item || !unavailable.includes(item.content)).map((item) => item && item.content === "Add Node" ? {
				content: "Add Shader Node",
				has_submenu: true,
				submenu: {options: Object.entries(shaderNodes).map(([type, label]) => type === attributeNodeType ? {
					content: label,
					has_submenu: true,
					submenu: {options: Object.entries(meshAttributes).filter(([, attribute]) => attribute.label).map(([name, attribute]) => ({
						content: attribute.label,
						callback: () => addNode(type, {name, type: attribute.type})
					}))}
				} : type === uniformNodeType ? {
					content: label,
					has_submenu: true,
					submenu: {options: [
						...this.material.uniformDefinitions.map((definition) => ({
							content: definition.name,
							callback: () => addNode(type, definition)
						})),
						{content: "Add Uniform…", callback: () => this.openUniforms()}
					]}
				} : {content: label, callback: () => addNode(type)})}
			} : item);
		};

		const toolbar = document.createElement("div");
		Object.assign(toolbar.style, {
			position: "absolute", top: "8px", right: "8px", maxWidth: "calc(100% - 16px)",
			display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: "6px"
		});
		this.element.appendChild(toolbar);
		const makeButton = (label, title, onClick) =>
		{
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = label;
			button.title = title;
			button.addEventListener("click", onClick);
			toolbar.appendChild(button);
			return button;
		};
		this.slotPicker = document.createElement("select");
		this.slotPicker.setAttribute("aria-label", "Material slot");
		this.slotPicker.hidden = true;
		toolbar.appendChild(this.slotPicker);
		this.applyButton = makeButton("Apply to Selection", "Apply this material to the selected scene meshes", () =>
		{
			const {meshes, slot} = this.assignmentTarget();
			const actions = meshes.map((mesh) => graphMaterialAssignment(mesh, this.material, slot)).filter(Boolean);
			if (actions.length) Editor.addAction(new ActionBundle(actions));
		});
		this.applyButton.disabled = true;
		makeButton("Find Node", "Search shader nodes, mesh attributes, and material uniforms", () => this.openNodeSearch());
		makeButton("Export Graph", "Download a WebGLStudio-compatible .GRAPH.json graph", () => this.exportGraph());
		makeButton("Export Tuned Graph", "Use the current material values as defaults in the exported graph", () => this.exportGraph(true));
		this.restoreButton = makeButton("Restore Working Graph", "Restore the last graph that rendered successfully in this editor",
			() => this.restoreWorkingGraph());
		this.restoreButton.hidden = true;

		this.status = document.createElement("div");
		this.status.setAttribute("role", "status");
		Object.assign(this.status.style, {
			position: "absolute", bottom: "8px", left: "8px", right: "8px", padding: "8px",
			background: "var(--bar-color)", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
			maxHeight: "30%", overflow: "auto"
		});
		this.element.appendChild(this.status);
		this.status.hidden = true;
	}

	attach(material)
	{
		if (this.stopRecordingGraph) this.stopRecordingGraph();
		this.material = material;
		this.checkedVersion = null;
		this.workingGraph = null;
		const {graph} = material;
		this.graphCanvas.setGraph(graph);
		const graphState = {
			get data() {return JSON.stringify(graph.serialize({syncSubgraphs: false}));},
			set data(value) {graph.configure(JSON.parse(value));}
		};
		this.graphState = graphState;
		let previous = graphState.data;
		const record = () =>
		{
			if (this.graphState !== graphState || graph.isConfiguring) return;
			const current = graphState.data;
			if (current !== previous)
			{
				Editor.addAction(new ChangeAction(graphState, "data", current, previous), {alreadyApplied: true});
				previous = current;
			}
		};
		this.stopRecordingGraph = graph.events.on("graph-changed", ({detail}) =>
		{
			if (detail.kind === "configure") previous = graphState.data;
			// A widget's callback can finish writing the shader property after the event.
			else if (detail.action === "widgetChanged") queueMicrotask(record);
			else record();
		});
	}

	addNode(entry, position, connection)
	{
		const {graph} = this.graphCanvas;
		if (connection)
		{
			const {node, slot, output} = connection;
			if (output)
			{
				if (graph.getNodeById(node.id) !== node || node.outputs[slot] !== output) return;
				if (this.material.resolveOutputType(node, slot) !== connection.resolvedType) return;
				if (entry.type === outputType && graph.findNodesByType(outputType).length) return;
			}
			else if (!this.hasOpenInput(connection)) return;
		}
		const node = createShaderNode(entry, position);
		graph.transact("addShaderNode", () =>
		{
			graph.add(node);
			if (!connection) return;
			const link = connection.output
				? connection.node.connect(connection.slot, node, entry.inputSlot)
				: node.connect(entry.outputSlot ?? 0, connection.node, connection.slot);
			if (!link) graph.remove(node);
		});
	}

	hasOpenInput({node, slot, input})
	{
		return this.graphCanvas.graph.getNodeById(node.id) === node && node.inputs[slot] === input && input.link === null;
	}

	addConnectedUniform(layout, {connection, position})
	{
		if (!this.hasOpenInput(connection)) throw new Error("The original input changed. Drag from an open input again.");
		const {material} = this;
		const before = {...material.uniformLayout, graph: material.graph.serialize()};
		// Prepare the declaration and its graph together before recording a project history action.
		const graph = new LGraph();
		graph.configure(LiteGraph.cloneObject(before.graph));
		const uniform = createShaderNode({type: uniformNodeType, definition: layout.definitions.at(-1)}, position);
		graph.add(uniform);
		if (!uniform.connect(0, graph.getNodeById(connection.node.id), connection.slot))
		{
			throw new Error("The uniform type could not connect to this input.");
		}
		const after = {...layout, graph: graph.serialize()};
		Editor.addAction(new ChangeAction(material, "uniformLayout", after, before));
	}

	addOutputChoices(type, label, compatible)
	{
		let options = [null];
		if (type === "shader::const/const") options = valueTypes.map((type) => ({type}));
		if (type === "shader::utils/snippet")
		{
			options = valueTypes.map((type) => ({type, code: `C = ${type}(A + B)`}));
		}
		for (const properties of options)
		{
			const node = createShaderNode({type, properties});
			const outputs = node.outputs || [];
			for (const [outputSlot, output] of outputs.entries())
			{
				// Untyped outputs depend on the node's own connections.
				if (!output.type || !compatible(output.type)) continue;
				const port = outputs.length > 1 ? ` · ${output.name}` : "";
				this.searchEntries.set(`${label}${port} (${output.type})`, {type, properties, outputSlot});
			}
		}
	}

	addInputChoices(type, label, source)
	{
		const {graph} = this.graphCanvas;
		if ((type === outputType || type === vertexOffsetType) && graph.findNodesByType(type).length) return;
		const node = createShaderNode({type});
		const inputs = node.inputs || [];
		for (const [inputSlot, input] of inputs.entries())
		{
			const inputType = type === outputType ? "vec4" : input.type;
			if (!inputType || !LiteGraph.isValidConnection(source, inputType)) continue;
			const port = inputs.length > 1 && input.name ? ` · ${input.name}` : "";
			const properties = type === "shader::utils/snippet" ? {type: source, code: `C = ${input.name}`} : undefined;
			this.searchEntries.set(`${label}${port} (${source})`, {type, properties, inputSlot});
		}
	}

	openNodeSearch(connection = null)
	{
		const graphCanvas = this.graphCanvas;
		this.searchEntries = new Map();
		this.searchConnection = connection;
		const input = connection && connection.input;
		const output = connection && connection.output;
		const inputType = input && (connection.node.type === outputType ? "vec4" : input.type);
		const compatible = (type) => !input || LiteGraph.isValidConnection(sourceType(type), inputType);
		for (const [type, label] of Object.entries(shaderNodes))
		{
			if (output)
			{
				this.addInputChoices(type, label, connection.resolvedType);
				continue;
			}
			if (type === attributeNodeType)
			{
				for (const [name, {label, type: valueType}] of Object.entries(meshAttributes))
				{
					if (label && compatible(valueType)) this.searchEntries.set(label, {type, definition: {name, type: valueType}});
				}
			}
			else if (type === uniformNodeType)
			{
				for (const definition of this.material.uniformDefinitions)
				{
					if (compatible(definition.type)) this.searchEntries.set("Uniform: " + definition.name, {type, definition});
				}
			}
			else if (input) this.addOutputChoices(type, label, compatible);
			else this.searchEntries.set(label, {type});
		}
		if (input)
		{
			const allowed = uniformTypes.filter(compatible);
			if (allowed.length) this.searchEntries.set("New Uniform…", {type: uniformNodeType, uniformTypes: allowed});
		}
		const target = graphCanvas.canvas;
		const {left, top, width, height} = target.getBoundingClientRect();
		const event = connection ? connection.event : {target, clientX: left + width / 2, clientY: top + height / 2};
		LGraphCanvas.active_canvas = graphCanvas;
		const dialog = graphCanvas.showSearchBox(event,
			{do_type_filter: false, show_all_on_open: true});
		dialog.querySelector("input").setAttribute("aria-label", input ? "Connect shader input" : output ? "Connect shader output" : "Search shader nodes");
		if (connection) dialog.querySelector(".name").textContent = input ? "Connect Input" : "Connect Output";
	}

	exportGraph(useMaterialValues = false)
	{
		let data;
		try
		{
			data = JSON.stringify(this.material.toWebGLStudio({useMaterialValues, textures: Editor.program.textures}), null, 2);
		}
		catch (error)
		{
			Editor.alert("Could not export the shader graph.\n" + error.message);
			return;
		}
		const name = this.material.name.trim().replace(/[\\/:*?"<>|]/g, "-") || "Shader Graph";
		const filename = name + (useMaterialValues ? "-tuned" : "") + ".GRAPH.json";
		if (FileSystem.fs)
		{
			FileSystem.chooseFile((files) =>
			{
				if (files.length) FileSystem.writeFile(files[0].path, data);
			}, ".json", filename);
		}
		else FileSystem.writeFile(filename, data);
	}

	assignmentTarget()
	{
		const meshes = Editor.selection.filter((object) => object.isMesh);
		const mesh = meshes.length === 1 ? meshes[0] : null;
		const slots = mesh && Array.isArray(mesh.material) ? mesh.material : null;
		if (mesh !== this.slotMesh || slots !== this.slots)
		{
			const previousSlot = mesh === this.slotMesh ? this.slotPicker.value : "";
			this.slotMesh = mesh;
			this.slots = slots;
			this.slotPicker.hidden = !slots || slots.length < 2;
			this.slotPicker.replaceChildren(new Option("All slots", ""));
			if (slots) slots.forEach((material, index) =>
			{
				const name = material && (material.name || material.type);
				this.slotPicker.add(new Option(`Slot ${index + 1}${name ? " · " + name : ""}`, String(index)));
			});
			this.slotPicker.value = slots && Object.hasOwn(slots, previousSlot) ? previousSlot : "";
		}
		const slot = this.slotPicker.hidden || !this.slotPicker.value ? undefined : Number(this.slotPicker.value);
		return {meshes, slot};
	}

	restoreWorkingGraph()
	{
		if (!this.workingGraph) return;
		Editor.addAction(new ChangeAction(this.graphState, "data", this.workingGraph));
	}

	rememberWorkingGraph()
	{
		const {graph, compiledGraphVersion, compileError} = this.material;
		if (compiledGraphVersion !== graph._version || this.checkedVersion === graph._version) return;
		this.checkedVersion = graph._version;
		if (!compileError)
		{
			this.workingGraph = this.graphState.data;
		}
	}

	update()
	{
		if (this.active && this.material)
		{
			const {meshes, slot} = this.assignmentTarget();
			this.applyButton.disabled = !meshes.some(({material}) => Array.isArray(material)
				? (slot === undefined ? material.some((entry) => entry !== this.material) : material[slot] !== this.material)
				: material !== this.material);
			this.graphCanvas.draw();
			const error = this.material.compileError;
			this.restoreButton.hidden = !error || !this.workingGraph;
			if (this.status.textContent !== error)
			{
				this.status.textContent = error;
				this.status.hidden = !error;
			}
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
		if (this.stopRecordingGraph) this.stopRecordingGraph();
		this.graphState = null;
		this.graphCanvas.dispose();
		super.destroy();
	}
}

export {ShaderGraphEditor};

import {NearestFilter, NoBlending, ShaderMaterial} from "three";
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {ShaderGraphMaterial, findShaderTexture, uniformNodeType, uniformType, uniformTypes} from "../../../materials/ShaderGraphMaterial.js";
import {adaptStage, expandIncludes, readAtlas, readShaderFiles, readShaderMetadata, shaderSamplerFallback, uniformValue} from "../../../materials/WebGLStudioShaderMaterial.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, TextureShaderNode, black, pairWidgets, precisionOptions, rawMarker, screenVertex, texture2D, vectorPair, white} from "./TextureShaderTarget.js";

class ShaderTextureGraph extends TextureShaderNode
{
	static get title() {return "Shader Graph Texture";}
	static get desc() {return "Render an embedded shader graph to a texture using the program renderer.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addOutput("out", "texture");
		this.properties = {width: 0, height: 0, alpha: false, precision: 2};
		this.addWidget("number", "width", 0, null, {property: "width", min: 0, precision: 0});
		this.addWidget("number", "height", 0, null, {property: "height", min: 0, precision: 0});
		this.addWidget("toggle", "alpha", false, null, {property: "alpha"});
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: precisionOptions});

		this.material = new ShaderGraphMaterial();
		this.material.depthTest = false;
		this.material.depthWrite = false;
		this.material.blending = NoBlending;
		this.subgraph = this.material.graph;
		this.subgraph._subgraph_node = this;
		this.subgraph._is_subgraph = true;
		const input = this.addUniformNode(this.inputs[0], [80, 120]);
		const sampler = LiteGraph.createNode("shader::texture/sampler2D");
		const output = LiteGraph.createNode("shader::output/fragcolor");
		sampler.pos = [320, 120];
		output.pos = [560, 120];
		this.subgraph.add(sampler);
		this.subgraph.add(output);
		input.connect(0, sampler, 0);
		sampler.connect(0, output, 0);
		this.material.uniformLayout = this.material.layoutWithUniform("in", "texture");
	}

	addUniformNode(slot, position)
	{
		const type = uniformType(slot.type);
		const node = LiteGraph.createNode(uniformNodeType);
		node.setProperty("name", slot.name);
		node.setProperty("type", type);
		node.outputs[0].type = type === "texture" ? "sampler2D" : type;
		node.pos = position;
		this.subgraph.add(node);
		return node;
	}

	onInputAdded(slot)
	{
		const type = uniformType(slot.type);
		if (!this.subgraph || !uniformTypes.includes(type) ||
			this.material.uniformDefinitions.some((entry) => entry.name === slot.name)) return;
		this.material.uniformLayout = this.material.layoutWithUniform(slot.name, type);
		this.addUniformNode(slot, [80, 120 + (this.inputs.length - 1) * 80]);
	}

	onInputRemoved(_index, slot)
	{
		const {definitions, uniforms} = this.material.uniformLayout;
		const next = {...uniforms};
		delete next["u_" + slot.name];
		this.material.uniformLayout = {definitions: definitions.filter((entry) => entry.name !== slot.name), uniforms: next};
		for (const node of this.subgraph.findNodesByType(uniformNodeType))
		{
			if (node.properties.name === slot.name) this.subgraph.remove(node);
		}
	}

	onSerialize(data)
	{
		data.subgraph = {...this.subgraph.serialize(), properties: this.material.uniformDefinitions};
	}

	onConfigure(data)
	{
		if (!data.subgraph) return;
		const defaults = new Map((data.subgraph.properties || []).map((entry) => [entry.name, entry.value]));
		const properties = this.inputs.map(({name, type}) => ({name, type: uniformType(type), value: defaults.get(name)}));
		this.material.loadGraph({...data.subgraph, properties});
	}

	getExtraMenuOptions(canvas)
	{
		return [{content: "Edit Shader Graph", callback: () => canvas.openSubgraph(this.subgraph)}];
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const primary = this.getInputData(0);
		const inputTexture = primary && primary.isTexture ? primary : null;
		if (this.properties.precision === 1)
		{
			this.setOutputData(0, inputTexture);
			return;
		}
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;

		this.material.updateShader();
		this.boxcolor = this.material.shaderError ? "#b44" : null;
		if (this.material.shaderError)
		{
			this.setOutputData(0, null);
			return;
		}
		for (const definition of this.material.uniformDefinitions)
		{
			const raw = this.getInputData(this.findInputSlot(definition.name));
			const value = raw && typeof raw.toArray === "function" ? raw.toArray() :
				ArrayBuffer.isView(raw) ? Array.from(raw) : raw;
			const uniform = this.material.uniforms["u_" + definition.name];
			if (definition.type === "texture") uniform.value = value && this.material.isUniformValue(definition, value) ? value : white;
			else uniform.value = this.material.isUniformValue(definition, value) ? value : definition.value;
		}

		this.resizeTarget(renderer, inputTexture);

		const opaque = !this.properties.alpha;
		if (Boolean(this.material.defines.LG_FORCE_OPAQUE) !== opaque)
		{
			this.material.defines = opaque ? {LG_FORCE_OPAQUE: true} : {};
			this.material.needsUpdate = true;
		}

		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

const defaultFragment = `precision highp float;
varying vec2 v_coord;
uniform float time;
uniform vec4 texSize;
uniform float u_value;
uniform vec4 u_color;
void main() {
	gl_FragColor = vec4(v_coord, 0.0, 1.0);
}`;
const uniformSlots = {
	sampler2D: "texture", float: "number", int: "number", uint: "number", bool: "boolean",
	vec2: "vec2", vec3: "vec3", vec4: "vec4", mat3: "mat3", mat4: "mat4"
};

function rawUniforms(source)
{
	const withoutComments = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
	const uniforms = new Map();
	for (const match of withoutComments.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+([^;{}]+);/g))
	{
		const [, type, declaration] = match;
		if (!Object.hasOwn(uniformSlots, type)) continue;
		for (const part of declaration.split(","))
		{
			const field = /^\s*([A-Za-z_]\w*)\s*$/.exec(part);
			if (field) uniforms.set(field[1], uniformSlots[type]);
		}
	}
	return uniforms;
}

export function editShaderCode(node, canvas, fields, applyLabel)
{
	const rect = canvas.canvas.getBoundingClientRect();
	const dialog = canvas.createDialog("", {position: [rect.left + 36, rect.top + 36], closeOnLeave: false});
	dialog.modified();
	const editors = fields.map(([property, name, rows]) =>
	{
		const label = document.createElement("label");
		label.textContent = name;
		const field = document.createElement("textarea");
		field.setAttribute("aria-label", name);
		field.spellcheck = false;
		field.rows = rows;
		field.style.width = "min(540px, 60vw)";
		field.style.display = "block";
		field.value = node.properties[property];
		label.appendChild(field);
		dialog.appendChild(label);
		return [property, field];
	});
	const diagnostic = document.createElement("pre");
	diagnostic.setAttribute("aria-live", "polite");
	diagnostic.textContent = node.shaderError || "";
	if (node instanceof RawTextureShader)
	{
		const label = document.createElement("label");
		label.textContent = "Open shader file ";
		const file = document.createElement("input");
		file.type = "file";
		file.accept = ".glsl,.frag";
		file.multiple = true;
		file.onchange = async () =>
		{
			const selection = file.files;
			if (!selection.length) return;
			try
			{
				const {source, sources} = await readShaderFiles(selection);
				if (file.files !== selection || !dialog.isConnected) return;
				if (sources.size)
				{
					const sections = readAtlas(source);
					const stage = sections.get("fx.fs");
					if (!stage) throw new Error("Add an fx.fs section with the fragment shader.");
					sections.set("fx.fs", expandIncludes(stage, sources));
					editors[0][1].value = Array.from(sections, ([name, code]) => "\\" + name + "\n" + code).join("\n\n");
				}
				else editors[0][1].value = source;
			}
			catch (error) {diagnostic.textContent = error.message;}
		};
		label.appendChild(file);
		dialog.appendChild(label);
	}
	const apply = document.createElement("button");
	apply.type = "button";
	apply.textContent = applyLabel;
	apply.onclick = () =>
	{
		node.graph.transact("editTextureShader", () =>
		{
			for (const [property, field] of editors) node.setProperty(property, field.value);
		});
		canvas.setDirty(true, true);
		dialog.close();
	};
	const cancel = document.createElement("button");
	cancel.type = "button";
	cancel.textContent = "Cancel";
	cancel.onclick = () => dialog.close();
	dialog.append(diagnostic, apply, cancel);
	dialog.addEventListener("keydown", (event) =>
	{
		event.stopPropagation();
		if (event.key === "Escape") dialog.close();
	});
	editors[0][1].focus();
}

class RawTextureShader extends TextureShaderNode
{
	static get title() {return "GLSL Texture Shader";}
	static get desc() {return "Render fragment GLSL or a WebGLStudio FX pass into a texture. Uniform declarations become inputs.";}

	constructor()
	{
		super();
		this.addOutput("out", "texture");
		this.properties = {code: defaultFragment, u_value: 1, u_color: [1, 1, 1, 1], width: 512, height: 512, precision: 2};
		this.addWidget("number", "width", 512, null, {property: "width", min: 0, precision: 0});
		this.addWidget("number", "height", 512, null, {property: "height", min: 0, precision: 0});
		this.addWidget("number", "value", 1, null, {property: "u_value"});
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: precisionOptions});
		this.material = new ShaderMaterial({
			vertexShader: screenVertex, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false
		});
		this.updateSource();
	}

	updateSource()
	{
		const text = typeof this.properties.code === "string" ? this.properties.code : "";
		if (text === this.source) return;
		this.source = text;
		this.shaderError = "";
		this.boxcolor = null;
		let controls = new Map();
		let source = text;
		this.isLegacyFX = /^[ \t]*\\[^\s\\]+[ \t]*\r?$/m.test(text.replace(/^\uFEFF/, ""));
		try
		{
			if (this.isLegacyFX)
			{
				const sections = readAtlas(text);
				source = sections.get("fx.fs");
				if (!source) throw new Error("Add an fx.fs section with the fragment shader.");
				source = adaptStage(expandIncludes(source, new Map()), true).code;
				controls = readShaderMetadata(sections).controls;
			}
		}
		catch (error)
		{
			this.setSourceError(error.message);
			return;
		}
		const ports = rawUniforms(source);
		ports.delete("time");
		ports.delete("texSize");
		if (this.isLegacyFX)
		{
			ports.delete("u_time");
			ports.delete("u_viewport");
		}
		this.inputDefaults = Object.create(null);
		this.samplerFallbacks = Object.create(null);
		try
		{
			for (const [name, type] of ports)
			{
				const control = controls.get(name);
				const value = control && control.value;
				if (type === "texture")
				{
					if (value != null && typeof value !== "string") throw new Error(`Expected a texture path for ${name}.`);
					this.inputDefaults[name] = value || null;
					this.samplerFallbacks[name] = control && shaderSamplerFallback(control.fallback);
				}
				else if (control) this.inputDefaults[name] = uniformValue(name, type === "number" ? "float" : type === "boolean" ? "bool" : type, value);
			}
		}
		catch (error)
		{
			this.setSourceError(error.message);
			return;
		}
		for (let i = (this.inputs || []).length - 1; i >= 0; i--)
		{
			const input = this.inputs[i];
			if (!ports.has(input.name)) this.removeInput(i);
			else
			{
				const type = ports.get(input.name);
				const previous = Object.hasOwn(uniformSlots, input.type) ? uniformSlots[input.type] : String(input.type).toLowerCase();
				if (previous !== type) this.disconnectInput(i);
				input.type = type;
			}
		}
		for (const [name, type] of ports)
		{
			if (this.findInputSlot(name) < 0) this.addInput(name, type);
			const slot = this.inputs[this.findInputSlot(name)];
			const control = controls.get(name);
			if (control) slot.label = control.label;
		}
		this.material.fragmentShader = rawMarker + "\n" + source.replace(/^\s*#version\s+100\b[^\n]*/, "");
		this.material.uniforms = Object.assign(Object.create(null), {
			time: {value: 0}, texSize: {value: [0, 0, 0, 0]}, u_value: {value: 1}, u_color: {value: [1, 1, 1, 1]}
		});
		if (this.isLegacyFX)
		{
			this.material.uniforms.u_time = {value: 0};
			this.material.uniforms.u_viewport = {value: [0, 0, 0, 0]};
		}
		for (const [name, type] of ports)
		{
			if (Object.hasOwn(this.material.uniforms, name)) continue;
			const size = type.startsWith("vec") ? Number(type.slice(-1)) : type.startsWith("mat") ? Number(type.slice(-1)) ** 2 : 0;
			const value = type === "texture" ? white : this.inputDefaults[name] ?? (size ? new Float32Array(size) : 0);
			if (type !== "texture") this.inputDefaults[name] = value;
			this.material.uniforms[name] = {value};
		}
		this.material.needsUpdate = true;
	}

	setSourceError(message)
	{
		this.shaderError = message;
		this.boxcolor = "#b44";
		this.setOutputData(0, null);
	}

	onPropertyChanged(name)
	{
		if (name === "code") this.updateSource();
	}

	onConfigure()
	{
		// The saved slots may be restored after the code property.
		this.source = null;
		this.updateSource();
	}

	getExtraMenuOptions(canvas)
	{
		return [{content: "Edit GLSL", callback: () => editShaderCode(this, canvas, [["code", "Fragment GLSL", 14]], "Apply GLSL")}];
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const {program, scene} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;
		this.updateSource();
		if (this.shaderError)
		{
			this.setOutputData(0, null);
			return;
		}

		const {uniforms} = this.material;
		uniforms.u_value.value = this.inputDefaults.u_value ?? this.properties.u_value;
		uniforms.u_color.value = this.inputDefaults.u_color ?? this.properties.u_color;
		let sourceTexture = null;
		for (let i = 0; i < this.inputs.length; i++)
		{
			const slot = this.inputs[i];
			const value = this.getInputData(i);
			if (slot.type === "texture")
			{
				const texture = texture2D(value) || texture2D(findShaderTexture(program.textures, this.inputDefaults[slot.name]));
				uniforms[slot.name].value = texture || this.samplerFallbacks[slot.name] || white;
				if (texture && (!sourceTexture || (this.isLegacyFX && slot.name === "u_texture"))) sourceTexture = texture;
			}
			else if (value != null) uniforms[slot.name].value = value;
			else if (Object.hasOwn(this.inputDefaults, slot.name)) uniforms[slot.name].value = this.inputDefaults[slot.name];
		}
		if (this.properties.precision === 1)
		{
			this.setOutputData(0, sourceTexture);
			return;
		}
		this.resizeTarget(renderer, sourceTexture);
		const {width, height} = this.target;
		uniforms.texSize.value = [width, height, 1 / width, 1 / height];
		uniforms.time.value = this.graph.getTime();
		if (this.isLegacyFX)
		{
			uniforms.u_time.value = scene ? scene.elapsedTime : uniforms.time.value;
			uniforms.u_viewport.value = [0, 0, width, height];
		}

		this.renderWithDiagnostics(renderer);
		this.setOutputData(0, this.shaderError ? null : this.target.texture);
	}
}

const operationPresets = LiteGraph.registered_node_types["texture/operation"].presets;

function operationStatement(symbol, source)
{
	const code = typeof source === "string" ? source.trim() : "";
	return !code ? "" : code.includes(";") ? code : `${symbol} = ${code};`;
}

class TextureOperation extends TextureShaderNode
{
	static get title() {return "Texture Operation";}
	static get desc() {return "Composite two textures with a preset or custom GLSL expressions.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("TextureB", "texture");
		this.addInput("value", "number");
		this.addOutput("Texture", "texture");
		this.properties = {value: 1, pixelcode: operationPresets.add, uvcode: "", precision: 2};
		this.preset = this.addWidget("combo", "preset", "add", (name) =>
		{
			if (name !== "Custom") this.setProperty("pixelcode", operationPresets[name]);
		}, {values: ["Custom", ...Object.keys(operationPresets).filter(Boolean)]});
		this.addWidget("number", "value", 1, null, {property: "value", precision: 2, step: 0.01});
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: precisionOptions});
		this.material = new ShaderMaterial({
			vertexShader: screenVertex, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
			uniforms: {
				u_texture: {value: black}, u_textureB: {value: white}, value: {value: 1},
				texSize: {value: [0, 0, 0, 0]}, time: {value: 0}
			}
		});
		this.updateSource();
	}

	updateSource()
	{
		const uv = operationStatement("uv", this.properties.uvcode);
		const pixel = operationStatement("result", this.properties.pixelcode);
		const source = `${rawMarker}
varying vec2 v_coord;
uniform sampler2D u_texture;
uniform sampler2D u_textureB;
uniform vec4 texSize;
uniform float time;
uniform float value;
void main() {
	vec2 uv = v_coord;
	${uv}
	vec4 color4 = texture2D(u_texture, uv);
	vec3 color = color4.rgb;
	vec4 color4B = texture2D(u_textureB, uv);
	vec3 colorB = color4B.rgb;
	vec3 result = color;
	float alpha = 1.0;
	${pixel}
	gl_FragColor = vec4(result, alpha);
}`;
		if (source === this.material.fragmentShader) return;
		this.material.fragmentShader = source;
		this.material.needsUpdate = true;
		this.shaderError = "";
		this.boxcolor = null;
	}

	onPropertyChanged(name)
	{
		if (name === "uvcode" || name === "pixelcode") this.updateSource();
		if (name === "pixelcode") this.updatePreset();
	}

	onConfigure() {this.updatePreset();}

	updatePreset()
	{
		this.preset.value = Object.keys(operationPresets).find((name) => name && operationPresets[name] === this.properties.pixelcode) || "Custom";
	}

	getExtraMenuOptions(canvas)
	{
		return [{content: "Edit Texture Operation", callback: () => editShaderCode(
			this, canvas, [["uvcode", "UV GLSL", 3], ["pixelcode", "Color GLSL", 8]], "Apply Operation"
		)}];
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const a = this.getInputData(0);
		const b = this.getInputData(1);
		const primary = a && a.isTexture ? a : null;
		const secondary = b && b.isTexture ? b : null;
		if (this.properties.precision === 1)
		{
			this.setOutputData(0, primary);
			return;
		}
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer || this.shaderError) return;

		this.resizeTarget(renderer, primary || secondary, {fallback: 512});
		const {width, height} = this.target;
		const {uniforms} = this.material;
		const value = this.getInputData(2);
		const fallback = Number(this.properties.value);
		uniforms.value.value = Number.isFinite(value) ? value : Number.isFinite(fallback) ? fallback : 1;
		uniforms.u_texture.value = primary || black;
		uniforms.u_textureB.value = secondary || white;
		uniforms.time.value = this.graph.getTime();
		uniforms.texSize.value = [width, height, 1 / width, 1 / height];
		this.renderWithDiagnostics(renderer);
		this.setOutputData(0, this.shaderError ? null : this.target.texture);
	}
}

const transformedCopy = `varying vec2 v_coord;
uniform sampler2D u_texture;
uniform vec2 u_scale;
uniform vec2 u_offset;
void main() {
	gl_FragColor = texture2D(u_texture, v_coord / u_scale - u_offset);
}`;

class TextureTransfer extends TextureShaderNode
{
	constructor(input, output)
	{
		super();
		this.addInput(input, "texture");
		this.addOutput(output, "texture");
		this.addProperty("precision", 2, "number");
		this.material = new ShaderMaterial({
			vertexShader: screenVertex, fragmentShader: transformedCopy, depthTest: false, depthWrite: false,
			blending: NoBlending, toneMapped: false,
			uniforms: {u_texture: {value: null}, u_scale: {value: [1, 1]}, u_offset: {value: [0, 0]}}
		});
	}

	addPrecisionWidget()
	{
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: precisionOptions});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const input = texture2D(this.getInputData(0));
		if (!input || this.properties.precision === 1)
		{
			this.setOutputData(0, input);
			return;
		}
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;
		this.prepareTransfer(renderer, input);
		this.material.uniforms.u_texture.value = input;
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

class TextureResample extends TextureTransfer
{
	constructor(size)
	{
		super("Texture", "");
		this.addProperty("size", size, Array.isArray(size) ? "vec2" : "number");
		this.addProperty("generate_mipmaps", false, "boolean");
		if (Array.isArray(size)) this.sizeWidgets = pairWidgets(this, "size", ["width", "height"], {min: 0, precision: 0});
		else this.addWidget("number", "square size", 0, null, {property: "size", min: 0, precision: 0});
		this.addWidget("toggle", "mipmaps", false, null, {property: "generate_mipmaps"});
		this.addPrecisionWidget();
	}

	onPropertyChanged(name)
	{
		if (name === "size" && this.sizeWidgets)
		{
			const size = vectorPair(this.properties.size, [0, 0]);
			this.sizeWidgets.forEach((widget, i) => {widget.value = size[i];});
		}
	}

	prepareTransfer(renderer, input)
	{
		const declared = this.properties.size;
		const size = Number.isFinite(declared) ? [declared, declared] : vectorPair(declared, [0, 0]);
		this.resizeTarget(renderer, input, {size, mipmaps: Boolean(this.properties.generate_mipmaps)});
	}
}

class TextureCopy extends TextureResample
{
	static get title() {return "Texture Copy";}
	static get desc() {return "Copy a texture to its original dimensions or a square target.";}

	constructor() {super(0);}
}

class TextureResize extends TextureResample
{
	static get title() {return "Texture Resize";}
	static get desc() {return "Resample a texture at the chosen width and height.";}

	constructor() {super([512, 512]);}
}

class TextureDownsample extends TexturePassNode
{
	static get title() {return "Texture Downsample";}
	static get desc() {return "Halve each dimension per pass using the legacy four-sample filter.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("", "texture");
		this.properties = {iterations: 1, generate_mipmaps: false, precision: 2};
		this.addWidget("number", "iterations", 1, null, {property: "iterations", min: 0, precision: 0, step: 1});
		this.addWidget("toggle", "mipmaps", false, null, {property: "generate_mipmaps"});
		this.precisionWidget();
		this.buffers = [];
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
void main() {
	vec2 size = vec2(textureSize(source, 0));
	vec2 stepUV = 1.0 / size;
	gl_FragColor = 0.25 * (texture2D(source, v_coord)
		+ texture2D(source, v_coord + vec2(stepUV.x, 0.0))
		+ texture2D(source, v_coord + vec2(0.0, stepUV.y))
		+ texture2D(source, v_coord + stepUV));
}`, {source: null});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const input = texture2D(this.getInputData(0));
		const iterations = Number.isFinite(this.properties.iterations) ? Math.floor(this.properties.iterations) : 1;
		if (!input || iterations < 1 || this.properties.precision === 1)
		{
			this.setOutputData(0, input);
			return;
		}
		const renderer = this.getRenderer();
		const image = input.image;
		let width = image && (image.videoWidth || image.width);
		let height = image && (image.videoHeight || image.height);
		if (!renderer || !(width > 0 && height > 0))
		{
			this.setOutputData(0, null);
			return;
		}
		// Keep each intermediate target at its pass size to reuse its allocation every frame.
		const passes = Math.min(iterations, Math.max(1, Math.floor(Math.log2(Math.max(width, height)))));
		let source = input;
		for (let pass = 0; pass < passes; pass++)
		{
			width = Math.max(1, Math.floor(width / 2));
			height = Math.max(1, Math.floor(height / 2));
			const last = pass === passes - 1;
			const options = {size: [width, height], mipmaps: last && Boolean(this.properties.generate_mipmaps)};
			const target = this.allocateTarget(renderer, input, last ? this.target : this.buffers[pass], options);
			if (last) this.target = target;
			else this.buffers[pass] = target;
			this.material.uniforms.source.value = source;
			this.renderTarget(renderer, this.material, target);
			source = target.texture;
		}
		this.buffers.splice(passes - 1).forEach((buffer) => buffer.dispose());
		this.setOutputData(0, source);
	}

	onStop()
	{
		this.buffers.splice(0).forEach((buffer) => buffer.dispose());
		super.onStop();
	}
}

class TextureScaleOffset extends TextureTransfer
{
	static get title() {return "Texture Scale / Offset";}
	static get desc() {return "Scale and offset the input texture coordinates.";}

	constructor()
	{
		super("in", "out");
		this.addInput("scale", "vec2");
		this.addInput("offset", "vec2");
		this.addProperty("scale", [1, 1], "vec2");
		this.addProperty("offset", [0, 0], "vec2");
		this.transformWidgets = {
			scale: pairWidgets(this, "scale", ["scale X", "scale Y"], {precision: 3, step: 0.01}),
			offset: pairWidgets(this, "offset", ["offset X", "offset Y"], {precision: 3, step: 0.01})
		};
		this.addPrecisionWidget();
	}

	onPropertyChanged(name)
	{
		if (!Object.hasOwn(this.transformWidgets, name)) return;
		const pair = vectorPair(this.properties[name], name === "scale" ? [1, 1] : [0, 0]);
		this.transformWidgets[name].forEach((widget, i) => {widget.value = pair[i];});
	}

	prepareTransfer(renderer, input)
	{
		this.resizeTarget(renderer, input);
		const {uniforms} = this.material;
		const scale = vectorPair(this.getInputData(1), vectorPair(this.properties.scale, [1, 1]));
		uniforms.u_scale.value = scale.map((axis) => axis || 1);
		uniforms.u_offset.value = vectorPair(this.getInputData(2), vectorPair(this.properties.offset, [0, 0]));
	}
}

class SetMaterialTexture
{
	static get title() {return "Set Material Texture";}
	static get desc() {return "Apply a texture to a mesh material or a named texture uniform.";}

	constructor()
	{
		this.addInput("object", "nunu_object,object");
		this.addInput("texture", "texture");
		this.addProperty("uniform", "", "string");
		this.addWidget("text", "texture uniform", "", null, {property: "uniform"});
	}

	onExecute()
	{
		const object = this.getInputData(0);
		const texture = this.getInputData(1);
		const material = object && object.isMesh && object.material;
		const name = this.properties.uniform;
		const slot = name ? material && material instanceof ShaderGraphMaterial &&
			material.uniformDefinitions.some((entry) => entry.name === name && entry.type === "texture") &&
			material.uniforms["u_" + name] : material && "map" in material && material;
		const property = name ? "value" : "map";
		if (this.binding && (this.binding.slot !== slot || this.binding.property !== property || !texture)) this.onStop();
		if (!slot || !texture || !texture.isTexture || slot[property] === texture) return;
		if (!this.binding) this.binding = {slot, property, material, original: slot[property]};
		this.binding.texture = texture;
		slot[property] = texture;
		if (!name) material.needsUpdate = true;
	}

	onStop()
	{
		if (!this.binding) return;
		const {slot, property, original, texture, material} = this.binding;
		if (slot[property] === texture)
		{
			slot[property] = original;
			if (property === "map") material.needsUpdate = true;
		}
		this.binding = null;
	}

	onRemoved() {this.onStop();}
}

const uniformWidths = {float: 1, vec2: 2, vec3: 3, vec4: 4};

/** Read a logic value as a shader graph uniform value of the given type, or null when it does not fit. */
function graphUniformValue(value, type)
{
	const width = uniformWidths[type];
	if (!width || value === null || value === undefined) return null;
	if (typeof value === "number") return width === 1 ? value : new Array(width).fill(value);
	let components = null;
	if (value.isColor) components = width === 4 ? [value.r, value.g, value.b, 1] : [value.r, value.g, value.b];
	else if (value.isVector2 || value.isVector3 || value.isVector4) components = value.toArray();
	else if (Array.isArray(value) || ArrayBuffer.isView(value)) components = Array.from(value);
	if (!components || components.length < width || !components.slice(0, width).every(Number.isFinite)) return null;
	return width === 1 ? components[0] : components.slice(0, width);
}

function sameUniformValue(a, b)
{
	return Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]) : a === b;
}

class SetMaterialUniform
{
	static get title() {return "Set Material Uniform";}
	static get desc() {return "Drive a float or vector uniform of a mesh's Shader Graph material while the script runs. Takes numbers, arrays, vectors and colors; the material's value comes back when the script stops.";}

	constructor()
	{
		this.addInput("object", "nunu_object,object");
		this.addInput("value", "number,vec2,vec3,vec4,color,array");
		this.addOutput("applied", "boolean");
		this.addProperty("uniform", "", "string");
		this.addWidget("text", "uniform", "", null, {property: "uniform"});
	}

	onExecute()
	{
		const object = this.getInputData(0);
		const name = this.properties.uniform;
		const materials = object && object.isMesh ? [].concat(object.material) : [];
		const material = name ? materials.find((entry) => entry instanceof ShaderGraphMaterial &&
			entry.uniformDefinitions.some((definition) => definition.name === name)) : null;
		const definition = material && material.uniformDefinitions.find((entry) => entry.name === name);
		const slot = definition && Object.hasOwn(uniformWidths, definition.type) && material.uniforms["u_" + name];
		const value = slot ? graphUniformValue(this.getInputData(1), definition.type) : null;
		if (this.binding && (this.binding.slot !== slot || value === null)) this.onStop();
		this.setOutputData(0, value !== null);
		if (value === null) return;
		if (!this.binding) this.binding = {slot, original: slot.value, value: null};
		if (this.binding.value !== null && sameUniformValue(this.binding.value, value) && slot.value === this.binding.value) return;
		this.binding.value = value;
		slot.value = value;
		material.uniformsNeedUpdate = true;
	}

	onStop()
	{
		if (!this.binding) return;
		const {slot, original, value} = this.binding;
		// Keep a value something else wrote after this node.
		if (slot.value === value) slot.value = original;
		this.binding = null;
	}

	onRemoved() {this.onStop();}
}

// Three.js stores render-target faces directly and data-texture faces under .image.
function firstCubeFace(texture)
{
	const face = texture.image && texture.image[0];
	return face && (face.image || face);
}

class CubemapProjection extends TexturePassNode
{
	static get title() {return "Cubemap to Texture 2D";}
	static get desc() {return "Project a cubemap into a 2:1 equirectangular texture.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("yaw", "number");
		this.addOutput("out", "texture");
		this.properties = {yaw: 0, precision: 2};
		this.addWidget("number", "yaw (radians)", 0, null, {property: "yaw", step: 0.05});
		this.createMaterial(`varying vec2 v_coord;
uniform samplerCube sourceCube;
uniform float yaw;
void main() {
	const float pi = 3.141592653589793;
	float longitude = (1.0 - v_coord.x) * 2.0 * pi + yaw;
	float latitude = (v_coord.y * 2.0 - 1.0) * 0.5 * pi;
	float latitudeRadius = cos(latitude);
	vec3 direction = vec3(-cos(longitude) * latitudeRadius, sin(latitude), sin(longitude) * latitudeRadius);
	gl_FragColor = textureCube(sourceCube, direction);
}`, {sourceCube: null, yaw: 0});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = this.getInputData(0);
		const face = source && source.isCubeTexture && firstCubeFace(source);
		const faceSize = face && (face.naturalHeight || face.height);
		if (!(faceSize > 0))
		{
			this.setOutputData(0, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const side = Math.max(1, Math.min(faceSize, Math.floor(renderer.capabilities.maxTextureSize / 2)));
		const previous = this.target;
		this.resizeTarget(renderer, source, {size: [side * 2, side]});
		if (this.target !== previous) this.target.texture.minFilter = NearestFilter;
		const {uniforms} = this.material;
		const yaw = this.getInputData(1);
		uniforms.sourceCube.value = source;
		uniforms.yaw.value = Number.isFinite(yaw) ? yaw : Number.isFinite(this.properties.yaw) ? this.properties.yaw : 0;
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

// Published textures belong to the running program, independently of its serialized assets.
const publishedTextures = new WeakMap();

export function findGraphTexture(program, name)
{
	if (!program) return null;
	const textures = publishedTextures.get(program);
	const publication = textures && textures.get(name);
	return publication ? publication.texture : findShaderTexture(program.textures, name);
}

export function unpublishGraphTexture(owner)
{
	const publication = owner.publication;
	if (!publication) return;
	const textures = publishedTextures.get(publication.program);
	if (textures.get(publication.name) === publication) textures.delete(publication.name);
	owner.publication = null;
}

export function publishGraphTexture(owner, program, name, texture)
{
	const publication = owner.publication;
	if (publication && (!texture || publication.program !== program || publication.name !== name)) unpublishGraphTexture(owner);
	if (!program || !name || !texture) return;
	let textures = publishedTextures.get(program);
	if (!textures) publishedTextures.set(program, textures = new Map());
	if (!owner.publication) owner.publication = {program, name, texture};
	owner.publication.texture = texture;
	textures.set(name, owner.publication);
}

class SaveTexture extends TexturePassNode
{
	static get title() {return "Save Texture";}
	static get desc() {return "Publish a live texture by name for other graph nodes in this program.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("tex", "texture");
		this.addOutput("name", "string");
		this.properties = {name: "", generate_mipmaps: false};
		this.addWidget("text", "texture name", "", null, {property: "name"});
		this.addWidget("toggle", "mipmaps", false, null, {property: "generate_mipmaps"});
		this.createMaterial(transformedCopy, {u_texture: null, u_scale: [1, 1], u_offset: [0, 0]});
	}

	onExecute()
	{
		const {program} = scriptContext(this);
		const source = texture2D(this.getInputData(0));
		const name = typeof this.properties.name === "string" ? this.properties.name : "";
		let texture = source;
		if (source && this.properties.generate_mipmaps)
		{
			const renderer = this.getRenderer();
			if (renderer)
			{
				this.resizeTarget(renderer, source, {precision: 2, mipmaps: true});
				this.material.uniforms.u_texture.value = source;
				this.renderTarget(renderer, this.material);
				texture = this.target.texture;
			}
		}
		else if (this.target)
		{
			this.target.dispose();
			this.target = null;
			this.material.uniforms.u_texture.value = null;
		}
		publishGraphTexture(this, program, name, texture);
		this.setOutputData(0, texture);
		this.setOutputData(1, texture ? name : "");
	}

	onStop()
	{
		unpublishGraphTexture(this);
		this.material.uniforms.u_texture.value = null;
		super.onStop();
		this.setOutputData(1, "");
	}
}

class TextureAsset
{
	static get title() {return "Texture Asset";}
	static get desc() {return "Read a project texture by name or UUID.";}

	constructor()
	{
		this.addOutput("tex", "texture");
		this.addOutput("name", "string");
		this.addProperty("name", "", "string");
		this.addWidget("text", "name or UUID", "", null, {property: "name"});
	}

	onExecute()
	{
		const {program} = scriptContext(this);
		const texture = findGraphTexture(program, this.properties.name);
		this.setOutputData(0, texture);
		this.setOutputData(1, texture ? texture.name || this.properties.name : "");
		if (this.outputs.length > 2)
		{
			const image = texture && (texture.isCubeTexture ? firstCubeFace(texture) : texture.image);
			const {width = 0, height = 0} = image || {};
			const extras = {width, height, aspect: height ? width / height : 0};
			for (let i = 2; i < this.outputs.length; i++) this.setOutputData(i, extras[this.outputs[i].name]);
		}
	}

	onGetOutputs() {return [["width", "number"], ["height", "number"], ["aspect", "number"]];}
}

registerNunuNode("texture/texture", TextureAsset, {category: "Materials", accepts: "Program", effect: "read"});
registerNunuNode("texture/save", SaveTexture, {category: "Materials", accepts: "Texture", effect: "write"});
registerNunuNode("texture/cubemapToTexture2D", CubemapProjection, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/shader", RawTextureShader, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/operation", TextureOperation, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/copy", TextureCopy, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/downsample", TextureDownsample, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/resize", TextureResize, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/scaleOffset", TextureScaleOffset, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/shaderGraph", ShaderTextureGraph, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("nunu/material/texture_set", SetMaterialTexture, {category: "Materials", accepts: "Mesh", effect: "write"});
registerNunuNode("nunu/material/uniform_set", SetMaterialUniform, {category: "Materials", accepts: "Mesh", effect: "write"});

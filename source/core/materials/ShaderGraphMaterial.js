import {Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector4} from "three";
import {LGraph, LGShaderContext, LiteGraph} from "../../lib/litegraph/litegraph.mini.js";
import {shaderGraphRenderToken, updateShaderShadowMaterial} from "../renderer/ShaderGraphShadows.js";
import registerMaterialSurfaceNodes from "./shader-material-nodes.js";
import registerShaderGraphNodes from "./ShaderGraphNodes.js";
import {PlanarReflection} from "./PlanarReflection.js";

registerMaterialSurfaceNodes(LiteGraph);
registerShaderGraphNodes(LiteGraph);

const outputType = "shader::output/fragcolor";
const vertexOffsetType = "shader::output/vertex";
const discardType = "shader::output/discard";
const attributeNodeType = "shader::input/attribute";
const uniformNodeType = "shader::input/uniform";
const snippetNodeType = "shader::utils/snippet";
const meshAttributes = {
	coord: {label: "UV Coordinates", type: "vec2"},
	uvs: {type: "vec2"},
	uvs1: {label: "Secondary UV", type: "vec2"},
	pos: {label: "World Position", type: "vec3"},
	normal: {label: "World Normal", type: "vec3"},
	local_pos: {label: "Local Position", type: "vec3"},
	local_normal: {label: "Local Normal", type: "vec3"},
	vertex_color: {label: "Vertex Color", type: "vec4"}
};
const shaderGraphMarker = "#define NUNUSTUDIO_SHADER_GRAPH";
const uniformSizes = {float: 1, vec2: 2, vec3: 3, vec4: 4, texture: 0, cubemap: 0};
const textureUniforms = {texture: "sampler2D", cubemap: "samplerCube"};
const uniformTypes = Object.keys(uniformSizes);
const uniformNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const uniformSymbol = (name, flags) => new RegExp(`\\bu_${name}\\b`, flags);
const uniformType = (type) => type === "number" ? "float" :
	type === "sampler2D" ? "texture" : type === "samplerCube" ? "cubemap" : type;
const defaultUniformValue = (type) => {
	const size = uniformSizes[type];
	return size === 0 ? null : size === 1 ? 0 : new Array(size).fill(0);
};

function findShaderTexture(textures, name)
{
	if (!name || typeof name !== "string") return null;
	const filename = name.split(/[\\/]/).pop();
	const stem = filename.replace(/\.[^.]+$/, "");
	return Object.hasOwn(textures, name) ? textures[name] : Object.values(textures).find((texture) =>
		texture.name === name || texture.name === filename || texture.name === stem) || null;
}
const shaderNodes = {
	[attributeNodeType]: "Mesh Attribute",
	[uniformNodeType]: "Uniform",
	"shader::texture/sampler2D": "Sample Texture 2D",
	"shader::texture/samplerCube": "Sample Cubemap",
	"shader::texture/planar_reflection": "Planar Reflection",
	"shader::const/const": "Constant",
	"shader::const/vec2": "Compose / Split vec2",
	"shader::const/vec3": "Compose / Split vec3",
	"shader::const/vec4": "Compose / Split vec4",
	"shader::math/func": "GLSL Function",
	"shader::math/remap": "Remap",
	"shader::math/operation": "Operation",
	"shader::math/noise": "Noise",
	"shader::math/dither": "Dither",
	"shader::math/uv_transform": "UV Transform",
	"shader::math/fractal_noise": "Fractal Noise",
	"shader::math/voronoi": "Voronoi",
	"shader::math/hsv_adjust": "HSV Adjust",
	"shader::texture/triplanar": "Triplanar Sample",
	"shader::input/time": "Time",
	"shader::input/scene_time": "Scene Time",
	"shader::input/screen_coordinates": "Screen Coordinates",
	"shader::input/rand": "Random",
	"shader::input/camera": "Scene Camera",
	"shader::input/object_transform": "Object Transform",
	[discardType]: "Discard",
	[snippetNodeType]: "GLSL Snippet",
	"shader::lighting/normal_map": "Normal Map",
	"shader::lighting/lambert": "Lambert Lighting",
	"shader::lighting/pbr_metallic_roughness": "PBR Metallic/Roughness",
	"shader::lighting/fresnel": "Fresnel",
	"shader::lighting/scene": "Scene Lighting",
	"shader::lighting/scene_fog": "Scene Fog",
	[vertexOffsetType]: "Vertex Offset",
	[outputType]: "Fragment Color"
};

const meshVaryings = `varying vec2 v_coord;
varying vec2 v_uvs1;
varying vec3 v_pos;
varying vec3 v_normal;
varying vec3 v_local_pos;
varying vec3 v_local_normal;
varying vec4 v_vertex_color;
varying vec3 lg_view_pos;
varying vec3 lg_view_normal;
flat varying mat4 lg_object_model;`;

const graphVertexInputs = `#ifndef USE_UV1
	// Three.js only declares uv1 for built-in maps. ShaderMaterial supplies a zero default.
	attribute vec2 uv1;
#endif`;
const graphVertexSource = `
	v_coord = uv;
	v_uvs1 = uv1;
	#if defined(USE_COLOR_ALPHA)
		v_vertex_color = color;
	#elif defined(USE_COLOR)
		v_vertex_color = vec4(color, 1.0);
	#else
		v_vertex_color = vec4(1.0);
	#endif
	v_local_pos = position;
	v_local_normal = normal;`;
const graphVertexOutput = `
	lg_object_model = modelMatrix;
	#ifdef USE_INSTANCING
		lg_object_model *= instanceMatrix;
	#endif
	#ifdef USE_BATCHING
		lg_object_model *= batchingMatrix;
	#endif
	v_pos = (lg_object_model * vec4(transformed, 1.0)).xyz;
	v_normal = transpose(mat3(viewMatrix)) * transformedNormal;
	lg_view_pos = mvPosition.xyz;
	lg_view_normal = transformedNormal;`;

const vertexShader = `#include <common>
#include <batching_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
${meshVaryings}
${graphVertexInputs}
void main()
{
	${graphVertexSource}
	#include <morphinstance_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	${graphVertexOutput}
}`;

// Scene Lighting and Scene Fog nodes use three.js chunks, so the program gets the matching declarations and uniforms.
const sceneUniforms = {lights: UniformsLib.lights, fog: UniformsLib.fog};
const sceneFragmentInputs = {
	lights: "#include <common>\n#include <packing>\n#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>",
	fog: "#include <fog_pars_fragment>"
};

function applySceneVertex(source, {lights, fog})
{
	if (!lights && !fog) return source;
	const declarations = [lights && "#include <shadowmap_pars_vertex>", fog && "#include <fog_pars_vertex>"];
	const body = [lights && "#include <worldpos_vertex>\n\t#include <shadowmap_vertex>", fog && "#include <fog_vertex>"];
	return source.replace("void main()", `${declarations.filter(Boolean).join("\n")}\nvoid main()`)
		.replace(graphVertexOutput, `${graphVertexOutput}\n\t${body.filter(Boolean).join("\n\t")}`);
}

function legacyGraphUniforms(declared)
{
	const aliases = [];
	if (declared.has("lg_graph_scene_time") && !declared.has("u_time")) aliases.push("#define u_time lg_graph_scene_time");
	if (declared.has("lg_graph_viewport") && !declared.has("u_viewport")) aliases.push("#define u_viewport lg_graph_viewport");
	return aliases.join("\n");
}

function applyVertexGraph(source, vertex)
{
	if (!vertex) return source;
	return source.replace("void main()", `${vertex.uniforms}\n${legacyGraphUniforms(new Set(vertex.names))}\n${vertex.functions}\nvoid main()`)
		.replace("#include <begin_vertex>", `#include <begin_vertex>
	vec3 lg_vertex_offset = vec3(0.0);
	${vertex.code}
	transformed += lg_vertex_offset;`);
}

function legacyShaderInputs(declared)
{
	const aliases = ["uniform mat4 projectionMatrix;", "#define lg_camera_eye cameraPosition", "#define lg_camera_view viewMatrix",
		"#define lg_object_normal_model transpose(inverse(lg_object_model))"];
	if (!declared.has("u_camera_eye")) aliases.push("#define u_camera_eye cameraPosition");
	if (!declared.has("u_view")) aliases.push("#define u_view viewMatrix");
	if (!declared.has("u_viewprojection"))
	{
		aliases.push("#define u_viewprojection (projectionMatrix * viewMatrix)");
	}
	if (!declared.has("u_model")) aliases.push("#define u_model lg_object_model");
	if (!declared.has("u_normal_model")) aliases.push("#define u_normal_model lg_object_normal_model");
	aliases.push(legacyGraphUniforms(declared));
	return aliases.join("\n");
}

function addGraphShadow(shader, mask, vertex, uniforms)
{
	shader.vertexShader = shader.vertexShader
		.replace("void main() {", `${meshVaryings}
${graphVertexInputs}
void main() {
${graphVertexSource}`)
		.replace("#include <project_vertex>", `#ifndef USE_DISPLACEMENTMAP
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#endif
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <project_vertex>
${graphVertexOutput}`);
	shader.vertexShader = applyVertexGraph(shader.vertexShader, vertex);
	if (vertex) for (const name of vertex.names) shader.uniforms[name] = uniforms[name];
	if (!mask) return;
	shader.fragmentShader = shader.fragmentShader.replace("void main() {", `${shaderGraphMarker}
${meshVaryings}
#define v_uvs v_coord
${legacyShaderInputs(new Set(mask.names))}
${mask.uniforms}
${mask.functions}
void main() {
	vec3 lg_view_dir = projectionMatrix[2].w == 0.0 ? vec3(0.0, 0.0, 1.0) : -lg_view_pos;
	${mask.code}`);
	for (const name of mask.names) shader.uniforms[name] = uniforms[name];
}

function fragmentShader(code = "", uniforms = "", functions = "", shaderInputs = "")
{
	return `${shaderGraphMarker}
${meshVaryings}
#define v_uvs v_coord
${shaderInputs}
${uniforms}
${functions}
void main()
{
	vec4 fragcolor = vec4(0.0, 0.0, 0.0, 1.0);
	vec3 lg_view_dir = isOrthographic ? vec3(0.0, 0.0, 1.0) : -lg_view_pos;
	${code}
	#ifdef LG_FORCE_OPAQUE
		fragcolor.a = 1.0;
	#endif
	gl_FragColor = fragcolor;
}`;
}

class MaterialShaderContext extends LGShaderContext
{
	clear()
	{
		super.clear();
		this.materialRandoms = null;
		this.planarReflection = null;
		this.sceneLighting = false;
		this.sceneFog = false;
	}

	addFunction(name, code)
	{
		// Three.js uses GLSL ES 3, where round already exists.
		if (name !== "round") super.addFunction(name, code);
	}

	addCode(hook, code, destinations)
	{
		if (!destinations || Object.keys(destinations).length)
		{
			if (/\bu_time\b/.test(code)) this.addUniform("lg_graph_scene_time", "float");
			if (/\b(?:u_viewport|lg_graph_viewport)\b/.test(code)) this.addUniform("lg_graph_viewport", "vec4");
		}
		super.addCode(hook, code, destinations);
	}
}

class ShaderGraphMaterial extends ShaderMaterial
{
	constructor(data)
	{
		super({vertexShader, fragmentShader: fragmentShader(), toneMapped: false, vertexColors: true});
		this.type = "ShaderGraphMaterial";
		this.name = "Shader Graph";
		this.context = new MaterialShaderContext();
		this.context.materialSurface = true;
		this.context.allowPlanarReflection = true;
		this.context.allowSceneLighting = true;
		this.maskContext = new MaterialShaderContext();
		this.shadowMask = null;
		this.vertexGraph = null;
		this.shadowMaterials = new Map();
		this.runtimeToken = null;
		this.graph = new LGraph();
		this.graph.filter = "shader";
		this.uniformDefinitions = [];
		this.shaderError = "";
		this.shaderCompileErrors = new Map();
		this.compiledGraphVersion = null;
		this.runtimeUniforms = [];
		this.planarSettings = null;
		this.sceneFeatures = {lights: false, fog: false};
		this.planarUniforms = {
			lg_graph_reflection_texture: {value: null},
			lg_graph_reflection_matrix: {value: new Matrix4()},
			lg_graph_reflection_available: {value: 0}
		};
		const invalidate = () => {this.compiledGraphVersion = null;};
		this.graph.events.on("node-property-changed", invalidate);
		this.graph.events.on("widget-changed", invalidate);
		this.graph.events.on("configured", invalidate);
		if (data !== undefined)
		{
			this.loadGraph(data);
		}
	}

	static fromWebGLStudio(data, textures = {})
	{
		if (!data || data.object_class !== "GraphCode" || data.type !== 2)
		{
			throw new Error("Choose a shader material graph (.GRAPH.json).");
		}
		const material = new ShaderGraphMaterial(data);
		for (const definition of material.uniformDefinitions)
		{
			if (!Object.hasOwn(textureUniforms, definition.type) || typeof definition.value !== "string") continue;
			const texture = findShaderTexture(textures, definition.value);
			if (texture && material.isUniformValue(definition, texture)) material.setUniform(definition.name, texture);
		}
		return material;
	}

	static create()
	{
		const material = new ShaderGraphMaterial();
		const color = LiteGraph.createNode("shader::const/const");
		const output = LiteGraph.createNode(outputType);
		color.pos = [40, 70];
		output.pos = [280, 70];
		color.setProperty("type", "vec4");
		color.setProperty("value", [0.25, 0.5, 0.75, 1]);
		material.graph.add(color);
		material.graph.add(output);
		color.connect(0, output, 0);
		material.updateShader();
		return material;
	}

	toWebGLStudio({useMaterialValues = false, textures = {}} = {})
	{
		const data = this.graph.serialize();
		const extra = {...data.extra};
		delete extra.nunuStudioGraph;
		return {
			...data,
			object_class: "GraphCode",
			type: 2,
			nodes: data.nodes.map((node) => ({...node, type: node.type.replace(/^shader::/, "")})),
			properties: this.uniformDefinitions.map((definition) =>
			{
				const {name, type} = definition;
				const value = useMaterialValues ? this.portableUniformValue(definition, textures) : definition.value;
				return {name, type, value: Array.isArray(value) ? value.slice() : value};
			}),
			extra: {...extra, label: extra.label || this.name}
		};
	}

	portableUniformValue({name, type, value}, textures)
	{
		const current = this.uniforms["u_" + name].value;
		if (!Object.hasOwn(textureUniforms, type) || current === null) return current;
		if (findShaderTexture(textures, value) === current) return value;
		if (type === "cubemap")
		{
			throw new Error(`Set a portable resource path for ${name} that resolves to the selected cubemap asset.`);
		}
		const extension = current.sourceImage && current.sourceImage.encoding;
		const assetName = current.name;
		if (!/^[a-z0-9]+$/i.test(extension || "") || !assetName || /[\\/:*?"<>|]/.test(assetName))
		{
			throw new Error(`Texture uniform ${name} needs a named image asset to export its binding.`);
		}
		const filename = assetName.toLowerCase().endsWith("." + extension.toLowerCase()) ? assetName : assetName + "." + extension;
		if (Object.values(textures).some((texture) => texture !== current &&
			(texture.name === assetName || texture.name === filename)))
		{
			throw new Error(`Give the image used by ${name} a unique name before exporting.`);
		}
		return filename;
	}

	loadGraph(data, savedUniforms = {})
	{
		if (!data || !Array.isArray(data.nodes))
		{
			throw new Error("Shader graph has no node list.");
		}
		const nodes = data.nodes.map((node) =>
		{
			if (node && Object.hasOwn(shaderNodes, "shader::" + node.type))
			{
				return {...node, type: "shader::" + node.type};
			}
			return node;
		});
		const {ok, report} = this.graph.configureValidated({...data, nodes}, {
			allowType: (type) => Object.hasOwn(shaderNodes, type) || `Shader Graph does not support ${type}`
		});
		if (!ok)
		{
			const issue = report.issues.find(({severity}) => severity === "error");
			throw new Error(issue ? issue.message : "Invalid shader graph.");
		}
		this.uniformDefinitions = [];
		this.uniforms = {};
		const names = new Set();
		for (const definition of data.properties || [])
		{
			const {name, value} = definition;
			const type = uniformType(definition.type);
			if (typeof name !== "string" || !uniformNamePattern.test(name) ||
				!Object.hasOwn(uniformSizes, type) || names.has(name))
			{
				throw new Error(`Invalid or duplicate shader uniform: ${name}.`);
			}
			names.add(name);
			const declared = {name, type, value: defaultUniformValue(type)};
			const texture = Object.hasOwn(textureUniforms, type);
			if (texture ? typeof value === "string" : this.isUniformValue(declared, value))
			{
				declared.value = Array.isArray(value) ? value.slice() : value;
			}
			this.uniformDefinitions.push(declared);
			const key = "u_" + name;
			const saved = savedUniforms[key] && savedUniforms[key].value;
			const initial = this.isUniformValue(declared, saved) ? saved : texture ? null : declared.value;
			this.uniforms[key] = {value: Array.isArray(initial) ? initial.slice() : initial};
		}
		this.compiledGraphVersion = null;
		this.updateShader();
	}

	isUniformValue(definition, value)
	{
		const size = uniformSizes[definition.type];
		if (size === 0)
		{
			if (definition.type === "cubemap") return value === null || Boolean(value && value.isCubeTexture);
			return value === null || !!(value && value.isTexture && !value.isCubeTexture && !value.isData3DTexture && !value.isDataArrayTexture);
		}
		if (size === 1) return Number.isFinite(value);
		return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
	}

	get uniformLayout()
	{
		return {definitions: this.uniformDefinitions, uniforms: {...this.uniforms}};
	}

	set uniformLayout({definitions, uniforms, graph})
	{
		this.uniformDefinitions = definitions;
		// Three.js retains this table when switching back to a cached shader program.
		for (const name of Object.keys(this.uniforms))
		{
			if (!Object.hasOwn(uniforms, name)) delete this.uniforms[name];
		}
		Object.assign(this.uniforms, uniforms);
		this.uniformsNeedUpdate = true;
		this.compiledGraphVersion = null;
		if (graph) this.graph.configure(LiteGraph.cloneObject(graph));
	}

	validateNewUniformName(name)
	{
		if (typeof name !== "string" || !uniformNamePattern.test(name))
		{
			throw new Error("Use a name that starts with a letter or underscore and contains only letters, numbers, or underscores.");
		}
		if (this.uniformDefinitions.some((entry) => entry.name === name)) throw new Error(`${name} already exists.`);
	}

	layoutWithUniform(name, type)
	{
		this.validateNewUniformName(name);
		if (!Object.hasOwn(uniformSizes, type)) throw new Error("Choose a supported uniform type.");
		const value = defaultUniformValue(type);
		return {
			definitions: [...this.uniformDefinitions, {name, type, value}],
			uniforms: {...this.uniforms, ["u_" + name]: {value: Array.isArray(value) ? value.slice() : value}}
		};
	}

	renameUniformLayouts(name, nextName)
	{
		this.validateNewUniformName(nextName);
		const {definitions, uniforms} = this.uniformLayout;
		const key = "u_" + name;
		const nextKey = "u_" + nextName;
		if (!definitions.some((entry) => entry.name === name)) throw new Error(`Unknown shader uniform: ${name}.`);
		const graph = this.graph.serialize();
		const symbol = uniformSymbol(name, "g");
		const nodes = graph.nodes.map((node) =>
		{
			if (node.type === uniformNodeType && node.properties.name === name)
			{
				const [output, ...otherOutputs] = node.outputs;
				return {...node, properties: {...node.properties, name: nextName},
					outputs: [{...output, name: node.properties.type + " " + nextName}, ...otherOutputs]};
			}
			if (node.type === snippetNodeType && typeof node.properties.code === "string")
			{
				return {...node, properties: {...node.properties, code: node.properties.code.replace(symbol, nextKey)}};
			}
			return node;
		});
		const nextUniforms = {...uniforms, [nextKey]: uniforms[key]};
		delete nextUniforms[key];
		return {
			before: {definitions, uniforms, graph},
			after: {
				definitions: definitions.map((entry) => entry.name === name ? {...entry, name: nextName} : entry),
				uniforms: nextUniforms,
				graph: {...graph, nodes}
			}
		};
	}

	getUniformReferences(name)
	{
		const references = this.graph.findNodesByType(uniformNodeType).filter((node) => node.properties.name === name);
		const symbol = uniformSymbol(name);
		for (const node of this.graph.findNodesByType(snippetNodeType))
		{
			const code = node.properties.code;
			if (typeof code === "string" && symbol.test(code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, " ")))
			{
				references.push(node);
			}
		}
		return references;
	}

	layoutWithoutUniform(name)
	{
		const {definitions, uniforms} = this.uniformLayout;
		if (!definitions.some((entry) => entry.name === name)) throw new Error(`Unknown shader uniform: ${name}.`);
		if (this.getUniformReferences(name).length) throw new Error(`${name} is still referenced in the shader graph.`);
		delete uniforms["u_" + name];
		return {definitions: definitions.filter((entry) => entry.name !== name), uniforms};
	}

	setUniform(name, value)
	{
		const definition = this.uniformDefinitions.find((entry) => entry.name === name);
		if (!definition || !this.isUniformValue(definition, value)) throw new Error(`Invalid shader uniform value: ${name}.`);
		this.uniforms["u_" + name].value = Array.isArray(value) ? value.slice() : value;
	}

	get compileError()
	{
		return this.shaderError || this.shaderCompileErrors.get(this.shaderSourceKey) || "";
	}

	get shaderSourceKey()
	{
		return this.vertexShader + "\n" + this.fragmentShader;
	}

	updateShader()
	{
		if (this.compiledGraphVersion === this.graph._version)
		{
			return;
		}

		this.compiledGraphVersion = this.graph._version;
		this.shaderError = "";
		for (const name of this.runtimeUniforms) delete this.uniforms[name];
		delete this.uniforms.lg_graph_viewport;
		this.runtimeUniforms = [];
		this.runtimeToken = null;
		this.releaseGraphShadows();
		this.shadowMask = null;
		this.vertexGraph = null;
		this.planarSettings = null;
		const scene = {lights: false, fog: false};
		let code, uniforms, functions, shaderInputs;
		try
		{
			const outputs = this.graph.findNodesByType(outputType);
			if (outputs.length !== 1 || !outputs[0].getInputNode(0))
			{
				throw new Error("Connect a vec4 to one Fragment Color output.");
			}
			this.checkShaderNodes(outputs[0]);
			const blocks = this.context.computeCodeBlocks(this.graph);
			if (outputs[0].getInputData(0) !== "vec4" || !blocks.fs_code)
			{
				throw new Error("Fragment Color needs a vec4 input.");
			}
			code = blocks.fs_code;
			uniforms = blocks.uniforms;
			functions = blocks.functions + (blocks.fs_functions || "");
			scene.lights = Boolean(this.context.sceneLighting);
			scene.fog = Boolean(this.context.sceneFog);
			shaderInputs = [scene.lights && sceneFragmentInputs.lights, scene.fog && sceneFragmentInputs.fog,
				legacyShaderInputs(new Set(Object.keys(this.context._uniforms)))].filter(Boolean).join("\n");
			if (blocks.vs_code)
			{
				this.vertexGraph = {code: blocks.vs_code, uniforms, functions: blocks.vs_functions || "",
					names: Object.keys(this.context._uniforms)};
			}
			if (Object.hasOwn(this.context._uniforms, "lg_graph_time")) this.runtimeUniforms.push("lg_graph_time");
			if (Object.hasOwn(this.context._uniforms, "lg_graph_scene_time")) this.runtimeUniforms.push("lg_graph_scene_time");
			if (this.context.materialRandoms) this.runtimeUniforms.push(...this.context.materialRandoms);
			for (const name of this.runtimeUniforms) this.uniforms[name] = {value: 0};
			if (Object.hasOwn(this.context._uniforms, "lg_graph_viewport")) this.uniforms.lg_graph_viewport = {value: new Vector4()};
			this.shadowMask = LiteGraph.Shaders.computeMaterialMask(this.maskContext, this.graph);
			this.planarSettings = this.context.planarReflection;
		}
		catch (error)
		{
			this.shaderError = error.message;
			// Scene chunks are only valid with the renderer's light and fog uniforms, so a failed graph renders blank.
			if (scene.lights || scene.fog)
			{
				code = uniforms = functions = shaderInputs = undefined;
				this.vertexGraph = null;
			}
			scene.lights = scene.fog = false;
		}
		if (!this.planarSettings) this.releasePlanarReflection();
		this.useSceneFeatures(scene);
		const next = fragmentShader(code, uniforms, functions, shaderInputs);
		const nextVertex = applyVertexGraph(applySceneVertex(vertexShader, scene), this.vertexGraph);
		if (next !== this.fragmentShader || nextVertex !== this.vertexShader)
		{
			this.fragmentShader = next;
			this.vertexShader = nextVertex;
			this.needsUpdate = true;
		}
	}

	/**
	 * Turn three.js scene lights and fog on or off for this material, with the uniforms the renderer fills for them.
	 */
	useSceneFeatures(features)
	{
		this.sceneFeatures = features;
		this.lights = features.lights;
		this.fog = features.fog;
		for (const [feature, library] of Object.entries(sceneUniforms))
		{
			for (const name of Object.keys(library))
			{
				if (!features[feature]) delete this.uniforms[name];
				else if (!Object.hasOwn(this.uniforms, name)) this.uniforms[name] = UniformsUtils.clone({[name]: library[name]})[name];
			}
		}
	}

	/**
	 * Whether a uniform is filled by the renderer for scene lights or fog, rather than declared by the graph.
	 */
	isSceneUniform(name)
	{
		return Object.values(sceneUniforms).some((library) => Object.hasOwn(library, name));
	}

	resolveOutputType(source, slot)
	{
		const declaredType = source.outputs[slot].type;
		if (declaredType) return declaredType;

		try
		{
			// Compile only the branch being connected. It may not feed a material output yet.
			const graph = new LGraph();
			graph.configure(LiteGraph.cloneObject(this.graph.serialize({syncSubgraphs: false})));
			for (const type of [outputType, discardType, vertexOffsetType])
			{
				for (const terminal of graph.findNodesByType(type)) graph.remove(terminal);
			}
			const terminal = LiteGraph.createNode(outputType);
			graph.add(terminal);
			if (!graph.getNodeById(source.id).connect(slot, terminal, 0)) return null;
			this.checkShaderNodes(terminal, graph);
			const context = new MaterialShaderContext();
			context.materialSurface = true;
			context.allowPlanarReflection = true;
			context.allowSceneLighting = true;
			context.computeCodeBlocks(graph);
			return terminal.getInputData(0);
		}
		catch
		{
			return null;
		}
	}

	checkShaderNodes(output, graph = this.graph)
	{
		const checked = new Set();
		const visiting = new Set();
		function visit(node)
		{
			if (checked.has(node)) return;
			if (visiting.has(node)) throw new Error("Shader links must be acyclic.");
			visiting.add(node);
			for (let i = 0; i < (node.inputs || []).length; i++)
			{
				const source = node.getInputNode(i);
				if (source) visit(source);
			}
			visiting.delete(node);
			checked.add(node);
		}

		const wholeMaterial = graph === this.graph;
		if (!wholeMaterial) visit(output);
		for (const node of wholeMaterial ? graph._nodes : checked)
		{
			if (!Object.hasOwn(shaderNodes, node.type)) throw new Error(`Shader Graph does not support ${node.type}.`);
			if (node.type === uniformNodeType && node.isOutputConnected(0))
			{
				const {name, type} = node.properties;
				const normalized = uniformType(type);
				if (!this.uniformDefinitions.some((entry) => entry.name === name && entry.type === normalized))
				{
					throw new Error(`Declare the uniform ${name || "name"} with the same type as its input node.`);
				}
			}
			if (node.type === attributeNodeType)
			{
				const {name, type} = node.properties;
				if (!Object.hasOwn(meshAttributes, name) || meshAttributes[name].type !== type)
				{
					throw new Error(`Mesh attribute ${name || "(unnamed)"} has an unsupported name or type.`);
				}
			}
			if (node.type === "shader::math/remap" && node.isOutputConnected(0) &&
				(!node.getInputNode(0) || node.properties.min_value === node.properties.max_value))
			{
				throw new Error("A connected Remap needs an input and a nonzero source range.");
			}
		}
		visit(output);
		for (const node of graph.findNodesByType(discardType)) visit(node);
		const offsets = graph.findNodesByType(vertexOffsetType);
		if (offsets.length > 1) throw new Error("Use one Vertex Offset output.");
		for (const node of offsets) visit(node);
	}

	updateRuntimeUniforms(renderer, shadowPass = false)
	{
		this.updateShader();
		const viewport = this.uniforms.lg_graph_viewport;
		if (viewport)
		{
			if (shadowPass)
			{
				const gl = renderer.getContext();
				viewport.value.fromArray(gl.getParameter(gl.VIEWPORT));
			}
			else renderer.getCurrentViewport(viewport.value);
			this.uniformsNeedUpdate = true;
		}
		const token = shaderGraphRenderToken(renderer);
		if (token && this.runtimeToken === token) return;
		this.runtimeToken = token;
		for (const name of this.runtimeUniforms)
		{
			if (name === "lg_graph_scene_time") this.uniforms[name].value = (token && token.sceneTime) || performance.now() * 0.001;
			else this.uniforms[name].value = name === "lg_graph_time" ? performance.now() * 0.001 : Math.random();
		}
		if (this.runtimeUniforms.length) this.uniformsNeedUpdate = true;
	}

	onBeforeCompile(shader)
	{
		if (this.planarSettings) shader.uniforms = {...shader.uniforms, ...this.planarUniforms};
	}

	onBeforeRender(renderer, scene, camera, geometry, object)
	{
		this.updateShader();
		if (this.planarSettings && object && object.isMesh)
		{
			const {axis, resolution} = this.planarSettings;
			this.planarReflection ??= new PlanarReflection(resolution);
			const texture = this.planarReflection.capture(renderer, scene, camera, object, axis, resolution);
			this.planarUniforms.lg_graph_reflection_texture.value = texture;
			this.planarUniforms.lg_graph_reflection_available.value = texture ? 1 : 0;
			if (texture) this.planarUniforms.lg_graph_reflection_matrix.value.copy(this.planarReflection.textureMatrix);
			this.uniformsNeedUpdate = true;
		}
		this.updateRuntimeUniforms(renderer);
	}

	releasePlanarReflection()
	{
		if (!this.planarReflection) return;
		this.planarReflection.dispose();
		this.planarReflection = null;
		this.planarUniforms.lg_graph_reflection_texture.value = null;
		this.planarUniforms.lg_graph_reflection_available.value = 0;
	}

	getShaderShadowMaterial(base, renderer)
	{
		const mask = this.shadowMask;
		const vertex = this.vertexGraph;
		if (!mask && !vertex) return base;
		let material = this.shadowMaterials.get(base);
		if (!material)
		{
			material = base.clone();
			material.vertexColors = this.vertexColors;
			material.defaultAttributeValues = this.defaultAttributeValues;
			material.onBeforeCompile = (shader) => addGraphShadow(shader, mask, vertex, this.uniforms);
			material.customProgramCacheKey = () => JSON.stringify([
				mask && [mask.uniforms, mask.functions, mask.code],
				vertex && [vertex.uniforms, vertex.functions, vertex.code]
			]);
			this.shadowMaterials.set(base, material);
		}
		return updateShaderShadowMaterial(material, base, renderer);
	}

	releaseGraphShadows()
	{
		for (const material of this.shadowMaterials.values()) material.dispose();
		this.shadowMaterials.clear();
	}

	dispose()
	{
		this.releasePlanarReflection();
		this.releaseGraphShadows();
		super.dispose();
	}

	copy(source)
	{
		super.copy(source);
		this.loadGraph({...source.graph.serialize(), properties: source.uniformDefinitions}, source.uniforms);
		return this;
	}

	toJSON(meta)
	{
		const data = super.toJSON(meta);
		delete data.vertexShader;
		delete data.fragmentShader;
		for (const name of this.runtimeUniforms) delete data.uniforms[name];
		delete data.uniforms.lg_graph_viewport;
		for (const library of Object.values(sceneUniforms))
		{
			for (const name of Object.keys(library)) delete data.uniforms[name];
		}
		data.graph = this.graph.serialize();
		data.graph.properties = this.uniformDefinitions;
		return data;
	}

	fromJSON(data, textures)
	{
		super.fromJSON(data, textures);
		this.vertexShader = vertexShader;
		this.loadGraph(data.graph, this.uniforms);
		return this;
	}
}

export {ShaderGraphMaterial, attributeNodeType, findShaderTexture, meshAttributes, outputType, shaderGraphMarker, shaderNodes, textureUniforms, uniformNodeType, uniformType, uniformTypes, vertexOffsetType};

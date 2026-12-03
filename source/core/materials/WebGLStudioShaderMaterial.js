import {parse} from "acorn";
import {Color, DataTexture, DoubleSide, EquirectangularReflectionMapping, FrontSide, Matrix4, NoBlending, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4} from "three";
import {enableShaderMaterialFrustumOverrides, shaderGraphRenderToken, updateShaderShadowMaterial} from "../renderer/ShaderGraphShadows.js";
import {findShaderTexture} from "./ShaderGraphMaterial.js";
import {WebGLStudioFog} from "./WebGLStudioFog.js";
import {PlanarReflection, planarReflectionResolutions} from "./PlanarReflection.js";
import {fragmentBlocks, legacyShadowVertexBlock, withLegacyLightUniforms, withLegacyShadowCoordinates} from "./WebGLStudioLighting.js";

const atlasSections = new Set(["js", "uniforms", "color.vs", "color.fs", "default.vs", "default.fs", "shadow.vs", "shadow.fs", "picking.vs", "picking.fs", "fx.fs"]);
const defaultVertex = `
#pragma shaderblock "morphing"
#pragma shaderblock "skinning"
varying vec2 v_uvs;
varying vec3 v_pos;
varying vec3 v_normal;
varying vec3 v_local_pos;
varying vec3 v_local_normal;
varying vec4 v_screenpos;
void main() {
	vec4 vertex = vec4(position, 1.0);
	vec3 surfaceNormal = normal;
	v_uvs = uv;
	v_local_pos = position;
	v_local_normal = normal;
	applyMorphing(vertex, surfaceNormal);
	applySkinning(vertex, surfaceNormal);
	v_pos = (modelMatrix * vertex).xyz;
	v_normal = (transpose(inverse(modelMatrix)) * vec4(surfaceNormal, 0.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(v_pos, 1.0);
	v_screenpos = gl_Position;
}`;
const defaultFragment = `uniform vec4 u_material_color;
void main() {
	gl_FragColor = u_material_color;
}`;
const vertexBlocks = {
	pointparticles: "",
	light: legacyShadowVertexBlock,
	testShadow: legacyShadowVertexBlock,
	testShadow2D_hard: legacyShadowVertexBlock,
	testShadow2D_soft: legacyShadowVertexBlock,
	morphing: `
#include <morphtarget_pars_vertex>
void applyMorphing(inout vec4 vertex, inout vec3 surfaceNormal) {
	vec3 transformed = vertex.xyz;
	vec3 objectNormal = surfaceNormal;
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <morphtarget_vertex>
	vertex.xyz = transformed;
	surfaceNormal = objectNormal;
}`,
	skinning: `
#include <skinning_pars_vertex>
void applySkinning(inout vec4 vertex, inout vec3 surfaceNormal) {
	vec3 transformed = vertex.xyz;
	vec3 objectNormal = surfaceNormal;
	#ifdef USE_TANGENT
		vec3 objectTangent = tangent.xyz;
	#endif
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <skinning_vertex>
	vertex.xyz = transformed;
	surfaceNormal = objectNormal;
}`
};
const builtins = {
	u_model: "modelMatrix",
	u_normal_model: "transpose(inverse(modelMatrix))",
	u_view: "viewMatrix",
	u_viewprojection: "(projectionMatrix * viewMatrix)",
	u_camera_eye: "cameraPosition"
};
const attributes = {a_vertex: "position", a_normal: "normal", a_coord: "uv", a_coord1: "uv1"};
const runtimeTypes = {u_time: "float", u_viewport: "vec4", u_camera_planes: "vec2", u_camera_perspective: "vec3"};
const fragmentEvents = {
	fs_functions: `uniform int lgLegacyFogMode;
uniform vec3 lgLegacyFogColor;
uniform vec2 lgLegacyFogRange;`,
	fs_final_pass: `if (lgLegacyFogMode != 0) {
		float distanceToCamera = length(cameraPosition - v_pos);
		float depth = max(0.0, distanceToCamera - lgLegacyFogRange.x);
		float exponent = depth * lgLegacyFogRange.y;
		float amount = 1.0 - exp(lgLegacyFogMode == 2 ? -exponent : -exponent * exponent);
		if (lgLegacyFogMode == 1)
			amount = clamp(depth / max(lgLegacyFogRange.y - lgLegacyFogRange.x, 0.00001), 0.0, 1.0);
		final_color.rgb = mix(final_color.rgb, lgLegacyFogColor, amount);
	}`,
	fs_final: ""
};
const previousPointSizeAssignment = "gl_PointSize *= lgLegacyPointScale * a_extra2.x / gl_Position.w;";
const pointSizeAssignment = "gl_PointSize = lgLegacyPointScale * a_extra2.x / gl_Position.w;";
const vertexEvents = {
	vs_attributes: "",
	vs_functions: "",
	vs_final_pass: "",
	vs_final: `if (lgLegacyPointScale > 0.0 && gl_Position.w > 0.0) {
		${pointSizeAssignment}
	}`
};
const vertexSnippets = {
	computePointSize: `float computePointSize(float radius, float w) {
		if (radius < 0.0) return -radius;
		return u_viewport.w * u_camera_perspective.z * radius / w;
	}`
};
const pointUniforms = "uniform float lgLegacyPointScale;\nattribute vec2 a_extra2;";
const sizes = {float: 1, int: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, mat3: 9, mat4: 16};
const declaration = /\b(uniform|attribute)\s+((?:(?:lowp|mediump|highp)\s+)?(\w+))\s+([\w\s,\[\]]+)\s*;/g;
const fallbackPixels = {black: [0, 0, 0, 255], white: [255, 255, 255, 255], gray: [128, 128, 128, 255], normal: [128, 128, 255, 255]};
const fallbackTextures = new Map();
const reflectionUniformNames = ["lg_environmentCube", "lg_environmentImage", "lg_environmentType", "lg_environmentFlip", "lg_backgroundColor",
	"lg_planarReflection", "lg_planarMatrix"];
const clearColor = new Color();

function shaderSamplerFallback(name)
{
	if (!Object.hasOwn(fallbackPixels, name)) return null;
	if (!fallbackTextures.has(name))
	{
		const texture = new DataTexture(new Uint8Array(fallbackPixels[name]), 1, 1);
		texture.needsUpdate = true;
		fallbackTextures.set(name, texture);
	}
	return fallbackTextures.get(name);
}

function splitAtlas(source)
{
	const [preamble, ...parts] = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
		.split(/^[ \t]*\\([^\s\\]+)[ \t]*(?:\n|$)/gm);
	const sections = new Map();
	for (let i = 0; i < parts.length; i += 2)
	{
		const [name, contents] = parts.slice(i, i + 2);
		if (sections.has(name)) throw new Error(`Duplicate shader section ${name}.`);
		sections.set(name, contents.trim());
	}
	return {preamble, sections};
}

function readAtlas(source)
{
	const {preamble, sections} = splitAtlas(source);
	for (const name of sections.keys())
	{
		if (!atlasSections.has(name)) throw new Error(`Unsupported shader section ${name}.`);
	}
	if (!sections.size || withoutComments(preamble).trim())
	{
		throw new Error("Choose a WebGLStudio ShaderCode file with named shader stages.");
	}
	return sections;
}

const includeDirective = /^[ \t]*#\s*pragma\s+include[ \t]+"([^"\r\n]+)"[ \t]*$/gm;

function includeFileKey(filename, sources)
{
	// The browser's file picker exposes the name without its parent folders.
	return sources.has(filename) ? filename : filename.split(/[\\/]/).pop();
}

async function readShaderFiles(files)
{
	const sources = new Map(await Promise.all(Array.from(files, async (file) => [file.name, await file.text()])));
	if (sources.size !== files.length) throw new Error("Shader files must have unique names.");
	const dependencies = new Set();
	const qualifiedPaths = new Map();
	for (const source of sources.values())
	{
		for (const [, reference] of withoutComments(source).matchAll(includeDirective))
		{
			const [filename] = reference.split(":");
			const key = includeFileKey(filename, sources);
			if (key !== filename && sources.has(key))
			{
				const path = filename.split(/[\\/]+/).filter((part) => part && part !== ".").join("/");
				const previous = qualifiedPaths.get(key);
				if (previous && previous !== path)
				{
					throw new Error(`Ambiguous shader includes "${previous}" and "${path}" match the same selected file "${key}". Rename one file and update its include path.`);
				}
				qualifiedPaths.set(key, path);
			}
			dependencies.add(key);
		}
	}
	const primary = [...sources.keys()].filter((name) => !dependencies.has(name));
	if (primary.length !== 1) throw new Error("Select one main shader with its include files.");
	const [name] = primary;
	const source = sources.get(name);
	sources.delete(name);
	return {name, source, sources};
}

function expandIncludes(source, sources, chain = [])
{
	for (const match of Array.from(withoutComments(source).matchAll(includeDirective)).reverse())
	{
		const [directive, reference] = match;
		const [filename, section, invalid] = reference.split(":");
		if (!filename || invalid !== undefined) throw new Error(`Invalid shader include ${reference}.`);
		let replacement;
		if (!section && !filename.includes("."))
		{
			replacement = `#pragma snippet "${filename}"`;
		}
		else
		{
			const key = includeFileKey(filename, sources);
			const target = section ? `${key}:${section}` : key;
			if (chain.includes(target)) throw new Error(`Cyclic shader include ${[...chain, target].join(" → ")}.`);
			const file = sources.get(key);
			if (file === undefined) throw new Error(`Select the shader include file ${filename} with the main shader.`);
			const {preamble, sections} = splitAtlas(file);
			const contents = section ? sections.get(section) : preamble;
			if (contents === undefined) throw new Error(`Missing shader include section ${reference}.`);
			replacement = expandIncludes(contents, sources, [...chain, target]);
		}
		source = source.slice(0, match.index) + "\n" + replacement + "\n" + source.slice(match.index + directive.length);
	}
	return source;
}

function withoutComments(source)
{
	return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, (comment) => comment.replace(/[^\r\n]/g, " "));
}

const initializerOperators = {
	"+": (a, b) => a + b,
	"-": (a, b) => a - b,
	"*": (a, b) => a * b,
	"/": (a, b) => a / b,
	"%": (a, b) => a % b,
	"**": (a, b) => a ** b
};

function initializerValue(node, locals)
{
	if (node.type === "Literal" && !node.regex) return node.value;
	if (node.type === "Identifier" && locals.has(node.name)) return locals.get(node.name);
	if (node.type === "ArrayExpression" && node.elements.every(Boolean))
	{
		return node.elements.map((element) => initializerValue(element, locals));
	}
	if (node.type === "UnaryExpression")
	{
		const value = initializerValue(node.argument, locals);
		if (node.operator === "!") return !value;
		if (typeof value === "number")
		{
			if (node.operator === "-") return -value;
			if (node.operator === "+") return +value;
		}
	}
	if (node.type === "BinaryExpression" && Object.hasOwn(initializerOperators, node.operator))
	{
		const left = initializerValue(node.left, locals);
		const right = initializerValue(node.right, locals);
		if (typeof left === "number" && typeof right === "number") return initializerOperators[node.operator](left, right);
	}
	if (node.type === "ConditionalExpression")
	{
		return initializerValue(initializerValue(node.test, locals) ? node.consequent : node.alternate, locals);
	}
	throw new Error("Shader initializer values must be literals or use local constants and supported expressions.");
}

const renderStateProperties = {
	"render_state.cull_face": "side",
	"render_state.depth_test": "depthTest",
	"render_state.depth_mask": "depthWrite",
	"flags.ignore_frustum": "ignoreFrustumCulling",
	"flags.ignore_lights": "ignoreLights"
};

function readRenderState(assignment, state, valueOf)
{
	const member = assignment.left;
	const group = member && member.object;
	if (assignment.operator === "=" && member.type === "MemberExpression" && !member.computed &&
		group.type === "ThisExpression" && member.property.name === "_light_mode")
	{
		const mode = valueOf(assignment.right);
		if (mode !== 0 && mode !== 1) throw new Error("Shader lighting mode must be 0 or 1.");
		state.lights = mode === 1;
		return true;
	}
	if (assignment.operator !== "=" || member.type !== "MemberExpression" || member.computed ||
		group.type !== "MemberExpression" || group.computed || group.object.type !== "ThisExpression") return false;
	const path = group.property.name + "." + member.property.name;
	if (!Object.hasOwn(renderStateProperties, path)) return false;
	const value = valueOf(assignment.right);
	if (typeof value !== "boolean") throw new Error(`Render setting ${path} needs a boolean value.`);
	const property = renderStateProperties[path];
	// Imported GLSL starts unlit in both hosts. The flag cannot opt into scene lighting by itself.
	if (property !== "ignoreLights") state[property] = property === "side" ? (value ? FrontSide : DoubleSide) : value;
	return true;
}

function readSamplerFallback(options, label, valueOf)
{
	if (!options || (options.type === "Literal" && options.value === null)) return "gray";
	if (options.type === "ObjectExpression" && options.properties.length === 1)
	{
		const [entry] = options.properties;
		if (entry.type === "Property" && entry.kind === "init" && !entry.computed &&
			(entry.key.name === "missing" || entry.key.value === "missing"))
		{
			const value = valueOf(entry.value);
			if (Object.hasOwn(fallbackPixels, value)) return value;
		}
	}
	throw new Error(`Unsupported options for ${label}. Configure other sampler settings on the texture asset.`);
}

function readShaderMetadata(sections)
{
	const controls = new Map();
	const renderState = {};
	for (const line of withoutComments(sections.get("uniforms") || "").split(/\r?\n/))
	{
		if (!line.trim()) continue;
		const match = line.trim().match(/^(\S+)\s+(\w+)\s+(\w+)(?:\s+(.+))?$/);
		if (!match) throw new Error(`Invalid uniform declaration: ${line.trim()}`);
		const [, label, symbol, , value] = match;
		controls.set(symbol, {label, value: value === undefined ? undefined : JSON.parse(value)});
	}
	const {body} = parse(sections.get("js") || "", {ecmaVersion: 2020});
	const locals = new Map();
	const valueOf = (node) => initializerValue(node, locals);
	for (const statement of body)
	{
		if (statement.type === "EmptyStatement") continue;
		if (statement.type === "VariableDeclaration" && ["const", "let", "var"].includes(statement.kind))
		{
			for (const {id, init} of statement.declarations)
			{
				if (id.type !== "Identifier" || !init || locals.has(id.name)) throw new Error("Use initialized shader-local variables with unique names.");
				locals.set(id.name, valueOf(init));
			}
			continue;
		}
		const call = statement.expression;
		if (call && call.type === "AssignmentExpression" && readRenderState(call, renderState, valueOf)) continue;
		const method = call && call.callee;
		if (!call || call.type !== "CallExpression" || method.type !== "MemberExpression" ||
			method.object.type !== "ThisExpression" || method.computed ||
			!["createUniform", "createSampler"].includes(method.property.name))
		{
			throw new Error("The js section supports only declarative this.createUniform and this.createSampler calls and known render settings.");
		}
		const name = method.property.name;
		const [label, symbol] = call.arguments.slice(0, 2).map(valueOf);
		const [, , typeOrOptions, initializer, options] = call.arguments;
		if (typeof label !== "string" || !label || typeof symbol !== "string" ||
			!/^[A-Za-z_]\w*$/.test(symbol) || call.arguments.length > (name === "createUniform" ? 5 : 4))
		{
			throw new Error("A shader control needs a label and a GLSL uniform name.");
		}
		const value = initializer ? valueOf(initializer) : undefined;
		if (options && valueOf(options) != null)
		{
			throw new Error(`Unsupported options for ${label}. Configure sampler settings on the texture asset.`);
		}
		if (name === "createUniform" && typeOrOptions) valueOf(typeOrOptions);
		const fallback = name === "createSampler" ? readSamplerFallback(typeOrOptions, label, valueOf) : null;
		controls.set(symbol, {label, value, fallback});
	}
	return {controls, renderState};
}

function adaptStage(source, fragment)
{
	const code = withoutComments(source);
	if (/^\s*#\s*(?:include\b|pragma\s+include\b)/m.test(code) ||
		/^\s*#\s*version\s+(?!100\b)/m.test(code))
	{
		throw new Error("This pass needs WebGLStudio shader blocks, includes, or a GLSL version other than 100.");
	}
	const aliases = new Set();
	let usesVertexColor = false;
	source = source.replace(/^\s*#\s*version\s+100[ \t]*\r?$/m, "");
	// Older Textured templates placed the function's closing brace on the directive line.
	source = source.replace(/^([ \t]*#[ \t]*endif)[ \t]*(?=\})/gm, "$1\n");
	const declarations = Array.from(withoutComments(source).matchAll(declaration));
	for (const match of declarations.reverse())
	{
		const [original, kind, qualifiedType, type, names] = match;
		const symbols = names.split(",").map((name) => name.trim());
		const remaining = symbols.filter((name) =>
		{
			if (kind === "uniform" && Object.hasOwn(builtins, name))
			{
				aliases.add(`#define ${name} ${builtins[name]}`);
				if (fragment && (name === "u_model" || name === "u_normal_model")) aliases.add("uniform mat4 modelMatrix;");
				if (fragment && name === "u_viewprojection") aliases.add("uniform mat4 projectionMatrix;");
				return false;
			}
			if (kind === "attribute" && !fragment)
			{
				if (Object.hasOwn(attributes, name))
				{
					aliases.add(`#define ${name} ${attributes[name]}`);
					if (name === "a_coord1") aliases.add("#ifndef USE_UV1\nattribute vec2 uv1;\n#endif");
					return false;
				}
				if (name === "a_color" && (type === "vec3" || type === "vec4"))
				{
					usesVertexColor = true;
					const withAlpha = type === "vec3" ? "color.rgb" : "color";
					const withoutAlpha = type === "vec3" ? "color" : "vec4(color, 1.0)";
					aliases.add(`#ifdef USE_COLOR_ALPHA\n#define a_color ${withAlpha}\n#else\n#define a_color ${withoutAlpha}\n#endif`);
					return false;
				}
			}
			return true;
		});
		if (remaining.length === symbols.length) continue;
		const replacement = remaining.length ? `${kind} ${qualifiedType} ${remaining.join(", ")};` : "";
		source = source.slice(0, match.index) + replacement + source.slice(match.index + original.length);
	}
	const usedBlocks = new Set();
	const events = new Set();
	const pragmas = withoutComments(source).matchAll(/^[ \t]*#\s*pragma\s+(shaderblock|snippet|event)\b([^\r\n]*)/gm);
	for (const match of Array.from(pragmas).reverse())
	{
		const name = /^\s*"([^"]+)"\s*$/.exec(match[2]);
		const validBlocks = match[1] === "event" ? (fragment ? fragmentEvents : vertexEvents) :
			fragment ? fragmentBlocks[match[1]] : match[1] === "shaderblock" ? vertexBlocks : vertexSnippets;
		if (!name || !Object.hasOwn(validBlocks, name[1])) throw new Error(`Unsupported WebGLStudio ${match[1]} ${match[2].trim()}.`);
		if (match[1] === "event") events.add(name[1]);
		else usedBlocks.add(name[1]);
		source = source.slice(0, match.index) + validBlocks[name[1]] + source.slice(match.index + match[0].length);
	}
	if (events.has("vs_final"))
	{
		aliases.add(/\battribute\s+vec[234]\s+a_extra2\b/.test(withoutComments(source))
			? "uniform float lgLegacyPointScale;" : pointUniforms);
	}
	if (events.has("fs_final_pass") && !events.has("fs_functions")) aliases.add(fragmentEvents.fs_functions);
	return {code: [...aliases, source].join("\n"), usesVertexColor, usedBlocks, events};
}

function uniformValue(symbol, type, value)
{
	if (type === "bool" && (value === undefined || typeof value === "boolean" || value === 0 || value === 1))
	{
		return Boolean(value);
	}
	const size = sizes[type];
	if (size === 1 && type !== "bool" && (value === undefined || (Number.isFinite(value) && (type !== "int" || Number.isInteger(value)))))
	{
		return value ?? (symbol === "u_point_size" ? 1 : 0);
	}
	if (size > 1)
	{
		if (value === undefined)
		{
			const stride = type === "mat3" ? 4 : 5;
			return Array.from({length: size}, (_, i) => symbol === "u_material_color" || (type.startsWith("mat") && i % stride === 0) ? 1 : 0);
		}
		if (Array.isArray(value) && value.length === size && value.every(Number.isFinite)) return value;
	}
	throw new Error(`Invalid or unsupported ${type} value for ${symbol}.`);
}

function compileShadowPass(shader, pass, distance, uniforms)
{
	// Recover world coordinates from the authored clip position, including vertex displacement.
	const output = distance ? "vWorldPosition = worldPosition.xyz / worldPosition.w;" : "vHighPrecisionZW = gl_Position.zw;";
	const varying = distance ? "varying vec3 vWorldPosition;" : "varying vec2 vHighPrecisionZW;";
	shader.vertexShader = `#include <common>
#include <clipping_planes_pars_vertex>
${distance ? "" : "#include <logdepthbuf_pars_vertex>"}
${varying}
#define main lgShadowVertex
${pass.vertex}
#undef main
void main() {
	lgShadowVertex();
	vec4 mvPosition = inverse(projectionMatrix) * gl_Position;
	mvPosition /= mvPosition.w;
	vec4 worldPosition = inverse(viewMatrix) * mvPosition;
	${output}
	#include <clipping_planes_vertex>
	${distance ? "" : "#include <logdepthbuf_vertex>"}
}`;
	if (pass.fragment)
	{
		// The authored pass can discard fragments. Native output still encodes depth or point-light distance.
		shader.fragmentShader = shader.fragmentShader.replace("void main() {", `#define main lgShadowFragment
${pass.fragment}
#undef main
void main() {
	lgShadowFragment();`);
	}
	Object.assign(shader.uniforms, uniforms);
}

class WebGLStudioShaderMaterial extends ShaderMaterial
{
	constructor()
	{
		super();
		this.type = "WebGLStudioShaderMaterial";
		this.toneMapped = false;
		this.uniformControls = [];
		this.defaultAttributeValues.uv1 = [0, 0];
		this.defaultAttributeValues.a_extra2 = [1, 0];
		this.shadowMaterials = new Map();
		this._reflectionMode = "scene";
		this.planarReflectionResolution = 256;
	}

	static fromSource(source, textures = {}, sources = new Map())
	{
		const sections = readAtlas(source);
		for (const [name, code] of sections)
		{
			if (/\.[vf]s$/.test(name)) sections.set(name, expandIncludes(code, sources));
		}
		const authoredVertex = sections.get("color.vs") || sections.get("default.vs");
		const authoredFragment = sections.get("color.fs") || sections.get("default.fs");
		if (!authoredVertex && !authoredFragment) throw new Error("This file needs a color or default stage for a mesh material. Open FX passes in GLSL Texture Shader.");
		const vertex = authoredVertex || defaultVertex;
		const fragment = authoredFragment || defaultFragment;
		const authoredShadow = sections.has("shadow.vs") || sections.has("shadow.fs");
		const shadowVertex = authoredShadow ? sections.get("shadow.vs") || sections.get("default.vs") || defaultVertex : "";
		const shadowFragment = authoredShadow ? sections.get("shadow.fs") || sections.get("default.fs") || "" : "";

		const authoredPicking = sections.has("picking.vs") || sections.has("picking.fs");
		const pickingVertex = authoredPicking ? sections.get("picking.vs") || sections.get("default.vs") || defaultVertex : "";
		const pickingFragment = authoredPicking ? sections.get("picking.fs") || defaultFragment : "";
		const {controls, renderState} = readShaderMetadata(sections);
		const material = new WebGLStudioShaderMaterial();
		Object.assign(material, renderState);
		const declarations = new Map();
		for (const [, kind, , type, names] of withoutComments([vertex, fragment, shadowVertex, shadowFragment, pickingVertex, pickingFragment].join("\n")).matchAll(declaration))
		{
			if (kind !== "uniform") continue;
			for (const name of names.split(","))
			{
				const symbol = name.trim();
				if (!/^\w+$/.test(symbol)) throw new Error(`Uniform arrays such as ${symbol} need a manual Three.js shader port.`);
				if (declarations.has(symbol) && declarations.get(symbol) !== type)
				{
					throw new Error(`Shader stages disagree on the type of ${symbol}.`);
				}
				declarations.set(symbol, type);
			}
		}
		for (const [symbol, type] of declarations)
		{
			if (Object.hasOwn(builtins, symbol)) continue;
			if (Object.hasOwn(runtimeTypes, symbol))
			{
				if (runtimeTypes[symbol] !== type) throw new Error(`${symbol} must be a ${runtimeTypes[symbol]}.`);
				const value = type === "vec4" ? new Vector4() : type === "vec2" ? new Vector2() : type === "vec3" ? new Vector3() : 0;
				material.uniforms[symbol] = {value};
				continue;
			}
			const {label = symbol === "u_material_color" ? "Material color" : symbol, value, fallback} = controls.get(symbol) || {};
			const sampler = type === "sampler2D" || type === "samplerCube";
			const definition = {symbol, type, label};
			let initial;
			if (sampler)
			{
				if (value != null && typeof value !== "string") throw new Error(`Expected a texture path for ${label}.`);
				const texture = findShaderTexture(textures, value);
				initial = texture && !!texture.isCubeTexture === (type === "samplerCube") ? texture : null;
				if (value) definition.texturePath = value;
				if (fallback && type === "sampler2D") definition.fallback = fallback;
			}
			else initial = uniformValue(symbol, type, value);
			material.uniforms[symbol] = {value: initial};
			material.uniformControls.push(definition);
		}
		const adapted = adaptStage(vertex, false);
		material.vertexColors = adapted.usesVertexColor;
		const pixelStage = adaptStage(fragment, true);
		const directShadow = ["testShadow", "testShadow2D_hard", "testShadow2D_soft"].some((block) => pixelStage.usedBlocks.has(block));
		material.lights = material.lights && (pixelStage.usedBlocks.has("light") || pixelStage.usedBlocks.has("applyIrradiance") || directShadow);
		material.vertexShader = material.lights ? withLegacyShadowCoordinates(adapted.code) : adapted.code;
		material.fragmentShader = material.lights ? withLegacyLightUniforms(pixelStage.code, directShadow) : pixelStage.code;
		if (pixelStage.events.has("fs_final_pass") || pixelStage.events.has("fs_functions"))
		{
			material.uniforms.lgLegacyFogMode = {value: 0};
			material.uniforms.lgLegacyFogColor = {value: new Color()};
			material.uniforms.lgLegacyFogRange = {value: new Vector2()};
		}
		material.legacyReflection = pixelStage.usedBlocks.has("applyReflection");
		if (authoredShadow)
		{
			const depthVertex = adaptStage(shadowVertex, false);
			material.shadowPass = {
				vertex: depthVertex.code,
				fragment: adaptStage(shadowFragment, true).code,
				vertexColors: depthVertex.usesVertexColor
			};
		}
		if (authoredPicking)
		{
			const picking = adaptStage(pickingVertex, false);
			const pixel = adaptStage(pickingFragment, true);
			material.pickingPass = {vertex: picking.code, fragment: pixel.code, vertexColors: picking.usesVertexColor};
		}
		if (renderState.lights && (material.lights || material.legacyReflection)) material.defines.LG_USE_LEGACY_LIGHTS = 1;
		material.bindPointScaleUniform();
		material.bindReflectionUniforms();
		return material;
	}

	bindPointScaleUniform()
	{
		if ([this.vertexShader, this.shadowPass && this.shadowPass.vertex, this.pickingPass && this.pickingPass.vertex]
			.some((code) => code && code.includes(pointSizeAssignment)))
		{
			this.uniforms.lgLegacyPointScale = {value: 0};
		}
	}

	bindReflectionUniforms()
	{
		if (this.legacyReflection)
		{
			this.uniforms.lg_environmentCube = {value: null};
			this.uniforms.lg_environmentImage = {value: null};
			this.uniforms.lg_environmentType = {value: 0};
			this.uniforms.lg_environmentFlip = {value: 1};
			this.uniforms.lg_backgroundColor = {value: new Vector4()};
			this.uniforms.lg_planarReflection = {value: null};
			this.uniforms.lg_planarMatrix = {value: new Matrix4()};
		}
	}

	get supportsPlanarReflection()
	{
		return this.legacyReflection && Boolean(this.defines.LG_USE_LEGACY_LIGHTS) && this.fragmentShader.includes("lg_planarReflection");
	}

	get reflectionMode()
	{
		return this._reflectionMode;
	}

	set reflectionMode(mode)
	{
		this._reflectionMode = this.supportsPlanarReflection && (mode === "planar-z" || mode === "planar-y") ? mode : "scene";
		if (this._reflectionMode === "scene" && this.planarReflection)
		{
			this.planarReflection.dispose();
			this.planarReflection = null;
		}
	}

	bindSamplerFallbacks(uniforms)
	{
		for (const {symbol, fallback} of this.uniformControls)
		{
			if (!fallback) continue;
			const binding = this.uniforms[symbol];
			uniforms[symbol] = {
				get value() {return binding.value || shaderSamplerFallback(fallback);}
			};
		}
	}

	onBeforeCompile(shader)
	{
		// Each renderer binds its own light state. The editor can draw the same material in several renderers.
		shader.uniforms = {...shader.uniforms, ...(this.lights && UniformsUtils.clone(UniformsLib.lights))};
		this.bindSamplerFallbacks(shader.uniforms);
	}

	updateRuntimeUniforms(renderer, shadowPass = false, camera, scene, object)
	{
		const {u_time: time, u_viewport: viewport, u_camera_planes: planes, u_camera_perspective: perspective,
			lgLegacyPointScale: pointScale, lgLegacyFogMode: fogMode, lgLegacyFogColor: fogColor,
			lgLegacyFogRange: fogRange} = this.uniforms;
		const token = shaderGraphRenderToken(renderer);
		if (time && (!token || token !== this.runtimeToken)) time.value = (token && token.sceneTime) ?? performance.now() * 0.001;
		this.runtimeToken = token;
		if (viewport)
		{
			if (shadowPass)
			{
				const gl = renderer.getContext();
				viewport.value.fromArray(gl.getParameter(gl.VIEWPORT));
			}
			else renderer.getCurrentViewport(viewport.value);
		}
		if (planes && camera) planes.value.set(camera.near, camera.far);
		if (camera && perspective)
		{
			const vertical = camera.isPerspectiveCamera ? camera.fov * Math.PI / 180 : (camera.top - camera.bottom) / camera.zoom;
			perspective.value.set(vertical, 512 / (camera.isPerspectiveCamera ? Math.tan(vertical) : vertical), camera.projectionMatrix.elements[5]);
		}
		if (pointScale)
		{
			const gl = renderer.getContext();
			const size = this.uniforms.u_point_size;
			pointScale.value = object && object.isPoints && camera
				? (size ? size.value : 1) * gl.getParameter(gl.VIEWPORT)[3] * camera.projectionMatrix.elements[5] : 0;
		}
		if (fogMode)
		{
			const fog = scene && scene.fog;
			fogMode.value = fog instanceof WebGLStudioFog ? 2 : fog ? (fog.isFogExp2 ? 3 : 1) : 0;
			if (fog)
			{
				fogColor.value.copy(fog.color);
				fogRange.value.set(fog.start ?? fog.near ?? 0, fog.isFogExp2 ? fog.density : fog.far);
			}
		}
	}

	onBeforeRender(renderer, scene, camera, geometry, object)
	{
		let planar = null;
		if (object && object.isMesh && this.reflectionMode !== "scene")
		{
			const resolution = this.planarReflectionResolution;
			this.planarReflection ??= new PlanarReflection(resolution);
			planar = this.planarReflection.capture(renderer, scene, camera, object, this.reflectionMode, resolution);
		}
		this.updateRuntimeUniforms(renderer, false, camera, scene, object);
		if (this.legacyReflection)
		{
			const environment = scene.environment;
			const cube = environment && environment.isCubeTexture ? environment : null;
			const image = environment && environment.mapping === EquirectangularReflectionMapping ? environment : null;
			this.uniforms.lg_environmentCube.value = cube;
			this.uniforms.lg_environmentImage.value = image;
			this.uniforms.lg_environmentType.value = planar ? 3 : cube ? 1 : image ? 2 : 0;
			this.uniforms.lg_planarReflection.value = planar;
			if (planar) this.uniforms.lg_planarMatrix.value.copy(this.planarReflection.textureMatrix);
			this.uniforms.lg_environmentFlip.value = cube && !cube.isRenderTargetTexture ? -1 : 1;
			const background = scene.background && scene.background.isColor ? scene.background : renderer.getClearColor(clearColor);
			this.uniforms.lg_backgroundColor.value.set(background.r, background.g, background.b, 1);
		}
		this.uniformsNeedUpdate = true;
	}

	createLegacyPickingMaterial(color)
	{
		const picking = this.pickingPass;
		if (!picking) return null;
		const uniforms = {...this.uniforms, u_material_color: {value: new Vector4(color.r, color.g, color.b, 1)}};
		const material = new ShaderMaterial({
			uniforms, vertexShader: picking.vertex, fragmentShader: picking.fragment,
			side: this.side, vertexColors: picking.vertexColors, toneMapped: false,
			depthTest: this.depthTest, blending: NoBlending
		});
		material.defaultAttributeValues = this.defaultAttributeValues;
		this.bindSamplerFallbacks(material.uniforms);
		material.onBeforeRender = (renderer, scene, camera, geometry, object) =>
		{
			this.updateRuntimeUniforms(renderer, false, camera, scene, object);
			material.uniformsNeedUpdate = true;
		};
		return material;
	}

	getShaderShadowMaterial(base, renderer)
	{
		if (!this.shadowPass) return base;
		let material = this.shadowMaterials.get(base);
		if (!material)
		{
			const pass = this.shadowPass;
			const distance = base.isMeshDistanceMaterial === true;
			material = base.clone();
			material.vertexColors = pass.vertexColors;
			material.defaultAttributeValues = this.defaultAttributeValues;
			material.onBeforeCompile = (shader) =>
			{
				compileShadowPass(shader, pass, distance, this.uniforms);
				this.bindSamplerFallbacks(shader.uniforms);
			};
			material.customProgramCacheKey = () => JSON.stringify([pass.vertex, pass.fragment]);
			this.shadowMaterials.set(base, material);
		}
		return updateShaderShadowMaterial(material, base, renderer);
	}

	dispose()
	{
		if (this.planarReflection)
		{
			this.planarReflection.dispose();
			this.planarReflection = null;
		}
		for (const material of this.shadowMaterials.values()) material.dispose();
		this.shadowMaterials.clear();
		super.dispose();
	}

	get ignoreFrustumCulling()
	{
		return this.frustumOverride === true;
	}

	set ignoreFrustumCulling(value)
	{
		this.frustumOverride = value === true;
		if (this.frustumOverride) enableShaderMaterialFrustumOverrides();
	}

	copy(source)
	{
		super.copy(source);
		this.uniformControls = source.uniformControls.map((entry) => ({...entry}));
		this.ignoreFrustumCulling = source.ignoreFrustumCulling;
		for (const [symbol, {value}] of Object.entries(source.uniforms))
		{
			if (value && value.isTexture) this.uniforms[symbol].value = value;
		}
		this.legacyReflection = source.legacyReflection;
		this.reflectionMode = source.reflectionMode;
		this.planarReflectionResolution = source.planarReflectionResolution;
		this.shadowPass = source.shadowPass && {...source.shadowPass};
		this.pickingPass = source.pickingPass && {...source.pickingPass};
		this.bindReflectionUniforms();
		return this;
	}

	toJSON(meta)
	{
		const uniforms = this.uniforms;
		let json;
		try
		{
			if (this.legacyReflection)
			{
				this.uniforms = Object.fromEntries(Object.entries(uniforms).filter(([name]) =>
					!reflectionUniformNames.includes(name)));
			}
			json = super.toJSON(meta);
		}
		finally {this.uniforms = uniforms;}
		json.uniformControls = this.uniformControls;
		if (this.legacyReflection) json.legacyReflection = true;
		if (this.reflectionMode !== "scene") json.reflectionMode = this.reflectionMode;
		if (this.planarReflectionResolution !== 256) json.planarReflectionResolution = this.planarReflectionResolution;
		if (this.shadowPass) json.shadowPass = this.shadowPass;
		if (this.pickingPass) json.pickingPass = this.pickingPass;
		if (this.ignoreFrustumCulling) json.ignoreFrustumCulling = true;
		if (json.uniforms.u_time) json.uniforms.u_time.value = 0;
		if (json.uniforms.u_viewport) json.uniforms.u_viewport.value = [0, 0, 0, 0];
		if (json.uniforms.u_camera_planes) json.uniforms.u_camera_planes.value = [0, 0];
		return json;
	}

	fromJSON(json, textures)
	{
		super.fromJSON(json, textures);
		this.uniformControls = json.uniformControls || [];
		this.ignoreFrustumCulling = json.ignoreFrustumCulling;
		this.legacyReflection = json.legacyReflection === true;
		this.reflectionMode = json.reflectionMode;
		if (planarReflectionResolutions.includes(json.planarReflectionResolution)) this.planarReflectionResolution = json.planarReflectionResolution;
		const restorePointSizing = (vertex) => vertex.replaceAll(previousPointSizeAssignment, pointSizeAssignment);
		this.vertexShader = restorePointSizing(this.vertexShader);
		this.shadowPass = json.shadowPass && {...json.shadowPass, vertex: restorePointSizing(json.shadowPass.vertex)};
		this.pickingPass = json.pickingPass && {...json.pickingPass, vertex: restorePointSizing(json.pickingPass.vertex)};
		this.bindPointScaleUniform();
		if (this.uniforms.u_camera_planes && !this.uniforms.u_camera_planes.value.isVector2)
		{
			this.uniforms.u_camera_planes.value = new Vector2().fromArray(this.uniforms.u_camera_planes.value);
		}
		this.bindReflectionUniforms();
		return this;
	}
}

export {WebGLStudioShaderMaterial, readAtlas, readShaderFiles, readShaderMetadata, expandIncludes, adaptStage, shaderSamplerFallback, uniformValue};

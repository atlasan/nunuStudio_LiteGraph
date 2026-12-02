/* eslint-disable camelcase -- LiteGraph node API. */

/**
 * nunuStudio shader graph nodes that build on the shared material surface nodes.
 *
 * The surface helpers (UV transform, noise, color and Fresnel nodes) are plain GLSL. Scene Lighting and Scene Fog read
 * the three.js lights, shadows and fog of the scene the material is drawn in. They set flags on the compile context that
 * ShaderGraphMaterial turns into the matching three.js shader chunks, uniforms and material settings.
 */

const valueTypes = "float,vec2,vec3,vec4";
const widths = {float: 1, vec2: 2, vec3: 3, vec4: 4};

function floatLiteral(value, fallback)
{
	const number = Number.isFinite(value) ? value : fallback;
	return number.toExponential(8);
}

/** Convert a GLSL expression between float and vector types by truncating or padding. */
function cast(expression, from, to)
{
	if (!from || from === to) return expression;
	if (!Object.hasOwn(widths, from) || !Object.hasOwn(widths, to)) return expression;
	if (from === "float") return `${to}(${expression})`;
	if (to === "float") return `${expression}.x`;
	const source = widths[from];
	const target = widths[to];
	if (source > target) return `${expression}.${"xyzw".slice(0, target)}`;
	return `${to}(${expression}, ${Array(target - source).fill(to === "vec4" && target - source === 1 ? "1.0" : "0.0").join(", ")})`;
}

export default function registerShaderGraphNodes(LiteGraph)
{
	const shaders = LiteGraph.Shaders;
	if (!shaders || !shaders.registerShaderNode || !shaders.materialFunctionCode) return;
	const functionCode = shaders.materialFunctionCode;

	function input(node, slot, type, fallback)
	{
		const link = shaders.getInputLinkID(node, slot);
		return link ? cast(link, node.getInputData(slot), type) : fallback;
	}

	function emit(node, context, slot, type, expression)
	{
		const output = shaders.getOutputLinkID(node, slot);
		if (!output) return;
		context.addCode("code", `${type} ${output} = ${expression};`, node.shader_destination);
		node.setOutputData(slot, type);
	}

	function connected(node)
	{
		return Boolean(node.shader_destination) && (node.outputs || []).some((_, slot) => node.isOutputConnected(slot));
	}

	function fragmentOnly(node)
	{
		if (node.shader_destination.vs)
		{
			throw new Error(`${node.getTitle()} reads fragment inputs and cannot feed Vertex Offset.`);
		}
	}

	function sceneStage(node, context)
	{
		fragmentOnly(node);
		if (!context.allowSceneLighting)
		{
			throw new Error(`${node.getTitle()} can feed Fragment Color only. Shadow and discard passes have no scene lights.`);
		}
	}

	// Rim term from the angle between the surface normal and the direction toward the camera.
	function Fresnel()
	{
		this.addInput("normal", "vec3");
		this.addInput("power", "float");
		this.addOutput("factor", "float");
		this.properties = {power: 5};
		this.addWidget("number", "power", 5, null, {property: "power", min: 0, step: 0.1});
	}
	Fresnel.title = "Fresnel";
	Fresnel.desc = "0 where the surface faces the camera, rising to 1 at grazing angles. Normal is in view space, like the Normal Map output.";
	Fresnel.prototype.onGetCode = function(context)
	{
		if (!context.materialSurface || !connected(this)) return;
		fragmentOnly(this);
		const normal = input(this, 0, "vec3", "lg_view_normal");
		const power = input(this, 1, "float", floatLiteral(this.properties.power, 5));
		functionCode(context, "lgFresnel", `
float lgFresnel(vec3 normal, vec3 viewDir, float power) {
	float facing = clamp(dot(normalize(normal), normalize(viewDir)), 0.0, 1.0);
	return pow(1.0 - facing, max(power, 0.0));
}`, this.shader_destination);
		emit(this, context, 0, "float", `lgFresnel(${normal}, lg_view_dir, ${power})`);
	};

	function UVTransform()
	{
		this.addInput("uv", "vec2");
		this.addInput("tiling", "vec2");
		this.addInput("offset", "vec2");
		this.addInput("degrees", "float");
		this.addOutput("uv", "vec2");
		this.properties = {tiling_x: 1, tiling_y: 1, offset_x: 0, offset_y: 0, rotation: 0};
		this.addWidget("number", "tiling x", 1, null, {property: "tiling_x", step: 0.1});
		this.addWidget("number", "tiling y", 1, null, {property: "tiling_y", step: 0.1});
		this.addWidget("number", "offset x", 0, null, {property: "offset_x", step: 0.01});
		this.addWidget("number", "offset y", 0, null, {property: "offset_y", step: 0.01});
		this.addWidget("number", "rotation", 0, null, {property: "rotation", step: 1});
	}
	UVTransform.title = "UV Transform";
	UVTransform.desc = "Rotate coordinates in degrees around the UV center, then tile and offset them. Defaults to the mesh UVs.";
	UVTransform.prototype.onGetCode = function(context)
	{
		if (!connected(this)) return;
		const p = this.properties;
		const uv = input(this, 0, "vec2", context.buffer_names && context.buffer_names.uvs || "v_coord");
		const tiling = input(this, 1, "vec2", `vec2(${floatLiteral(p.tiling_x, 1)}, ${floatLiteral(p.tiling_y, 1)})`);
		const offset = input(this, 2, "vec2", `vec2(${floatLiteral(p.offset_x, 0)}, ${floatLiteral(p.offset_y, 0)})`);
		const degrees = input(this, 3, "float", floatLiteral(p.rotation, 0));
		functionCode(context, "lgUVTransform", `
vec2 lgUVTransform(vec2 uv, vec2 tiling, vec2 offset, float degrees) {
	float angle = radians(degrees);
	float c = cos(angle);
	float s = sin(angle);
	vec2 centered = mat2(c, s, -s, c) * (uv - 0.5);
	return centered * tiling + 0.5 + offset;
}`, this.shader_destination);
		emit(this, context, 0, "vec2", `lgUVTransform(${uv}, ${tiling}, ${offset}, ${degrees})`);
	};

	function Triplanar()
	{
		this.addInput("texture", "sampler2D");
		this.addInput("position", "vec3");
		this.addInput("normal", "vec3");
		this.addInput("scale", "float");
		this.addInput("sharpness", "float");
		this.addOutput("rgba", "vec4");
		this.properties = {scale: 1, sharpness: 4};
		this.addWidget("number", "scale", 1, null, {property: "scale", step: 0.1});
		this.addWidget("number", "sharpness", 4, null, {property: "sharpness", min: 1, step: 0.5});
	}
	Triplanar.title = "Triplanar Sample";
	Triplanar.desc = "Project a texture along the three world axes and blend by the normal, for meshes without usable UVs. Defaults to world position and normal.";
	Triplanar.prototype.onGetCode = function(context)
	{
		if (!context.materialSurface || !connected(this)) return;
		fragmentOnly(this);
		const map = shaders.getInputLinkID(this, 0);
		if (!map)
		{
			emit(this, context, 0, "vec4", "vec4(0.0, 0.0, 0.0, 1.0)");
			return;
		}
		const position = input(this, 1, "vec3", "v_pos");
		const normal = input(this, 2, "vec3", "v_normal");
		const scale = input(this, 3, "float", floatLiteral(this.properties.scale, 1));
		const sharpness = input(this, 4, "float", floatLiteral(this.properties.sharpness, 4));
		functionCode(context, "lgTriplanar", `
vec4 lgTriplanar(sampler2D map, vec3 position, vec3 normal, float scale, float sharpness) {
	vec3 weights = pow(abs(normalize(normal)), vec3(max(sharpness, 1.0)));
	weights /= max(weights.x + weights.y + weights.z, 0.00001);
	vec3 p = position * scale;
	return texture2D(map, p.zy) * weights.x + texture2D(map, p.xz) * weights.y + texture2D(map, p.xy) * weights.z;
}`, this.shader_destination);
		emit(this, context, 0, "vec4", `lgTriplanar(${map}, ${position}, ${normal}, ${scale}, ${sharpness})`);
	};

	const voronoiCode = `
vec2 lgVoronoiHash(vec2 p) {
	return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
vec3 lgVoronoiHash(vec3 p) {
	return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)),
		dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
}
vec2 lgVoronoi(vec2 x, float jitter) {
	vec2 cell = floor(x);
	vec2 local = fract(x);
	float best = 8.0;
	vec2 nearest = cell;
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 neighbor = vec2(float(i), float(j));
			vec2 offset = neighbor + 0.5 + (lgVoronoiHash(cell + neighbor) - 0.5) * jitter - local;
			float d = dot(offset, offset);
			if (d < best) { best = d; nearest = cell + neighbor; }
		}
	}
	return vec2(sqrt(best), lgVoronoiHash(nearest).x);
}
vec2 lgVoronoi(vec3 x, float jitter) {
	vec3 cell = floor(x);
	vec3 local = fract(x);
	float best = 8.0;
	vec3 nearest = cell;
	for (int k = -1; k <= 1; k++) {
		for (int j = -1; j <= 1; j++) {
			for (int i = -1; i <= 1; i++) {
				vec3 neighbor = vec3(float(i), float(j), float(k));
				vec3 offset = neighbor + 0.5 + (lgVoronoiHash(cell + neighbor) - 0.5) * jitter - local;
				float d = dot(offset, offset);
				if (d < best) { best = d; nearest = cell + neighbor; }
			}
		}
	}
	return vec2(sqrt(best), lgVoronoiHash(nearest).x);
}`;

	function coordinates(node, context, slot)
	{
		const link = shaders.getInputLinkID(node, slot);
		const type = node.getInputData(slot);
		if (!link) return {point: context.buffer_names && context.buffer_names.uvs || "v_coord", type: "vec2"};
		if (type === "vec3" || type === "vec4") return {point: cast(link, type, "vec3"), type: "vec3"};
		return {point: cast(link, type, "vec2"), type: "vec2"};
	}

	function Voronoi()
	{
		this.addInput("coords", valueTypes);
		this.addInput("scale", "float");
		this.addInput("jitter", "float");
		this.addOutput("distance", "float");
		this.addOutput("cell", "float");
		this.properties = {scale: 5, jitter: 1};
		this.addWidget("number", "scale", 5, null, {property: "scale", step: 0.1});
		this.addWidget("number", "jitter", 1, null, {property: "jitter", min: 0, max: 1, step: 0.05});
	}
	Voronoi.title = "Voronoi";
	Voronoi.desc = "Cellular noise: distance to the nearest feature point and a random 0 to 1 value per cell. 2D for float and vec2 coordinates, 3D for vec3 and vec4.";
	Voronoi.prototype.onGetCode = function(context)
	{
		if (!connected(this)) return;
		const {point} = coordinates(this, context, 0);
		const scale = input(this, 1, "float", floatLiteral(this.properties.scale, 5));
		const jitter = input(this, 2, "float", floatLiteral(this.properties.jitter, 1));
		functionCode(context, "lgVoronoi", voronoiCode, this.shader_destination);
		const result = shaders.getShaderNodeVarName(this, "voronoi");
		context.addCode("code", `vec2 ${result} = lgVoronoi(${point} * ${scale}, clamp(${jitter}, 0.0, 1.0));`, this.shader_destination);
		emit(this, context, 0, "float", `${result}.x`);
		emit(this, context, 1, "float", `${result}.y`);
	};

	function FractalNoise()
	{
		this.addInput("coords", valueTypes);
		this.addInput("scale", "float");
		this.addOutput("out", "float");
		this.properties = {scale: 1, octaves: 4, lacunarity: 2, gain: 0.5};
		this.addWidget("number", "scale", 1, null, {property: "scale", step: 0.1});
		this.addWidget("number", "octaves", 4, null, {property: "octaves", min: 1, max: 8, step: 1, precision: 0});
		this.addWidget("number", "lacunarity", 2, null, {property: "lacunarity", step: 0.1});
		this.addWidget("number", "gain", 0.5, null, {property: "gain", min: 0, max: 1, step: 0.05});
	}
	FractalNoise.title = "Fractal Noise";
	FractalNoise.desc = "Sum octaves of simplex noise (fBm), normalized to the -1 to 1 range of Noise. 2D for float and vec2 coordinates, 3D for vec3 and vec4.";
	FractalNoise.prototype.onGetCode = function(context)
	{
		if (!connected(this)) return;
		const {point, type} = coordinates(this, context, 0);
		const p = this.properties;
		const octaves = Math.min(Math.max(Math.round(Number.isFinite(p.octaves) ? p.octaves : 4), 1), 8);
		const scale = input(this, 1, "float", floatLiteral(p.scale, 1));
		functionCode(context, "lgSimplex", shaders.materialSimplexGLSL, this.shader_destination);
		const overloads = ["vec2", "vec3"].map((vector) => `
float lgFractalNoise(${vector} p, int octaves, float lacunarity, float gain) {
	float sum = 0.0;
	float amplitude = 1.0;
	float total = 0.0;
	for (int i = 0; i < 8; i++) {
		if (i >= octaves) break;
		sum += lgSimplex(p) * amplitude;
		total += amplitude;
		p *= lacunarity;
		amplitude *= gain;
	}
	return sum / max(total, 0.00001);
}`).join("\n");
		functionCode(context, "lgFractalNoise", overloads, this.shader_destination);
		emit(this, context, 0, "float", `lgFractalNoise(${type}(${point}) * ${scale}, ${octaves}, ` +
			`${floatLiteral(p.lacunarity, 2)}, ${floatLiteral(p.gain, 0.5)})`);
	};

	function HSVAdjust()
	{
		this.addInput("color", "vec3,vec4");
		this.addInput("hue", "float");
		this.addInput("saturation", "float");
		this.addInput("value", "float");
		this.addOutput("color", "");
		this.properties = {hue: 0, saturation: 1, value: 1};
		this.addWidget("number", "hue shift", 0, null, {property: "hue", step: 0.01});
		this.addWidget("number", "saturation", 1, null, {property: "saturation", min: 0, step: 0.05});
		this.addWidget("number", "value", 1, null, {property: "value", min: 0, step: 0.05});
	}
	HSVAdjust.title = "HSV Adjust";
	HSVAdjust.desc = "Shift hue in turns (1 is a full cycle) and scale saturation and value. Keeps the alpha of a vec4 color.";
	HSVAdjust.prototype.onGetCode = function(context)
	{
		if (!connected(this)) return;
		const link = shaders.getInputLinkID(this, 0);
		const sourceType = this.getInputData(0);
		const type = sourceType === "vec4" ? "vec4" : "vec3";
		const color = link ? cast(link, sourceType, type) : `${type}(1.0)`;
		const hue = input(this, 1, "float", floatLiteral(this.properties.hue, 0));
		const saturation = input(this, 2, "float", floatLiteral(this.properties.saturation, 1));
		const value = input(this, 3, "float", floatLiteral(this.properties.value, 1));
		functionCode(context, "lgHSVAdjust", `
vec3 lgRGBToHSV(vec3 c) {
	vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
	vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
	vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
	float d = q.x - min(q.w, q.y);
	return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1.0e-10)), d / (q.x + 1.0e-10), q.x);
}
vec3 lgHSVToRGB(vec3 c) {
	vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
	return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
vec3 lgHSVAdjust(vec3 color, float hue, float saturation, float value) {
	vec3 hsv = lgRGBToHSV(max(color, vec3(0.0)));
	hsv.x = fract(hsv.x + hue);
	hsv.y = clamp(hsv.y * max(saturation, 0.0), 0.0, 1.0);
	hsv.z *= max(value, 0.0);
	return lgHSVToRGB(hsv);
}`, this.shader_destination);
		const call = (rgb) => `lgHSVAdjust(${rgb}, ${hue}, ${saturation}, ${value})`;
		emit(this, context, 0, type, type === "vec4" ? `vec4(${call(color + ".rgb")}, ${color}.a)` : call(color));
	};

	// Three.js light loop with a GGX specular and Lambert diffuse surface (the same model as PBR Metallic/Roughness).
	const sceneLightingCode = `
struct LgSceneSurface {
	vec3 diffuseColor;
	vec3 specularColor;
	float roughness;
};
vec3 lgSceneSpecular(vec3 L, vec3 V, vec3 N, vec3 f0, float roughness) {
	vec3 halfVector = L + V;
	vec3 H = halfVector / max(length(halfVector), 0.0001);
	float NoL = saturate(dot(N, L));
	float NoV = saturate(dot(N, V));
	float NoH = saturate(dot(N, H));
	float VoH = saturate(dot(V, H));
	float alpha = roughness * roughness;
	float alphaSquared = alpha * alpha;
	float denom = NoH * NoH * (alphaSquared - 1.0) + 1.0;
	float distribution = alphaSquared / (PI * denom * denom);
	float visibilityV = NoL * sqrt(NoV * NoV * (1.0 - alphaSquared) + alphaSquared);
	float visibilityL = NoV * sqrt(NoL * NoL * (1.0 - alphaSquared) + alphaSquared);
	float visibility = 0.5 / max(visibilityV + visibilityL, EPSILON);
	vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
	return fresnel * (distribution * visibility);
}
void RE_Direct_LgScene(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal,
	const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LgSceneSurface material,
	inout ReflectedLight reflectedLight) {
	vec3 irradiance = saturate(dot(geometryNormal, directLight.direction)) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
	reflectedLight.directSpecular += irradiance *
		lgSceneSpecular(directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.roughness);
}
void RE_IndirectDiffuse_LgScene(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal,
	const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LgSceneSurface material,
	inout ReflectedLight reflectedLight) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_LgScene
#define RE_IndirectDiffuse RE_IndirectDiffuse_LgScene`;

	const colorSpaces = ["sRGB", "Linear"];
	const decode = (node, expression) => node.properties.color_space === "Linear" ? expression : `sRGBTransferEOTF(${expression})`;
	const encode = (node, expression) => node.properties.color_space === "Linear" ? expression : `linearToOutputTexel(${expression})`;

	function SceneLighting()
	{
		this.addInput("base color", "vec4");
		this.addInput("normal", "vec3");
		this.addInput("metallic", "float");
		this.addInput("roughness", "float");
		this.addInput("emissive", "vec3");
		this.addInput("occlusion", "float");
		this.addOutput("color", "vec4");
		this.properties = {metallic: 0, roughness: 0.5, color_space: "sRGB"};
		this.addWidget("number", "metallic", 0, null, {property: "metallic", min: 0, max: 1, step: 0.05});
		this.addWidget("number", "roughness", 0.5, null, {property: "roughness", min: 0, max: 1, step: 0.05});
		this.addWidget("combo", "color space", "sRGB", null, {property: "color_space", values: colorSpaces});
	}
	SceneLighting.title = "Scene Lighting";
	SceneLighting.desc = "Shade with the scene's ambient, hemisphere, directional, point and spot lights and receive their shadows. " +
		"Normal is in view space, like the Normal Map output. In sRGB mode colors are decoded before lighting and the result is encoded for display.";
	SceneLighting.prototype.onGetCode = function(context)
	{
		if (!context.materialSurface || !connected(this)) return;
		sceneStage(this, context);
		const output = shaders.getOutputLinkID(this, 0);
		const p = this.properties;
		const base = input(this, 0, "vec4", "vec4(1.0)");
		const normalLink = shaders.getInputLinkID(this, 1);
		// Like three.js materials, flip the interpolated normal on back faces of double-sided meshes.
		const normal = normalLink ? `vec3 normal = normalize(${cast(normalLink, this.getInputData(1), "vec3")});` : `vec3 normal = normalize(lg_view_normal);
	#ifdef DOUBLE_SIDED
		normal *= gl_FrontFacing ? 1.0 : -1.0;
	#endif`;
		const metallic = input(this, 2, "float", floatLiteral(p.metallic, 0));
		const roughness = input(this, 3, "float", floatLiteral(p.roughness, 0.5));
		const emissive = input(this, 4, "vec3", "vec3(0.0)");
		const occlusion = input(this, 5, "float", "1.0");
		context.sceneLighting = true;
		functionCode(context, "lgSceneLighting", sceneLightingCode, {fs: true});
		context.addCode("code", `vec4 ${output};
{
	vec4 lgBase = ${decode(this, `(${base})`)};
	float lgMetal = clamp(${metallic}, 0.0, 1.0);
	LgSceneSurface material;
	material.diffuseColor = lgBase.rgb * (1.0 - lgMetal);
	material.specularColor = mix(vec3(0.04), lgBase.rgb, lgMetal);
	material.roughness = clamp(${roughness}, 0.045, 1.0);
	${normal}
	vec3 vViewPosition = -lg_view_pos;
	ReflectedLight reflectedLight = ReflectedLight(vec3(0.0), vec3(0.0), vec3(0.0), vec3(0.0));
	#include <lights_fragment_begin>
	#include <lights_fragment_end>
	vec3 lgEmissive = ${decode(this, `vec4(${emissive}, 1.0)`)}.rgb;
	vec3 lgRadiance = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * clamp(${occlusion}, 0.0, 1.0) +
		reflectedLight.directSpecular + reflectedLight.indirectSpecular + lgEmissive;
	${output} = ${encode(this, "vec4(lgRadiance, lgBase.a)")};
}`, {fs: true});
		this.setOutputData(0, "vec4");
	};

	function SceneFog()
	{
		this.addInput("color", "vec4");
		this.addOutput("color", "vec4");
		this.addOutput("factor", "float");
	}
	SceneFog.title = "Scene Fog";
	SceneFog.desc = "Blend a color toward the scene's linear or exponential fog by camera depth. Factor is 0 without fog.";
	SceneFog.prototype.onGetCode = function(context)
	{
		if (!context.materialSurface || !connected(this)) return;
		sceneStage(this, context);
		context.sceneFog = true;
		const color = input(this, 0, "vec4", "vec4(1.0)");
		const factor = shaders.getShaderNodeVarName(this, "fog");
		context.addCode("code", `float ${factor} = 0.0;
vec3 ${factor}_color = vec3(0.0);
#ifdef USE_FOG
	#ifdef FOG_EXP2
		${factor} = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
	#else
		${factor} = smoothstep(fogNear, fogFar, vFogDepth);
	#endif
	${factor}_color = linearToOutputTexel(vec4(fogColor, 1.0)).rgb;
#endif`, {fs: true});
		emit(this, context, 0, "vec4", `vec4(mix((${color}).rgb, ${factor}_color, ${factor}), (${color}).a)`);
		emit(this, context, 1, "float", factor);
	};

	shaders.registerShaderNode("lighting/fresnel", Fresnel);
	shaders.registerShaderNode("lighting/scene", SceneLighting);
	shaders.registerShaderNode("lighting/scene_fog", SceneFog);
	shaders.registerShaderNode("math/uv_transform", UVTransform);
	shaders.registerShaderNode("math/voronoi", Voronoi);
	shaders.registerShaderNode("math/fractal_noise", FractalNoise);
	shaders.registerShaderNode("math/hsv_adjust", HSVAdjust);
	shaders.registerShaderNode("texture/triplanar", Triplanar);
}

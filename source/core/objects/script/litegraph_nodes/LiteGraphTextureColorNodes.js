import {NearestFilter, NearestMipmapNearestFilter} from "three";
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {findGraphTexture} from "./LiteGraphShaderTextureNodes.js";
import {TexturePassNode, texture2D, white} from "./TextureShaderTarget.js";

const channelNames = ["R", "G", "B", "A"];
const lutFragment = LiteGraph.registered_node_types["texture/LUT"].pixel_shader
	.replace(/texture2D\(u_textureB,\s*(texPos[12])\)/g, "textureLod(u_textureB, $1, 0.0)");
const encodeFragment = LiteGraph.registered_node_types["texture/encode"].pixel_shader
	.replace("void main() {", `uniform bool u_filter_atlas;
vec4 sampleAtlas(vec2 uv) {
	ivec2 size = textureSize(u_textureB, 0);
	ivec2 edge = size - 1;
	vec2 point = uv * vec2(size);
	if (!u_filter_atlas) return texelFetch(u_textureB, clamp(ivec2(floor(point)), ivec2(0), edge), 0);
	point -= 0.5;
	ivec2 i = ivec2(floor(point));
	vec2 f = fract(point);
	vec4 a = texelFetch(u_textureB, clamp(i, ivec2(0), edge), 0);
	vec4 b = texelFetch(u_textureB, clamp(i + ivec2(1, 0), ivec2(0), edge), 0);
	vec4 c = texelFetch(u_textureB, clamp(i + ivec2(0, 1), ivec2(0), edge), 0);
	vec4 d = texelFetch(u_textureB, clamp(i + ivec2(1), ivec2(0), edge), 0);
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {`)
	.replace(/texture2D\(\s*u_textureB\s*,\s*simbol_uv\s*\)/, "sampleAtlas(simbol_uv)");

function number(value, fallback)
{
	return Number.isFinite(value) ? value : fallback;
}

function components(value, fallback)
{
	const array = value && typeof value.toArray === "function" ? value.toArray() : value;
	return fallback.map((component, i) => number(array && array[i], component));
}

function componentWidgets(node, property, names)
{
	return names.map((label, i) => node.addWidget("number", label, node.properties[property][i], (value) =>
	{
		const next = components(node.properties[property], names.map(() => 0));
		next[i] = value;
		node.setProperty(property, next);
	}, {step: 0.01, precision: 3}));
}

class SolidTexture extends TexturePassNode
{
	static get title() {return "Color Texture";}
	static get desc() {return "Generate a one-pixel RGBA texture.";}

	constructor()
	{
		super();
		this.addOutput("Texture", "texture");
		this.properties = {color: [0, 0, 0, 0], precision: 2};
		this.colorWidgets = componentWidgets(this, "color", channelNames);
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: {"Byte": 2, "Half float": 4}});
		this.createMaterial("uniform vec4 u_color; void main() { gl_FragColor = u_color; }", {u_color: [0, 0, 0, 0]});
	}

	onPropertyChanged(name)
	{
		if (name !== "color") return;
		const value = components(this.properties.color, [0, 0, 0, 0]);
		this.colorWidgets.forEach((widget, i) => {widget.value = value[i];});
	}

	onGetInputs()
	{
		return [["RGB", "vec3"], ["RGBA", "vec4"], ...channelNames.map((name) => [name, "number"])];
	}

	onExecute()
	{
		const renderer = this.isOutputConnected(0) && this.getRenderer();
		if (!renderer) return;
		let color = components(this.properties.color, [0, 0, 0, 0]);
		for (let i = 0; i < (this.inputs || []).length; i++)
		{
			const {name} = this.inputs[i];
			const data = this.getInputData(i);
			if (name === "RGB" || name === "RGBA") color = components(data, color);
			else if (channelNames.includes(name)) color[channelNames.indexOf(name)] = number(data, color[channelNames.indexOf(name)]);
		}
		this.material.uniforms.u_color.value = color;
		this.draw(renderer, null, {size: [1, 1]});
	}
}

class GradientTexture extends TexturePassNode
{
	static get title() {return "Gradient Texture";}
	static get desc() {return "Render a two-color ramp at the chosen angle and scale.";}

	constructor()
	{
		super();
		this.addInput("A", "color");
		this.addInput("B", "color");
		this.addOutput("Texture", "texture");
		this.properties = {angle: 0, scale: 1, A: [0, 0, 0], B: [1, 1, 1], texture_size: 32};
		this.addWidget("number", "angle", 0, null, {property: "angle", step: 1});
		this.addWidget("number", "scale", 1, null, {property: "scale", step: 0.01});
		this.addWidget("number", "size", 32, null, {property: "texture_size", min: 1, precision: 0});
		this.colors = {
			A: componentWidgets(this, "A", ["A red", "A green", "A blue"]),
			B: componentWidgets(this, "B", ["B red", "B green", "B blue"])
		};
		this.createMaterial(`varying vec2 v_coord;
uniform float u_angle, u_scale;
uniform vec3 u_a, u_b;
void main() {
	vec2 p = u_scale * (v_coord - vec2(0.5));
	float t = clamp(dot(p, vec2(cos(u_angle), -sin(u_angle))) + 0.5, 0.0, 1.0);
	gl_FragColor = vec4(mix(u_a, u_b, t), 1.0);
}`, {u_angle: 0, u_scale: 1, u_a: [0, 0, 0], u_b: [1, 1, 1]});
	}

	onGetInputs() {return [["angle", "number"], ["scale", "number"]];}

	onPropertyChanged(name)
	{
		if (!Object.hasOwn(this.colors, name)) return;
		const value = components(this.properties[name], name === "A" ? [0, 0, 0] : [1, 1, 1]);
		this.colors[name].forEach((widget, i) => {widget.value = value[i];});
	}

	onExecute()
	{
		const renderer = this.isOutputConnected(0) && this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.u_angle.value = number(this.getInputData(this.findInputSlot("angle")), number(this.properties.angle, 0)) * Math.PI / 180;
		uniforms.u_scale.value = number(this.getInputData(this.findInputSlot("scale")), number(this.properties.scale, 1));
		uniforms.u_a.value = components(this.getInputData(0), components(this.properties.A, [0, 0, 0]));
		uniforms.u_b.value = components(this.getInputData(1), components(this.properties.B, [1, 1, 1]));
		const size = Math.max(1, number(this.properties.texture_size, 32));
		this.draw(renderer, null, {size: [size, size]});
	}
}

class MixTexture extends TexturePassNode
{
	static get title() {return "Texture Mix";}
	static get desc() {return "Blend two textures with a scalar or an RGBA mask.";}

	constructor()
	{
		super();
		this.addInput("A", "texture");
		this.addInput("B", "texture");
		this.addInput("Mixer", "texture");
		this.addOutput("Texture", "texture");
		this.properties = {factor: 0.5, size_from_biggest: true, invert: false, precision: 2};
		this.addWidget("number", "factor", 0.5, null, {property: "factor", step: 0.01});
		this.addWidget("toggle", "invert", false, null, {property: "invert"});
		this.addWidget("toggle", "size from widest", true, null, {property: "size_from_biggest"});
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D u_a, u_b, u_mask;
uniform bool u_has_mask;
uniform float u_factor;
void main() {
	vec4 f = u_has_mask ? texture2D(u_mask, v_coord) : vec4(u_factor);
	gl_FragColor = mix(texture2D(u_a, v_coord), texture2D(u_b, v_coord), f);
}`, {u_a: white, u_b: white, u_mask: white, u_has_mask: false, u_factor: 0.5});
	}

	onGetInputs() {return [["factor", "number"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const a = texture2D(this.getInputData(0));
		const b = texture2D(this.getInputData(1));
		if (this.properties.precision === 1 || !a || !b)
		{
			this.setOutputData(0, this.properties.precision === 1 ? a : null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const mask = texture2D(this.getInputData(2));
		const {uniforms} = this.material;
		uniforms.u_a.value = this.properties.invert ? b : a;
		uniforms.u_b.value = this.properties.invert ? a : b;
		uniforms.u_mask.value = mask || white;
		uniforms.u_has_mask.value = Boolean(mask);
		uniforms.u_factor.value = number(this.getInputData(this.findInputSlot("factor")), number(this.properties.factor, 0.5));
		const targetSource = this.properties.size_from_biggest && b.image && a.image && b.image.width > a.image.width ? b : a;
		this.draw(renderer, targetSource);
	}
}

class ExposureTexture extends TexturePassNode
{
	static get title() {return "Texture Exposure";}
	static get desc() {return "Multiply the RGB channels by an exposure gain.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("exp", "number");
		this.addOutput("out", "texture");
		this.properties = {exposition: 1, precision: 3};
		this.addWidget("number", "exposure", 1, null, {property: "exposition", min: 0, step: 0.01});
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D u_texture;
uniform float u_gain;
void main() {
	vec4 color = texture2D(u_texture, v_coord);
	gl_FragColor = vec4(color.rgb * u_gain, color.a);
}`, {u_texture: white, u_gain: 1});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (!source || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.material.uniforms.u_texture.value = source;
		this.material.uniforms.u_gain.value = number(this.getInputData(1), number(this.properties.exposition, 1));
		this.draw(renderer, source);
	}
}

class LUTTexture extends TexturePassNode
{
	static get title() {return "Texture LUT";}
	static get desc() {return "Grade an RGBA texture using a 512×512 lookup atlas.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("LUT", "texture");
		this.addInput("Intensity", "number");
		this.addOutput("", "texture");
		this.properties = {enabled: true, intensity: 1, precision: 2, texture: null};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("number", "intensity", 1, null, {property: "intensity", step: 0.01});
		this.addWidget("text", "LUT asset", "", null, {property: "texture"});
		this.precisionWidget();
		this.createMaterial(lutFragment, {u_texture: white, u_textureB: white, u_amount: 1});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const {program} = scriptContext(this);
		const lut = texture2D(this.getInputData(1)) || texture2D(findGraphTexture(program, this.properties.texture));
		if (!source || !lut || this.properties.enabled === false || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.u_texture.value = source;
		uniforms.u_textureB.value = lut;
		uniforms.u_amount.value = number(this.getInputData(2), number(this.properties.intensity, 1));
		this.draw(renderer, source);
	}
}

class ToneMapTexture extends TexturePassNode
{
	static get title() {return "Texture Tone Mapping";}
	static get desc() {return "Apply luminance-based tone mapping with a white point and gamma.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("avg", "number,texture");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, scale: 1, gamma: 1, average_lum: 1, lum_white: 1, precision: 3};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		for (const [label, property] of [["scale", "scale"], ["gamma", "gamma"], ["average luminance", "average_lum"], ["white luminance", "lum_white"]])
		{
			this.addWidget("number", label, 1, null, {property, min: 0, step: 0.01});
		}
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D u_texture, u_average_texture;
uniform bool u_use_average;
uniform float u_average, u_scale, u_white_squared, u_inverse_gamma;
void main() {
	vec4 color = texture2D(u_texture, v_coord);
	float average = u_use_average ? dot(texture2D(u_average_texture, vec2(0.5)).rgb, vec3(1.0 / 3.0)) : u_average;
	float luminance = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
	float exposure = u_scale / max(average, 0.000001);
	float L = exposure * luminance;
	vec3 scaled = color.rgb * exposure * (1.0 + L / u_white_squared) / max(1.0 + L, 0.000001);
	gl_FragColor = vec4(pow(max(scaled, vec3(0.001)), vec3(u_inverse_gamma)), color.a);
}`, {u_texture: white, u_average_texture: white, u_use_average: false, u_average: 1, u_scale: 1,
			u_white_squared: 1, u_inverse_gamma: 1});
	}

	onGetInputs() {return [["enabled", "boolean"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const connectedEnabled = this.getInputData(this.findInputSlot("enabled"));
		const enabled = connectedEnabled == null ? this.properties.enabled : connectedEnabled;
		if (!source || enabled === false || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const average = this.getInputData(1);
		const averageTexture = texture2D(average);
		const {uniforms} = this.material;
		uniforms.u_texture.value = source;
		uniforms.u_average_texture.value = averageTexture || white;
		uniforms.u_use_average.value = Boolean(averageTexture);
		uniforms.u_average.value = number(average, number(this.properties.average_lum, 1));
		uniforms.u_scale.value = number(this.properties.scale, 1);
		uniforms.u_white_squared.value = Math.max(number(this.properties.lum_white, 1) ** 2, 0.000001);
		uniforms.u_inverse_gamma.value = 1 / Math.max(number(this.properties.gamma, 1), 0.000001);
		this.draw(renderer, source);
	}
}

class TextureMatte extends TexturePassNode
{
	static get title() {return "Matte";}
	static get desc() {return "Replace alpha with a soft mask based on the selected key color.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addOutput("out", "texture");
		this.properties = {key_color: [0, 1, 0], threshold: 0.8, slope: 0.2, precision: 2};
		this.keyWidgets = componentWidgets(this, "key_color", channelNames.slice(0, 3));
		this.addWidget("number", "threshold", 0.8, null, {property: "threshold", min: 0, max: 2, step: 0.01});
		this.addWidget("number", "slope", 0.2, null, {property: "slope", min: 0, max: 1, step: 0.01});
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
uniform vec3 keyColor;
uniform float threshold, slope;
vec3 direction(vec3 color) {
	return color / max(length(color), 0.000001);
}
void main() {
	vec3 color = texture2D(source, v_coord).rgb;
	float diff = distance(direction(color), direction(keyColor));
	float edge = threshold * (1.0 - slope);
	float alpha = edge < threshold ? smoothstep(edge, threshold, diff) : step(threshold, diff);
	gl_FragColor = vec4(color, alpha);
}`, {source: null, keyColor: [0, 1, 0], threshold: 0.8, slope: 0.2});
	}

	onPropertyChanged(name)
	{
		if (name !== "key_color") return;
		const key = components(this.properties.key_color, [0, 1, 0]);
		this.keyWidgets.forEach((widget, i) => {widget.value = key[i];});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (!source || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.source.value = source;
		uniforms.keyColor.value = components(this.properties.key_color, [0, 1, 0]);
		uniforms.threshold.value = number(this.properties.threshold, 0.8);
		uniforms.slope.value = number(this.properties.slope, 0.2);
		this.draw(renderer, source);
	}
}

class TextureEncode extends TexturePassNode
{
	static get title() {return "Texture Encode";}
	static get desc() {return "Replace image blocks with tiles from an atlas, selected by source brightness.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("Atlas", "texture");
		this.addOutput("", "texture");
		this.properties = {enabled: true, num_row_symbols: 4, symbol_size: 16, brightness: 1, colorize: false, filter: false,
			invert: false, precision: 2, generate_mipmaps: false, texture: null};
		for (const [label, property] of [["enabled", "enabled"], ["colorize", "colorize"], ["filter atlas", "filter"],
			["invert", "invert"], ["mipmaps", "generate_mipmaps"]])
		{
			this.addWidget("toggle", label, this.properties[property], null, {property});
		}
		this.addWidget("number", "symbols per row", 4, null, {property: "num_row_symbols", min: 1, step: 1, precision: 0});
		this.addWidget("number", "symbol size", 16, null, {property: "symbol_size", min: 1, step: 1, precision: 0});
		this.addWidget("number", "brightness", 1, null, {property: "brightness", min: 0, step: 0.05});
		this.addWidget("text", "atlas asset", "", null, {property: "texture"});
		this.precisionWidget();
		this.createMaterial(encodeFragment, {u_texture: null, u_textureB: null, u_row_simbols: 4, u_symbol_size: 16,
			u_brightness: 1, u_invert: 0, u_colorize: 0, u_res: [1, 1], u_filter_atlas: false});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (!source || this.properties.enabled === false || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const {program} = scriptContext(this);
		const atlas = texture2D(this.getInputData(1)) ||
			texture2D(findGraphTexture(program, this.properties.texture));
		if (!atlas)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		const mipmaps = Boolean(this.properties.generate_mipmaps);
		this.resizeTarget(renderer, source, {mipmaps});
		const {texture, width, height} = this.target;
		texture.magFilter = NearestFilter;
		texture.minFilter = mipmaps ? NearestMipmapNearestFilter : NearestFilter;
		uniforms.u_texture.value = source;
		uniforms.u_textureB.value = atlas;
		uniforms.u_row_simbols.value = Math.max(1, Math.floor(number(this.properties.num_row_symbols, 4)));
		uniforms.u_symbol_size.value = Math.max(1, number(this.properties.symbol_size, 16));
		uniforms.u_brightness.value = number(this.properties.brightness, 1);
		uniforms.u_invert.value = this.properties.invert ? 1 : 0;
		uniforms.u_colorize.value = this.properties.colorize ? 1 : 0;
		uniforms.u_filter_atlas.value = Boolean(this.properties.filter);
		uniforms.u_res.value = [width, height];
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, texture);
	}
}

registerNunuNode("texture/color", SolidTexture, {category: "Materials", accepts: "Program", effect: "render"});
registerNunuNode("texture/gradient", GradientTexture, {category: "Materials", accepts: "Program", effect: "render"});
registerNunuNode("texture/mix", MixTexture, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/exposition", ExposureTexture, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/LUT", LUTTexture, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/tonemapping", ToneMapTexture, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/matte", TextureMatte, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/encode", TextureEncode, {category: "Materials", accepts: "Texture", effect: "render"});

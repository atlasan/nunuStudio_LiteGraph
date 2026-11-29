import {DataTexture, RepeatWrapping, Vector2} from "three";
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, pairWidgets, texture2D, vectorPair} from "./TextureShaderTarget.js";

function finite(value, fallback)
{
	return Number.isFinite(value) ? value : fallback;
}

const lensFragment = LiteGraph.registered_node_types["texture/lensfx"].pixel_shader;
const cameraLensFragment = LiteGraph.registered_node_types["fx/lens"].pixel_shader;
const vignetteFragment = LiteGraph.registered_node_types["fx/vigneting"].pixel_shader;
const genericEffects = {
	halftone: {label: "Halftone", controls: ["Angle × π", "Frequency"]},
	pixelate: {label: "Pixelate", controls: ["Columns", "Rows"]},
	lowpalette: {label: "Reduce Palette", controls: ["Levels"]},
	noise: {label: "Film Grain", controls: ["Amount"]},
	gamma: {label: "Gamma", controls: ["Gamma"]}
};
const genericShaders = Object.fromEntries(Object.keys(genericEffects).map((mode) =>
	[mode, LiteGraph.registered_node_types["fx/generic"]["pixel_shader_" + mode]]));
let grainTexture;

function filmGrainTexture()
{
	if (grainTexture) return grainTexture;
	const pixels = new Uint8Array(512 * 512 * 4);
	for (let i = 0; i < pixels.length; i++) pixels[i] = Math.random() * 255;
	grainTexture = new DataTexture(pixels, 512, 512);
	grainTexture.wrapS = grainTexture.wrapT = RepeatWrapping;
	grainTexture.flipY = true; // Match the legacy LiteGL memory upload.
	grainTexture.needsUpdate = true;
	return grainTexture;
}

class TextureLensFX extends TexturePassNode
{
	static get title() {return "Lens FX";}
	static get desc() {return "Apply barrel distortion and chromatic aberration to a texture.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("f", "number");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, factor: 1, precision: 3};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("number", "factor", 1, null, {property: "factor", step: 0.05});
		this.precisionWidget();
		this.createMaterial(lensFragment, {u_texture: null, u_factor: 1});
	}

	onGetInputs() {return [["enabled", "boolean"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const enabled = this.getInputData(this.findInputSlot("enabled")) ?? this.properties.enabled;
		if (!source || enabled === false || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.material.uniforms.u_texture.value = source;
		this.material.uniforms.u_factor.value = finite(this.getInputData(1), finite(this.properties.factor, 1));
		this.draw(renderer, source);
	}
}

class CameraLens extends TexturePassNode
{
	static get title() {return "Camera Lens";}
	static get desc() {return "Distort the image, separate color channels, and soften the edges of mipmapped textures.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("Aberration", "number");
		this.addInput("Distortion", "number");
		this.addInput("Blur", "number");
		this.addOutput("Texture", "texture");
		this.properties = {aberration: 1, distortion: 1, blur: 1, precision: 2};
		for (const property of ["aberration", "distortion", "blur"])
		{
			this.addWidget("number", property, 1, null, {property, step: 0.05});
		}
		this.precisionWidget();
		this.createMaterial(cameraLensFragment,
			{u_texture: null, u_aberration: 1, u_distortion: 1, u_blur: 1});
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
		uniforms.u_texture.value = source;
		uniforms.u_aberration.value = finite(this.getInputData(1), finite(this.properties.aberration, 1));
		uniforms.u_distortion.value = finite(this.getInputData(2), finite(this.properties.distortion, 1));
		uniforms.u_blur.value = finite(this.getInputData(3), finite(this.properties.blur, 1));
		this.draw(renderer, source, {precision: this.properties.precision === 5 ? 2 : this.properties.precision});
	}
}

class Vignette extends TexturePassNode
{
	static get title() {return "Vignette";}
	static get desc() {return "Fade the image toward the corners or invert the fade to darken the center.";}

	constructor()
	{
		super();
		this.addInput("Tex.", "texture");
		this.addInput("intensity", "number");
		this.addOutput("Texture", "texture");
		this.properties = {intensity: 1, invert: false, precision: 2};
		this.addWidget("number", "intensity", 1, null, {property: "intensity", step: 0.05});
		this.addWidget("toggle", "invert", false, null, {property: "invert"});
		this.precisionWidget();
		this.createMaterial(vignetteFragment,
			{u_texture: null, u_intensity: 1, u_invert: 0});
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
		uniforms.u_texture.value = source;
		uniforms.u_intensity.value = finite(this.getInputData(1), finite(this.properties.intensity, 1));
		uniforms.u_invert.value = this.properties.invert ? 1 : 0;
		this.draw(renderer, source, {precision: this.properties.precision === 5 ? 2 : this.properties.precision});
	}
}

class GenericFX extends TexturePassNode
{
	static get title() {return "Texture Effects";}
	static get desc() {return "Apply halftone, pixelation, palette reduction, film grain, or gamma.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("value1", "number");
		this.addInput("value2", "number");
		this.addOutput("Texture", "texture");
		this.properties = {fx: "halftone", value1: 1, value2: 1, precision: 2};
		const values = Object.fromEntries(Object.entries(genericEffects).map(([mode, {label}]) => [mode, label]));
		this.addWidget("combo", "effect", "halftone", null, {property: "fx", values});
		this.controls = ["value1", "value2"].map((property) => this.addWidget("number", property, 1, null, {property, step: 0.05}));
		this.precisionWidget();
		this.createMaterial(genericShaders.halftone, {u_texture: null, u_noise: null, u_size: [1, 1],
			u_rand: [0, 0], u_value1: 1, u_value2: 1});
		this.updateControls();
	}

	updateControls()
	{
		const mode = this.properties.fx;
		const labels = Object.hasOwn(genericEffects, mode) ? genericEffects[mode].controls : [];
		this.controls.forEach((widget, i) =>
		{
			widget.label = labels[i] || "Unused";
			widget.disabled = i >= labels.length;
		});
	}

	onPropertyChanged(name) {if (name === "fx") this.updateControls();}
	onConfigure() {this.updateControls();}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const {fx, precision, value1, value2} = this.properties;
		if (!source || !source.image || precision === 1 || !Object.hasOwn(genericShaders, fx))
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const material = this.material;
		if (material.fragmentShader !== genericShaders[fx])
		{
			material.fragmentShader = genericShaders[fx];
			material.needsUpdate = true;
		}
		const {uniforms} = material;
		uniforms.u_texture.value = source;
		uniforms.u_size.value = [source.image.width, source.image.height];
		const primary = finite(this.getInputData(1), finite(value1, 1));
		const secondary = finite(this.getInputData(2), finite(value2, 1));
		uniforms.u_value1.value = fx === "halftone" || fx === "noise" ? primary : primary || 1;
		uniforms.u_value2.value = fx === "pixelate" ? secondary || 1 : secondary;
		if (fx === "noise")
		{
			uniforms.u_noise.value = filmGrainTexture();
			uniforms.u_rand.value = [Math.random(), Math.random()];
		}
		this.draw(renderer, source, {precision: precision === 5 ? 2 : precision});
	}
}

class TextureKuwahara extends TexturePassNode
{
	static get title() {return "Kuwahara Filter";}
	static get desc() {return "Smooth color inside regions while retaining strong edges.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("Filtered", "texture");
		this.properties = {intensity: 1, radius: 5, precision: 2};
		this.addWidget("number", "radius", 5, null, {property: "radius", min: 0, max: 10, step: 1, precision: 0});
		this.addWidget("number", "intensity", 1, null, {property: "intensity", min: 0, max: 1, step: 0.05});
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
uniform int radius;
uniform float intensity;
void main() {
	vec2 stepUV = 1.0 / vec2(textureSize(source, 0));
	vec3 original = texture2D(source, v_coord).rgb;
	vec3 best = original;
	float lowestVariance = 1e20;
	float count = float((radius + 1) * (radius + 1));
	for (int q = 0; q < 4; q++) {
		ivec2 offset = ivec2((q == 0 || q == 3) ? -radius : 0, q < 2 ? -radius : 0);
		vec3 sum = vec3(0.0), squares = vec3(0.0);
		for (int y = 0; y <= radius; y++) {
			for (int x = 0; x <= radius; x++) {
				vec3 c = texture2D(source, v_coord + vec2(offset + ivec2(x, y)) * stepUV).rgb;
				sum += c;
				squares += c * c;
			}
		}
		vec3 mean = sum / count;
		float variance = dot(abs(squares / count - mean * mean), vec3(1.0));
		if (variance < lowestVariance) {
			best = mean;
			lowestVariance = variance;
		}
	}
	gl_FragColor = vec4(mix(original, best, intensity), 1.0);
}`, {source: null, radius: 5, intensity: 1});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const radius = Math.max(0, Math.min(10, Math.floor(finite(this.properties.radius, 5))));
		if (!source || radius === 0)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.source.value = source;
		uniforms.radius.value = radius;
		uniforms.intensity.value = Math.max(0, Math.min(1, finite(this.properties.intensity, 1)));
		this.draw(renderer, source);
	}
}

class TextureEdges extends TexturePassNode
{
	static get title() {return "Edges";}
	static get desc() {return "Detect color changes between adjacent texels while preserving the source alpha.";}

	constructor()
	{
		super();
		this.addInput("Tex.", "texture");
		this.addOutput("Edges", "texture");
		this.properties = {invert: true, threshold: false, factor: 1, precision: 2};
		this.addWidget("toggle", "invert", true, null, {property: "invert"});
		this.addWidget("toggle", "threshold", false, null, {property: "threshold"});
		this.addWidget("number", "factor", 1, null, {property: "factor", step: 0.1});
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
uniform vec2 texel;
uniform float factor;
uniform bool invert, threshold;
void main() {
	vec4 center = texture2D(source, v_coord);
	vec2 dx = vec2(texel.x, 0.0);
	vec2 dy = vec2(0.0, texel.y);
	vec3 diff = abs(center.rgb - texture2D(source, v_coord + dx).rgb)
		+ abs(center.rgb - texture2D(source, v_coord - dx).rgb)
		+ abs(center.rgb - texture2D(source, v_coord + dy).rgb)
		+ abs(center.rgb - texture2D(source, v_coord - dy).rgb);
	diff *= factor;
	if (invert) diff = 1.0 - diff;
	if (threshold) diff = mix(vec3(0.0), vec3(1.0), greaterThan(diff, vec3(0.5)));
	gl_FragColor = vec4(diff, center.a);
}`, {source: null, texel: new Vector2(), invert: true, threshold: false, factor: 1});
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
		const {width, height} = source.image;
		uniforms.source.value = source;
		uniforms.texel.value.set(1 / width, 1 / height);
		uniforms.invert.value = Boolean(this.properties.invert);
		uniforms.threshold.value = Boolean(this.properties.threshold);
		uniforms.factor.value = finite(this.properties.factor, 1);
		this.draw(renderer, source);
	}
}

class TextureBlur extends TexturePassNode
{
	static get title() {return "Blur";}
	static get desc() {return "Apply a separable nine-tap blur with progressively wider passes.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("Iterations", "number");
		this.addInput("Intensity", "number");
		this.addOutput("Blurred", "texture");
		this.properties = {intensity: 1, iterations: 1, preserve_aspect: false, scale: [1, 1], precision: 2};
		this.addWidget("number", "iterations", 1, null, {property: "iterations", min: 0, max: 20, step: 1, precision: 0});
		this.addWidget("number", "intensity", 1, null, {property: "intensity", step: 0.1});
		this.addWidget("toggle", "preserve aspect", false, null, {property: "preserve_aspect"});
		this.scaleWidgets = pairWidgets(this, "scale", ["scale X", "scale Y"], {step: 0.1});
		this.precisionWidget();
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
uniform vec2 offset;
uniform float intensity;
void main() {
	vec4 sum = texture2D(source, v_coord) * 0.16;
	sum += (texture2D(source, v_coord - offset) + texture2D(source, v_coord + offset)) * 0.15;
	sum += (texture2D(source, v_coord - 2.0 * offset) + texture2D(source, v_coord + 2.0 * offset)) * 0.12;
	sum += (texture2D(source, v_coord - 3.0 * offset) + texture2D(source, v_coord + 3.0 * offset)) * 0.09;
	sum += (texture2D(source, v_coord - 4.0 * offset) + texture2D(source, v_coord + 4.0 * offset)) * 0.05;
	gl_FragColor = sum * (intensity / 0.98);
}`, {source: null, offset: new Vector2(), intensity: 1});
	}

	onPropertyChanged(name)
	{
		if (name !== "scale") return;
		const scale = vectorPair(this.properties.scale, [1, 1]);
		this.scaleWidgets.forEach((widget, i) => {widget.value = scale[i];});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const iterations = Math.floor(finite(this.getInputData(1), finite(this.properties.iterations, 1)));
		if (!source || this.properties.precision === 1 || iterations <= 0)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.resizeTarget(renderer, source);
		this.scratch = this.allocateTarget(renderer, source, this.scratch);
		const {width, height} = this.target;
		const aspect = this.properties.preserve_aspect ? this.drawSize.y / Math.max(1, this.drawSize.x) : 1;
		const [x, y] = vectorPair(this.properties.scale, [1, 1]);
		const {uniforms} = this.material;
		uniforms.intensity.value = finite(this.getInputData(2), finite(this.properties.intensity, 1));
		for (let pass = 1; pass <= Math.min(iterations, 20); pass++)
		{
			uniforms.source.value = pass === 1 ? source : this.target.texture;
			uniforms.offset.value.set(0, pass * y / height);
			this.renderTarget(renderer, this.material, this.scratch);
			uniforms.source.value = this.scratch.texture;
			uniforms.offset.value.set(pass * aspect * x / width, 0);
			this.renderTarget(renderer, this.material);
		}
		this.setOutputData(0, this.target.texture);
	}

	onStop()
	{
		if (this.scratch) this.scratch.dispose();
		this.scratch = null;
		super.onStop();
	}
}

class TextureXDoG extends TexturePassNode
{
	static get title() {return "XDoG Ink Filter";}
	static get desc() {return "Turn the source red channel into a grayscale ink image using an extended difference of Gaussians.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("Filtered", "texture");
		this.properties = {sigma: 1.4, k: 1.6, p: 21.7, epsilon: 79, phi: 0.017, precision: 2};
		for (const [label, property, step, min] of [
			["sigma", "sigma", 0.1, 0.05], ["scale ratio", "k", 0.1, 0.05],
			["edge strength", "p", 0.1, 0], ["threshold", "epsilon", 1, 0], ["steepness", "phi", 0.001, 0]
		])
		{
			this.addWidget("number", label, this.properties[property], null, {property, step, min, precision: 3});
		}
		this.createMaterial(`precision highp float;
uniform sampler2D src;
uniform float cvsWidth, cvsHeight;
uniform float sigma, k, p, epsilon, phi;

void main() {
    float narrow = max(sigma, 0.05);
    float wide = max(narrow * k, 0.05);
    vec2 widths = vec2(narrow, wide);
    vec2 denominator = 2.0 * widths * widths;
    int radius = int(clamp(ceil(wide), 1.0, 10.0));
    int diameter = 2 * radius + 1;
    vec2 texel = 1.0 / vec2(cvsWidth, cvsHeight);
    vec2 sum = vec2(0.0);
    vec2 weights = vec2(0.0);

    // Include the extra edge tap used by the original LiteGraph shader.
    for (int tap = 0; tap <= 441; tap++) {
        if (tap > diameter * diameter) break;
        int row = tap / diameter;
        vec2 offset = vec2(row - radius, tap - row * diameter - radius);
        vec2 weight = exp(-dot(offset, offset) / denominator);
        float value = texture2D(src, (gl_FragCoord.xy + offset) * texel).r;
        sum += weight * value;
        weights += weight;
    }

    vec2 mean = sum / weights;
    float difference = 100.0 * ((1.0 + p) * mean.x - p * mean.y);
    float ramp = exp(clamp(2.0 * max(phi, 0.0) * (difference - epsilon), -80.0, 0.0));
    gl_FragColor = vec4(vec3(2.0 * ramp / (1.0 + ramp)), 1.0);
}`, {
			src: null, cvsWidth: 1, cvsHeight: 1, sigma: 1.4, k: 1.6, p: 21.7, epsilon: 79, phi: 0.017
		});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (!source)
		{
			this.setOutputData(0, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.resizeTarget(renderer, source);
		const {uniforms} = this.material;
		uniforms.src.value = source;
		uniforms.cvsWidth.value = this.target.width;
		uniforms.cvsHeight.value = this.target.height;
		uniforms.sigma.value = finite(this.properties.sigma, 1.4);
		uniforms.k.value = finite(this.properties.k, 1.6);
		uniforms.p.value = finite(this.properties.p, 21.7);
		uniforms.epsilon.value = finite(this.properties.epsilon, 79);
		uniforms.phi.value = finite(this.properties.phi, 0.017);
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

registerNunuNode("texture/edges", TextureEdges, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/blur", TextureBlur, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/lensfx", TextureLensFX, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("fx/lens", CameraLens, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("fx/vigneting", Vignette, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("fx/generic", GenericFX, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/kuwahara", TextureKuwahara, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/xDoG", TextureXDoG, {category: "Materials", accepts: "Texture", effect: "render"});

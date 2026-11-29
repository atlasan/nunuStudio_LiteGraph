import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D, white} from "./TextureShaderTarget.js";

const controls = [
	["threshold", 0, {min: 0, step: 0.01}],
	["intensity", 1, {min: 0, step: 0.05}],
	["persistence", 0.99, {min: 0, max: 1, step: 0.01}],
	["iterations", 16, {min: 1, max: 16, step: 1, precision: 0}],
	["dirt_factor", 0.5, {min: 0, max: 1, step: 0.05}]
];
const passes = {threshold: 0, filter: 1, accumulate: 2, composite: 3, copy: 4};

class TextureGlow extends TexturePassNode
{
	static get title() {return "Glow";}
	static get desc() {return "Spread bright texels across a multiscale glow and composite it over the source.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("dirt", "texture");
		this.addOutput("out", "texture");
		this.addOutput("glow", "texture");
		this.properties = {enabled: true, intensity: 1, persistence: 0.99, iterations: 16, threshold: 0, scale: 1, dirt_factor: 0.5, precision: 2};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		for (const [name, value, options] of controls) this.addWidget("number", name, value, null, {property: name, ...options});
		this.addWidget("number", "scale", 1, null, {property: "scale", min: 0, step: 0.05});
		this.precisionWidget();
		this.down = [];
		this.up = [];
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source, baseTexture, dirt;
uniform vec2 sampleOffset;
uniform float threshold, factor, dirtFactor;
uniform int passMode;

vec4 sampleBox(vec2 uv) {
	vec4 s = texture2D(source, uv - sampleOffset) + texture2D(source, uv + vec2(sampleOffset.x, -sampleOffset.y))
		+ texture2D(source, uv + vec2(-sampleOffset.x, sampleOffset.y)) + texture2D(source, uv + sampleOffset);
	return s * 0.25;
}

void main() {
	if (passMode == 0) {
		gl_FragColor = max(texture2D(source, v_coord) - vec4(threshold), vec4(0.0));
	} else if (passMode == 4) {
		gl_FragColor = texture2D(source, v_coord);
	} else {
		vec4 value = sampleBox(v_coord);
		if (passMode == 3) value = mix(value, value * texture2D(dirt, v_coord), dirtFactor);
		gl_FragColor = factor * value;
		if (passMode == 2 || passMode == 3) gl_FragColor += texture2D(baseTexture, v_coord);
	}
}`, {source: null, baseTexture: null, dirt: white, sampleOffset: [0, 0], threshold: 0, factor: 1, dirtFactor: 0, passMode: 0});
	}

	onGetInputs() {return [["enabled", "boolean"], ...controls.map(([name]) => [name, "number"])];}
	onGetOutputs() {return [["average", "texture"]];}

	value(name)
	{
		const input = this.getInputData(this.findInputSlot(name));
		return input == null ? this.properties[name] : input;
	}

	renderPass(renderer, target, mode, source, {texel = [0, 0], factor = 1, base = white} = {})
	{
		const {uniforms} = this.material;
		uniforms.passMode.value = mode;
		uniforms.source.value = source;
		uniforms.baseTexture.value = base;
		uniforms.sampleOffset.value = texel;
		uniforms.factor.value = factor;
		this.renderTarget(renderer, this.material, target);
	}

	onExecute()
	{
		if (!this.isAnyOutputConnected()) return;
		const source = texture2D(this.getInputData(0));
		const image = source && source.image;
		if (!image || !(image.width > 0 && image.height > 0) || this.value("enabled") === false || this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			this.setOutputData(1, null);
			this.setOutputData(2, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.threshold.value = this.value("threshold");
		const intensity = this.value("intensity");
		const persistence = this.value("persistence");
		const scale = this.properties.scale;
		const iterations = Math.max(1, Math.min(16, Math.floor(this.value("iterations")) || 1));
		const fullSize = [image.width, image.height];
		const texel = (target, delta = 1) => [delta / target.width, delta / target.height];
		let current = this.down[0] = this.allocateTarget(renderer, source, this.down[0], {size: fullSize, precision: 2});
		this.renderPass(renderer, current, passes.threshold, source);

		let count = 1;
		for (; count < iterations; count++)
		{
			const width = Math.floor(current.width / 2);
			if (width < 2) break;
			const size = [width, Math.max(1, Math.floor(current.height / 2))];
			const target = this.down[count] = this.allocateTarget(renderer, source, this.down[count], {size, precision: 2});
			this.renderPass(renderer, target, passes.filter, current.texture, {texel: texel(current, scale)});
			current = target;
		}
		if (this.isOutputConnected(2))
		{
			this.average = this.allocateTarget(renderer, source, this.average, {size: [1, 1], precision: 2});
			this.renderPass(renderer, this.average, passes.filter, current.texture, {texel: texel(current), factor: intensity});
			this.setOutputData(2, this.average.texture);
		}

		let compositeTexel = texel(current, 0.5);
		for (let index = count - 2; index >= 0; index--)
		{
			const base = this.down[index];
			const target = this.up[index] = this.allocateTarget(renderer, source, this.up[index],
				{size: [base.width, base.height], precision: 2});
			compositeTexel = texel(current, 0.5);
			this.renderPass(renderer, target, passes.accumulate, current.texture,
				{texel: compositeTexel, factor: persistence, base: base.texture});
			current = target;
		}
		this.down.splice(count).forEach((target) => target.dispose());
		this.up.splice(count - 1).forEach((target) => target.dispose());

		if (this.isOutputConnected(1))
		{
			this.glow = this.allocateTarget(renderer, source, this.glow, {size: fullSize});
			this.renderPass(renderer, this.glow, passes.copy, current.texture);
			this.setOutputData(1, this.glow.texture);
		}
		if (this.isOutputConnected(0))
		{
			const dirt = texture2D(this.getInputData(1));
			uniforms.dirt.value = dirt || white;
			uniforms.dirtFactor.value = dirt ? this.value("dirt_factor") : 0;
			this.resizeTarget(renderer, source, {size: fullSize});
			this.renderPass(renderer, this.target, passes.composite, current.texture,
				{texel: compositeTexel, factor: intensity, base: source});
			this.setOutputData(0, this.target.texture);
		}
	}

	onStop()
	{
		for (const target of [...this.down, ...this.up, this.average, this.glow])
		{
			if (target) target.dispose();
		}
		this.down.length = this.up.length = 0;
		this.average = this.glow = null;
		this.setOutputData(1, null);
		this.setOutputData(2, null);
		super.onStop();
	}
}

registerNunuNode("texture/glow", TextureGlow, {category: "Materials", accepts: "Texture", effect: "render"});

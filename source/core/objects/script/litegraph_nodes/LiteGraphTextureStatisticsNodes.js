import {DataUtils, FloatType, HalfFloatType, UnsignedByteType, WebGLRenderTarget} from "three";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D, black} from "./TextureShaderTarget.js";

function number(value, fallback)
{
	return Number.isFinite(value) ? value : fallback;
}

class TextureAverage extends TexturePassNode
{
	static get title() {return "Texture Average";}
	static get desc() {return "Estimate the average RGBA and luminance of a 2D texture.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("tex", "texture");
		this.addOutput("avg", "vec4");
		this.addOutput("lum", "number");
		this.properties = {use_previous_frame: true, high_quality: false, precision: 2};
		this.addWidget("toggle", "previous frame", true, null, {property: "use_previous_frame"});
		this.addWidget("toggle", "high quality", false, null, {property: "high_quality"});
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
uniform int sampleMode;
void main() {
	if (sampleMode == 1) {
		gl_FragColor = textureLod(source, v_coord, 0.0);
		return;
	}
	if (sampleMode == 2) {
		gl_FragColor = textureLod(source, vec2(0.5), 9.0);
		return;
	}
	vec4 sum = vec4(0.0);
	for (int y = 0; y < 4; ++y)
		for (int x = 0; x < 8; ++x)
			sum += textureLod(source, (vec2(x, y) + 0.5) / vec2(8.0, 4.0), 0.0);
	gl_FragColor = sum / 32.0;
}`, {source: null, sampleMode: 0});
	}

	onExecute()
	{
		const connected = [0, 1, 2].map((slot) => this.isOutputConnected(slot));
		if (!connected.some(Boolean)) return;
		const source = texture2D(this.getInputData(0));
		if (!source)
		{
			this.resetSample();
			for (let i = 0; i < 3; i++) this.setOutputData(i, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const delayed = this.properties.use_previous_frame;
		const previous = delayed ? this.target : null;
		const previousPixel = delayed ? this.lastPixel : null;
		const current = this.allocateTarget(renderer, source, delayed ? this.back : this.target, {size: [1, 1]});
		this.target = current;
		if (delayed) this.back = previous;
		const {uniforms} = this.material;
		uniforms.source.value = source;
		uniforms.sampleMode.value = 0;
		if (this.properties.high_quality)
		{
			this.prefilter = this.allocateTarget(renderer, source, this.prefilter, {size: [512, 512], mipmaps: true});
			uniforms.sampleMode.value = 1;
			this.renderTarget(renderer, this.material, this.prefilter);
			uniforms.source.value = this.prefilter.texture;
			uniforms.sampleMode.value = 2;
		}
		this.renderTarget(renderer, this.material, current);
		this.setOutputData(0, (previous || current).texture);

		this.lastPixel = null;
		if (connected[1] || connected[2])
		{
			const type = current.texture.type;
			const pixel = type === FloatType ? new Float32Array(4) : type === HalfFloatType ? new Uint16Array(4) : new Uint8Array(4);
			renderer.readRenderTargetPixels(current, 0, 0, 1, 1, pixel);
			this.lastPixel = Float32Array.from(pixel, (value) =>
				type === FloatType ? value : type === HalfFloatType ? DataUtils.fromHalfFloat(value) : value / 255);
			const v = previousPixel || this.lastPixel;
			this.setOutputData(1, v);
			this.setOutputData(2, (v[0] + v[1] + v[2]) / 3);
		}
	}

	resetSample()
	{
		if (this.target) this.target.dispose();
		if (this.back) this.back.dispose();
		if (this.prefilter) this.prefilter.dispose();
		this.target = null;
		this.back = null;
		this.prefilter = null;
		this.lastPixel = null;
	}

	onStop()
	{
		this.resetSample();
		super.onStop();
		this.setOutputData(1, null);
		this.setOutputData(2, null);
	}
}

class TextureMinMax extends TexturePassNode
{
	static get title() {return "Texture Min/Max";}
	static get desc() {return "Measure the per-channel minimum, maximum, and average of a texture.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		for (const name of ["min", "max", "avg"]) this.addOutput(name, "vec4");
		this.chains = [[], [], []];
		this.values = this.chains.map(() => new Float32Array(4));
		this.createMaterial(`precision highp float;
uniform sampler2D source;
uniform vec2 sourceSize, originalSize;
uniform float span;
uniform int mode;

void main() {
	vec2 origin = floor(gl_FragCoord.xy) * 4.0;
	vec4 low = vec4(1.0e20);
	vec4 high = vec4(-1.0e20);
	vec4 sum = vec4(0.0);
	float count = 0.0;
	for (int y = 0; y < 4; ++y) {
		for (int x = 0; x < 4; ++x) {
			vec2 pixel = origin + vec2(float(x), float(y));
			if (any(greaterThanEqual(pixel, sourceSize))) continue;
			vec4 color = texelFetch(source, ivec2(pixel), 0);
			if (mode == 0) low = min(low, color);
			else if (mode == 1) high = max(high, color);
			else {
				// Edge tiles may represent fewer original pixels than full tiles.
				vec2 size = min(vec2(span), originalSize - pixel * span);
				float weight = size.x * size.y;
				sum += color * weight;
				count += weight;
			}
		}
	}
	gl_FragColor = mode == 0 ? low : (mode == 1 ? high : sum / max(count, 1.0));
}
`, {source: null, sourceSize: [1, 1], originalSize: [1, 1], span: 1, mode: 0});
	}

	onExecute()
	{
		const source = texture2D(this.getInputData(0));
		const renderer = this.getRenderer();
		const image = source && source.image;
		const width = image && (image.videoWidth || image.width);
		const height = image && (image.videoHeight || image.height);
		for (let mode = 0; mode < this.chains.length; mode++)
		{
			if (!this.isOutputConnected(mode)) continue;
			if (!width || !height || !renderer)
			{
				this.setOutputData(mode, null);
				continue;
			}
			this.reduce(renderer, source, [width, height], mode);
			this.setOutputData(mode, this.values[mode]);
		}
	}

	reduce(renderer, source, size, mode)
	{
		const wantFloat = source.type !== UnsignedByteType || mode === 2;
		const type = wantFloat && renderer.extensions.has("EXT_color_buffer_float") ? FloatType : UnsignedByteType;
		const chain = this.chains[mode];
		const {uniforms} = this.material;
		uniforms.originalSize.value = size;
		uniforms.mode.value = mode;
		let span = 1;
		let [width, height] = size;
		let pass = 0;
		let input = source;
		do
		{
			uniforms.source.value = input;
			uniforms.sourceSize.value = [width, height];
			uniforms.span.value = span;
			width = Math.ceil(width / 4);
			height = Math.ceil(height / 4);
			let target = chain[pass];
			if (!target || target.texture.type !== type)
			{
				if (target) target.dispose();
				target = chain[pass] = new WebGLRenderTarget(width, height, {type, depthBuffer: false});
			}
			else if (target.width !== width || target.height !== height) target.setSize(width, height);
			this.renderTarget(renderer, this.material, target);
			input = target.texture;
			pass++;
			span *= 4;
		}
		while (width > 1 || height > 1);
		chain.splice(pass).forEach((target) => target.dispose());
		const pixel = type === FloatType ? this.values[mode] : new Uint8Array(4);
		renderer.readRenderTargetPixels(chain[pass - 1], 0, 0, 1, 1, pixel);
		if (type === UnsignedByteType) pixel.forEach((value, index) => { this.values[mode][index] = value / 255; });
	}

	onStop()
	{
		for (const chain of this.chains) chain.splice(0).forEach((target) => target.dispose());
		for (let mode = 0; mode < this.chains.length; mode++) this.setOutputData(mode, null);
		this.material.uniforms.source.value = null;
		super.onStop();
	}
}

class TextureTemporalSmooth extends TexturePassNode
{
	static get title() {return "Temporal Smooth";}
	static get desc() {return "Blend each new texture with the previous result.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("factor", "number");
		this.addOutput("out", "texture");
		this.properties = {factor: 0.5, precision: 2};
		this.addWidget("number", "factor", 0.5, null, {property: "factor", min: 0, max: 1, step: 0.01});
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source, history;
uniform float weight;
void main() {
	gl_FragColor = mix(texture2D(history, v_coord), texture2D(source, v_coord), weight);
}`, {source: null, history: null, weight: 1});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (!source)
		{
			this.validHistory = false;
			this.setOutputData(0, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const previous = this.target;
		const current = this.allocateTarget(renderer, source, this.back);
		const hasHistory = this.validHistory && previous && previous.width === current.width &&
			previous.height === current.height && previous.texture.type === current.texture.type;
		const {uniforms} = this.material;
		uniforms.source.value = source;
		uniforms.history.value = hasHistory ? previous.texture : source;
		uniforms.weight.value = hasHistory ? Math.max(0, Math.min(1, number(this.getInputData(1), number(this.properties.factor, 0.5)))) : 1;
		this.target = current;
		this.back = previous;
		this.renderTarget(renderer, this.material, current);
		this.validHistory = true;
		this.setOutputData(0, current.texture);
	}

	onStop()
	{
		if (this.back) this.back.dispose();
		this.back = null;
		this.validHistory = false;
		super.onStop();
	}
}

class TextureLinearSmooth extends TexturePassNode
{
	static get title() {return "Linear Average Smooth";}
	static get desc() {return "Average a rolling window of center texels. Connect a Texture Average for whole-image luminance.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addOutput("avg", "texture");
		this.addOutput("array", "texture");
		this.properties = {samples: 64, frames_interval: 1, precision: 2};
		this.frame = 0;
		this.addWidget("number", "samples", 64, null, {property: "samples", min: 1, max: 64, precision: 0, step: 1});
		this.addWidget("number", "frame interval", 1, null, {property: "frames_interval", min: 0, precision: 0, step: 1});
		this.createMaterial(`uniform sampler2D source, history;
uniform bool writeHistory, hasHistory;
uniform int samples;
void main() {
	if (writeHistory) {
		int column = int(gl_FragCoord.x);
		gl_FragColor = column == 0 ? textureLod(source, vec2(0.5), 0.0) :
			hasHistory ? texelFetch(history, ivec2(column - 1, 0), 0) : vec4(0.0);
	} else {
		vec4 sum = vec4(0.0);
		for (int i = 0; i < samples; ++i) sum += texelFetch(history, ivec2(i, 0), 0);
		gl_FragColor = sum / float(samples);
	}
}`, {source: null, history: black, writeHistory: true, hasHistory: false, samples: 64});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0) && !this.isOutputConnected(1)) return;
		const source = texture2D(this.getInputData(0));
		if (!source)
		{
			this.frame = 0;
			this.setOutputData(0, null);
			this.setOutputData(1, null);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const samples = Math.max(1, Math.min(64, Math.floor(number(this.properties.samples, 64))));
		const interval = Math.max(1, Math.floor(number(this.properties.frames_interval, 1)));
		const previous = this.history;
		if (this.frame % interval === 0 || !previous || previous.width !== samples)
		{
			const current = this.allocateTarget(renderer, source, this.back, {size: [samples, 1]});
			const {uniforms} = this.material;
			uniforms.writeHistory.value = true;
			uniforms.source.value = source;
			uniforms.history.value = previous ? previous.texture : black;
			uniforms.hasHistory.value = this.frame > 0 && Boolean(previous) && previous.width === samples &&
				previous.texture.type === current.texture.type;
			this.renderTarget(renderer, this.material, current);
			this.back = previous;
			this.history = current;

			this.resizeTarget(renderer, source, {size: [1, 1]});
			uniforms.writeHistory.value = false;
			uniforms.history.value = current.texture;
			uniforms.samples.value = samples;
			this.renderTarget(renderer, this.material);
		}
		this.setOutputData(0, this.target.texture);
		this.setOutputData(1, this.history.texture);
		this.frame++;
	}

	onStop()
	{
		if (this.history) this.history.dispose();
		if (this.back) this.back.dispose();
		this.frame = 0;
		this.history = null;
		this.back = null;
		super.onStop();
		this.setOutputData(1, null);
	}
}

registerNunuNode("texture/minmax", TextureMinMax, {category: "Materials", accepts: "Texture", effect: "read"});
registerNunuNode("texture/average", TextureAverage, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/temporal_smooth", TextureTemporalSmooth, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/linear_avg_smooth", TextureLinearSmooth, {category: "Materials", accepts: "Texture", effect: "render"});

import {BufferAttribute, BufferGeometry, DataTexture, FloatType, Line, OrthographicCamera, RGBAFormat, Scene,
	ShaderMaterial, Vector4} from "three";
import {queueGraphViewportOverlay} from "../../../renderer/GraphViewportOverlays.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, pairWidgets, texture2D, vectorPair} from "./TextureShaderTarget.js";

const sampleWidth = 512;
const sampleHeight = 256;
const binCount = 256;
const masks = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

class Histogram extends TexturePassNode
{
	static get title() {return "Texture Histogram";}
	static get desc() {return "Measure per-channel color frequencies and draw them over the viewport.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("enabled", "boolean");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, scale: 0.5, position: [0, 0], size: [1, 1], show_overlay: true};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("toggle", "show overlay", true, null, {property: "show_overlay"});
		this.addWidget("number", "height scale", 0.5, null, {property: "scale", min: 0, step: 0.05});
		this.positionWidgets = pairWidgets(this, "position", ["left", "bottom"], {step: 0.01, precision: 2});
		this.sizeWidgets = pairWidgets(this, "size", ["width", "height"], {step: 0.01, precision: 2});
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
void main() {
	vec3 color = textureLod(source, v_coord - vec2(0.5 / 512.0, 0.5 / 256.0), 0.0).rgb;
	gl_FragColor = vec4(min(vec3(255.0), floor(clamp(color, 0.0, 1.0) * 256.0)) / 255.0, 1.0);
}`, {source: null});
	}

	onPropertyChanged(name) {if (name === "position" || name === "size") this.onConfigure();}
	onConfigure()
	{
		vectorPair(this.properties.position, [0, 0]).forEach((value, i) => {this.positionWidgets[i].value = value;});
		vectorPair(this.properties.size, [1, 1]).forEach((value, i) => {this.sizeWidgets[i].value = value;});
	}

	onExecute()
	{
		const source = texture2D(this.getInputData(0));
		const linked = this.getInputData(1);
		const enabled = linked == null ? this.properties.enabled : Boolean(linked);
		const overlay = this.properties.show_overlay !== false;
		this.showPlot = false;
		if (!source || !enabled || this.properties.precision === 1 || (!overlay && !this.isOutputConnected(0)))
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		if (!this.histogram)
		{
			this.samples = new Uint8Array(sampleWidth * sampleHeight * 4);
			this.histogram = new DataTexture(new Float32Array(binCount * 4), binCount, 1, RGBAFormat, FloatType);
		}
		this.resizeTarget(renderer, source, {size: [sampleWidth, sampleHeight], precision: 3});
		this.material.uniforms.source.value = source;
		this.renderTarget(renderer, this.material);
		renderer.readRenderTargetPixels(this.target, 0, 0, sampleWidth, sampleHeight, this.samples);
		const bins = this.histogram.image.data;
		bins.fill(0);
		const samples = this.samples;
		const weight = 1 / sampleWidth;
		for (let i = 0; i < samples.length; i += 4)
		{
			bins[samples[i] * 4] += weight;
			bins[samples[i + 1] * 4 + 1] += weight;
			bins[samples[i + 2] * 4 + 2] += weight;
		}
		for (let i = 3; i < bins.length; i += 4) bins[i] = 1;
		this.histogram.needsUpdate = true;
		this.setOutputData(0, this.histogram);
		const {program} = scriptContext(this);
		if (overlay && program)
		{
			this.showPlot = true;
			queueGraphViewportOverlay(program, this);
		}
	}

	renderOverlay(renderer)
	{
		if (!this.histogram || !this.showPlot) return;
		const size = vectorPair(this.properties.size, [1, 1]);
		if (size[0] <= 0 || size[1] <= 0) return;
		if (!this.lines)
		{
			const positions = new Float32Array(binCount * 3);
			for (let i = 0; i < binCount; i++) positions[3 * i] = i / binCount;
			this.lineGeometry = new BufferGeometry();
			this.lineGeometry.setAttribute("position", new BufferAttribute(positions, 3));
			this.lineScene = new Scene();
			this.lineCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
			this.lines = masks.map((mask) =>
			{
				const line = new Line(this.lineGeometry, new ShaderMaterial({
					vertexShader: `uniform sampler2D bins;
uniform vec3 mask;
uniform vec4 rectangle;
uniform float scale;
void main() {
	float value = dot(texture2D(bins, vec2(position.x + 0.5 / 256.0, 0.5)).rgb, mask);
	vec2 uv = rectangle.xy + vec2(position.x, value * scale) * rectangle.zw;
	gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`,
					fragmentShader: "uniform vec3 mask; void main() { gl_FragColor = vec4(mask, 1.0); }",
					depthTest: false, depthWrite: false, toneMapped: false,
					uniforms: {bins: {value: null}, mask: {value: mask}, rectangle: {value: new Vector4()}, scale: {value: 0.5}}
				}));
				line.frustumCulled = false;
				this.lineScene.add(line);
				return line;
			});
		}
		const position = vectorPair(this.properties.position, [0, 0]);
		const scale = Number.isFinite(this.properties.scale) ? this.properties.scale : 0.5;
		for (const {material} of this.lines)
		{
			material.uniforms.bins.value = this.histogram;
			material.uniforms.rectangle.value.set(...position, ...size);
			material.uniforms.scale.value = scale;
		}
		renderer.render(this.lineScene, this.lineCamera);
	}

	onStop()
	{
		if (this.histogram) this.histogram.dispose();
		if (this.lines)
		{
			this.lineGeometry.dispose();
			for (const {material} of this.lines) material.dispose();
		}
		this.histogram = this.samples = this.lines = this.lineGeometry = this.lineScene = this.lineCamera = null;
		super.onStop();
	}
}

registerNunuNode("texture/histogram", Histogram, {category: "Materials", accepts: "Texture", effect: "render"});

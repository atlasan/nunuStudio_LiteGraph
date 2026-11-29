import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, pairWidgets, vectorPair} from "./TextureShaderTarget.js";

const perlinFragment = LiteGraph.registered_node_types["texture/perlin"].pixel_shader
	.replace("gl_FragColor = color;", "gl_FragColor = vec4(color.rgb, 1.0);");

const noiseControls = [
	["seed", 0, {step: 1}],
	["persistence", 0.1, {min: 0, max: 1, step: 0.01}],
	["octaves", 8, {min: 1, max: 50, step: 1, precision: 0}],
	["scale", 1, {step: 0.05}],
	["amplitude", 1, {step: 0.05}]
];

class TexturePerlin extends TexturePassNode
{
	static get title() {return "Perlin Noise";}
	static get desc() {return "Generate a seeded, opaque noise texture from layered value noise.";}

	constructor()
	{
		super();
		this.addOutput("out", "texture");
		this.properties = {width: 512, height: 512, seed: 0, persistence: 0.1, octaves: 8, scale: 1, offset: [0, 0], amplitude: 1, precision: 2};
		for (const axis of ["width", "height"])
		{
			this.addWidget("number", axis, 512, null, {property: axis, min: 0, step: 1, precision: 0});
		}
		for (const [name, value, options] of noiseControls) this.addWidget("number", name, value, null, {property: name, ...options});
		this.offsetWidgets = pairWidgets(this, "offset", ["offset X", "offset Y"], {step: 1});
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: {"Byte": 2, "Half float": 4}});
		this.createMaterial(perlinFragment, {
			u_seed: 0, u_persistence: 0.1, u_octaves: 8, u_scale: 1, u_offset: [0, 0], u_amplitude: 1, u_viewport: [512, 512]
		});
	}

	onGetInputs()
	{
		return [...noiseControls.map(([name]) => [name, "number"]), ["offset", "vec2"]];
	}

	onPropertyChanged(name)
	{
		if (name !== "offset") return;
		const offset = vectorPair(this.properties.offset, [0, 0]);
		this.offsetWidgets.forEach((widget, i) => {widget.value = offset[i];});
	}

	readNumber(name, fallback)
	{
		const supplied = this.getInputData(this.findInputSlot(name));
		const value = Number.isFinite(supplied) ? supplied : this.properties[name];
		return Number.isFinite(value) ? value : fallback;
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.resizeTarget(renderer, null);
		const {width, height, texture} = this.target;
		const seed = this.readNumber("seed", 0);
		const persistence = Math.max(0, Math.min(1, this.readNumber("persistence", 0.1)));
		const octaves = Math.max(1, Math.min(50, Math.floor(this.readNumber("octaves", 8))));
		const scale = this.readNumber("scale", 1);
		const amplitude = this.readNumber("amplitude", 1);
		const offset = vectorPair(this.getInputData(this.findInputSlot("offset")), vectorPair(this.properties.offset, [0, 0]));
		const key = JSON.stringify([width, height, texture.type, seed, persistence, octaves, scale, amplitude, ...offset]);
		if (key !== this.cacheKey)
		{
			const {uniforms} = this.material;
			uniforms.u_seed.value = seed * 128;
			uniforms.u_persistence.value = persistence;
			uniforms.u_octaves.value = octaves;
			uniforms.u_scale.value = scale;
			uniforms.u_offset.value = offset;
			uniforms.u_amplitude.value = amplitude;
			uniforms.u_viewport.value = [width, height];
			this.renderTarget(renderer, this.material);
			this.cacheKey = key;
		}
		this.setOutputData(0, texture);
	}

	onStop()
	{
		this.cacheKey = null;
		super.onStop();
	}
}

registerNunuNode("texture/perlin", TexturePerlin, {category: "Materials", accepts: "Texture", effect: "render"});

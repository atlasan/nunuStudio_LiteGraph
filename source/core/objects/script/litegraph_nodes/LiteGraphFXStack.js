import {NoBlending, ShaderMaterial} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {effects, helpers} from "./FXStackEffects.js";
import {editFXStack} from "./FXStackEditor.js";
import {buildFXStackPasses, fxStackMix} from "./FXStackShader.js";
import {findGraphTexture} from "./LiteGraphShaderTextureNodes.js";
import {TexturePassNode, screenVertex, texture2D, white} from "./TextureShaderTarget.js";
import {aaFragment} from "./ViewportTextureShaders.js";

function copyEffects(fx)
{
	return Array.isArray(fx) ? fx.filter((effect) => effect && typeof effect.name === "string").map((effect) =>
		Object.fromEntries(Object.entries(effect).map(([key, value]) => [key, Array.isArray(value) ? value.slice() : value]))) : [];
}

class FXStack extends TexturePassNode
{
	static get title() { return "FX Stack"; }
	static get desc() { return "Apply an ordered stack of color, depth, and sampling effects to a texture."; }

	constructor()
	{
		super();
		this.addInput("Color", "texture");
		this.addInput("Depth", "texture");
		this.addInput("Intensity", "number");
		this.addOutput("Final", "texture");
		this.properties = {intensity: 1, preserve_aspect: true};
		this.addWidget("number", "intensity", 1, null, {property: "intensity", min: 0, max: 1, step: 0.05});
		this.addWidget("toggle", "preserve aspect", true, null, {property: "preserve_aspect"});
		this.addWidget("button", "Edit FX Stack", null, (_value, canvas) => editFXStack(this, canvas));
		this.stack = {fx: [], apply_fxaa: false};
		this.passes = [];
		this.buffers = [];
		this.createMaterial(fxStackMix, {u_texture: null, u_original: null, u_intensity: 1});
	}

	getExtraMenuOptions(canvas) { return [{content: "Edit FX Stack", callback: () => editFXStack(this, canvas)}]; }
	onConfigure(data) { if (data.stack) this.configureStack(data.stack); }
	onSerialize(data) { data.stack = this.serializeStack(); }
	serializeStack() { return {fx: copyEffects(this.stack.fx), apply_fxaa: this.stack.apply_fxaa}; }
	configureStack(stack) { this.stack = {fx: copyEffects(stack.fx), apply_fxaa: Boolean(stack.apply_fxaa)}; }

	makeMaterial(fragment, values)
	{
		return new ShaderMaterial({vertexShader: screenVertex, fragmentShader: fragment, depthTest: false,
			depthWrite: false, blending: NoBlending, toneMapped: false,
			uniforms: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, {value}]))});
	}

	drawLayer(renderer, material, target)
	{
		if (this.quad) this.quad.material = material;
		this.renderTarget(renderer, material, target);
	}

	clearPasses()
	{
		for (const {material} of this.passes) material.dispose();
		this.passes = [];
		this.signature = null;
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const color = texture2D(this.getInputData(0));
		const depth = texture2D(this.getInputData(1));
		const intensity = Math.max(0, Math.min(1, this.getInputData(2) ?? this.properties.intensity));
		const renderer = this.getRenderer();
		const size = color && color.image;
		if (!renderer || !size || !size.width || !size.height || !intensity)
		{
			this.setOutputData(0, color);
			return;
		}
		const {program} = scriptContext(this);
		const assets = new Map();
		const active = [];
		const {fx, apply_fxaa} = this.stack;
		for (const [index, effect] of fx.entries())
		{
			const {name} = effect;
			if (!Object.prototype.hasOwnProperty.call(effects, name) || (!depth && (name === "fog" || name === "depth"))) continue;
			const settings = Object.entries(effects[name].uniforms || {}).filter(([, setting]) => setting.type === "sampler2D");
			for (const [key] of settings)
			{
				const texture = texture2D(findGraphTexture(program, effect[key]));
				const image = texture && texture.image;
				if (image && image.width && image.height && image.complete !== false) assets.set(key + index, texture);
			}
			if (settings.every(([key]) => assets.get(key + index))) active.push({name, index});
		}
		if (!active.length && !apply_fxaa)
		{
			this.setOutputData(0, color);
			return;
		}

		const {width, height} = size;
		const dims = [width, height];
		const options = {size: dims, precision: 2};
		const viewport = [1 / width, 1 / height];
		const signature = JSON.stringify(active);
		if (this.signature !== signature)
		{
			this.clearPasses();
			this.signature = signature;
			this.passes = buildFXStackPasses(active, effects, helpers).map(({fragment, uniforms}) =>
			{
				const values = {u_texture: null, u_depth_texture: null, u_viewport: dims, u_iviewport: viewport,
					u_depth_range: [0.1, 1000], u_aspect: width / height, u_random: [0, 0]};
				for (const {name, setting} of uniforms) values[name] = setting.value;
				return {material: this.makeMaterial(fragment, values), bindings: uniforms};
			});
		}
		let input = color;
		let index = 0;
		for (const {material, bindings} of this.passes)
		{
			const {uniforms} = material;
			uniforms.u_texture.value = input;
			uniforms.u_depth_texture.value = depth || white;
			uniforms.u_viewport.value = dims;
			uniforms.u_iviewport.value = viewport;
			uniforms.u_aspect.value = this.properties.preserve_aspect ? width / height : 1;
			uniforms.u_depth_range.value = depth && depth.near_far_planes || [0.1, 1000];
			uniforms.u_random.value = [Math.random(), Math.random()];
			for (const binding of bindings)
			{
				const {name, key, setting} = binding;
				const value = fx[binding.index][key];
				uniforms[name].value = setting.type === "sampler2D" ? assets.get(key + binding.index) : (value ?? setting.value);
			}
			const buffer = this.buffers[index] = this.allocateTarget(renderer, color, this.buffers[index], options);
			this.drawLayer(renderer, material, buffer);
			input = buffer.texture;
			index = 1 - index;
		}

		if (apply_fxaa)
		{
			if (!this.aa) this.aa = this.makeMaterial(aaFragment,
				{u_texture: input, uViewportSize: dims, inverseVP: viewport, u_linear: true, u_igamma: 1});
			this.aa.uniforms.u_texture.value = input;
			this.aa.uniforms.uViewportSize.value = dims;
			this.aa.uniforms.inverseVP.value = viewport;
			const buffer = this.buffers[index] = this.allocateTarget(renderer, color, this.buffers[index], options);
			this.drawLayer(renderer, this.aa, buffer);
			input = buffer.texture;
		}

		this.resizeTarget(renderer, color, options);
		this.material.uniforms.u_texture.value = input;
		this.material.uniforms.u_original.value = color;
		this.material.uniforms.u_intensity.value = intensity;
		this.drawLayer(renderer, this.material, this.target);
		this.setOutputData(0, this.target.texture);
	}

	onStop()
	{
		this.clearPasses();
		this.buffers.splice(0).forEach((buffer) => buffer.dispose());
		if (this.aa) this.aa.dispose();
		this.aa = null;
		this.material.uniforms.u_texture.value = this.material.uniforms.u_original.value = null;
		super.onStop();
	}
}

registerNunuNode("texture/fxstack", FXStack, {category: "Materials", accepts: "Texture", effect: "render"});

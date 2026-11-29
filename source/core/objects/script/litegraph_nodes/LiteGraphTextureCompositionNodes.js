import {NoBlending, ShaderMaterial} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TextureShaderNode, black, pairWidgets, precisionOptions, screenVertex, texture2D, vectorPair, white} from "./TextureShaderTarget.js";

const channels = ["R", "G", "B", "A"];

function createMaterial(fragmentShader, uniforms)
{
	return new ShaderMaterial({
		vertexShader: screenVertex, fragmentShader, depthTest: false, depthWrite: false,
		blending: NoBlending, toneMapped: false, uniforms
	});
}

class TextureWarp extends TextureShaderNode
{
	static get title() {return "Texture Warp";}
	static get desc() {return "Use the red and green channels of another texture to offset the UVs.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addInput("warp", "texture");
		this.addInput("factor", "number");
		this.addOutput("out", "texture");
		this.properties = {factor: 0.01, scale: [1, 1], offset: [0, 0], precision: 2};
		this.addWidget("number", "factor", 0.01, null, {property: "factor", step: 0.01});
		this.vectors = {
			scale: pairWidgets(this, "scale", ["scale X", "scale Y"], {step: 0.01}),
			offset: pairWidgets(this, "offset", ["offset X", "offset Y"], {step: 0.01})
		};
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: precisionOptions});
		this.material = createMaterial(`varying vec2 v_coord;
uniform sampler2D u_texture, u_warp;
uniform bool u_has_warp;
uniform float u_factor;
uniform vec2 u_offset, u_scale;
void main() {
	vec2 warp = u_has_warp ? texture2D(u_warp, v_coord).rg - vec2(0.5) : vec2(0.0);
	gl_FragColor = texture2D(u_texture, v_coord + warp * u_factor * u_scale + u_offset);
}`, {
			u_texture: {value: black}, u_warp: {value: black}, u_has_warp: {value: false},
			u_factor: {value: 0.01}, u_offset: {value: [0, 0]}, u_scale: {value: [1, 1]}
		});
	}

	onPropertyChanged(name)
	{
		if (!Object.hasOwn(this.vectors, name)) return;
		const pair = vectorPair(this.properties[name], name === "scale" ? [1, 1] : [0, 0]);
		this.vectors[name].forEach((widget, i) => {widget.value = pair[i];});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;
		const warp = texture2D(this.getInputData(1));
		const value = this.getInputData(2);
		const fallback = Number(this.properties.factor);
		const {uniforms} = this.material;
		this.resizeTarget(renderer, source || warp, {fallback: 512});
		uniforms.u_texture.value = source || black;
		uniforms.u_warp.value = warp || black;
		uniforms.u_has_warp.value = Boolean(warp);
		uniforms.u_factor.value = Number.isFinite(value) ? value : Number.isFinite(fallback) ? fallback : 0.01;
		uniforms.u_offset.value = vectorPair(this.properties.offset, [0, 0]);
		uniforms.u_scale.value = vectorPair(this.properties.scale, [1, 1]);
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

class TextureToChannels extends TextureShaderNode
{
	static get title() {return "Texture to Channels";}
	static get desc() {return "Extract the red, green, blue, and alpha channels as separate grayscale textures.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		for (const channel of channels) this.addOutput(channel, "texture");
		this.properties = {precision: 2};
		this.channelTargets = [null, null, null, null];
		this.material = createMaterial(`varying vec2 v_coord;
uniform sampler2D u_texture;
uniform int u_channel;
void main() {
	float value = abs(texture2D(u_texture, v_coord)[u_channel]);
	gl_FragColor = vec4(vec3(value), 1.0);
}`, {u_texture: {value: null}, u_channel: {value: 0}});
	}

	onExecute()
	{
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;
		const source = texture2D(this.getInputData(0));
		this.material.uniforms.u_texture.value = source;
		for (let i = 0; i < channels.length; i++)
		{
			if (!source || !this.isOutputConnected(i))
			{
				if (this.channelTargets[i]) this.channelTargets[i].dispose();
				this.channelTargets[i] = null;
				this.setOutputData(i, null);
				continue;
			}
			const target = this.allocateTarget(renderer, source, this.channelTargets[i]);
			this.channelTargets[i] = target;
			this.material.uniforms.u_channel.value = i;
			this.renderTarget(renderer, this.material, target);
			this.setOutputData(i, target.texture);
		}
	}

	onStop()
	{
		this.channelTargets.forEach((target, i) =>
		{
			if (target) target.dispose();
			this.channelTargets[i] = null;
			this.setOutputData(i, null);
		});
		super.onStop();
	}
}

class ChannelsToTexture extends TextureShaderNode
{
	static get title() {return "Channels to Texture";}
	static get desc() {return "Pack the red channel of four textures into a single RGBA texture.";}

	constructor()
	{
		super();
		this.properties = {precision: 2, R: 1, G: 1, B: 1, A: 1};
		for (const channel of channels)
		{
			this.addInput(channel, "texture");
			this.addWidget("number", channel, 1, null, {property: channel, step: 0.01});
		}
		this.addOutput("Texture", "texture");
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: {"Byte": 2, "Half float": 4}});
		this.material = createMaterial(`varying vec2 v_coord;
uniform sampler2D u_R, u_G, u_B, u_A;
uniform vec4 u_scale;
void main() {
	gl_FragColor = u_scale * vec4(texture2D(u_R, v_coord).r, texture2D(u_G, v_coord).r,
		texture2D(u_B, v_coord).r, texture2D(u_A, v_coord).r);
}`, {u_R: {value: white}, u_G: {value: white}, u_B: {value: white}, u_A: {value: white},
			u_scale: {value: [1, 1, 1, 1]}});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		if (!renderer || !renderer.isWebGLRenderer) return;
		const size = [1, 1];
		const {uniforms} = this.material;
		channels.forEach((channel, index) =>
		{
			const texture = texture2D(this.getInputData(index)) || white;
			uniforms["u_" + channel].value = texture;
			const multiplier = Number(this.properties[channel]);
			uniforms.u_scale.value[index] = Number.isFinite(multiplier) ? multiplier : 1;
			const image = texture.image;
			size[0] = Math.max(size[0], image && image.width || 1);
			size[1] = Math.max(size[1], image && image.height || 1);
		});
		this.resizeTarget(renderer, null, {size});
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}
}

registerNunuNode("texture/warp", TextureWarp, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/textureChannels", TextureToChannels, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/channelsTexture", ChannelsToTexture, {category: "Materials", accepts: "Texture", effect: "render"});

import {AddEquation, CustomBlending, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera,
	PlaneGeometry, Scene, ShaderMaterial, SrcAlphaFactor, Vector2, Vector4} from "three";
import {queueGraphViewportOverlay} from "../../../renderer/GraphViewportOverlays.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {texture2D} from "./TextureShaderTarget.js";
import {aaFragment, gammaFragment} from "./ViewportTextureShaders.js";

const viewportVertex = `varying vec2 v_coord;
uniform vec4 u_rectangle;
void main() {
	v_coord = uv;
	gl_Position = vec4((u_rectangle.xy + uv * u_rectangle.zw) * 2.0 - 1.0, 0.0, 1.0);
}`;
const defaultRect = [0, 0, 1, 1];

class ViewportTexture
{
	static get title() {return "Texture to Viewport";}
	static get desc() {return "Draw a texture over the rendered scene within a normalized viewport rectangle.";}

	constructor()
	{
		this.addInput("Texture", "texture");
		this.properties = {additive: false, antialiasing: false, filter: true, disable_alpha: false, gamma: 1, viewport: defaultRect.slice()};
		this.addWidget("number", "gamma", 1, null, {property: "gamma", min: 0.01, step: 0.05});
		for (const [label, property] of [["additive", "additive"], ["antialiasing", "antialiasing"],
			["linear filter", "filter"], ["disable alpha blend", "disable_alpha"]])
		{
			this.addWidget("toggle", label, this.properties[property], null, {property});
		}
		this.rectangleWidgets = ["left", "bottom", "width", "height"].map((label, index) =>
			this.addWidget("number", label, defaultRect[index], (value) =>
			{
				const rectangle = this.rectangle();
				rectangle[index] = value;
				this.setProperty("viewport", rectangle);
			}, {step: 0.01, precision: 2}));
	}

	onGetInputs() {return [["gamma", "number"]];}

	rectangle()
	{
		const rectangle = this.properties.viewport;
		return defaultRect.map((fallback, index) => rectangle && Number.isFinite(rectangle[index]) ? rectangle[index] : fallback);
	}

	onPropertyChanged(name) {if (name === "viewport") this.onConfigure();}
	onConfigure() {this.rectangle().forEach((value, index) => {this.rectangleWidgets[index].value = value;});}

	onExecute()
	{
		this.texture = texture2D(this.getInputData(0));
		const {program} = scriptContext(this);
		if (!program || !this.texture) return;
		queueGraphViewportOverlay(program, this);
	}

	renderOverlay(renderer)
	{
		const texture = this.texture;
		const image = texture && texture.image;
		const width = image && (image.videoWidth || image.width);
		const height = image && (image.videoHeight || image.height);
		const rectangle = this.rectangle();
		if (!width || !height || rectangle[2] <= 0 || rectangle[3] <= 0) return;
		if (!this.quad)
		{
			const material = this.material = new ShaderMaterial({
				vertexShader: viewportVertex, fragmentShader: gammaFragment, transparent: true, toneMapped: false,
				depthTest: false, depthWrite: false, blendEquation: AddEquation, blendSrc: SrcAlphaFactor,
				uniforms: {u_texture: {value: null}, u_rectangle: {value: new Vector4()}, u_igamma: {value: 1},
					uViewportSize: {value: new Vector2()}, inverseVP: {value: new Vector2()}, u_linear: {value: true}}
			});
			this.quad = new Mesh(new PlaneGeometry(2, 2), material);
			this.quad.frustumCulled = false;
			this.scene = new Scene();
			this.scene.add(this.quad);
			this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
		}
		const material = this.material;
		const linked = this.getInputData(1);
		const gamma = Number.isFinite(linked) && linked > 0 ? linked : this.properties.gamma;
		const fragment = this.properties.antialiasing ? aaFragment : gammaFragment;
		if (material.fragmentShader !== fragment)
		{
			material.fragmentShader = fragment;
			material.needsUpdate = true;
		}
		material.blending = this.properties.disable_alpha ? NoBlending : CustomBlending;
		material.blendDst = this.properties.additive ? OneFactor : OneMinusSrcAlphaFactor;
		const {uniforms} = material;
		uniforms.u_texture.value = texture;
		uniforms.u_igamma.value = Number.isFinite(gamma) && gamma > 0 ? 1 / gamma : 1;
		uniforms.u_rectangle.value.fromArray(rectangle);
		uniforms.uViewportSize.value.set(width, height);
		uniforms.inverseVP.value.set(1 / width, 1 / height);
		uniforms.u_linear.value = this.properties.filter !== false;
		renderer.render(this.scene, this.camera);
	}

	onStop()
	{
		if (this.quad)
		{
			this.quad.geometry.dispose();
			this.material.dispose();
			this.quad = this.material = this.scene = this.camera = null;
		}
		this.texture = null;
	}

	onRemoved() {this.onStop();}
}

registerNunuNode("texture/toviewport", ViewportTexture, {category: "Materials", accepts: "Texture", effect: "render"});

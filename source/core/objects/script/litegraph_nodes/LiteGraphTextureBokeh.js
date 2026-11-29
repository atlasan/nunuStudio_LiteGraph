import {BufferAttribute, BufferGeometry, CustomBlending, OneFactor, Points, Scene, ShaderMaterial} from "three";
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {findGraphTexture} from "./LiteGraphShaderTextureNodes.js";
import {TexturePassNode, texture2D, withTextureTarget} from "./TextureShaderTarget.js";

const legacy = LiteGraph.registered_node_types["fx/bokeh"];
const mixFragment = legacy._first_pixel_shader;
const pointFragment = legacy._second_pixel_shader;
const pointVertex = legacy._second_vertex_shader
	.replace("attribute vec2 a_vertex2D;", "")
	.replaceAll("a_vertex2D", "position.xy")
	.replace("gl_Position.x = -100.0;", "gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);");

function number(value, fallback)
{
	return Number.isFinite(value) ? value : fallback;
}

class Bokeh extends TexturePassNode
{
	static get title() {return "Bokeh";}
	static get desc() {return "Blend masked blur and add shaped highlights above the threshold.";}

	constructor()
	{
		super();
		this.addInput("Texture", "texture");
		this.addInput("Blurred", "texture");
		this.addInput("Mask", "texture");
		this.addInput("Threshold", "number");
		this.addOutput("Texture", "texture");
		this.properties = {shape: "", size: 10, alpha: 1, threshold: 1, high_precision: false};
		this.addWidget("text", "aperture texture", "", null, {property: "shape"});
		this.addWidget("number", "highlight size", 10, null, {property: "size", min: 1, step: 1});
		this.addWidget("number", "highlight amount", 1, null, {property: "alpha", min: 0, step: 0.05});
		this.addWidget("number", "threshold", 1, null, {property: "threshold", min: 0, step: 0.05});
		this.addWidget("toggle", "high precision", false, null, {property: "high_precision"});
		this.createMaterial(mixFragment, {u_texture: null, u_texture_blur: null, u_mask: null});
		this.highlightMaterial = new ShaderMaterial({
			vertexShader: pointVertex, fragmentShader: pointFragment, toneMapped: false,
			transparent: true, depthTest: false, depthWrite: false,
			blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
			uniforms: {u_texture: {value: null}, u_mask: {value: null}, u_shape: {value: null},
				u_itexsize: {value: [1, 1]}, u_pointSize: {value: 10}, u_threshold: {value: 1}, u_alpha: {value: 1}}
		});
	}

	onGetInputs() {return [["Shape", "texture"]];}

	prepareHighlights(width, height)
	{
		if (this.points && this.pointWidth === width && this.pointHeight === height) return;
		this.releaseHighlights();
		const columns = Math.round(width / 2);
		const rows = Math.round(height / 2);
		const positions = new Float32Array(columns * rows * 3);
		for (let y = 0; y < rows; y++)
		{
			for (let x = 0; x < columns; x++)
			{
				const index = (y * columns + x) * 3;
				positions[index] = -1 + x * 4 / width;
				positions[index + 1] = -1 + y * 4 / height;
			}
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new BufferAttribute(positions, 3));
		this.points = new Points(geometry, this.highlightMaterial);
		this.points.frustumCulled = false;
		this.highlightScene = new Scene();
		this.highlightScene.add(this.points);
		this.pointWidth = width;
		this.pointHeight = height;
	}

	releaseHighlights()
	{
		if (!this.points) return;
		this.points.geometry.dispose();
		this.points = null;
		this.highlightScene = null;
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const mask = texture2D(this.getInputData(2));
		const {program} = scriptContext(this);
		const shape = texture2D(this.getInputData(4)) || texture2D(findGraphTexture(program, this.properties.shape));
		if (!source || !mask || !shape)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.resizeTarget(renderer, source, {precision: this.properties.high_precision ? 4 : 3});
		const {width, height} = this.target;
		const base = this.material.uniforms;
		base.u_texture.value = source;
		base.u_texture_blur.value = texture2D(this.getInputData(1)) || source;
		base.u_mask.value = mask;
		this.renderTarget(renderer, this.material);

		const amount = number(this.properties.alpha, 1);
		if (amount !== 0)
		{
			this.prepareHighlights(width, height);
			const uniforms = this.highlightMaterial.uniforms;
			uniforms.u_texture.value = source;
			uniforms.u_mask.value = mask;
			uniforms.u_shape.value = shape;
			uniforms.u_itexsize.value = [1 / width, 1 / height];
			uniforms.u_pointSize.value = Math.max(1, number(this.properties.size, 10));
			uniforms.u_threshold.value = number(this.getInputData(3), number(this.properties.threshold, 1));
			uniforms.u_alpha.value = amount;
			withTextureTarget(renderer, this.target, () =>
			{
				renderer.autoClear = false;
				renderer.render(this.highlightScene, this.camera);
			});
		}
		this.setOutputData(0, this.target.texture);
	}

	onStop()
	{
		this.releaseHighlights();
		this.highlightMaterial.dispose();
		super.onStop();
	}
}

registerNunuNode("fx/bokeh", Bokeh, {category: "Materials", accepts: "Texture", effect: "render"});

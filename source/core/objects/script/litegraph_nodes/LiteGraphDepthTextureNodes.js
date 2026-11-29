import {DepthTexture, NearestFilter, UnsignedIntType, Vector2, WebGLRenderTarget} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D, withTextureTarget} from "./TextureShaderTarget.js";

class CameraDepthTexture
{
	static get title() {return "Camera Depth Texture";}
	static get desc() {return "Capture the scene depth from the active or connected camera.";}

	constructor()
	{
		this.addInput("camera", "nunu_object,object");
		this.addOutput("depth", "texture");
		this.properties = {width: 0, height: 0};
		this.drawSize = new Vector2();
		for (const axis of ["width", "height"])
		{
			this.addWidget("number", axis, 0, null, {property: axis, min: 0, precision: 0, step: 1});
		}
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const {scene, program} = scriptContext(this);
		const renderer = program && program.renderer;
		const camera = this.getInputData(0) || (scene && (scene.cameras[0] || scene.defaultCamera));
		if (!renderer || !renderer.isWebGLRenderer || !scene || !camera || !(camera.isPerspectiveCamera || camera.isOrthographicCamera))
		{
			this.setOutputData(0, null);
			return;
		}
		renderer.getDrawingBufferSize(this.drawSize);
		const dimension = (requested, viewport) => Math.max(1, Math.min(renderer.capabilities.maxTextureSize,
			Math.floor(Number.isFinite(requested) && requested > 0 ? requested : viewport)));
		const width = dimension(this.properties.width, this.drawSize.x);
		const height = dimension(this.properties.height, this.drawSize.y);
		let target = this.back;
		if (!target || target.width !== width || target.height !== height)
		{
			if (target) target.dispose();
			const depthTexture = new DepthTexture(width, height, UnsignedIntType);
			depthTexture.minFilter = depthTexture.magFilter = NearestFilter;
			target = new WebGLRenderTarget(width, height, {depthTexture});
		}
		this.back = this.target;
		this.target = target;
		const shadowUpdates = renderer.shadowMap.autoUpdate;
		const shadowPending = renderer.shadowMap.needsUpdate;
		try
		{
			renderer.shadowMap.autoUpdate = false;
			renderer.shadowMap.needsUpdate = false;
			withTextureTarget(renderer, target, () =>
			{
				renderer.clearDepth();
				renderer.render(scene, camera);
			});
		}
		finally
		{
			renderer.shadowMap.autoUpdate = shadowUpdates;
			renderer.shadowMap.needsUpdate = shadowPending;
		}
		const {depthTexture} = target;
		depthTexture.near_far_planes = [camera.near, camera.far];
		depthTexture.depthOrthographic = Boolean(camera.isOrthographicCamera);
		depthTexture.depthReversed = Boolean(renderer.capabilities.reversedDepthBuffer);
		depthTexture.depthLogarithmic = Boolean(renderer.capabilities.logarithmicDepthBuffer && camera.isPerspectiveCamera);
		this.setOutputData(0, depthTexture);
	}

	onStop()
	{
		if (this.target) this.target.dispose();
		if (this.back) this.back.dispose();
		this.target = this.back = null;
		this.setOutputData(0, null);
	}

	onRemoved() {this.onStop();}
}

const linearize = `uniform sampler2D source;
uniform vec2 planes;
uniform bool orthographic, reversed, logarithmic;
varying vec2 v_coord;
float linearDepth() {
	float depth = texture2D(source, v_coord).r;
	if (reversed) depth = 1.0 - depth;
	if (orthographic) return depth;
	float nearPlane = planes.x;
	float farPlane = planes.y;
	if (logarithmic) return clamp((pow(farPlane + 1.0, depth) - 1.0 - nearPlane) / (farPlane - nearPlane), 0.0, 1.0);
	return nearPlane * depth / (farPlane - depth * (farPlane - nearPlane));
}
`;

class DepthFilter extends TexturePassNode
{
	constructor(fragment, values)
	{
		super();
		this.addInput("Texture", "texture");
		this.addOutput("Texture", "texture");
		this.createMaterial(linearize + fragment, {source: null, planes: [0.1, 1000],
			orthographic: false, reversed: false, logarithmic: false, ...values});
	}

	drawDepth(renderer, source, options)
	{
		const {scene} = scriptContext(this);
		const camera = scene && (scene.cameras[0] || scene.defaultCamera);
		const {uniforms} = this.material;
		const planes = source.near_far_planes || (camera ? [camera.near, camera.far] : null);
		const validPlanes = planes && Number.isFinite(planes[0]) && Number.isFinite(planes[1]) &&
			(planes[0] > 0 || source.depthOrthographic) && planes[1] > planes[0];
		uniforms.source.value = source;
		uniforms.planes.value = validPlanes ? planes : [0.1, 1000];
		uniforms.orthographic.value = Boolean(source.depthOrthographic);
		uniforms.reversed.value = Boolean(source.depthReversed);
		uniforms.logarithmic.value = Boolean(source.depthLogarithmic);
		this.draw(renderer, source, options);
		this.target.texture.near_far_planes = uniforms.planes.value;
	}
}

class LinearDepth extends DepthFilter
{
	static get title() {return "Linear Depth";}
	static get desc() {return "Convert camera depth into a normalized grayscale texture.";}

	constructor()
	{
		super(`uniform bool invert;
void main() {
	float value = linearDepth();
	gl_FragColor = vec4(vec3(invert ? 1.0 - value : value), 1.0);
}`, {invert: false});
		this.properties = {precision: 2, invert: false};
		this.addWidget("toggle", "invert", false, null, {property: "invert"});
		this.precisionWidget();
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = this.getInputData(0);
		if (!source || !source.isDepthTexture)
		{
			this.setOutputData(0, null);
			return;
		}
		if (this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.material.uniforms.invert.value = Boolean(this.properties.invert);
		this.drawDepth(renderer, source);
	}
}

class DepthRange extends DepthFilter
{
	static get title() {return "Depth Range";}
	static get desc() {return "Build a focus mask using distance and range, or output linear depth.";}

	constructor()
	{
		super(`uniform float distanceFromCamera, focusRange;
uniform bool onlyDepth;
void main() {
	float depth = linearDepth();
	float diff = abs(depth * planes.y - distanceFromCamera);
	float mask = focusRange > 0.0 ? min(diff / focusRange, 1.0) : (diff == 0.0 ? 0.0 : 1.0);
	gl_FragColor = vec4(onlyDepth ? depth : mask);
}`, {distanceFromCamera: 100, focusRange: 50, onlyDepth: false});
		this.addInput("Distance", "number");
		this.addInput("Range", "number");
		this.properties = {distance: 100, range: 50, only_depth: false, high_precision: false};
		this.addWidget("number", "distance", 100, null, {property: "distance", step: 0.1});
		this.addWidget("number", "range", 50, null, {property: "range", min: 0, step: 0.1});
		this.addWidget("toggle", "only depth", false, null, {property: "only_depth"});
		this.addWidget("toggle", "high precision", false, null, {property: "high_precision"});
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
		const {uniforms} = this.material;
		const distance = this.getInputData(1);
		const range = this.getInputData(2);
		uniforms.distanceFromCamera.value = Number.isFinite(distance) ? distance : this.properties.distance;
		uniforms.focusRange.value = Number.isFinite(range) ? range : this.properties.range;
		uniforms.onlyDepth.value = Boolean(this.properties.only_depth);
		this.drawDepth(renderer, source, {precision: this.properties.high_precision ? 4 : 3});
	}
}

registerNunuNode("nunu/camera/depth_texture", CameraDepthTexture, {category: "Materials", accepts: "Camera", effect: "render"});
registerNunuNode("texture/linear_depth", LinearDepth, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/depth_range", DepthRange, {category: "Materials", accepts: "Texture", effect: "render"});

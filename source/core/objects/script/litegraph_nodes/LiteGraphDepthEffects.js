import registerMaterialSurfaceNodes from "../../../materials/shader-material-nodes.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D} from "./TextureShaderTarget.js";

const {dof, upscale} = registerMaterialSurfaceNodes.depthTextureEffects;

class DepthOfField extends TexturePassNode
{
	static get title() {return "Depth of Field";}
	static get desc() {return "Blur a color texture according to linear camera distance.";}

	constructor()
	{
		super();
		this.addInput("Color", "texture");
		this.addInput("Linear Depth", "texture");
		this.addInput("Camera", "nunu_object,object,camera,component");
		this.addOutput("Texture", "texture");
		this.properties = {focus_distance: 5, max_blur: 8, far: 0, high_precision: false};
		this.addWidget("number", "focus distance", 5, null, {property: "focus_distance", min: 0.01, step: 0.1});
		this.addWidget("number", "maximum blur", 8, null, {property: "max_blur", min: 0, max: 20, step: 0.25});
		this.addWidget("number", "far override", 0, null, {property: "far", min: 0, step: 1});
		this.addWidget("toggle", "high precision", false, null, {property: "high_precision"});
		this.createMaterial(dof, {u_color: null, u_depth: null, u_pixel: [1, 1], u_planes: [0, 1], u_focus: 5, u_blur: 8});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const color = texture2D(this.getInputData(0));
		const depth = texture2D(this.getInputData(1));
		const {scene} = scriptContext(this);
		const camera = this.getInputData(2) || (scene && (scene.cameras[0] || scene.defaultCamera));
		const {focus_distance: focus, max_blur: blur, far: override, high_precision: high} = this.properties;
		const planes = override > 0 ? [0, override] :
			(depth && depth.near_far_planes) || (camera && [camera.near, camera.far]);
		const size = color && color.image;
		const renderer = this.getRenderer();
		if (!size || !size.width || !size.height || !depth || !renderer ||
			!(planes && Number.isFinite(planes[0]) && Number.isFinite(planes[1]) && planes[1] > planes[0]) || !(Number.isFinite(focus) && focus > 0) || !(Number.isFinite(blur) && blur > 0))
		{
			this.setOutputData(0, color);
			return;
		}
		const {uniforms} = this.material;
		uniforms.u_color.value = color;
		uniforms.u_depth.value = depth;
		uniforms.u_pixel.value = [1 / size.width, 1 / size.height];
		uniforms.u_planes.value = planes;
		uniforms.u_focus.value = focus;
		uniforms.u_blur.value = Math.min(blur, 20);
		this.draw(renderer, color, {size: [size.width, size.height], precision: high ? 4 : 3});
	}
}

class DepthAwareUpscale extends TexturePassNode
{
	static get title() {return "Depth-Aware Upscale";}
	static get desc() {return "Upscale color to match a high-resolution depth guide while preserving depth edges.";}

	constructor()
	{
		super();
		this.addInput("tex", "texture");
		this.addInput("lowdepth", "texture");
		this.addInput("highdepth", "texture");
		this.addInput("camera", "nunu_object,object,camera,component");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, depth_sharpness: 64, precision: 2};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("number", "depth sharpness", 64, null, {property: "depth_sharpness", min: 0, max: 256, step: 1});
		this.precisionWidget();
		this.createMaterial(upscale, {u_color: null, u_low_depth: null, u_high_depth: null,
			u_low_size: [1, 1], u_high_size: [1, 1], u_sharpness: 64});
	}

	onGetInputs() {return [["enabled", "boolean"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const color = texture2D(this.getInputData(0));
		const low = texture2D(this.getInputData(1));
		const high = texture2D(this.getInputData(2));
		const enabledSlot = this.findInputSlot("enabled");
		const linkedEnabled = enabledSlot >= 0 ? this.getInputData(enabledSlot) : null;
		const enabled = linkedEnabled ?? this.properties.enabled;
		const {depth_sharpness: sharpness, precision} = this.properties;
		const lowSize = low && low.image;
		const highSize = high && high.image;
		const size = color && color.image;
		const renderer = this.getRenderer();
		if (!enabled || precision === 1 || !renderer || !size || !size.width || !size.height || !lowSize ||
			lowSize.width !== size.width || lowSize.height !== size.height || !highSize || !highSize.width || !highSize.height)
		{
			this.setOutputData(0, color);
			return;
		}
		const {uniforms} = this.material;
		uniforms.u_color.value = color;
		uniforms.u_low_depth.value = low;
		uniforms.u_high_depth.value = high;
		uniforms.u_low_size.value = [size.width, size.height];
		const destination = [highSize.width, highSize.height];
		uniforms.u_high_size.value = destination;
		uniforms.u_sharpness.value = Number.isFinite(sharpness) ? Math.min(256, Math.max(0, sharpness)) : 64;
		this.draw(renderer, color, {size: destination, precision});
	}
}

registerNunuNode("fx/DOF", DepthOfField, {category: "Materials", accepts: "Texture", effect: "render"});
registerNunuNode("texture/depthaware_upscale", DepthAwareUpscale, {category: "Materials", accepts: "Texture", effect: "render"});

import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D, white} from "./TextureShaderTarget.js";

// Spiral depth kernel from LiteScene's Wagner-derived SSAO.
const fragment = `precision highp float;
varying vec2 v_coord;
uniform sampler2D tDepth;
uniform vec2 u_resolution;
uniform vec2 u_planes;
uniform float u_radius;
uniform float u_strength;
uniform bool u_orthographic;
uniform bool u_reverse_depth;
uniform bool u_log_depth;

float readDepth(vec2 uv) {
    vec2 margin = 0.5 / u_resolution;
    float depth = texture2D(tDepth, clamp(uv, margin, 1.0 - margin)).r;
    if (u_reverse_depth) depth = 1.0 - depth;
    if (u_orthographic) return mix(u_planes.x / u_planes.y, 1.0, depth);
    if (u_log_depth) return (exp2(depth * log2(u_planes.y + 1.0)) - 1.0) / u_planes.y;
    return u_planes.x / (u_planes.y - depth * (u_planes.y - u_planes.x));
}

float occluder(float difference) {
    float width = difference < 0.4 ? 0.3 : 2.0;
    float distance = (difference - 0.4) / width;
    float weight = exp(-2.0 * distance * distance);
    // Normalize the old kernel's small response to a flat surface.
    return clamp((weight - 0.0285655) / (1.0 - 0.0285655), 0.0, 1.0);
}

void main() {
    float depth = readDepth(v_coord);
    vec2 stride = u_radius * (1.0 - depth) / (u_resolution * max(depth, 0.125));
    float angle = 0.0;
    float ao = 0.0;
    for (int i = 0; i < 64; ++i) {
        float distance = sqrt((float(i) + 0.5) / 64.0);
        vec2 offset = vec2(cos(angle), sin(angle)) * (distance * stride);
        float difference = (depth - readDepth(v_coord + offset)) * 100.0;
        float weight = occluder(difference);
        if (difference >= 0.4) {
            float opposite = (readDepth(v_coord - offset) - depth) * 100.0;
            weight += (1.0 - weight) * occluder(opposite);
        }
        ao += weight;
        angle += 2.39996323;
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - ao * u_strength / 64.0, 0.0, 1.0)), 1.0);
}
`;

class ScreenSpaceAmbientOcclusion extends TexturePassNode
{
	static get title() {return "SSAO";}
	static get desc() {return "Produce a screen-space ambient occlusion mask from a camera depth texture.";}

	constructor()
	{
		super();
		this.addInput("depth", "texture");
		this.addInput("camera", "nunu_object,object,camera,component");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, intensity: 1, radius: 5, precision: 2};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("number", "intensity", 1, null, {property: "intensity", min: 0, step: 0.05});
		this.addWidget("number", "radius", 5, null, {property: "radius", min: 0, step: 0.25});
		this.precisionWidget();
		this.createMaterial(fragment, {tDepth: null, u_resolution: [1, 1], u_planes: [0.1, 1000],
			u_radius: 5, u_strength: 1, u_orthographic: false, u_reverse_depth: false, u_log_depth: false});
	}

	onGetInputs() {return [["enabled", "boolean"], ["intensity", "number"], ["radius", "number"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const depth = texture2D(this.getInputData(0));
		const {scene} = scriptContext(this);
		const camera = this.getInputData(1) || (scene && (scene.cameras[0] || scene.defaultCamera));
		const enabled = this.getInputData(this.findInputSlot("enabled")) ?? this.properties.enabled;
		const intensity = this.getInputData(this.findInputSlot("intensity")) ?? this.properties.intensity;
		const radius = this.getInputData(this.findInputSlot("radius")) ?? this.properties.radius;
		const {precision} = this.properties;
		const size = depth && depth.image;
		if (!size || !size.width || !size.height || !camera || !camera.isCamera || !enabled || precision === 1 ||
			!(intensity > 0) || !(radius > 0))
		{
			this.setOutputData(0, white);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		const {uniforms} = this.material;
		uniforms.tDepth.value = depth;
		uniforms.u_resolution.value = [size.width, size.height];
		uniforms.u_planes.value = [camera.near, camera.far];
		uniforms.u_radius.value = radius;
		uniforms.u_strength.value = intensity;
		uniforms.u_orthographic.value = Boolean(camera.isOrthographicCamera);
		uniforms.u_reverse_depth.value = Boolean(depth.depthReversed);
		uniforms.u_log_depth.value = Boolean(depth.depthLogarithmic);
		this.draw(renderer, depth, {size: uniforms.u_resolution.value, precision});
	}
}

registerNunuNode("texture/SSAO", ScreenSpaceAmbientOcclusion, {category: "Materials", accepts: "Camera", effect: "render"});

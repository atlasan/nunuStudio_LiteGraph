import {Matrix4} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D} from "./TextureShaderTarget.js";

const fragment = `precision highp float;
varying vec2 v_coord;
uniform sampler2D u_color_texture;
uniform sampler2D u_depth_texture;
uniform mat4 u_inv_vp;
uniform mat4 u_previous_viewprojection_matrix;
uniform vec2 u_camera_planes;
uniform float u_intensity;
uniform float u_ghosting_threshold;
uniform bool u_orthographic;
uniform bool u_reverse_depth;
uniform bool u_log_depth;
uniform bool u_camera_reversed;
#ifndef SAMPLES
#define SAMPLES 16
#endif

float depthAt(vec2 uv) {
    float depth = texture2D(u_depth_texture, uv).r;
    if (u_reverse_depth) depth = 1.0 - depth;
    if (u_log_depth) {
        float nearPlane = u_camera_planes.x;
        float farPlane = u_camera_planes.y;
        float distance = max(nearPlane, exp2(depth * log2(farPlane + 1.0)) - 1.0);
        return farPlane * (distance - nearPlane) / (distance * (farPlane - nearPlane));
    }
    return depth;
}

float linearDepth(float depth) {
    if (u_orthographic) return depth;
    float nearPlane = u_camera_planes.x;
    float farPlane = u_camera_planes.y;
    return nearPlane * depth / (farPlane - depth * (farPlane - nearPlane));
}

void main() {
    float depth = depthAt(v_coord);
    vec4 center = texture2D(u_color_texture, v_coord);
    float clipDepth = u_camera_reversed ? 1.0 - depth : depth * 2.0 - 1.0;
    vec4 world = u_inv_vp * vec4(v_coord * 2.0 - 1.0, clipDepth, 1.0);
    vec4 previous = u_previous_viewprojection_matrix * world;
    if (abs(previous.w) < 0.000001) {
        gl_FragColor = center;
        return;
    }
    vec2 velocity = (previous.xy / previous.w * 0.5 + 0.5 - v_coord) * u_intensity;
    vec2 uv = v_coord - velocity * 0.5;
    vec2 stepUV = velocity / float(SAMPLES);
    vec4 sum = vec4(0.0);
    float count = 0.0;
    for (int i = 0; i < SAMPLES; ++i) {
        #ifdef GHOST_CORRECTION
        if (abs(linearDepth(depthAt(uv)) - linearDepth(depth)) <= u_ghosting_threshold)
        #endif
        {
            sum += texture2D(u_color_texture, uv);
            count += 1.0;
        }
        uv += stepUV;
    }
    gl_FragColor = count > 0.0 ? sum / count : center;
}
`;

class CameraMotionBlur extends TexturePassNode
{
	static get title() {return "Camera Motion Blur";}
	static get desc() {return "Reproject the depth texture through the previous camera to blur camera movement.";}

	constructor()
	{
		super();
		this.addInput("color", "texture");
		this.addInput("depth", "texture");
		this.addInput("camera", "nunu_object,object,camera");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, intensity: 1, ghosting_mitigation: true, ghosting_threshold: 0.4,
			freeze_camera: false, low_quality: false, precision: 2};
		for (const [label, property] of [["enabled", "enabled"], ["depth rejection", "ghosting_mitigation"],
			["freeze camera history", "freeze_camera"], ["four samples", "low_quality"]])
		{
			this.addWidget("toggle", label, this.properties[property], null, {property});
		}
		this.addWidget("number", "intensity", 1, null, {property: "intensity", min: 0, step: 0.05});
		this.addWidget("number", "depth threshold", 0.4, null, {property: "ghosting_threshold", min: 0, step: 0.025});
		this.precisionWidget();
		this.current = new Matrix4();
		this.previous = new Matrix4();
		this.createMaterial(fragment, {u_color_texture: null, u_depth_texture: null, u_inv_vp: new Matrix4(),
			u_previous_viewprojection_matrix: this.previous, u_camera_planes: [0.1, 1000], u_intensity: 1,
			u_ghosting_threshold: 0.4, u_orthographic: false, u_reverse_depth: false, u_log_depth: false, u_camera_reversed: false});
	}

	onGetInputs() {return [["enabled", "boolean"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		const depth = texture2D(this.getInputData(1));
		const {scene} = scriptContext(this);
		const camera = this.getInputData(2) || (scene && (scene.cameras[0] || scene.defaultCamera));
		const linked = this.getInputData(3);
		const enabled = linked == null ? this.properties.enabled : Boolean(linked);
		const {precision, intensity, ghosting_threshold, freeze_camera, low_quality, ghosting_mitigation} = this.properties;
		if (!source || !depth || !camera || !camera.isCamera || !enabled || precision === 1)
		{
			this.lastCamera = null;
			this.setOutputData(0, source);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		camera.updateWorldMatrix(true, false);
		const current = this.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
		if (this.lastCamera !== camera)
		{
			this.lastCamera = camera;
			this.previous.copy(current);
		}
		const amount = Number.isFinite(intensity) ? intensity : 1;
		if (!current.equals(this.previous) && amount !== 0)
		{
			const samples = low_quality ? 4 : 16;
			const reject = Boolean(ghosting_mitigation);
			if (this.samples !== samples || this.reject !== reject)
			{
				this.samples = samples;
				this.reject = reject;
				this.material.defines = reject ? {SAMPLES: samples, GHOST_CORRECTION: 1} : {SAMPLES: samples};
				this.material.needsUpdate = true;
			}
			const {uniforms} = this.material;
			uniforms.u_color_texture.value = source;
			uniforms.u_depth_texture.value = depth;
			uniforms.u_inv_vp.value.copy(current).invert();
			uniforms.u_camera_planes.value = [camera.near, camera.far];
			uniforms.u_intensity.value = amount;
			uniforms.u_ghosting_threshold.value = Number.isFinite(ghosting_threshold) ? Math.max(0, ghosting_threshold) : 0.4;
			uniforms.u_orthographic.value = Boolean(camera.isOrthographicCamera);
			uniforms.u_reverse_depth.value = Boolean(depth.depthReversed);
			uniforms.u_log_depth.value = Boolean(depth.depthLogarithmic);
			uniforms.u_camera_reversed.value = Boolean(camera.reversedDepth);
			this.draw(renderer, source, {precision: precision === 5 ? 2 : precision});
		}
		else this.setOutputData(0, source);
		if (!freeze_camera) this.previous.copy(current);
	}

	onStop()
	{
		this.lastCamera = null;
		super.onStop();
	}
}

registerNunuNode("texture/motionBlur", CameraMotionBlur, {category: "Materials", accepts: "Camera", effect: "render"});

import {Color, Matrix4, Vector3} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, black, texture2D} from "./TextureShaderTarget.js";

const fragment = `precision highp float;
varying vec2 v_coord;
uniform sampler2D u_color, u_depth;
#ifdef SHADOW_COMPARE
uniform highp sampler2DShadow u_shadow;
#else
uniform sampler2D u_shadow;
#endif
uniform mat4 u_inverse_camera, u_light_projection;
uniform vec2 u_camera_planes, u_cone;
uniform vec3 u_light_position, u_to_light, u_light_color;
uniform float u_intensity, u_attenuation, u_bias;
uniform bool u_camera_reversed, u_depth_reversed, u_log_depth, u_shadow_reversed, u_spot;

float visibility(vec3 point) {
    vec4 projected = u_light_projection * vec4(point, 1.0);
    if (projected.w <= 0.0) return 0.0;
    vec3 clip = projected.xyz / projected.w;
    vec2 uv = clip.xy * 0.5 + 0.5;
    float depth = u_shadow_reversed ? clip.z : clip.z * 0.5 + 0.5;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) || depth < 0.0 || depth > 1.0)
        return 0.0;
    depth += u_shadow_reversed ? u_bias : -u_bias;
    #ifdef SHADOW_COMPARE
    return texture(u_shadow, vec3(uv, depth));
    #else
    vec4 sampleDepth = texture2D(u_shadow, uv);
    #ifdef SHADOW_PACKED
    float stored = dot(sampleDepth, vec4(1.0 / 16777216.0, 1.0 / 65536.0, 1.0 / 256.0, 1.0));
    #else
    float stored = sampleDepth.r;
    #endif
    return step(0.0, u_shadow_reversed ? depth - stored : stored - depth);
    #endif
}

float scattering(float cosine) {
    const float g = 0.5;
    return (1.0 - g * g) / (12.5663706 * pow(1.0 + g * g - 2.0 * g * cosine, 1.5));
}

void main() {
    vec4 color = texture2D(u_color, v_coord);
    float depth = texture2D(u_depth, v_coord).r;
    if (u_depth_reversed) depth = 1.0 - depth;
    if (u_log_depth) {
        float nearPlane = u_camera_planes.x;
        float farPlane = u_camera_planes.y;
        float distance = max(nearPlane, exp2(depth * log2(farPlane + 1.0)) - 1.0);
        depth = farPlane * (distance - nearPlane) / (distance * (farPlane - nearPlane));
    }
    vec2 xy = v_coord * 2.0 - 1.0;
    vec4 nearPoint = u_inverse_camera * vec4(xy, u_camera_reversed ? 1.0 : -1.0, 1.0);
    vec4 farPoint = u_inverse_camera * vec4(xy, u_camera_reversed ? 1.0 - depth : depth * 2.0 - 1.0, 1.0);
    vec3 start = nearPoint.xyz / nearPoint.w;
    vec3 delta = farPoint.xyz / farPoint.w - start;
    float distance = length(delta);
    if (distance <= 0.00001) {
        gl_FragColor = color;
        return;
    }
    vec3 ray = delta / distance;
    const int samples = 64;
    vec3 stride = delta / float(samples);
    vec3 samplePoint = start + stride * 0.5;
    float brightness = 0.0;
    for (int i = 0; i < samples; ++i) {
        vec3 toLight = u_spot ? normalize(u_light_position - samplePoint) : u_to_light;
        float cone = u_spot ? smoothstep(u_cone.x, u_cone.y, dot(toLight, u_to_light)) : 1.0;
        brightness += cone * visibility(samplePoint) * scattering(dot(ray, toLight));
        samplePoint += stride;
    }
    float weight = clamp(pow(max(0.0, u_intensity * brightness * distance / 4096.0), u_attenuation), 0.0, 1.0);
    gl_FragColor = vec4(mix(color.rgb, u_light_color, weight), color.a);
}
`;

class VolumetricLight extends TexturePassNode
{
	static get title() {return "Volumetric Light";}
	static get desc() {return "Scatter a spot or directional light through the visible depth using its shadow map.";}

	constructor()
	{
		super();
		this.addInput("color", "texture");
		this.addInput("depth", "texture");
		this.addInput("camera", "nunu_object,object,camera,component");
		this.addInput("light", "nunu_object,object,light,component");
		this.addOutput("out", "texture");
		this.properties = {enabled: true, intensity: 1, attenuation: 2, precision: 2};
		this.addWidget("toggle", "enabled", true, null, {property: "enabled"});
		this.addWidget("number", "intensity", 1, null, {property: "intensity", min: 0, step: 0.25});
		this.addWidget("number", "attenuation", 2, null, {property: "attenuation", min: 0.05, step: 0.05});
		this.precisionWidget();
		this.createMaterial(fragment, {u_color: null, u_depth: null, u_shadow: null,
			u_inverse_camera: new Matrix4(), u_light_projection: new Matrix4(), u_camera_planes: [0.1, 1000],
			u_light_position: new Vector3(), u_to_light: new Vector3(), u_light_color: new Color(),
			u_cone: [0, 1], u_intensity: 1, u_attenuation: 2, u_bias: 0,
			u_camera_reversed: false, u_depth_reversed: false, u_log_depth: false, u_shadow_reversed: false, u_spot: false});
	}

	onGetInputs() {return [["enabled", "boolean"], ["intensity", "number"], ["attenuation", "number"]];}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const color = texture2D(this.getInputData(0));
		const depth = texture2D(this.getInputData(1));
		const {scene} = scriptContext(this);
		const camera = this.getInputData(2) || (scene && (scene.cameras[0] || scene.defaultCamera));
		const light = this.getInputData(3);
		const enabled = this.getInputData(this.findInputSlot("enabled")) ?? this.properties.enabled;
		const intensity = this.getInputData(this.findInputSlot("intensity")) ?? this.properties.intensity;
		const attenuation = this.getInputData(this.findInputSlot("attenuation")) ?? this.properties.attenuation;
		const renderer = this.getRenderer();
		const shadow = light && (light.isDirectionalLight || light.isSpotLight) && light.shadow;
		const map = shadow && shadow.map && shadow.map.depthTexture;
		const size = depth && depth.image;
		if (!enabled || this.properties.precision === 1 || !size || !size.width || !size.height ||
			!camera || !camera.isCamera || !map || !light.visible || !light.castShadow ||
			!renderer || !renderer.shadowMap.enabled || !(intensity > 0) || !(light.intensity > 0))
		{
			this.setOutputData(0, color || black);
			return;
		}

		const compare = map.compareFunction !== null;
		if (this.compare !== compare)
		{
			this.compare = compare;
			this.material.defines = compare ? {SHADOW_COMPARE: 1} : {};
			this.material.needsUpdate = true;
		}
		camera.updateWorldMatrix(true, false);
		const {uniforms} = this.material;
		uniforms.u_color.value = color || black;
		uniforms.u_depth.value = depth;
		uniforms.u_shadow.value = map;
		uniforms.u_inverse_camera.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
		uniforms.u_light_projection.value.multiplyMatrices(shadow.camera.projectionMatrix, shadow.camera.matrixWorldInverse);
		uniforms.u_camera_planes.value = [camera.near, camera.far];
		uniforms.u_light_position.value.setFromMatrixPosition(shadow.camera.matrixWorld);
		shadow.camera.getWorldDirection(uniforms.u_to_light.value).negate();
		uniforms.u_light_color.value.copy(light.color).multiplyScalar(light.intensity);
		uniforms.u_spot.value = Boolean(light.isSpotLight);
		if (light.isSpotLight)
		{
			const outer = Math.cos(light.angle);
			uniforms.u_cone.value = [outer, Math.max(outer + 0.00001, Math.cos(light.angle * (1 - light.penumbra)))];
		}
		uniforms.u_intensity.value = intensity;
		uniforms.u_attenuation.value = attenuation > 0 ? attenuation : 2;
		uniforms.u_bias.value = -shadow.bias;
		uniforms.u_camera_reversed.value = Boolean(camera.reversedDepth);
		uniforms.u_depth_reversed.value = Boolean(depth.depthReversed);
		uniforms.u_log_depth.value = Boolean(depth.depthLogarithmic);
		uniforms.u_shadow_reversed.value = Boolean(shadow.camera.reversedDepth);
		this.draw(renderer, color, {size: [size.width, size.height], precision: this.properties.precision});
	}
}

registerNunuNode("texture/volumetric_light", VolumetricLight, {category: "Materials", accepts: "Camera and Light", effect: "render"});

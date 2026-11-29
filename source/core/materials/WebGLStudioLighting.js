const input = `
#ifndef SNIPPET_INPUT
#define SNIPPET_INPUT
struct Input {
	vec4 color;
	vec3 vertex, normal;
	vec2 uv, uv1;
	vec3 camPos;
	float camDist;
	vec3 viewDir, worldPos, worldNormal;
	vec4 screenPos;
};
Input getInput() {
	Input data;
	data.color = vec4(1.0);
	data.vertex = data.worldPos = v_pos;
	data.normal = v_normal;
	data.worldNormal = normalize(v_normal);
	data.uv = data.uv1 = v_uvs;
	data.camPos = cameraPosition;
	vec3 view = cameraPosition - v_pos;
	data.camDist = length(view);
	data.viewDir = view / max(data.camDist, 0.000001);
	data.screenPos = vec4(gl_FragCoord.xy / gl_FragCoord.w * 0.5 + 0.5, gl_FragCoord.zw);
	return data;
}
#endif
`;

const surface = `
#ifndef SNIPPET_SURFACE
#define SNIPPET_SURFACE
struct SurfaceOutput {
	vec3 Albedo, Normal, Emission, Ambient;
	float Specular, Gloss, Alpha, Reflectivity;
	vec4 Extra;
};
SurfaceOutput getSurfaceOutput() {
	return SurfaceOutput(u_material_color.rgb, normalize(v_normal), vec3(0.0), vec3(1.0),
		0.5, 10.0, u_material_color.a, 0.0, vec4(0.0));
}
#endif
`;

const perturbNormal = `
#ifndef SNIPPET_PERTURB_NORMAL
#define SNIPPET_PERTURB_NORMAL
mat3 cotangent_frame(vec3 normal, vec3 position, vec2 uv) {
	vec3 dp1 = dFdx(position);
	vec3 dp2 = dFdy(position);
	vec2 duv1 = dFdx(uv);
	vec2 duv2 = dFdy(uv);
	vec3 tangent = cross(dp2, normal) * duv1.x + cross(normal, dp1) * duv2.x;
	vec3 bitangent = cross(dp2, normal) * duv1.y + cross(normal, dp1) * duv2.y;
	float scale = inversesqrt(max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 1e-12));
	return mat3(tangent * scale, bitangent * scale, normal);
}
vec3 perturbNormal(vec3 normal, vec3 position, vec2 uv, vec3 pixel) {
	return normalize(cotangent_frame(normal, position, uv) * (pixel * (255.0 / 127.0) - 128.0 / 127.0));
}
#endif
`;

const packDepth = `
float linearDepth(float z, float near, float far) {
	return (z - near) / (far - near);
}
float linearDepthNormalized(float z, float near, float far) {
	return 2.0 * near * far / (far + near - (2.0 * z - 1.0) * (far - near));
}
vec4 PackDepth32(float depth) {
	vec4 component = fract(depth * vec4(16777216.0, 65536.0, 256.0, 1.0));
	return component - component.xxyz * vec4(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
}
`;

const lightStructs = `
#ifndef SB_LIGHT_STRUCTS
#define SB_LIGHT_STRUCTS
struct Light {
	vec4 Info;
	vec3 Color, Ambient, Position, Front;
	vec4 ConeInfo, Attenuation;
	float Offset;
	vec4 Extra;
	mat4 Matrix;
	float Distance;
};
Light getLight() {
	Light light;
	light.Info = vec4(0.0);
	light.Color = light.Position = light.Front = vec3(0.0);
	light.ConeInfo = light.Attenuation = light.Extra = vec4(0.0);
	light.Offset = light.Distance = 0.0;
	light.Matrix = mat4(1.0);
	#ifdef LG_NATIVE_LIGHT_UNIFORMS
		light.Ambient = ambientLightColor;
	#else
		light.Ambient = vec3(1.0);
	#endif
	return light;
}
struct FinalLight {
	vec3 Color, Ambient;
	float Diffuse, Specular;
	vec3 Emission, Reflection;
	float Attenuation;
	vec3 Vector;
	float Shadow;
	vec3 Direct;
};
#endif
`;

const light = `
${input}
${surface}
${lightStructs}
#ifndef LG_LEGACY_LIGHT
#define LG_LEGACY_LIGHT
#ifdef LG_USE_LEGACY_LIGHTS
void addLegacyLight(inout FinalLight result, SurfaceOutput surface, vec3 normal, vec3 reflectedView, IncidentLight incident) {
	if (!incident.visible) return;
	float diffuse = max(dot(normal, incident.direction), 0.0);
	float specular = surface.Specular * pow(clamp(dot(reflectedView, -incident.direction), 0.001, 1.0), surface.Gloss);
	result.Direct += incident.color * (diffuse + specular);
	result.Diffuse += diffuse;
	result.Specular += specular;
	result.Color += incident.color;
	result.Vector = incident.direction;
}
#endif
FinalLight computeLight(SurfaceOutput surface, Input data, Light light) {
	FinalLight reflectedLight = FinalLight(vec3(0.0), light.Ambient, 0.0, 0.0, surface.Emission,
		vec3(0.0), 1.0, vec3(0.0), 1.0, vec3(0.0));
	#ifdef LG_USE_LEGACY_LIGHTS
		vec3 normal = normalize(mat3(viewMatrix) * surface.Normal);
		vec3 reflectedView = reflect(mat3(viewMatrix) * data.viewDir, normal);
		vec3 vViewPosition = -(viewMatrix * vec4(data.worldPos, 1.0)).xyz;
		#define RE_Direct(incident, position, normal, view, coat, material, result) addLegacyLight(result, surface, normal, reflectedView, incident)
		#include <lights_fragment_begin>
		#undef RE_Direct
	#endif
	return reflectedLight;
}
vec3 applyLight(SurfaceOutput surface, FinalLight light) {
	return max(surface.Albedo * (surface.Ambient * light.Ambient + light.Direct * light.Shadow) + surface.Emission, vec3(0.0));
}
vec3 processLight(SurfaceOutput surface, Input data, Light light) {
	return applyLight(surface, computeLight(surface, data, light));
}
#endif
`;

const testShadow = `
#ifndef LG_LEGACY_TEST_SHADOW
#define LG_LEGACY_TEST_SHADOW
${lightStructs}
float testShadow(Light light) {
	#ifdef LG_NATIVE_LIGHT_UNIFORMS
		return getShadowMask();
	#else
		return 1.0;
	#endif
}
#endif
`;

export const legacyShadowVertexBlock = `
#ifndef LG_LEGACY_APPLY_LIGHT
#define LG_LEGACY_APPLY_LIGHT
void applyLight(vec3 position) {
	#ifdef LG_LEGACY_SHADOW_COORDINATES
		lgLegacyShadowPosition = vec4(position, 1.0);
	#endif
}
#endif
`;

const reflection = `
${input}
${surface}
#ifndef LG_LEGACY_REFLECTION
#define LG_LEGACY_REFLECTION
uniform samplerCube lg_environmentCube;
uniform sampler2D lg_environmentImage;
uniform sampler2D lg_planarReflection;
uniform mat4 lg_planarMatrix;
uniform int lg_environmentType;
uniform float lg_environmentFlip;
uniform vec4 lg_backgroundColor;
vec3 getEnvironmentColor(vec3 direction, float area) {
	if (lg_environmentType == 1) {
		vec3 ray = -direction;
		ray.x *= lg_environmentFlip;
		return textureCube(lg_environmentCube, ray).rgb;
	}
	if (lg_environmentType == 2) {
		vec2 uv = vec2(0.5 + atan(direction.z, direction.x) / 6.28318530718,
			0.5 + asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265359);
		return texture2D(lg_environmentImage, uv).rgb;
	}
	return lg_backgroundColor.rgb;
}
vec4 applyReflection(Input data, SurfaceOutput surface, vec4 color) {
	#ifdef LG_USE_LEGACY_LIGHTS
		vec3 reflected = getEnvironmentColor(reflect(data.viewDir, surface.Normal), 0.0);
		if (lg_environmentType == 3) {
			vec4 projected = lg_planarMatrix * vec4(data.worldPos, 1.0);
			vec2 uv = projected.xy / projected.w;
			uv += (mat3(viewMatrix) * (surface.Normal - data.worldNormal)).xy * 0.1;
			reflected = texture2D(lg_planarReflection, uv).rgb;
		}
		color.rgb = mix(color.rgb, reflected, clamp(surface.Reflectivity, 0.0, 1.0));
	#endif
	return color;
}
#endif
`;

export const fragmentBlocks = {
	shaderblock: {
		light, testShadow, applyReflection: reflection,
		firstPass: "#define BLOCK_FIRSTPASS",
		lastPass: "#define BLOCK_LASTPASS"
	},
	snippet: {input, surface, light_structs: lightStructs, perturbNormal, PackDepth32: packDepth}
};

const shadowFlag = `
#ifdef USE_SHADOWMAP
#define BLOCK_TESTSHADOW
#ifndef TESTSHADOW
#define TESTSHADOW
#endif
#endif`;

export function withLegacyLightUniforms(fragmentSource, directShadow)
{
	// Keep shared shadow uniforms at the renderer's precision in both stages.
	return `#define LG_NATIVE_LIGHT_UNIFORMS
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
${directShadow ? `${shadowFlag}\n#include <shadowmask_pars_fragment>` : ""}
${fragmentSource}`;
}

export function withLegacyShadowCoordinates(vertexSource)
{
	const hasLegacyNormal = /\bvarying\s+(?:(?:lowp|mediump|highp)\s+)?vec3\s+[^;]*\bv_normal\b[^;]*;/.test(vertexSource);
	const normal = hasLegacyNormal ? "mat3(viewMatrix) * v_normal" : "normalMatrix * normal";
	// Prefer the explicit legacy shadow position, and recover it from clip space when the shader omits applyLight.
	return `
#include <common>
#include <shadowmap_pars_vertex>
${shadowFlag}
#define LG_LEGACY_SHADOW_COORDINATES
vec4 lgLegacyShadowPosition;
#define main lgLegacyVertexMain
${vertexSource}
#undef main
void main() {
	lgLegacyShadowPosition = vec4(0.0);
	lgLegacyVertexMain();
	vec4 worldPosition = lgLegacyShadowPosition;
	if (worldPosition.w == 0.0) {
		worldPosition = inverse(projectionMatrix * viewMatrix) * gl_Position;
		worldPosition /= worldPosition.w;
	}
	vec4 mvPosition = viewMatrix * worldPosition;
	vec3 transformedNormal = normalize(${normal});
	#include <shadowmap_vertex>
}
`;
}

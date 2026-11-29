// Adapted from LiteGraph’s viewport gamma and FXAA shaders.
const sampling = `uniform bool u_linear;
vec4 sampleViewport(sampler2D samplerValue, vec2 uv) {
    ivec2 size = textureSize(samplerValue, 0);
    vec2 imageSize = vec2(size);
    vec2 pixels = uv * imageSize;
    vec2 footprint = max(abs(dFdx(pixels)), abs(dFdy(pixels)));
    if (max(footprint.x, footprint.y) > 1.0) return texture2D(samplerValue, uv);
    ivec2 edge = size - 1;
    if (!u_linear) return texelFetch(samplerValue, clamp(ivec2(floor(pixels)), ivec2(0), edge), 0);
    pixels -= 0.5;
    ivec2 point = ivec2(floor(pixels));
    vec2 fraction = fract(pixels);
    vec4 a = texelFetch(samplerValue, clamp(point, ivec2(0), edge), 0);
    vec4 b = texelFetch(samplerValue, clamp(point + ivec2(1, 0), ivec2(0), edge), 0);
    vec4 c = texelFetch(samplerValue, clamp(point + ivec2(0, 1), ivec2(0), edge), 0);
    vec4 d = texelFetch(samplerValue, clamp(point + ivec2(1), ivec2(0), edge), 0);
    return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
}`;

const gammaFragment = `precision highp float;
		varying vec2 v_coord;
${sampling}
		uniform sampler2D u_texture;
		uniform float u_igamma;
		void main() {
			vec4 color = sampleViewport( u_texture, v_coord);
			color.xyz = pow(color.xyz, vec3(u_igamma) );
		   gl_FragColor = color;
		}`;

const aaFragment = `precision highp float;
		varying vec2 v_coord;
${sampling}
		uniform sampler2D u_texture;
		uniform vec2 uViewportSize;
		uniform vec2 inverseVP;
		uniform float u_igamma;
		#define FXAA_REDUCE_MIN   (1.0/ 128.0)
		#define FXAA_REDUCE_MUL   (1.0 / 8.0)
		#define FXAA_SPAN_MAX     8.0

		/* from mitsuhiko/webgl-meincraft based on the code on geeks3d.com */
		vec4 applyFXAA(sampler2D tex, vec2 fragCoord)
		{
			vec4 color = vec4(0.0);
			/*vec2 inverseVP = vec2(1.0 / uViewportSize.x, 1.0 / uViewportSize.y);*/
			vec3 rgbNW = sampleViewport(tex, (fragCoord + vec2(-1.0, -1.0)) * inverseVP).xyz;
			vec3 rgbNE = sampleViewport(tex, (fragCoord + vec2(1.0, -1.0)) * inverseVP).xyz;
			vec3 rgbSW = sampleViewport(tex, (fragCoord + vec2(-1.0, 1.0)) * inverseVP).xyz;
			vec3 rgbSE = sampleViewport(tex, (fragCoord + vec2(1.0, 1.0)) * inverseVP).xyz;
			vec3 rgbM  = sampleViewport(tex, fragCoord  * inverseVP).xyz;
			vec3 luma = vec3(0.299, 0.587, 0.114);
			float lumaNW = dot(rgbNW, luma);
			float lumaNE = dot(rgbNE, luma);
			float lumaSW = dot(rgbSW, luma);
			float lumaSE = dot(rgbSE, luma);
			float lumaM  = dot(rgbM,  luma);
			float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
			float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));

			vec2 dir;
			dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
			dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));

			float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * FXAA_REDUCE_MUL), FXAA_REDUCE_MIN);

			float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
			dir = min(vec2(FXAA_SPAN_MAX, FXAA_SPAN_MAX), max(vec2(-FXAA_SPAN_MAX, -FXAA_SPAN_MAX), dir * rcpDirMin)) * inverseVP;

			vec3 rgbA = 0.5 * (sampleViewport(tex, fragCoord * inverseVP + dir * (1.0 / 3.0 - 0.5)).xyz +
				sampleViewport(tex, fragCoord * inverseVP + dir * (2.0 / 3.0 - 0.5)).xyz);
			vec3 rgbB = rgbA * 0.5 + 0.25 * (sampleViewport(tex, fragCoord * inverseVP + dir * -0.5).xyz +
				sampleViewport(tex, fragCoord * inverseVP + dir * 0.5).xyz);

			//return vec4(rgbA,1.0);
			float lumaB = dot(rgbB, luma);
			if ((lumaB < lumaMin) || (lumaB > lumaMax))
				color = vec4(rgbA, 1.0);
			else
				color = vec4(rgbB, 1.0);
			if(u_igamma != 1.0)
				color.xyz = pow( color.xyz, vec3(u_igamma) );
			return color;
		}

		void main() {
		   gl_FragColor = applyFXAA( u_texture, v_coord * uViewportSize) ;
		}`;

export {aaFragment, gammaFragment};

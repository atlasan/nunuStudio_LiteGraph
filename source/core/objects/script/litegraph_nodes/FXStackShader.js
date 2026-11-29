function buildFXStackPasses(active, registry, helpers)
{
	const groups = [];
	let group = [];
	let hasColor = false;
	let samplers = 0;
	for (const {name, index} of active)
	{
		const effect = registry[name];
		const count = Object.values(effect.uniforms || {}).filter((setting) => setting.type === "sampler2D").length;
		if (group.length && (effect.break_pass || (effect.uv_code && hasColor) || samplers + count > 6))
		{
			groups.push(group);
			group = [];
			hasColor = false;
			samplers = 0;
		}
		group.push({effect, index});
		hasColor ||= Boolean(effect.code);
		samplers += count;
	}
	if (group.length) groups.push(group);
	return groups.map((group) =>
	{
		const functions = new Set();
		const uniforms = [];
		const coordinateCode = [];
		const colorCode = [];
		for (const {effect, index} of group)
		{
			for (const name of effect.functions || []) functions.add(name);
			for (const [key, setting] of Object.entries(effect.uniforms || {}))
			{
				const type = setting.type === "color3" ? "vec3" : setting.type === "color4" ? "vec4" : setting.type;
				uniforms.push({key, setting, type, index, name: setting.name + index});
			}
			if (effect.uv_code) coordinateCode.push(effect.uv_code.replace(/@/g, String(index)));
			if (effect.code) colorCode.push(effect.code.replace(/@/g, String(index)));
		}
		const fragment = `precision highp float;
varying vec2 v_coord;
uniform sampler2D u_texture, u_depth_texture;
uniform vec2 u_viewport, u_iviewport, u_depth_range, u_random;
uniform float u_aspect;
${uniforms.map(({name, type}) => "uniform " + type + " " + name + ";").join("\n")}
${Array.from(functions, (name) => {
	const code = helpers[name];
	// Legacy LUT textures use a 512 x 512 atlas. Sampling their texel centers avoids changing asset sampler state.
	return name === "LUT" ? code.replace(/texture2D\(textureB, (texPos[12])\)/g,
		"texture2D(textureB, (floor(clamp($1, vec2(0.0), vec2(0.999999)) * 512.0) + 0.5) / 512.0)") : code;
}).join("\n")}
void main() {
	vec2 uv = v_coord;
	vec2 to_center = vec2(0.5) - uv;
	float dist_to_center = length(to_center);
	${coordinateCode.join("\n")}
	vec4 color = texture2D(u_texture, uv);
	${colorCode.join("\n")}
	gl_FragColor = color;
}`;
		return {fragment, uniforms};
	});
}

const fxStackMix = `precision highp float;
varying vec2 v_coord;
uniform sampler2D u_texture, u_original;
uniform float u_intensity;
void main() {
	gl_FragColor = mix(texture2D(u_original, v_coord), texture2D(u_texture, v_coord), u_intensity);
}`;

export {buildFXStackPasses, fxStackMix};

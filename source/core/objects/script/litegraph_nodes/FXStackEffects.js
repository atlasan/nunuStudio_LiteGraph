// Built-in effects from LiteScene FXStack. Names and setting keys are part of its saved graph format.
export const effects = {
	"brightness_contrast": {
		name: "Brightness & Contrast",
		code: "color.xyz = (color.xyz * u_brightness@ - vec3(0.5)) * u_contrast@ + vec3(0.5);",
		uniforms: {
			"brightness": {"name": "u_brightness", "type": "float", "value": 1, "step": 0.01},
			"contrast": {"name": "u_contrast", "type": "float", "value": 1, "step": 0.01}
		}
	},
	"hue_saturation": {
		name: "Hue & Saturation",
		functions: ["HSV"],
		code: "color.xyz = rgb2hsv(color.xyz); color.xz += vec2(u_hue@,u_brightness@); color.y *= u_saturation@; color.xyz = hsv2rgb(color.xyz);",
		uniforms: {
			"hue": {"name": "u_hue", "type": "float", "value": 0, "step": 0.01},
			"saturation": {"name": "u_saturation", "type": "float", "value": 1, "step": 0.01},
			"brightness": {"name": "u_brightness", "type": "float", "value": 0, "step": 0.01}
		}
	},
	"invert": {
		name: "Invert color",
		code: "color.xyz = vec3(1.0) - color.xyz;"
	},
	"threshold": {
		name: "Threshold",
		code: "color.xyz = vec3( smoothstep( u_threshold@ - u_threshold_width@ * 0.5, u_threshold@ + u_threshold_width@ * 0.5,  length(color.xyz) ));",
		uniforms: {
			"threshold": {"name": "u_threshold", "type": "float", "value": 0.5, "min": 0, "max": 2, "step": 0.01},
			"threshold_width": {"name": "u_threshold_width", "type": "float", "value": 0.01, "min": 0, "max": 1, "step": 0.001}
		}
	},
	"colorize": {
		name: "Colorize",
		code: "color.xyz = color.xyz * (u_colorize@ + vec3(u_vibrance@ * 0.1)) * (1.0 + u_vibrance@);",
		uniforms: {
			"colorize": {"name": "u_colorize", "type": "color3", "value": [1,1,1]},
			"vibrance": {"name": "u_vibrance", "type": "float", "value": 0, "min": 0, "max": 2, "step": 0.01}
		}
	},
	"color_add": {
		name: "Color add",
		code: "color.xyz = color.xyz + u_coloradd@;",
		uniforms: {
			"color_add": {"name": "u_coloradd", "type": "color3", "value": [0.1,0.1,0.1]}
		}
	},
	"fog": {
		name: "fog",
		code: "float z_n@ = 2.0 * texture2D( u_depth_texture, v_coord).x - 1.0;float cam_dist@ = 2.0 * u_depth_range.x * u_depth_range.y / (u_depth_range.y + u_depth_range.x - z_n@ * (u_depth_range.y - u_depth_range.x));float fog_factor@ = 1. - 1.0 / exp(max(0.0,cam_dist@ - u_fog_start@) * u_fog_density@);color.xyz = mix( color.xyz, u_fog_color@, fog_factor@ );",
		uniforms: {
			"fog_color": {"name": "u_fog_color", "type": "color3", "value": [0.1,0.1,0.1]},
			"fog_start": {"name": "u_fog_start", "type": "float", "value": 10},
			"fog_density": {"name": "u_fog_density", "type": "float", "precision": 0.00001, "value": 0.001, "step": 0.00001}
		}
	},
	"vigneting": {
		name: "Vigneting",
		code: "color.xyz = mix( color.xyz * max( 1.0 - (dist_to_center * u_radius@ / 0.7071), 0.0), color.xyz, u_vigneting@);",
		uniforms: {
			"radius": {"name": "u_radius", "type": "float", "value": 1},
			"intensity": {"name": "u_vigneting", "type": "float", "value": 1, "min": 0, "max": 2, "step": 0.01}
		}
	},
	"aberration": {
		name: "Chromatic Aberration",
		break_pass: true,
		code: "color.x = texture2D(u_texture, uv - to_center * 0.001 * u_difraction@ ).x;color.z = texture2D(u_texture, uv + to_center * 0.001 * u_difraction@ ).z;",
		uniforms: {
			"difraction": {"name": "u_difraction", "type": "float", "value": 1}
		}
	},
	"halftone": {
		name: "Halftone",
		functions: ["pattern"],
		code: "color.x = ( (color.x * 10.0 - 5.0) + pattern( u_halftone_angle@, u_halftone_size@ ) );color.y = ( (color.y * 10.0 - 5.0) + pattern( u_halftone_angle@ + 0.167, u_halftone_size@ ) );color.z = ( (color.z * 10.0 - 5.0) + pattern( u_halftone_angle@ + 0.333, u_halftone_size@ ) );",
		uniforms: {
			"Halftone angle": {"name": "u_halftone_angle", "type": "float", "value": 0, "step": 0.01},
			"Halftone size": {"name": "u_halftone_size", "type": "float", "value": 1, "step": 0.01}
		}
	},
	"halftoneBN": {
		name: "Halftone B/N",
		functions: ["pattern"],
		code: "color.xyz = vec3( (length(color.xyz) * 10.0 - 5.0) + pattern( u_halftone_angle@, u_halftone_size@ ) );",
		uniforms: {
			"Halftone angle": {"name": "u_halftone_angle", "type": "float", "value": 0, "step": 0.01},
			"Halftone size": {"name": "u_halftone_size", "type": "float", "value": 1, "step": 0.01}
		}
	},
	"lens": {
		name: "Lens Distortion",
		break_pass: true,
		uv_code: "float r2 = u_aspect * u_aspect * (uv.x-0.5) * (uv.x-0.5) + (uv.y-0.5) * (uv.y-0.5); float distort@ = 1. + r2 * (u_lens_k@ + u_lens_kcube@ * sqrt(r2)); uv = vec2( u_lens_scale@ * distort@ * (uv.x-0.5) + 0.5, u_lens_scale@  * distort@ * (uv.y-0.5) + 0.5 );",
		uniforms: {
			"lens_k": {"name": "u_lens_k", "type": "float", "value": -0.15},
			"lens_kcube": {"name": "u_lens_kcube", "type": "float", "value": 0.8},
			"lens_scale": {"name": "u_lens_scale", "type": "float", "value": 1}
		}
	},
	"image": {
		name: "Image",
		code: "vec4 image@ = texture2D( u_image_texture@, (uv - vec2(0.5)) * u_image_scale@ + vec2(0.5)); color.xyz = mix(color.xyz, image@.xyz, image@.a * u_image_alpha@ );",
		uniforms: {
			"image_texture": {"name": "u_image_texture", "type": "sampler2D", "widget": "Texture", "value": ""},
			"image_alpha": {"name": "u_image_alpha", "type": "float", "value": 1, "step": 0.001},
			"image_scale": {"name": "u_image_scale", "type": "vec2", "value": [1,1], "step": 0.001}
		}
	},
	"warp": {
		name: "Warp",
		break_pass: true,
		uv_code: "uv = uv + u_warp_amp@ * (texture2D( u_warp_texture@, uv * u_warp_scale@ + u_warp_offset@ ).xy - vec2(0.5));",
		uniforms: {
			"warp_amp": {"name": "u_warp_amp", "type": "float", "value": 0.01, "step": 0.001},
			"warp_offset": {"name": "u_warp_offset", "type": "vec2", "value": [0,0], "step": 0.001},
			"warp_scale": {"name": "u_warp_scale", "type": "vec2", "value": [1,1], "step": 0.001},
			"warp_texture": {"name": "u_warp_texture", "type": "sampler2D", "widget": "Texture", "value": ""}
		}
	},
	"LUT": {
		name: "LUT",
		functions: ["LUT"],
		code: "color.xyz = mix(color.xyz, LUT( color.xyz, u_lut_texture@ ), u_lut_intensity@);",
		uniforms: {
			"lut_intensity": {"name": "u_lut_intensity", "type": "float", "value": 1, "step": 0.01},
			"lut_texture": {"name": "u_lut_texture", "type": "sampler2D", "filter": "nearest", "wrap": "clamp", "widget": "Texture", "value": ""}
		}
	},
	"pixelate": {
		name: "Pixelate",
		uv_code: "uv = vec2( floor(uv.x * u_width@) / u_width@, floor(uv.y * u_height@) / u_height@ );",
		uniforms: {
			"width": {"name": "u_width", "type": "float", "value": 256, "step": 1, "min": 1},
			"height": {"name": "u_height", "type": "float", "value": 256, "step": 1, "min": 1}
		}
	},
	"quantize": {
		name: "Quantize",
		functions: ["dither"],
		code: "\n\t\tif( u_dither@ > 0.0 )\n\t\t{\n\t\t\tvec3 qcolor@ = floor(color.xyz * u_levels@) / u_levels@;\n\t\t\tvec3 diff@ = (color.xyz - qcolor@) * u_levels@ * u_dither@;\n\t\t\tcolor.xyz = qcolor@ + vec3(dither(diff@.x),dither(diff@.y),dither(diff@.z)) / u_levels@;\n\t\t}\n\t\telse\n\t\t\tcolor.xyz = floor(color.xyz * u_levels@) / u_levels@;\n",
		uniforms: {
			"levels": {"name": "u_levels", "type": "float", "value": 8, "step": 1, "min": 1},
			"dither": {"name": "u_dither", "type": "float", "value": 0.1, "max": 1}
		}
	},
	"edges": {
		name: "Edges",
		break_pass: true,
		code: "vec4 color@ = texture2D(u_texture, uv );\n\t\t\t\tvec4 color_up@ = texture2D(u_texture, uv + vec2(0., u_iviewport.y));\n\t\t\t\tvec4 color_right@ = texture2D(u_texture, uv + vec2(u_iviewport.x,0.));\n\t\t\t\tvec4 color_down@ = texture2D(u_texture, uv + vec2(0., -u_iviewport.y));\n\t\t\t\tvec4 color_left@ = texture2D(u_texture, uv + vec2(-u_iviewport.x,0.));\n\t\t\t\tcolor = u_edges_factor@ * (abs(color@ - color_up@) + abs(color@ - color_down@) + abs(color@ - color_left@) + abs(color@ - color_right@));",
		uniforms: {
			"Edges factor": {"name": "u_edges_factor", "type": "float", "value": 1}
		}
	},
	"depth": {
		name: "Depth",
		code: "color.xyz = vec3( (2.0 * u_near@) / (u_far@ + u_near@ - texture2D( u_depth_texture, uv ).x * (u_far@ - u_near@)) );",
		uniforms: {
			"near": {"name": "u_near", "type": "float", "value": 0.01, "step": 0.1},
			"far": {"name": "u_far", "type": "float", "value": 1000, "step": 1}
		}
	},
	"logarithmic": {
		name: "Logarithmic",
		code: "color.xyz = log( color.xyz * u_logfactor_a@ ) * u_logfactor_b@;",
		uniforms: {
			"Log. A Factor": {"name": "u_logfactor_a", "type": "float", "value": 2, "step": 0.01},
			"Log. B Factor": {"name": "u_logfactor_b", "type": "float", "value": 2, "step": 0.01}
		}
	},
	"ditherBN": {
		name: "dither B/N",
		functions: ["dither"],
		code: "color.xyz = vec3( dither( color.x ) );"
	},
	"dither": {
		name: "Dither",
		functions: ["dither"],
		code: "color.xyz = vec3( dither( color.x ), dither( color.y ), dither( color.z ) );"
	},
	"gamma": {
		name: "Gamma",
		code: "color.xyz = pow( color.xyz, vec3( 1.0 / u_gamma@) );",
		uniforms: {
			"Gamma": {"name": "u_gamma", "type": "float", "value": 2.2, "step": 0.01}
		}
	},
	"noiseBN": {
		name: "Noise B&N",
		functions: ["noise"],
		code: "color.xyz += u_noise@ * vec3( noise( (u_random + v_coord) * u_viewport) );",
		uniforms: {
			"noise": {"name": "u_noise", "type": "float", "value": 0.1, "step": 0.01}
		}
	}
};

export const helpers = {
	HSV: `vec3 rgb2hsv(vec3 c)
    {
      vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
      vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
      vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
      
      float d = q.x - min(q.w, q.y);
      float e = 1.0e-10;
      return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
    }
    
    vec3 hsv2rgb(vec3 c)
    {
      vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
      vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
      return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
    }`,
	pattern: `float pattern(float angle, float size) {
        float s = sin(angle * 3.1415), c = cos(angle * 3.1415);
        vec2 tex = v_coord * u_viewport.xy;
        vec2 point = vec2( c * tex.x - s * tex.y , s * tex.x + c * tex.y ) * size;
        return (sin(point.x) * sin(point.y)) * 4.0;
      }`,
	LUT: `vec3 LUT(in vec3 color, in sampler2D textureB) {
     lowp vec3 textureColor = clamp( color, vec3(0.0), vec3(1.0) );
     mediump float blueColor = textureColor.b * 63.0;
     mediump vec2 quad1;
     quad1.y = floor(floor(blueColor) / 8.0);
     quad1.x = floor(blueColor) - (quad1.y * 8.0);
     mediump vec2 quad2;
     quad2.y = floor(ceil(blueColor) / 8.0);
     quad2.x = ceil(blueColor) - (quad2.y * 8.0);
     highp vec2 texPos1;
     texPos1.x = (quad1.x * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.r);
     texPos1.y = 1.0 - ((quad1.y * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.g));
     highp vec2 texPos2;
     texPos2.x = (quad2.x * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.r);
     texPos2.y = 1.0 - ((quad2.y * 0.125) + 0.5/512.0 + ((0.125 - 1.0/512.0) * textureColor.g));
     lowp vec3 newColor1 = texture2D(textureB, texPos1).xyz;
     lowp vec3 newColor2 = texture2D(textureB, texPos2).xyz;
     lowp vec3 newColor = mix(newColor1, newColor2, fract(blueColor));
     return newColor.rgb;
   }`,
	dither: `float dither(float v) {
        vec2 pixel = v_coord * u_viewport;
        int i = int(floor(clamp(v,0.0,1.0) * 16.0 + 0.5));
        if(i < 1)
          return 0.0;
        if(i >= 15)
          return 1.0;
        float x = floor(pixel.x);
        float y = floor(pixel.y);
        bool xmod4 = mod(x, 4.0) == 0.0;
        bool ymod4 = mod(y, 4.0) == 0.0;
        bool xmod2 = mod(x, 2.0) == 0.0;
        bool ymod2 = mod(y, 2.0) == 0.0;
        bool xmod4_2 = mod(x + 2.0, 4.0) == 0.0;
        bool ymod4_2 = mod(y + 2.0, 4.0) == 0.0;
        bool xmod2_1 = mod(x + 1.0, 2.0) == 0.0;
        bool ymod2_1 = mod(y + 1.0, 2.0) == 0.0;
        bool xmod4_1 = mod(x + 1.0, 4.0) == 0.0;
        bool ymod4_1 = mod(y + 1.0, 4.0) == 0.0;
        bool xmod4_3 = mod(x + 3.0, 4.0) == 0.0;
        bool ymod4_3 = mod(y + 3.0, 4.0) == 0.0;
        
        if(i < 9)
        {
          if(i >= 1 && xmod4 && ymod4 )
            return 1.0;
          if(i >= 2 && xmod4_2 && ymod4_2)
            return 1.0;
          if(i >= 3 && xmod4_2 && ymod2 )
            return 1.0;
          if(i >= 4 && xmod2 && ymod2 )
            return 1.0;
          if(i >= 5 && xmod4_1 && ymod4_1 )
            return 1.0;
          if(i >= 6 && xmod4_3 && ymod4_3 )
            return 1.0;
          if(i >= 7 && xmod4_1 && ymod4_3 )
            return 1.0;
          if(i >= 8 && xmod4_3 && ymod4_1 )
            return 1.0;
          return 0.0;
        }
        else
        {
          if(i < 15 && xmod4_1 && ymod4 )
            return 0.0;
          if(i < 14 && xmod4_3 && ymod4_2)
            return 0.0;
          if(i < 13 && xmod4_3 && ymod2 )
            return 0.0;
          if(i < 12 && xmod2_1 && ymod2 )
            return 0.0;
          if(i < 11 && xmod4_2 && ymod4_1 )
            return 0.0;
          if(i < 10 && xmod4 && ymod4_3 )
            return 0.0;
          return 1.0;
        }
      }`,
	noise: `float hash(float n) { return fract(sin(n) * 1e4); }
    float hash(vec2 p) { return fract(1e4 * sin(17.0 * p.x + p.y * 0.1) * (0.1 + abs(sin(p.y * 13.0 + p.x)))); }
    float noise(float x) {
      float i = floor(x);
      float f = fract(x);
      float u = f * f * (3.0 - 2.0 * f);
      return mix(hash(i), hash(i + 1.0), u);
    }
    float noise(vec2 x) {
      vec2 i = floor(x);
      vec2 f = fract(x);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }`
};

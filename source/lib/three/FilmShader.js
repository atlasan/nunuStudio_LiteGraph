// Original version of the three.js FilmShader (examples/jsm/shaders/FilmShader.js). Later three.js releases removed the scanlines (nIntensity, sIntensity and sCount uniforms).
/**
 * Film grain & scanlines shader, ported from HLSL to WebGL / GLSL.
 * http://www.truevision3d.com/forums/showcase/staticnoise_colorblackwhite_scanline_shaders-t18698.0.html
 *
 * Produces an analogue noise overlay similar to a film grain / TV static.
 *
 * Original implementation and noise algorithm by Pat "Hawthorne" Shearon.
 * Optimized scanlines + noise version with intensity scaling by Georg "Leviathan" Steinrohder.
 *
 * This version is provided under a Creative Commons Attribution 3.0 License
 * http://creativecommons.org/licenses/by/3.0/
 *
 * @author alteredq / http://alteredqualia.com/
 */

const FilmShader = {

	name: "FilmShader",

	uniforms: {

		"tDiffuse": {value: null},
		"time": {value: 0.0},
		"nIntensity": {value: 0.5},
		"sIntensity": {value: 0.05},
		"sCount": {value: 4096},
		"grayscale": {value: false}

	},

	vertexShader: /* glsl */`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,

	fragmentShader: /* glsl */`

		#include <common>

		uniform float time;
		uniform bool grayscale;

		// Noise effect intensity (0 = no effect, 1 = full effect)
		uniform float nIntensity;

		// Scanlines effect intensity (0 = no effect, 1 = full effect)
		uniform float sIntensity;

		// Scanlines effect count (0 = no effect, 4096 = full effect)
		uniform float sCount;

		uniform sampler2D tDiffuse;

		varying vec2 vUv;

		void main() {

			vec4 base = texture2D( tDiffuse, vUv );

			// Noise
			float noise = rand( vUv + time );
			vec3 color = base.rgb + base.rgb * clamp( 0.1 + noise, 0.0, 1.0 );

			// Scanlines
			vec2 sc = vec2( sin( vUv.y * sCount ), cos( vUv.y * sCount ) );
			color += base.rgb * vec3( sc.x, sc.y, sc.x ) * sIntensity;

			// Interpolate between source and result by intensity
			color = base.rgb + clamp( nIntensity, 0.0, 1.0 ) * ( color - base.rgb );

			if ( grayscale ) {

				color = vec3( color.r * 0.3 + color.g * 0.59 + color.b * 0.11 );

			}

			gl_FragColor = vec4( color, base.a );

		}`

};

export {FilmShader};

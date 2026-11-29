import {DataTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
	UnsignedByteType, Vector2, WebGLRenderTarget} from "three";
import {scriptContext} from "../LiteGraphContext.js";

const rawMarker = "#define NUNU_RAW_TEXTURE_SHADER";
const screenVertex = `varying vec2 v_coord;
void main() {
	v_coord = uv;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;
const black = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;
const precisionOptions = {"Pass through": 1, "Match input": 2, "Byte": 3, "Half float": 4};

function withTextureTarget(renderer, target, draw)
{
	const previous = renderer.getRenderTarget();
	const face = renderer.getActiveCubeFace();
	const level = renderer.getActiveMipmapLevel();
	const autoClear = renderer.autoClear;
	const xr = renderer.xr.enabled;
	try
	{
		renderer.xr.enabled = false;
		renderer.autoClear = true;
		renderer.setRenderTarget(target);
		draw();
	}
	finally
	{
		renderer.setRenderTarget(previous, face, level);
		renderer.autoClear = autoClear;
		renderer.xr.enabled = xr;
	}
}

class TextureShaderNode
{
	constructor()
	{
		this.drawSize = new Vector2();
	}

	resizeTarget(renderer, inputTexture, options)
	{
		this.target = this.allocateTarget(renderer, inputTexture, this.target, options);
	}

	allocateTarget(renderer, inputTexture, target, {size = [this.properties.width, this.properties.height], fallback = 0,
		mipmaps = false, precision = this.properties.precision} = {})
	{
		renderer.getDrawingBufferSize(this.drawSize);
		const image = inputTexture && inputTexture.image;
		const max = renderer.capabilities.maxTextureSize;
		const dimension = (size, source, viewport) => Math.min(max, Math.max(1, Math.floor(
			(Number.isFinite(size) && size > 0 ? size : source || viewport) || 1)));
		const width = dimension(size[0], image && (image.videoWidth || image.width), fallback || this.drawSize.x);
		const height = dimension(size[1], image && (image.videoHeight || image.height), fallback || this.drawSize.y);
		const hdr = renderer.extensions.has("EXT_color_buffer_float");
		const inherited = precision === 2 && inputTexture && inputTexture.type;
		const type = hdr && (precision === 4 || inherited === HalfFloatType) ? HalfFloatType :
			hdr && inherited === FloatType ? FloatType : UnsignedByteType;
		if (!target || target.texture.type !== type || target.texture.generateMipmaps !== mipmaps)
		{
			if (target) target.dispose();
			return new WebGLRenderTarget(width, height, {
				type, depthBuffer: false, generateMipmaps: mipmaps,
				minFilter: mipmaps ? LinearMipmapLinearFilter : LinearFilter
			});
		}
		if (target.width !== width || target.height !== height) target.setSize(width, height);
		return target;
	}

	renderTarget(renderer, material, target = this.target)
	{
		if (!this.quad)
		{
			this.quad = new Mesh(new PlaneGeometry(2, 2), material);
			this.scene = new Scene();
			this.scene.add(this.quad);
			this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
			this.camera.position.z = 0.5;
		}
		withTextureTarget(renderer, target, () => renderer.render(this.scene, this.camera));
	}

	renderWithDiagnostics(renderer)
	{
		const {debug} = renderer;
		const onError = debug.onShaderError;
		const check = debug.checkShaderErrors;
		debug.checkShaderErrors = true;
		debug.onShaderError = (gl, program, vertex, fragment) =>
		{
			if ((gl.getShaderSource(fragment) || "").includes(rawMarker))
			{
				this.shaderError = (gl.getShaderInfoLog(fragment) || gl.getShaderInfoLog(vertex) ||
					gl.getProgramInfoLog(program) || "The GPU could not link the shader.").trim();
				this.boxcolor = "#b44";
			}
			else if (onError) onError(gl, program, vertex, fragment);
		};
		try {this.renderTarget(renderer, this.material);}
		finally
		{
			debug.onShaderError = onError;
			debug.checkShaderErrors = check;
		}
	}

	onStop()
	{
		if (this.target) this.target.dispose();
		this.target = null;
		if (this.quad)
		{
			this.quad.geometry.dispose();
			this.material.dispose();
			this.quad = null;
			this.scene = null;
			this.camera = null;
		}
		this.setOutputData(0, null);
	}

	onRemoved()
	{
		this.onStop();
	}
}

class TexturePassNode extends TextureShaderNode
{
	createMaterial(fragmentShader, values)
	{
		this.material = new ShaderMaterial({
			vertexShader: screenVertex, fragmentShader, depthTest: false, depthWrite: false,
			blending: NoBlending, toneMapped: false,
			uniforms: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, {value}]))
		});
	}

	getRenderer()
	{
		const {program} = scriptContext(this);
		const renderer = program && program.renderer;
		return renderer && renderer.isWebGLRenderer ? renderer : null;
	}

	draw(renderer, source, options)
	{
		this.resizeTarget(renderer, source, options);
		this.renderTarget(renderer, this.material);
		this.setOutputData(0, this.target.texture);
	}

	precisionWidget()
	{
		this.addWidget("combo", "precision", this.properties.precision, null, {property: "precision", values: precisionOptions});
	}
}

function texture2D(value)
{
	return value && value.isTexture && !value.isCubeTexture && !value.isData3DTexture && !value.isDataArrayTexture ? value : null;
}

function vectorPair(value, fallback)
{
	const x = value && (value.isVector2 ? value.x : value[0]);
	const y = value && (value.isVector2 ? value.y : value[1]);
	return [Number.isFinite(x) ? x : fallback[0], Number.isFinite(y) ? y : fallback[1]];
}

function pairWidgets(node, property, labels, options)
{
	return labels.map((label, i) => node.addWidget("number", label, node.properties[property][i], (value) =>
	{
		const pair = vectorPair(node.properties[property], [0, 0]);
		pair[i] = value;
		node.setProperty(property, pair);
	}, options));
}

export {TexturePassNode, TextureShaderNode, black, pairWidgets, precisionOptions, rawMarker, screenVertex, texture2D, vectorPair, white, withTextureTarget};

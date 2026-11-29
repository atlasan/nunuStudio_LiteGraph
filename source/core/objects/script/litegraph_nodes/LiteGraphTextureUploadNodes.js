import {DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, NearestFilter, RGBAFormat, Texture, UnsignedByteType} from "three";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {texture2D} from "./TextureShaderTarget.js";

class TextureUpload
{
	getRenderer()
	{
		const {program} = scriptContext(this);
		return program && program.renderer;
	}

	onStop()
	{
		if (this.texture) this.texture.dispose();
		this.texture = null;
		this.setOutputData(0, null);
	}

	onRemoved() {this.onStop();}
}

class TextureFromData extends TextureUpload
{
	static get title() {return "Texture from Data";}
	static get desc() {return "Pack a numeric buffer into grayscale, RGB, or RGBA texels.";}

	constructor()
	{
		super();
		this.addInput("in", 0);
		this.addOutput("out", "texture");
		this.properties = {precision: 3, width: 0, height: 0, channels: 1};
		for (const axis of ["width", "height"])
		{
			this.addWidget("number", axis, 0, null, {property: axis, min: 0, step: 1, precision: 0});
		}
		this.addWidget("combo", "channels", 1, null, {property: "channels", values: {"Grayscale": 1, "RGB": 3, "RGBA": 4}});
		this.addWidget("combo", "precision", 3, null, {property: "precision", values: {"Byte": 3, "High": 4}});
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const data = this.getInputData(0);
		const {channels, width, height, precision} = this.properties;
		const hasSize = width > 0 && height > 0;
		const w = hasSize ? Math.floor(width) : Math.floor((data && data.length) / channels);
		const h = hasSize ? Math.floor(height) : 1;
		const renderer = this.getRenderer();
		const maxSize = renderer && renderer.capabilities ? renderer.capabilities.maxTextureSize : 4096;
		if ((!Array.isArray(data) && !ArrayBuffer.isView(data)) || ![1, 3, 4].includes(channels) ||
			!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > maxSize || h > maxSize ||
			!(data.length >= w * h * channels))
		{
			this.setOutputData(0, null);
			return;
		}

		const rawHalf = precision === 4 && data instanceof Uint16Array;
		const type = rawHalf ? HalfFloatType : precision === 4 ? FloatType : UnsignedByteType;
		if (!this.texture || this.texture.type !== type || this.texture.image.width !== w || this.texture.image.height !== h)
		{
			if (this.texture) this.texture.dispose();
			const pixels = rawHalf ? new Uint16Array(w * h * 4) :
				type === FloatType ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4);
			this.texture = new DataTexture(pixels, w, h, RGBAFormat, type);
			const filter = type === FloatType && renderer && !renderer.extensions.has("OES_texture_float_linear") ? NearestFilter : LinearFilter;
			this.texture.minFilter = filter;
			this.texture.magFilter = filter;
			this.texture.unpackAlignment = 1;
		}
		const pixels = this.texture.image.data;
		const opaque = rawHalf ? DataUtils.toHalfFloat(1) : type === UnsignedByteType ? 255 : 1;
		for (let i = 0, j = 0; j < pixels.length; i += channels, j += 4)
		{
			pixels[j] = data[i];
			pixels[j + 1] = channels === 1 ? data[i] : data[i + 1];
			pixels[j + 2] = channels === 1 ? data[i] : data[i + 2];
			pixels[j + 3] = channels === 4 ? data[i + 3] : opaque;
		}
		this.texture.needsUpdate = true;
		this.setOutputData(0, this.texture);
	}
}

class ImageToTexture extends TextureUpload
{
	static get title() {return "Image to Texture";}
	static get desc() {return "Upload an image, canvas, or video frame as a 2D texture.";}

	constructor()
	{
		super();
		this.addInput("Image", "image");
		this.addOutput("", "texture");
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const image = this.getInputData(0);
		const existing = texture2D(image) || texture2D(image && image.gltexture);
		if (existing)
		{
			this.setOutputData(0, existing);
			return;
		}

		const tag = Object.prototype.toString.call(image);
		const width = image && (image.videoWidth || image.naturalWidth || image.width);
		const height = image && (image.videoHeight || image.naturalHeight || image.height);
		const staticImage = tag === "[object HTMLImageElement]";
		const knownSource = staticImage || ["[object HTMLCanvasElement]", "[object OffscreenCanvas]", "[object ImageData]",
			"[object HTMLVideoElement]", "[object ImageBitmap]"].includes(tag);
		if (!knownSource || !(width > 0 && height > 0) || (staticImage && !image.naturalWidth) ||
			(tag === "[object HTMLVideoElement]" && image.readyState < 2))
		{
			this.setOutputData(0, null);
			return;
		}

		const version = staticImage ? image.currentSrc || image.src : null;
		const staticSource = staticImage || tag === "[object ImageBitmap]";
		if (!this.texture || image !== this.texture.image || width !== this.width || height !== this.height || version !== this.version)
		{
			if (this.texture) this.texture.dispose();
			this.texture = new Texture(image);
			this.texture.generateMipmaps = false;
			this.texture.minFilter = LinearFilter;
			this.width = width;
			this.height = height;
			this.version = version;
			this.uploaded = false;
		}

		if (!this.uploaded || !staticSource)
		{
			const renderer = this.getRenderer();
			this.texture.needsUpdate = true;
			try
			{
				if (renderer && renderer.isWebGLRenderer) renderer.initTexture(this.texture);
				this.uploaded = true;
				this.boxcolor = null;
			}
			catch (error)
			{
				this.boxcolor = "#b44";
				this.setOutputData(0, null);
				return;
			}
		}
		this.setOutputData(0, this.texture);
	}
}

registerNunuNode("texture/fromdata", TextureFromData, {category: "Materials", accepts: "Array", effect: "render"});
registerNunuNode("texture/imageToTexture", ImageToTexture, {category: "Materials", accepts: "Image", effect: "render"});

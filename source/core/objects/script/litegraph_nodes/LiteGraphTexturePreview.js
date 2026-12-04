import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D} from "./TextureShaderTarget.js";

const maxPreviewSize = 128;
const previewInterval = 150;

class TexturePreview extends TexturePassNode
{
	static get title() {return "Texture Preview";}
	static get desc() {return "Inspect a live 2D texture in Graph Debug.";}

	constructor()
	{
		super();
		this.draw_background_in_overview = true;
		this.addInput("Texture", "texture");
		this.addProperty("flipY", false, "boolean");
		this.addWidget("toggle", "Flip Y", false, null, {property: "flipY"});
		this.size = [224, 184];
		this.lastSample = -Infinity;
	}

	onDrawBackground(ctx)
	{
		if (this.flags.collapsed) return;
		const source = texture2D(this.getInputData(0));
		const image = source && source.image;
		const width = image && (image.videoWidth || image.width);
		const height = image && (image.videoHeight || image.height);
		const renderer = source && this.getRenderer();
		const left = 8;
		const top = 54;
		const availableWidth = this.size[0] - 2 * left;
		const availableHeight = this.size[1] - top - 8;
		if (availableWidth <= 0 || availableHeight <= 0) return;
		if (!renderer || !(width > 0 && height > 0))
		{
			this.lastSource = null;
			if (this.material) this.material.uniforms.source.value = null;
			ctx.save();
			ctx.fillStyle = "#ccc";
			ctx.font = "11px sans-serif";
			ctx.fillText(this.isInputConnected(0) ? "Preview during Play in Graph Debug" : "Connect a 2D texture", left, top + 13, availableWidth);
			ctx.restore();
			return;
		}
		const now = performance.now();
		if (source !== this.lastSource || now - this.lastSample >= previewInterval) this.sample(renderer, source, width, height, now);
		const scale = Math.min(availableWidth / width, availableHeight / height);
		const drawWidth = width * scale;
		const drawHeight = height * scale;
		ctx.save();
		ctx.translate(left + (availableWidth - drawWidth) / 2, top + (availableHeight - drawHeight) / 2);
		if (this.properties.flipY)
		{
			ctx.translate(0, drawHeight);
			ctx.scale(1, -1);
		}
		ctx.drawImage(this.thumbnail.canvas, 0, 0, drawWidth, drawHeight);
		ctx.restore();
	}

	sample(renderer, source, width, height, now)
	{
		const scale = Math.min(1, maxPreviewSize / Math.max(width, height));
		const size = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
		if (!this.thumbnail)
		{
			this.thumbnail = document.createElement("canvas").getContext("2d");
			this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
void main() {
	vec4 color = texture2D(source, vec2(v_coord.x, 1.0 - v_coord.y));
	vec2 tile = floor(gl_FragCoord.xy / 8.0);
	vec3 checker = vec3(mix(0.16, 0.25, mod(tile.x + tile.y, 2.0)));
	gl_FragColor = vec4(mix(checker, color.rgb, color.a), 1.0);
}`, {source: null});
		}
		if (!this.imageData || this.imageData.width !== size[0] || this.imageData.height !== size[1])
		{
			[this.thumbnail.canvas.width, this.thumbnail.canvas.height] = size;
			this.imageData = this.thumbnail.createImageData(...size);
			this.bytes = new Uint8Array(this.imageData.data.buffer);
		}
		this.resizeTarget(renderer, source, {size});
		this.material.uniforms.source.value = source;
		this.renderTarget(renderer, this.material);
		renderer.readRenderTargetPixels(this.target, 0, 0, ...size, this.bytes);
		this.thumbnail.putImageData(this.imageData, 0, 0);
		this.lastSample = now;
		this.lastSource = source;
	}

	onStop()
	{
		super.onStop();
		this.material = null;
		this.thumbnail = null;
		this.imageData = null;
		this.bytes = null;
		this.lastSource = null;
	}
}

registerNunuNode("texture/preview", TexturePreview, {category: "Materials", accepts: "Texture", effect: "read"});

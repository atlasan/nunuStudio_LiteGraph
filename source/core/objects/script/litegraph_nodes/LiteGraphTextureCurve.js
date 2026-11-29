import {DataTexture, LinearFilter} from "three";
import {CurveEditor} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {TexturePassNode, texture2D} from "./TextureShaderTarget.js";

const channelColors = {RGB: "#ddd", R: "#f66", G: "#6d8", B: "#69f"};
const curveTop = 108;

function readCurve(points)
{
	if (!Array.isArray(points) || points.length < 2) return [[0, 0], [1, 1]];
	const valid = points.filter((point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]));
	if (valid.length < 2) return [[0, 0], [1, 1]];
	return valid.map(([x, y]) => [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]).sort((a, b) => a[0] - b[0]);
}

class TextureCurve extends TexturePassNode
{
	static get title() {return "Texture Curve";}
	static get desc() {return "Remap texture colors using a shared RGB curve or separate channel curves.";}

	constructor()
	{
		super();
		this.addInput("in", "texture");
		this.addOutput("out", "texture");
		this.properties = {precision: 3, split_channels: false};
		this.curves = Object.fromEntries(Object.keys(channelColors).map((channel) => [channel, readCurve()]));
		this.addWidget("toggle", "split channels", false, null, {property: "split_channels"});
		this.channel = this.addWidget("combo", "channel", "R", () => this.setDirtyCanvas(true, true), {values: ["R", "G", "B"]});
		this.channel.disabled = true;
		this.precisionWidget();
		this.size = [240, 235];
		this.editor = new CurveEditor(null);
		this.needsCurve = true;
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source, curve;
void main() {
	vec4 color = texture2D(source, v_coord);
	gl_FragColor = vec4(texture2D(curve, vec2(color.r, 0.5)).r, texture2D(curve, vec2(color.g, 0.5)).g,
		texture2D(curve, vec2(color.b, 0.5)).b, color.a);
}`, {source: null, curve: null});
	}

	onPropertyChanged(name)
	{
		if (name === "split_channels")
		{
			this.channel.disabled = !this.properties.split_channels;
			this.needsCurve = true;
		}
	}

	onConfigure(data)
	{
		const curves = data.curves || {};
		for (const channel of Object.keys(channelColors)) this.curves[channel] = readCurve(curves[channel]);
		this.onPropertyChanged("split_channels");
	}

	onSerialize(data)
	{
		data.curves = Object.fromEntries(Object.entries(this.curves).map(([channel, points]) => [channel, points.map((point) => [...point])]));
	}

	activeChannel()
	{
		return this.properties.split_channels ? this.channel.value || "R" : "RGB";
	}

	onDrawBackground(ctx, canvas)
	{
		if (this.flags.collapsed || this.size[1] - curveTop < 16) return;
		const active = this.activeChannel();
		const size = [this.size[0], this.size[1] - curveTop];
		ctx.save();
		ctx.translate(0, curveTop);
		if (this.properties.split_channels)
		{
			for (const channel of ["R", "G", "B"])
			{
				this.editor.points = this.curves[channel];
				this.editor.draw(ctx, size, canvas, channel === "R", channelColors[channel], true);
			}
		}
		this.editor.points = this.draft || this.curves[active];
		this.editor.draw(ctx, size, canvas, !this.properties.split_channels, channelColors[active], canvas.read_only);
		ctx.restore();
	}

	onMouseDown(event, [x, y], canvas)
	{
		if (canvas.read_only || this.flags.collapsed || !this.editor.size || y < curveTop || y > this.size[1]) return;
		this.dragChannel = this.activeChannel();
		this.draft = this.curves[this.dragChannel].map((point) => [...point]);
		this.editor.points = this.draft;
		const handled = this.editor.onMouseDown([x, y - curveTop], canvas);
		if (handled)
		{
			this.captureInput(true);
			this.setDirtyCanvas(true, true);
		}
		else this.draft = null;
		return handled;
	}

	onMouseMove(event, [x, y], canvas)
	{
		if (!this.draft) return;
		this.editor.points = this.draft;
		this.editor.onMouseMove([x, y - curveTop], canvas);
		this.setDirtyCanvas(true, true);
	}

	onMouseUp()
	{
		if (!this.draft) return;
		const channel = this.dragChannel;
		const points = readCurve(this.draft);
		this.editor.onMouseUp();
		this.captureInput(false);
		this.draft = null;
		if (JSON.stringify(points) !== JSON.stringify(this.curves[channel]))
		{
			this.graph.transact("editTextureCurve", () =>
			{
				this.curves[channel] = points;
				this.needsCurve = true;
				this.graph.onGraphChanged({action: "editTextureCurve", doSave: true});
			});
		}
		this.setDirtyCanvas(true, true);
	}

	updateCurve()
	{
		if (!this.lookup)
		{
			this.lookup = new DataTexture(new Uint8Array(256 * 4), 256, 1);
			this.lookup.magFilter = LinearFilter;
			this.lookup.minFilter = LinearFilter;
		}
		const {RGB, R, G, B} = this.curves;
		const channels = this.properties.split_channels ? [R, G, B] : [RGB, RGB, RGB];
		const pixels = this.lookup.image.data;
		for (let i = 0; i < 256; i++)
		{
			for (let c = 0; c < 3; c++)
			{
				const value = CurveEditor.sampleCurve(i / 256, channels[c]);
				pixels[i * 4 + c] = Math.max(0, Math.min(255, value * 255));
			}
			pixels[i * 4 + 3] = 255;
		}
		this.lookup.needsUpdate = true;
		this.needsCurve = false;
	}

	onExecute()
	{
		if (!this.isOutputConnected(0)) return;
		const source = texture2D(this.getInputData(0));
		if (source && this.properties.precision === 1)
		{
			this.setOutputData(0, source);
			return;
		}
		if (this.needsCurve || !this.lookup) this.updateCurve();
		if (!source)
		{
			this.setOutputData(0, this.lookup);
			return;
		}
		const renderer = this.getRenderer();
		if (!renderer) return;
		this.material.uniforms.source.value = source;
		this.material.uniforms.curve.value = this.lookup;
		this.draw(renderer, source);
	}

	onStop()
	{
		if (this.lookup) this.lookup.dispose();
		this.lookup = null;
		super.onStop();
	}
}

registerNunuNode("texture/curve", TextureCurve, {category: "Materials", accepts: "Texture", effect: "render"});

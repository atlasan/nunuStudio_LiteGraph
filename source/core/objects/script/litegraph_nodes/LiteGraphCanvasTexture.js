import {CanvasTexture, LinearFilter} from "three";
import {LGraph, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {editShaderCode} from "./LiteGraphShaderTextureNodes.js";
import {TexturePassNode} from "./TextureShaderTarget.js";

const defaultCode = LiteGraph.registered_node_types["texture/canvas2D"].default_code;

class CanvasTextureNode extends TexturePassNode
{
	static get title() {return "Canvas2D Texture";}
	static get desc() {return "Draw a live texture with Canvas2D JavaScript when the project runs.";}

	constructor()
	{
		super();
		this.addInput("v", 0);
		this.addOutput("out", "texture");
		this.properties = {code: defaultCode, width: 512, height: 512, clear: true, precision: 2, use_html_canvas: true};
		for (const axis of ["width", "height"]) this.addWidget("number", axis, 512, null, {property: axis, min: 0, step: 1, precision: 0});
		this.addWidget("toggle", "clear each frame", true, null, {property: "clear"});
		this.addWidget("combo", "precision", 2, null, {property: "precision", values: {"Byte": 2, "Half float": 4}});
		this.createMaterial(`varying vec2 v_coord;
uniform sampler2D source;
void main() { gl_FragColor = texture2D(source, v_coord); }`, {source: null});
	}

	getExtraMenuOptions(canvas)
	{
		return [{content: "Edit Canvas2D JavaScript", callback: () => editShaderCode(this, canvas,
			[["code", "Canvas2D JavaScript", 14]], "Apply JavaScript")}];
	}

	onPropertyChanged(name)
	{
		if (name === "code" || name === "filename")
		{
			this.source = this.drawScript = null;
			this.shaderError = "";
			this.boxcolor = null;
		}
	}

	getCode()
	{
		return this.properties.code;
	}

	onExecute()
	{
		const {program, graph} = scriptContext(this);
		if (!program || graph.status !== LGraph.STATUS_RUNNING || !this.isOutputConnected(0)) return;
		const renderer = this.getRenderer();
		if (!renderer) return;
		try
		{
			const code = this.getCode(program);
			if (typeof code !== "string")
			{
				this.source = this.drawScript = null;
				this.setOutputData(0, null);
				return;
			}
			if (this.source !== code)
			{
				this.source = code;
				this.drawScript = null;
				this.drawScript = new Function("canvas", "ctx", "time", "script", "v", code);
			}
			if (!this.drawScript) return;
			this.resizeTarget(renderer, null);
			const {width, height} = this.target;
			if (!this.canvas)
			{
				this.canvas = document.createElement("canvas");
				this.canvasTexture = new CanvasTexture(this.canvas);
				this.canvasTexture.generateMipmaps = false;
				this.canvasTexture.minFilter = LinearFilter;
				this.material.uniforms.source.value = this.canvasTexture;
			}
			const canvas = this.canvas;
			if (canvas.width !== width || canvas.height !== height)
			{
				canvas.width = width;
				canvas.height = height;
			}
			const ctx = canvas.getContext("2d");
			if (this.properties.clear) ctx.clearRect(0, 0, width, height);
			ctx.save();
			try
			{
				const script = this.drawScript;
				const draw = typeof script.draw === "function" ? script.draw : script;
				draw.call(this, canvas, ctx, this.graph.getTime(), script, this.getInputData(0));
			}
			finally {ctx.restore();}
			this.canvasTexture.needsUpdate = true;
			this.renderTarget(renderer, this.material);
			this.setOutputData(0, this.target.texture);
			this.shaderError = "";
			this.boxcolor = null;
		}
		catch (error)
		{
			this.shaderError = error.message;
			this.boxcolor = "#b44";
			this.setOutputData(0, null);
		}
	}

	onStop()
	{
		if (this.canvasTexture) this.canvasTexture.dispose();
		this.material.uniforms.source.value = null;
		this.canvasTexture = this.canvas = this.drawScript = this.source = null;
		super.onStop();
	}
}

class CanvasTextureFromScript extends CanvasTextureNode
{
	static get title() {return "Canvas2D from Script";}
	static get desc() {return "Draw a live texture with JavaScript from a project text asset.";}

	constructor()
	{
		super();
		delete this.properties.code;
		this.properties.filename = "";
		this.addWidget("text", "script name or UUID", "", null, {property: "filename"});
	}

	getExtraMenuOptions() {return [];}

	getCode(program)
	{
		const reference = this.properties.filename;
		if (!reference || typeof reference !== "string") return null;
		const basename = reference.split(/[\\/]/).pop();
		const resources = program.resources;
		const direct = Object.hasOwn(resources, reference) && resources[reference];
		if (direct && direct.type === "TextFile" && typeof direct.data === "string") return direct.data;
		const files = Object.values(resources).filter((resource) => resource.type === "TextFile" && typeof resource.data === "string");
		const asset = files.find((resource) => resource.name === reference) || files.find((resource) => resource.name === basename);
		if (asset) return asset.data;
		this.shaderError = "Canvas2D script asset not found: " + reference;
		this.boxcolor = "#b44";
		return null;
	}
}

registerNunuNode("texture/canvas2D", CanvasTextureNode, {category: "Materials", accepts: "Program", effect: "render"});
registerNunuNode("texture/canvas2DfromScript", CanvasTextureFromScript, {category: "Materials", accepts: "Program", effect: "render"});

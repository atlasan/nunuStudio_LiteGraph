import {VideoTexture} from "three";
import {LGraph, LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {scriptContext} from "../LiteGraphContext.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {publishGraphTexture, unpublishGraphTexture} from "./LiteGraphShaderTextureNodes.js";

class WebcamTextureNode
{
	static get title() {return "Webcam Texture";}
	static get desc() {return "Capture a live webcam texture during project playback.";}

	constructor()
	{
		this.addOutput("Webcam", "texture");
		this.properties = {texture_name: "", facingMode: "user"};
		this.addWidget("combo", "camera", "user", null, {property: "facingMode", values: {user: "Front", environment: "Back"}});
		this.addWidget("text", "publish as", "", null, {property: "texture_name"});
		this.addWidget("button", "Retry camera", null, () => this.onStop());
	}

	onGetOutputs()
	{
		return [["width", "number"], ["height", "number"], ["stream_ready", LiteGraph.EVENT],
			["stream_closed", LiteGraph.EVENT], ["stream_error", LiteGraph.EVENT]];
	}

	onPropertyChanged(name) {if (name === "facingMode") this.onStop();}

	async openStream()
	{
		const request = this.request = {};
		try
		{
			if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Camera capture is unavailable.");
			const stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: this.properties.facingMode}});
			if (this.request !== request)
			{
				stream.getTracks().forEach((track) => track.stop());
				return;
			}
			this.stream = stream;
			for (const track of stream.getVideoTracks())
			{
				track.addEventListener("ended", () =>
				{
					if (this.stream !== stream) return;
					this.onStop();
					this.failed = true;
				}, {once: true});
			}
			const video = this.video = document.createElement("video");
			video.muted = video.playsInline = true;
			video.srcObject = stream;
			await video.play();
		}
		catch (error)
		{
			if (this.request !== request) return;
			this.onStop();
			this.failed = true;
			this.boxcolor = "#b44";
			this.trigger("stream_error", error);
		}
		finally {if (this.request === request) this.request = null;}
	}

	onExecute()
	{
		const {program, graph} = scriptContext(this);
		if (!program || graph.status !== LGraph.STATUS_RUNNING) return;
		const name = typeof this.properties.texture_name === "string" ? this.properties.texture_name : "";
		if (!name && !this.outputs.some((slot) => slot.links && slot.links.length))
		{
			if (this.stream || this.request) this.onStop();
			return;
		}
		if (!this.stream && !this.request && !this.failed) this.openStream();
		const video = this.video;
		if (!video || video.readyState < 2 || !video.videoWidth) return;
		if (!this.texture)
		{
			this.texture = new VideoTexture(video);
			this.texture.needsUpdate = true;
			this.boxcolor = "#496";
			this.trigger("stream_ready", video);
		}
		publishGraphTexture(this, program, name, this.texture);
		this.setOutputData(0, this.texture);
		for (const [slot, value] of [["width", video.videoWidth], ["height", video.videoHeight]])
		{
			const index = this.findOutputSlot(slot);
			if (index >= 0) this.setOutputData(index, value);
		}
	}

	onStop()
	{
		this.request = null;
		this.failed = false;
		unpublishGraphTexture(this);
		if (this.texture) this.texture.dispose();
		if (this.video)
		{
			this.video.pause();
			this.video.srcObject = null;
		}
		const stream = this.stream;
		this.stream = this.video = this.texture = null;
		if (stream) stream.getTracks().forEach((track) => track.stop());
		this.setOutputData(0, null);
		for (const slot of ["width", "height"])
		{
			const index = this.findOutputSlot(slot);
			if (index >= 0) this.setOutputData(index, 0);
		}
		this.boxcolor = null;
		if (stream) this.trigger("stream_closed");
	}

	onRemoved() {this.onStop();}
}

registerNunuNode("texture/webcam", WebcamTextureNode, {category: "Materials", accepts: "Program", effect: "render"});

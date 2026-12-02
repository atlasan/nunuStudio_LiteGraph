import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext} from "../LiteGraphContext.js";

const hands = ["left", "right", "none"];

function inputSource(xr, hand)
{
	return Array.from(xr?.getSession?.()?.inputSources || []).find((source) => source.handedness === hand);
}

class XRInputPose
{
	static get title() { return "XR Input Pose"; }
	static get desc() { return "Read a controller ray or grip pose in the current XR reference space."; }

	constructor()
	{
		this.properties = {hand: "right", space: "ray"};
		this.addWidget("combo", "hand", "right", null, {property: "hand", values: hands});
		this.addWidget("combo", "space", "ray", null, {property: "space", values: ["ray", "grip"]});
		this.addOutput("tracked", "boolean");
		this.addOutput("position", "vec3");
		this.addOutput("orientation", "vec4");
	}

	onExecute()
	{
		const xr = scriptContext(this).program?.renderer?.xr;
		const source = inputSource(xr, this.properties.hand);
		const reference = xr?.getReferenceSpace?.();
		const frame = xr?.getFrame?.();
		const space = this.properties.space === "grip" ? source?.gripSpace : source?.targetRaySpace;
		const pose = reference && frame && space ? frame.getPose(space, reference) : null;
		this.setOutputData(0, Boolean(pose));
		this.setOutputData(1, pose ? [pose.transform.position.x, pose.transform.position.y, pose.transform.position.z] : null);
		this.setOutputData(2, pose ? [pose.transform.orientation.x, pose.transform.orientation.y, pose.transform.orientation.z, pose.transform.orientation.w] : null);
	}
}

class XRHapticPulse
{
	static get title() { return "XR Haptic Pulse"; }
	static get desc() { return "Pulse a supported XR input. Failed reports unsupported devices or rejected pulses."; }

	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {hand: "right", intensity: 0.5, milliseconds: 100};
		this.addWidget("combo", "hand", "right", null, {property: "hand", values: hands});
		this.addWidget("number", "intensity", 0.5, null, {property: "intensity", min: 0, max: 1});
		this.addWidget("number", "milliseconds", 100, null, {property: "milliseconds", min: 0, max: 1000});
		this.addInput("apply", LiteGraph.ACTION);
		this.addOutput("done", LiteGraph.EVENT);
		this.addOutput("failed", LiteGraph.EVENT);
		this.addOutput("message", "string");
	}

	async onAction()
	{
		const {program, scope} = scriptContext(this);
		if (!scope || scope.closed) return;
		const xr = program?.renderer?.xr;
		const {hand, intensity, milliseconds} = this.properties;
		const actuator = inputSource(xr, hand)?.gamepad?.hapticActuators?.[0];
		let error = "";
		try
		{
			if (!actuator?.pulse) throw new Error("This XR input does not provide a pulse actuator.");
			if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1 ||
				!Number.isFinite(milliseconds) || milliseconds < 0 || milliseconds > 1000) throw new Error("Use intensity 0–1 and duration 0–1000 ms.");
			if (await actuator.pulse(intensity, milliseconds) === false) throw new Error("The XR device rejected the pulse.");
		}
		catch (cause) { error = cause.message; }
		if (scope.closed || !this.graph) return;
		this.setOutputData(2, error);
		this.operationError = error || null;
		try { this.triggerSlot(error ? 1 : 0, error); }
		catch (cause) { program.scene.behaviorRuntime?.diagnose(cause.message); }
	}
}

registerNunuNode("nunu/xr/pose", XRInputPose, {category: "Input", accepts: "Program", effect: "read", capabilities: ["xr"]});
registerNunuNode("nunu/xr/haptic", XRHapticPulse, {category: "Input", accepts: "Program", effect: "write", capabilities: ["xr"]});

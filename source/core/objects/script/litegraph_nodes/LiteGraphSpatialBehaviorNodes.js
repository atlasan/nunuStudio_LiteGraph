import {Body} from "cannon-es";
import {Vector3} from "three";
import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";
import {scriptContext, canBindObject, updateObjectMatrix, vectorComponents} from "../LiteGraphContext.js";
import {PhysicsObject} from "../../physics/PhysicsObject.js";

class SlideObject
{
	static get title() { return "Toggle Slide"; }
	static get desc() { return "Slide from the starting position by a local travel vector. Trigger again to reverse. Defaults to the behavior owner; also supports local kinematic bodies in phased physics scenes."; }

	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {travel: [0, 2, 0], seconds: 0.6};
		this.addInput("toggle", LiteGraph.ACTION);
		this.addInput("object", "nunu_object");
		this.addInput("travel", "vec3");
		this.addInput("seconds", "number");
		this.addOutput("opened", LiteGraph.EVENT);
		this.addOutput("closed", LiteGraph.EVENT);
		this.addOutput("failed", LiteGraph.EVENT);
		this.addOutput("message", "string");
		this.addWidget("number", "travel time (s)", 0.6, null, {property: "seconds", min: 0});
	}

	onAction(action, parameter, options)
	{
		const {self, owner, scope, scene} = scriptContext(this);
		const target = this.isInputConnected(1) ? this.getInputData(1) : owner;
		const travel = vectorComponents(this.getInputOrProperty("travel"));
		const seconds = this.getInputOrProperty("seconds");
		if (!self || !scope || scope.closed || !canBindObject(self, target)) return this.fail("Choose a live object in this scene.", options);
		if (target.body && (target.body.type !== Body.KINEMATIC || target.mode !== PhysicsObject.LOCAL || target.world !== scene.world || !scene.usePhysics || scene.behaviorScheduling !== "phased"))
		{
			return this.fail("Sliding a physics object requires a local kinematic body in a phased physics scene.", options);
		}
		if (!travel || !Number.isFinite(seconds) || seconds < 0) return this.fail("Use a finite travel vector and nonnegative time.", options);
		if (!this.slide || this.slide.target !== target)
		{
			this.onStop();
			const start = target.position.clone();
			this.slide = {target, start, end: start.clone(), from: start.clone(), progress: 0, open: false, motion: null};
			this.forget = scope.add(() => { this.slide = null; });
		}
		const state = this.slide;
		const end = state.start.clone().add(new Vector3(...travel));
		if (!vectorComponents(end)) return this.fail("The slide destination is outside the finite coordinate range.", options);
		state.end.copy(end);
		state.open = !state.open;
		state.from.copy(target.position);
		state.motion = {elapsed: 0, seconds: seconds * (state.open ? 1 - state.progress : state.progress), progressFrom: state.progress};
		this.operationError = null;
		this.setOutputData(3, "");
	}

	onBehaviorPhase(phase, delta)
	{
		const state = this.slide;
		if (!state?.motion || phase !== (state.target.body ? "beforePhysics" : "frame")) return;
		const {self} = scriptContext(this);
		if (!self || !canBindObject(self, state.target))
		{
			this.onStop();
			return this.fail("The sliding object was removed from the scene.");
		}
		const motion = state.motion;
		motion.elapsed += delta;
		const t = motion.seconds > 0 ? Math.min(1, motion.elapsed / motion.seconds) : 1;
		const eased = t * t * (3 - 2 * t);
		state.progress = motion.progressFrom + ((state.open ? 1 : 0) - motion.progressFrom) * eased;
		state.target.position.lerpVectors(state.from, state.open ? state.end : state.start, eased);
		updateObjectMatrix(state.target);
		if (state.target.body)
		{
			state.target.body.position.copy(state.target.position);
			state.target.body.aabbNeedsUpdate = true;
			state.target.world.broadphase.dirty = true;
		}
		if (t >= 1)
		{
			state.motion = null;
			this.triggerSlot(state.open ? 0 : 1, state.target);
		}
	}

	fail(message, options)
	{
		this.operationError = message;
		this.setOutputData(3, message);
		this.triggerSlot(2, message, null, options);
	}

	onStop() { this.forget?.(); this.forget = null; this.slide = null; }
	onRemoved() { this.onStop(); }
}

class OnProximity
{
	static get title() { return "On Proximity"; }
	static get desc() { return "Emit Entered and Exited when a target crosses a world-space radius around the behavior owner. Requires phased scheduling."; }

	constructor()
	{
		this.mode = LiteGraph.ON_EVENT;
		this.properties = {radius: 1, hysteresis: 0.15};
		this.addInput("target", "nunu_object");
		this.addInput("center", "nunu_object");
		this.addInput("radius", "number");
		this.addOutput("entered", LiteGraph.EVENT);
		this.addOutput("exited", LiteGraph.EVENT);
		this.addOutput("inside", "boolean");
		this.addWidget("number", "radius (units)", 1, null, {property: "radius", min: 0});
		this.a = new Vector3();
		this.b = new Vector3();
	}

	onStart() { this.inside = false; this.setOutputData(2, false); }

	onBehaviorPhase(phase)
	{
		if (phase !== "late") return;
		const {self, owner} = scriptContext(this);
		const target = this.getInputData(0);
		const center = this.isInputConnected(1) ? this.getInputData(1) : owner;
		const radius = this.getInputOrProperty("radius");
		const hysteresis = this.properties.hysteresis;
		const valid = self && canBindObject(self, target) && canBindObject(self, center) && Number.isFinite(radius) && radius > 0 && Number.isFinite(hysteresis) && hysteresis >= 0;
		this.operationError = valid ? null : "Choose live center and target objects and a positive radius.";
		const inside = Boolean(valid && center.getWorldPosition(this.a).distanceTo(target.getWorldPosition(this.b)) <= radius + (this.inside ? hysteresis : 0));
		if (inside === this.inside) return;
		this.inside = inside;
		this.setOutputData(2, inside);
		this.triggerSlot(inside ? 0 : 1, valid ? target : null);
	}
}

registerNunuNode("nunu/transform/toggle_slide", SlideObject, {category: "Transforms", accepts: "Object3D", effect: "write", units: {travel: "scene units", seconds: "s"}});
registerNunuNode("nunu/query/proximity", OnProximity, {category: "Interaction", accepts: "Object3D", effect: "events", units: {radius: "scene units"}, phase: "late"});

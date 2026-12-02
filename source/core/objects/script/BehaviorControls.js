import {Vector3} from "three";

/** Scene-owned possession and movement adapters shared by player and AI graphs. */
class BehaviorControls
{
	constructor(runtime)
	{
		this.runtime = runtime;
		this.controllers = runtime.controllers;
		this.cameraEntry = null;
		this.point = new Vector3();
	}

	possess(scope, controller, target, {camera = null, motor = "simple"} = {})
	{
		const runtime = this.runtime;
		if (runtime.closed || !scope || scope.closed || !runtime.live(controller) || !runtime.live(target)) throw new Error("Controller and controllable must be live objects in this scene.");
		if (controller === target) throw new Error("Choose a controllable distinct from its controller.");
		if (!["simple", "rigidbody"].includes(motor)) throw new Error("Choose a simple or rigidbody motor.");
		if (motor === "rigidbody" && (!target.body || !target.body.velocity || target.world !== runtime.scene.world)) throw new Error("A rigidbody motor requires an initialized physics body in this scene.");
		if (motor === "simple" && target.body) throw new Error("Use the rigidbody motor for physics objects.");
		if (camera && (!camera.isCamera || !runtime.live(camera))) throw new Error("The possession camera must belong to this scene.");
		// Validate everything before disturbing either existing possession.
		for (const [owner, entry] of Array.from(this.controllers))
		{
			if (owner === controller || entry.target === target) entry.release();
		}
		const entry = {controller, target, motor, command: [0, 0, 0], camera: null, previousCameras: null, release: null};
		const release = () =>
		{
			if (this.controllers.get(controller) !== entry) return;
			this.controllers.delete(controller);
			entry.command = [0, 0, 0];
			if (entry.motor === "rigidbody" && entry.target.body?.velocity) entry.target.body.velocity.set(0, 0, 0);
			this.restoreCamera(entry);
			runtime.emit("control:released", {controller, target});
		};
		const forget = scope.add(release);
		entry.release = () => { release(); forget(); };
		this.controllers.set(controller, entry);
		if (camera)
		{
			if (this.cameraEntry) this.restoreCamera(this.cameraEntry);
			entry.camera = camera;
			entry.previousCameras = runtime.scene.cameras.slice();
			runtime.scene.cameras = [camera];
			this.cameraEntry = entry;
		}
		runtime.emit("control:possessed", {controller, target});
		return target;
	}

	restoreCamera(entry)
	{
		if (this.cameraEntry !== entry) return;
		// Preserve an explicit camera change made elsewhere while possession was active.
		const cameras = this.runtime.scene.cameras;
		if (cameras.length === 1 && cameras[0] === entry.camera)
		{
			this.runtime.scene.cameras = entry.previousCameras.filter((camera) => this.runtime.live(camera));
		}
		this.cameraEntry = null;
		entry.camera = null;
		entry.previousCameras = null;
	}

	release(controller)
	{
		const entry = this.controllers.get(controller);
		if (!entry) return false;
		entry.release();
		return true;
	}

	command(controller, velocity)
	{
		const entry = this.controllers.get(controller);
		if (!entry || !this.runtime.live(controller) || !this.runtime.live(entry.target))
		{
			if (entry) entry.release();
			throw new Error("Possess a live controllable before issuing a movement command.");
		}
		if (!Array.isArray(velocity) || velocity.length !== 3 || !velocity.every(Number.isFinite)) throw new Error("Movement requires a finite world-space velocity vector.");
		entry.command = velocity.slice();
		return entry.target;
	}

	step(delta, phase = "frame")
	{
		if (this.runtime.closed || this.runtime.paused || !Number.isFinite(delta) || delta < 0) return;
		for (const [controller, entry] of Array.from(this.controllers))
		{
			if (!this.runtime.live(controller) || !this.runtime.live(entry.target) || entry.camera && !this.runtime.live(entry.camera))
			{
				entry.release();
				continue;
			}
			if (entry.motor === "rigidbody")
			{
				if (phase !== "physics") continue;
				if (!entry.target.body?.velocity || entry.target.world !== this.runtime.scene.world)
				{
					this.runtime.diagnose("Rigidbody motor released: its physics body is no longer initialized.");
					entry.release();
					continue;
				}
				entry.target.body.velocity.set(...entry.command);
				if (entry.command.some((component) => component !== 0)) entry.target.body.wakeUp();
			}
			else
			{
				if (phase !== "frame") continue;
				const target = entry.target;
				target.updateWorldMatrix(true, false);
				target.getWorldPosition(this.point);
				this.point.x += entry.command[0] * delta;
				this.point.y += entry.command[1] * delta;
				this.point.z += entry.command[2] * delta;
				if (target.parent)
				{
					target.parent.updateWorldMatrix(true, false);
					const determinant = target.parent.matrixWorld.determinant();
					if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12)
					{
						this.runtime.diagnose("Movement rejected: the controllable has a non-invertible parent transform.");
						entry.release();
						continue;
					}
					target.parent.worldToLocal(this.point);
				}
				if (![this.point.x, this.point.y, this.point.z].every(Number.isFinite))
				{
					this.runtime.diagnose("Movement rejected: the controllable has a non-invertible parent transform.");
					entry.release();
					continue;
				}
				target.position.copy(this.point);
				target.updateMatrix();
				target.matrixWorldNeedsUpdate = true;
			}
		}
	}

	dispose()
	{
		for (const entry of Array.from(this.controllers.values())) entry.release();
	}
}

export {BehaviorControls};

import {World, NaiveBroadphase, SplitSolver, GSSolver} from "cannon-es";
import {Color, Texture, Camera, Raycaster, Vector2, Scene as TScene, Object3D, Fog, FogExp2, Vector3, Quaternion} from "three";
import {PointOctree} from "sparse-octree";
import {LiteGraph} from "../../lib/litegraph/litegraph.mini.js";
import {WebGLStudioFog} from "../materials/WebGLStudioFog.js";
import {Program} from "./Program.js";
import {BehaviorRuntime, startScripts} from "./script/BehaviorRuntime.js";

/**
 * Scenes allow you to set up what and where is to be rendered by the engine.
 *
 * This is where you place objects, lights and cameras.
 *
 * A program may contain multiple scenes, its possible to change between scene using scripts.
 *
 * Scene three.js documentation available here https://threejs.org/docs/index.html#Reference/Scenes/Scene.
 *
 * @class Scene
 * @module Core
 * @extends {Scene}
 */
/**
 * Visit an object and its descendants, like traverse(), except a subtree whose root has a lifecycle owner that is not
 * active: the scene neither updates nor phases it. Template instances use this while their scripts start.
 *
 * A lifecycle owner is an object {active(): boolean, dispose(): void} assigned to object.lifecycleOwner.
 *
 * @param {Object3D} object Root of the walk.
 * @param {Function} callback Called with each live object.
 */
function traverseLive(object, callback)
{
	if (object.lifecycleOwner && !object.lifecycleOwner.active())
	{
		return;
	}
	callback(object);
	for (const child of object.children)
	{
		traverseLive(child, callback);
	}
}

/**
 * Dispose an object and its descendants. A subtree with a lifecycle owner is disposed by the owner instead.
 *
 * @param {Object3D} object Root of the subtree.
 */
function disposeTree(object)
{
	if (object.lifecycleOwner)
	{
		object.lifecycleOwner.dispose();
		return;
	}
	object.dispose();
	// Disposing can remove children, such as template instances; walk a copy
	for (const child of object.children.slice())
	{
		disposeTree(child);
	}
}

class Scene extends TScene
{
	constructor()
	{
		super();

		this.name = "scene";
		this.matrixAutoUpdate = false;

		this.usePhysics = true;
		// Additive opt-in: existing projects retain their original variable-step ordering.
		this.behaviorScheduling = "legacy";
		this.behaviorRuntime = null;

		/**
		 * Cannon.js world used for physics simulation.
		 *
		 * The world is configured by default with a NaiveBroadphase and a SplitSolver.
		 *
		 * Documentation for cannon.js physics World object can be found at http://schteppe.github.io/cannon.js/docs/classes/World.html.
		 *
		 * @property world
		 * @type {World}
		 */
		this.world = new World();
		this.world.defaultContactMaterial.contactEquationStiffness = 1e9;
		this.world.defaultContactMaterial.contactEquationRelaxation = 4;
		this.world.quatNormalizeSkip = 0;
		this.world.quatNormalizeFast = false;
		this.world.gravity.set(0, -9.8, 0);
		this.world.broadphase = new NaiveBroadphase();
		this.world.solver = new SplitSolver(new GSSolver());
		this.world.solver.tolerance = 0.05;
		this.world.solver.iterations = 7;

		/**
		 * Background of the scene.
		 *
		 * The background of the scene is drawn after the renderer clears the buffers.
		 *
		 * It can be a color, a texture or a cube map.
		 *
		 * @property background
		 * @type {Color|Texture|null}
		 */
		this.background = null;

		/**
		 * Opacity of the background color.
		 *
		 * @property alpha
		 * @type {number}
		 */
		this.alpha = 1.0;

		/**
		 * List of active cameras currently being displayed.
		 *
		 * The cameras are rendered by their render order.
		 *
		 * @property cameras
		 * @type {Array}
		 */
		this.cameras = [];

		/**
		 * Default camera of the scene used where there is no active camera.
		 *
		 * While using the editor the scene default camera gets set as the last camera configuration used.
		 *
		 * @property defaultCamera
		 * @type {Camera}
		 */
		this.defaultCamera = null;

		/**
		 * Stores the time since the last frame.
		 *
		 * @property delta
		 * @type {number}
		 */
		this.delta = 0;
		this.elapsedTime = 0;

		/**
		 * Raycaster used for mouse interaction with 3D objects.
		 *
		 * This raycaster is automatically updated using the first camera being drawn.
		 *
		 * @property raycaster
		 * @type {Raycaster}
		 */
		this.raycaster = new Raycaster();

		/**
		 * Indicates if the scene is using octree indexation for ray casting.
		 *
		 * @property useOctree
		 * @type {boolean}
		 */
		this.useOctree = false;

		// TODO <ADD OCTREE CODE>

		/**
		 * Octree used to index all the unoObject in the scene being visualized.
		 *
		 * It is used to filter the visibility of objects and raycast them.
		 *
		 * @attribute octree
		 * @type {PointOctree}
		 */
		this.octree = null;

		/**
		 * Flag indicating if the is a octree update scheduled.
		 *
		 * Avoids scheduling multiple octree updates from different objects.
		 *
		 * @attribute octreeUpdateScheduled
		 * @type {Boolean}
		 */
		this.octreeUpdateScheduled = false;

		/**
		 * Stores the octree object matches, that are the objects currently visible.
		 *
		 * @attribute octreeMatches
		 * @type {Array}
		 */
		this.octreeMatches = [];

		/**
		 * Program that contains this scene.
		 *
		 * @property program
		 * @type {Program}
		 */
		this.program = null;

		/**
		 * Canvas used to draw this scene.
		 *
		 * @property canvas
		 * @type {Element}
		 */
		this.canvas = null;

		/**
		 * Normalized mouse coordinates used by the scene internal raycaster.
		 *
		 * @property mouse
		 * @type {Vector2}
		 */
		this.mouse = new Vector2(0, 0);
	}

	initialize()
	{
		if (this.behaviorRuntime) this.behaviorRuntime.dispose();
		this.behaviorRuntime = new BehaviorRuntime(this);
		this.behaviorRuntime.ready = false;
		this.elapsedTime = 0;
		this.program = this.parent;
		this.canvas = this.parent.canvas;

		Object3D.prototype.initialize.call(this);

		for (var i = 0; i < this.children.length; i++)
		{
			this.children[i].traverse(function(children)
			{
				children.initialize();
			});
		}
		const scripts = [];
		this.traverse((object) => { if (object.type === "LiteGraphScript") scripts.push(object); });
		const runtime = this.behaviorRuntime;
		// A script that fails to start stops alone; the others still get Ready
		const started = startScripts(scripts, (script, error) => { script.dispose(); runtime.diagnose(script.name + ": " + error.message); });
		const ready = () =>
		{
			if (runtime.closed) return;
			runtime.ready = true;
			for (const script of scripts) script.dispatchPhase("ready", 0);
		};
		if (started instanceof Promise)
		{
			started.then(ready).catch((error) => { runtime.diagnose(error.message); });
		}
		else ready();
	}

	/**
	 * Update scene objects and the physics world.
	 *
	 * Also updates the global ray caster object used for object culling.
	 *
	 * @method update
	 * @param {number} delta The time since the last frame.
	 */
	update(delta)
	{
		if (this.behaviorRuntime && (this.behaviorRuntime.closed || this.behaviorRuntime.paused || !this.behaviorRuntime.ready)) return;
		// A breakpoint pauses between frames, so that every graph finishes the one it is in.
		LiteGraph.runHostFrame(() => {this.updateFrame(delta);});
	}

	updateFrame(delta)
	{
		delta = Number.isFinite(delta) && delta >= 0 ? delta : 0;
		this.elapsedTime += delta;
		const width = this.canvas.clientWidth || this.canvas.width;
		const height = this.canvas.clientHeight || this.canvas.height;
		this.mouse.set(this.program.mouse.position.x / width * 2 - 1, -2 * this.program.mouse.position.y / height + 1);

		if (this.cameras.length > 0)
		{
			this.raycaster.setFromCamera(this.mouse, this.cameras[0]);
		}
		else if (this.defaultCamera !== null)
		{
			this.raycaster.setFromCamera(this.mouse, this.defaultCamera);
		}

		if (this.behaviorScheduling === "phased")
		{
			this.updatePhased(delta);
			return;
		}
		if (this.behaviorRuntime)
		{
			this.behaviorRuntime.boundary();
			this.behaviorRuntime.advance(delta);
			this.behaviorRuntime.controls.step(delta, "physics");
		}
		if (this.usePhysics)
		{
			this.world.step(delta < 0.05 ? delta : 0.05);
		}

		for (var i = 0; i < this.children.length; i++)
		{
			traverseLive(this.children[i], function(children)
			{
				children.update(delta);
			});
		}
		if (this.behaviorRuntime) this.behaviorRuntime.controls.step(delta, "frame");
		this.finishBehaviorFrame();
	}

	updatePhased(delta)
	{
		const runtime = this.behaviorRuntime;
		const objects = [];
		traverseLive(this, (object) => { if (object !== this) objects.push(object); });
		const scripts = objects.filter((object) => object.type === "LiteGraphScript");
		const phase = (name, step) =>
		{
			runtime.boundary();
			for (const script of scripts) if (script.getScene() === this) script.dispatchPhase(name, step);
		};
		runtime.stepper.advance(delta, (fixed) =>
		{
			phase("beforePhysics", fixed);
			runtime.controls.step(fixed, "physics");
			if (this.usePhysics) this.world.step(fixed);
			for (const object of objects)
			{
				if (object.type === "Physics" && object.getScene() === this)
				{
					object.update(0);
					object.updateMatrix();
				}
			}
			this.updateMatrixWorld(true);
			phase("afterPhysics", fixed);
		});
		if (runtime.stepper.dropped > 0)
		{
			runtime.diagnose("Fixed simulation catch-up limited to five steps; excess time dropped.");
		}
		runtime.advance(delta);
		for (const object of objects)
		{
			if (object.getScene() !== this) continue;
			object.update(delta);
		}
		runtime.controls.step(delta, "frame");
		phase("late", delta);
		this.finishBehaviorFrame();
	}

	finishBehaviorFrame()
	{
		const target = this.behaviorRuntime && this.behaviorRuntime.pendingScene;
		if (target)
		{
			this.behaviorRuntime.pendingScene = null;
			this.program.setScene(target);
		}
	}

	resize(x, y)
	{
		if (this.defaultCamera !== null)
		{
			this.defaultCamera.resize(x, y);
		}

		for (var i = 0; i < this.cameras.length; i++)
		{
			this.cameras[i].resize(x, y);
		}

		for (var i = 0; i < this.children.length; i++)
		{
			this.children[i].traverse(function(children)
			{
				children.resize(x, y);
			});
		}
	}

	dispose()
	{
		for (const child of this.children.slice())
		{
			disposeTree(child);
		}
		if (this.behaviorRuntime) this.behaviorRuntime.dispose();
	}

	/**
	 * Render scene using all active cameras.
	 *
	 * @method render
	 * @param {Renderer} renderer
	 */
	render(renderer)
	{
		renderer.setClearColor(this.background, this.alpha);

		if (this.cameras.length > 0)
		{
			if (this.program.xrEnabled)
			{
				if (this.program.xrMode === Program.XR_VR)
				{
					for (var i = 0; i < this.cameras.length; i++)
					{
						this.cameras[i].render(renderer, this);
					}
				}
				else if (this.program.xrMode === Program.XR_AR)
				{
					renderer.setClearColor(null);
					for (var i = 0; i < this.cameras.length; i++)
					{
						renderer.render(this, this.cameras[i]);
					}
				}
			}
			else
			{
				renderer.setScissorTest(true);

				for (var i = 0; i < this.cameras.length; i++)
				{
					this.cameras[i].setupRenderer(renderer);
					this.cameras[i].render(renderer, this);
				}

				renderer.setScissorTest(false);
			}

		}
		else if (this.defaultCamera !== null)
		{
			if (this.program.xrMode === Program.XR_AR)
			{
				renderer.setClearColor(null);
				renderer.render(this, this.defaultCamera);
			}
			else
			{
				this.defaultCamera.render(renderer, this);
			}
		}
	}

	/**
	 * Get camera from scene using cameras uuid.
	 *
	 * @method getCamera
	 * @param {string} uuid UUID of the camera
	 * @param {Object3D} object Object to search cameras in.
	 * @return {Camera} Camera if found, else null
	 */
	getCamera(uuid, object)
	{
		if (object === undefined)
		{
			object = this;
		}

		if (uuid === object.uuid)
		{
			return object;
		}

		var children = object.children;
		for (var i = 0; i < children.length; i++)
		{
			var camera = this.getCamera(uuid, children[i]);
			if (camera !== null)
			{
				return camera;
			}
		}

		return null;
	}

	/**
	 * Add camera to active cameras list.
	 *
	 * @method addCamera
	 * @param {Camera} camera
	 */
	addCamera(camera)
	{
		if (this.cameras.indexOf(camera) === -1)
		{
			this.cameras.push(camera);
			this.updateCameraOrder();
		}
	}

	/**
	 * Update active camera lister order.
	 *
	 * This method should be called after changing order value for an active camera.
	 *
	 *
	 * @method updateCameraOrder
	 */
	updateCameraOrder()
	{
		this.cameras.sort(function(a, b)
		{
			return a.order > b.order;
		});
	}

	/**
	 * Remove camera from active camera list.
	 *
	 * @param {Camera} camera Camera to be removed
	 * @method removeCamera
	 */
	removeCamera(camera)
	{
		var index = this.cameras.indexOf(camera);
		if (index > -1)
		{
			this.cameras.splice(index, 1);
		}
	}

	/**
	 * Check is camera is active.
	 *
	 * @param {Camera} camera Camera to be removed
	 * @method isCameraActive
	 */
	isCameraActive(camera)
	{
		return this.cameras.indexOf(camera) > -1;
	}

	/**
	 * Set scene fog mode.
	 *
	 * It recreates the fog object attached to the scene and set the same color.
	 *
	 * @method setFogMode
	 * @param {number} mode
	 */
	setFogMode(mode)
	{
		var color = this.fog !== null ? this.fog.color.getHex() : "#FFFFFF";

		if (mode === Fog.LINEAR)
		{
			this.fog = new Fog(color, 5, 20);
		}
		else if (mode === Fog.EXPONENTIAL)
		{
			this.fog = new FogExp2(color, 0.01);
		}
		else if (mode === WebGLStudioFog.mode)
		{
			this.fog = new WebGLStudioFog(color);
		}
		else if (mode === Fog.NONE)
		{
			this.fog = null;
		}
	}

	toJSON(meta)
	{
		if (!this.parent || this.parent.type !== "Program")
		{
			console.warn("nunuStudio: Scene is not on top level serializing as Group.");

			this.type = "Group";
			return Object3D.prototype.toJSON.call(this, meta);
		}

		var self = this;

		var data = Object3D.prototype.toJSON.call(this, meta, function(meta, object)
		{
			// Background
			if (self.background instanceof Color)
			{
				object.background = self.background.toJSON(meta);
			}
			else if (self.background instanceof Texture)
			{
				object.background = self.background.toJSON(meta).uuid;
			}

			// Environment
			if (self.environment instanceof Texture)
			{
				object.environment = self.environment.toJSON(meta).uuid;
			}
		});

		if (this.defaultCamera !== null)
		{
			var position = new Vector3();
			var quaternion = new Quaternion();
			var scale = new Vector3();

			this.defaultCamera.matrixWorld.decompose(position, quaternion, scale);

			var defaultCamera = this.defaultCamera.toJSON(meta);
			defaultCamera.object.position = position.toArray();
			defaultCamera.object.quaternion = quaternion.toArray();
			defaultCamera.object.scale = scale.toArray();
			data.object.defaultCamera = defaultCamera;
		}

		if (this.fog !== null)
		{
			data.object.fog = this.fog.toJSON();
		}

		data.object.usePhysics = this.usePhysics;
		data.object.behaviorScheduling = this.behaviorScheduling;

		data.object.cameras = [];
		for (var i = 0; i < this.cameras.length; i++)
		{
			data.object.cameras.push(this.cameras[i].uuid);
		}

		data.object.world = {};
		data.object.world.gravity = this.world.gravity;
		data.object.world.friction = this.world.defaultContactMaterial.friction;
		data.object.world.quatNormalizeSkip = this.world.quatNormalizeSkip;
		data.object.world.quatNormalizeFast = this.world.quatNormalizeFast;
		data.object.world.solver = {};
		data.object.world.solver.tolerance = this.world.solver.tolerance;
		data.object.world.solver.iterations = this.world.solver.iterations;

		return data;
	}
}

export {Scene};

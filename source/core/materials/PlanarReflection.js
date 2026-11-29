import {BufferGeometry, Matrix4, UnsignedByteType, Vector3, Vector4} from "three";
import {Reflector} from "three/examples/jsm/objects/Reflector";

const capturing = new WeakSet();
const yPlane = new Matrix4().makeRotationX(-Math.PI / 2);
const geometry = new BufferGeometry();
const planarReflectionResolutions = [128, 256, 512, 1024];

class PlanarReflection
{
	constructor(resolution)
	{
		this.reflector = new Reflector(geometry, {textureWidth: resolution, textureHeight: resolution, multisample: 0});
		this.reflector.getRenderTarget().texture.type = UnsignedByteType;
		this.textureMatrix = new Matrix4();
		this.inversePlane = new Matrix4();
		this.viewer = new Vector3();
		this.normal = new Vector3();
		this.viewport = new Vector4();
	}

	capture(renderer, scene, camera, object, axis, resolution)
	{
		if (capturing.has(renderer) || (!camera.isPerspectiveCamera && !camera.isOrthographicCamera)) return null;
		const reflector = this.reflector;
		reflector.matrixWorld.copy(object.matrixWorld);
		if (axis === "planar-y") reflector.matrixWorld.multiply(yPlane);
		this.viewer.setFromMatrixPosition(camera.matrixWorld).sub(this.normal.setFromMatrixPosition(reflector.matrixWorld));
		this.normal.set(0, 0, 1).transformDirection(reflector.matrixWorld);
		if (this.viewer.normalize().dot(this.normal) <= 1e-6) return null;

		const target = reflector.getRenderTarget();
		target.setSize(resolution, resolution);
		reflector.getReflectionCamera(camera).layers.mask = camera.layers.mask;
		const previousTarget = renderer.getRenderTarget();
		const face = renderer.getActiveCubeFace();
		const level = renderer.getActiveMipmapLevel();
		const xr = renderer.xr.enabled;
		const autoUpdate = renderer.shadowMap.autoUpdate;
		const visible = object.visible;
		renderer.getCurrentViewport(this.viewport);
		capturing.add(renderer);
		object.visible = false;
		try
		{
			reflector.onBeforeRender(renderer, scene, camera);
		}
		finally
		{
			object.visible = visible;
			capturing.delete(renderer);
			renderer.xr.enabled = xr;
			renderer.shadowMap.autoUpdate = autoUpdate;
			if (renderer.getRenderTarget() !== previousTarget || renderer.getActiveCubeFace() !== face || renderer.getActiveMipmapLevel() !== level)
			{
				renderer.setRenderTarget(previousTarget, face, level);
			}
			renderer.state.viewport(this.viewport);
		}
		this.inversePlane.copy(reflector.matrixWorld).invert();
		this.textureMatrix.copy(reflector.material.uniforms.textureMatrix.value).multiply(this.inversePlane);
		return target.texture;
	}

	dispose()
	{
		this.reflector.dispose();
	}
}

export {PlanarReflection, planarReflectionResolutions};

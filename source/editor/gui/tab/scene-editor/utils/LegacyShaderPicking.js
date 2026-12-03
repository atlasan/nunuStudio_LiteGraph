import {Color, LineBasicMaterial, MeshBasicMaterial, NoBlending, PointsMaterial, SpriteMaterial, Vector2, Vector4, WebGLRenderTarget} from "three";

function flatPickingMaterial(object, surface, color)
{
	const Material = object.isPoints ? PointsMaterial : object.isLine ? LineBasicMaterial :
		object.isSprite ? SpriteMaterial : MeshBasicMaterial;
	const material = new Material({color, blending: NoBlending, toneMapped: false, fog: false,
		side: surface.side, depthTest: surface.depthTest, visible: surface.visible});
	if (surface.alphaTest > 0 && "map" in material)
	{
		material.alphaTest = surface.alphaTest;
		material.map = surface.map;
		material.alphaMap = surface.alphaMap;
		material.onBeforeCompile = (shader) =>
		{
			shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "gl_FragColor = vec4(diffuse, 1.0);");
		};
	}
	if (material.isPointsMaterial && surface.isPointsMaterial)
	{
		material.size = surface.size;
		material.sizeAttenuation = surface.sizeAttenuation;
	}
	return material;
}

/** Read the object ID written by an imported WebGLStudio picking pass and its scene occluders. */
export function pickLegacyShaderObject(renderer, scene, camera, position)
{
	if (!renderer || !renderer.isWebGLRenderer || !scene || !camera) return undefined;
	const objects = [];
	let authored = false;
	scene.traverseVisible((object) =>
	{
		if (!(object.isMesh || object.isLine || object.isPoints || object.isSprite) || !object.layers.test(camera.layers)) return;
		const surfaces = Array.isArray(object.material) ? object.material : [object.material];
		if (!surfaces.some(Boolean)) return;
		objects.push(object);
		if (surfaces.some((material) => material && material.pickingPass)) authored = true;
	});
	if (!authored) return undefined;

	const sourceTarget = renderer.getRenderTarget();
	const mip = renderer.getActiveMipmapLevel();
	const {x: width, y: height} = sourceTarget
		? {x: Math.max(1, sourceTarget.width >> mip), y: Math.max(1, sourceTarget.height >> mip)}
		: renderer.getDrawingBufferSize(new Vector2());
	const x = Math.floor((1 + position.x) * width / 2);
	const y = height - 1 - Math.floor((1 - position.y) * height / 2);
	const viewport = renderer.getCurrentViewport(new Vector4());
	if (x < 0 || x >= width || y < 0 || y >= height ||
		x < viewport.x || x >= viewport.x + viewport.z || y < viewport.y || y >= viewport.y + viewport.w) return null;

	// Preserve fragment coordinates and projection while rasterizing only the clicked pixel.
	const target = new WebGLRenderTarget(width, height);
	target.viewport.copy(viewport);
	target.scissor.set(x, y, 1, 1);
	target.scissorTest = true;
	const pixel = new Uint8Array(4);
	const materials = [];
	const replacements = [];
	const previous = {
		target: sourceTarget, face: renderer.getActiveCubeFace(), mip,
		clearColor: renderer.getClearColor(new Color()), clearAlpha: renderer.getClearAlpha(),
		background: scene.background, override: scene.overrideMaterial,
		autoClear: renderer.autoClear, shadows: renderer.shadowMap.enabled
	};
	try
	{
		for (const [index, object] of objects.entries())
		{
			const id = index + 1;
			const color = new Color((id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255);
			const replace = (surface) =>
			{
				if (!surface) return surface;
				const material = surface.visible && surface.pickingPass ? surface.createLegacyPickingMaterial(color) :
					flatPickingMaterial(object, surface, color);
				materials.push(material);
				return material;
			};
			replacements.push([object, object.material, object.frustumCulled]);
			const surfaces = Array.isArray(object.material) ? object.material : [object.material];
			if (surfaces.some((surface) => surface && surface.pickingPass)) object.frustumCulled = false;
			object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
		}
		scene.background = null;
		scene.overrideMaterial = null;
		renderer.setClearColor(0, 0);
		renderer.autoClear = false;
		renderer.shadowMap.enabled = false;
		renderer.setRenderTarget(target);
		renderer.clear(true, true, true);
		renderer.render(scene, camera);
		renderer.readRenderTargetPixels(target, x, y, 1, 1, pixel);
		const id = pixel[0] | (pixel[1] << 8) | (pixel[2] << 16);
		return objects[id - 1] || null;
	}
	finally
	{
		for (const [object, surfaces, culled] of replacements)
		{
			object.material = surfaces;
			object.frustumCulled = culled;
		}
		for (const material of materials) material.dispose();
		scene.background = previous.background;
		scene.overrideMaterial = previous.override;
		renderer.autoClear = previous.autoClear;
		renderer.shadowMap.enabled = previous.shadows;
		renderer.setClearColor(previous.clearColor, previous.clearAlpha);
		renderer.setRenderTarget(previous.target, previous.face, previous.mip);
		target.dispose();
	}
}

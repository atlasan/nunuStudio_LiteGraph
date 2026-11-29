const renderTokens = new WeakMap();
let hasFrustumOverrides = false;
const shadowProperties = ["side", "wireframe", "wireframeLinewidth", "linewidth", "map", "alphaMap", "alphaTest",
	"clipShadows", "clippingPlanes", "clipIntersection", "displacementMap", "displacementScale", "displacementBias"];

export function updateShaderShadowMaterial(material, base, renderer)
{
	for (const property of shadowProperties)
	{
		if (material[property] !== base[property])
		{
			material[property] = base[property];
			material.needsUpdate = true;
		}
	}
	if (base.isMeshDistanceMaterial)
	{
		renderer.properties.get(material).light = renderer.properties.get(base).light;
	}
	return material;
}

export function enableShaderMaterialFrustumOverrides()
{
	hasFrustumOverrides = true;
}

function materialOverridesFrustum(material)
{
	return material && material.ignoreFrustumCulling === true;
}

/** Use one animation sample for every draw of a graph material in a render. */
export function shaderGraphRenderToken(renderer)
{
	return renderTokens.get(renderer);
}

/** Route Three.js shadow draws through the graph material's native depth variants. */
export function installShaderGraphShadows(renderer)
{
	const render = renderer.render;
	renderer.render = function (...args)
	{
		const previous = renderTokens.get(this);
		const [scene] = args;
		const unculled = hasFrustumOverrides && scene ? [] : null;
		renderTokens.set(this, {sceneTime: scene && scene.elapsedTime});
		try
		{
			if (unculled)
			{
				scene.traverseVisible((object) =>
				{
					const {material} = object;
					if (!object.frustumCulled) return;
					if (Array.isArray(material) ? material.some(materialOverridesFrustum) : materialOverridesFrustum(material))
					{
						object.frustumCulled = false;
						unculled.push(object);
					}
				});
			}
			return render.apply(this, args);
		}
		finally
		{
			if (unculled) for (const object of unculled) object.frustumCulled = true;
			if (previous) renderTokens.set(this, previous);
			else renderTokens.delete(this);
		}
	};

	const shadowMap = renderer.shadowMap;
	const renderShadows = shadowMap.render;
	shadowMap.render = function (...args)
	{
		const draw = renderer.renderBufferDirect;
		renderer.renderBufferDirect = function (camera, scene, geometry, depth, object, group)
		{
			const surface = Array.isArray(object.material) ? object.material[group && group.materialIndex] : object.material;
			const custom = depth.isMeshDistanceMaterial ? object.customDistanceMaterial : object.customDepthMaterial;
			if (surface && typeof surface.getShaderShadowMaterial === "function" && (depth.isMeshDepthMaterial || depth.isMeshDistanceMaterial))
			{
				surface.updateRuntimeUniforms(renderer, true, camera);
				// Explicit per-mesh shadow materials take priority.
				if (custom === undefined) depth = surface.getShaderShadowMaterial(depth, renderer, camera);
			}
			return draw.call(this, camera, scene, geometry, depth, object, group);
		};
		try {return renderShadows.apply(this, args);}
		finally {renderer.renderBufferDirect = draw;}
	};
}

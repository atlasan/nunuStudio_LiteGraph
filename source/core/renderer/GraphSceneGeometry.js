const queuedGeometry = new WeakMap();

export function queueGraphSceneGeometry(scene, object)
{
	let entries = queuedGeometry.get(scene);
	if (!entries)
	{
		entries = new Set();
		queuedGeometry.set(scene, entries);
	}
	entries.add(object);
}

export function renderSceneWithGraphGeometry(scene, renderer)
{
	const entries = queuedGeometry.get(scene);
	queuedGeometry.delete(scene);
	if (!entries) return scene.render(renderer);
	const attached = [];
	try
	{
		for (const object of entries)
		{
			if (!object.visible) continue;
			scene.add(object);
			attached.push(object);
		}
		scene.render(renderer);
	}
	finally
	{
		for (const object of attached) scene.remove(object);
	}
}

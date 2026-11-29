const overlays = new WeakMap();

export function queueGraphViewportOverlay(program, node)
{
	let entries = overlays.get(program);
	if (!entries)
	{
		entries = new Set();
		overlays.set(program, entries);
	}
	entries.add(node);
}

export function renderGraphViewportOverlays(program, renderer)
{
	const entries = overlays.get(program);
	if (!entries) return;
	overlays.delete(program);
	if (!renderer.isWebGLRenderer || renderer.xr.isPresenting) return;
	const autoClear = renderer.autoClear;
	try
	{
		renderer.autoClear = false;
		for (const node of entries) node.renderOverlay(renderer);
	}
	finally {renderer.autoClear = autoClear;}
}

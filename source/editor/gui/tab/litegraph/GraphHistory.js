import {Editor} from "../../../Editor.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";

/** Reopen the same nested view after configure replaces the subgraph instances. */
function restoreSubgraphView(graph, canvas)
{
	if (canvas.getTopGraph() !== graph || canvas.graph === graph) return;

	const ids = [...canvas._graph_stack.slice(1), canvas.graph].map((child) => child._subgraph_node.id);
	const views = [...canvas._view_stack, {offset: [...canvas.ds.offset], scale: canvas.ds.scale}];
	canvas.setGraph(graph);
	for (let level = 0; level < views.length; level++)
	{
		const {offset, scale} = views[level];
		canvas.ds.offset = offset;
		canvas.ds.scale = scale;
		if (level === ids.length) break;
		const node = canvas.graph.getNodeById(ids[level]);
		if (!node || !node.subgraph) break;
		canvas.openSubgraph(node.subgraph);
	}
}

/**
 * Record a graph's edits in the project history, so Ctrl+Z and Edit → Undo cover scene and graph edits in one order.
 *
 * Undo and redo restore the serialized graph and reconnect any open subgraph view.
 *
 * @param {LGraph} graph Graph to record.
 * @param {LGraphCanvas} canvas Editor showing the graph.
 * @param {Object} [serializeOptions] Options passed to graph.serialize().
 * @return {{state: {data: string}, stop: Function}} The recorded state accessor and a function that stops recording.
 */
function recordGraphHistory(graph, canvas, serializeOptions)
{
	const state = {
		get data() {return JSON.stringify(graph.serialize(serializeOptions));},
		set data(value) {graph.configure(JSON.parse(value));}
	};
	let previous = state.data;
	let recording = true;
	const record = () =>
	{
		if (!recording || graph.isConfiguring) return;
		const current = state.data;
		if (current !== previous)
		{
			Editor.addAction(new ChangeAction(state, "data", current, previous), {alreadyApplied: true});
			previous = current;
		}
	};
	const unsubscribe = graph.events.on("graph-changed", ({detail}) =>
	{
		if (detail.kind === "configure") previous = state.data;
		// A widget's callback can finish writing the node property after the event.
		else if (detail.action === "widgetChanged") queueMicrotask(record);
		else record();
	});
	const unsubscribeConfigure = graph.events.on("configured", () => restoreSubgraphView(graph, canvas));
	return {
		state,
		stop()
		{
			recording = false;
			unsubscribe();
			unsubscribeConfigure();
		}
	};
}

export {recordGraphHistory};

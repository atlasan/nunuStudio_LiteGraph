import {Editor} from "../../../Editor.js";
import {ChangeAction} from "../../../history/action/ChangeAction.js";

/**
 * Record a graph's edits in the project history, so Ctrl+Z and Edit → Undo cover scene and graph edits in one order.
 *
 * Each edit is stored as a serialized before/after pair. Undo and redo configure the same graph object, so an open
 * canvas, subgraph view or bound tab stays attached to it.
 *
 * @param {LGraph} graph Graph to record.
 * @param {Object} [serializeOptions] Options passed to graph.serialize().
 * @return {{state: {data: string}, stop: Function}} The recorded state accessor and a function that stops recording.
 */
function recordGraphHistory(graph, serializeOptions)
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
	return {
		state,
		stop()
		{
			recording = false;
			unsubscribe();
		}
	};
}

export {recordGraphHistory};

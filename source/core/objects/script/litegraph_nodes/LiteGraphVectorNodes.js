import {LiteGraph} from "../../../../lib/litegraph/litegraph.mini.js";
import {registerNunuNode} from "../LiteGraphNodeCatalog.js";

/** Preserve the portable node ID without requiring gl-matrix globals in the player. */
class VectorOperation
{
	static get title() { return "Operation"; }
	static get desc() { return "Component-wise vector arithmetic, dot and cross products, available in editor and standalone playback."; }
	constructor()
	{
		this.addInput("A", "number,vec3");
		this.addInput("B", "number,vec3");
		this.addOutput("=", "number,vec3");
		this.addProperty("OP", "+", "enum", {values: VectorOperation.values});
		this.size = [100, 60];
	}
	getTitle() { return "A " + this.properties.OP + " B"; }
	onExecute()
	{
		const vector = (value) => typeof value === "number" ? [value, value, value] : value && value.length === 3 ? Array.from(value) : null;
		const a = vector(this.getInputData(0)), b = vector(this.getInputData(1));
		let result = null;
		if (a && b && a.every(Number.isFinite) && b.every(Number.isFinite))
		{
			const operation = this.properties.OP;
			if (operation === "dot") result = a.reduce((sum, value, index) => sum + value * b[index], 0);
			else if (operation === "cross") result = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
			else
			{
				const functions = {"+": (x, y) => x + y, "-": (x, y) => x - y, "*": (x, y) => x * y,
					x: (x, y) => x * y, X: (x, y) => x * y, "/": (x, y) => x / y, "%": (x, y) => x % y,
					"^": Math.pow, min: Math.min, max: Math.max};
				if (Object.hasOwn(functions, operation)) result = a.map((value, index) => functions[operation](value, b[index]));
			}
		}
		const valid = Array.isArray(result) ? result.every(Number.isFinite) : Number.isFinite(result);
		this.operationError = valid ? null : "Vector operation requires finite scalar/vec3 inputs and a supported operation with a finite result.";
		this.setOutputData(0, valid ? result : null);
	}
}
VectorOperation.values = ["+", "-", "*", "/", "%", "^", "max", "min", "dot", "cross"];
VectorOperation.def = {execution: {pure: true}};
VectorOperation["@OP"] = {type: "enum", title: "operation", values: VectorOperation.values};
registerNunuNode("math3d/operation", VectorOperation, {category: "Math", accepts: "number,vec3", effect: "pure", capabilities: [], units: {}});

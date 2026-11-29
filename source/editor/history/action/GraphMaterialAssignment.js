import {ChangeAction} from "./ChangeAction.js";

export function graphMaterialAssignment(mesh, material, slot)
{
	if (!mesh.isMesh) return null;
	const current = mesh.material;
	if (!Array.isArray(current))
	{
		return current === material ? null : new ChangeAction(mesh, "material", material);
	}
	if (slot === undefined)
	{
		return current.some((entry) => entry !== material)
			? new ChangeAction(mesh, "material", current.map(() => material)) : null;
	}
	if (!Object.hasOwn(current, slot) || current[slot] === material) return null;
	const next = current.slice();
	next[slot] = material;
	return new ChangeAction(mesh, "material", next);
}

import {MathUtils} from "three";
import {LiteGraph} from "../../../lib/litegraph/litegraph.mini.js";

const variableStores = new WeakMap();
const runtimeParameters = new WeakMap();
const validatedDefinitions = new WeakMap();
const parameterTypes = ["boolean", "number", "string", "vec2", "vec3", "vec4", "object", "asset"];
const variableTypes = parameterTypes.slice(0, 6);
const assetLibraries = ["textures", "materials", "geometries", "images", "videos", "audio", "fonts", "resources"];
const clone = (value) => JSON.parse(JSON.stringify(value));
const safeName = (name) => typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !["__proto__", "prototype", "constructor"].includes(name);

function validParameterValue(type, value)
{
	if (type === "number") return typeof value === "number" && Number.isFinite(value);
	if (type === "boolean" || type === "string") return typeof value === type;
	if (type === "object" || type === "asset") return value === null || typeof value === "string";
	const length = {vec2: 2, vec3: 3, vec4: 4}[type];
	return Boolean(length && Array.isArray(value) && value.length === length && value.every(Number.isFinite));
}

/** Validate portable behavior data without evaluating code or touching scene objects. */
function validateBehavior(definition, graph = true)
{
	if (!definition || typeof definition !== "object" || typeof definition.id !== "string" || !definition.id || typeof definition.name !== "string" || definition.version !== 1)
	{
		throw new Error("Behavior requires an ID, name and supported version (1).");
	}
	const metadata = JSON.stringify([definition.id, definition.name, definition.version, definition.parameters, definition.events, definition.stateMachines, definition.variables]);
	const previous = validatedDefinitions.get(definition);
	if (previous?.metadata === metadata && !graph) return definition;
	if (definition.parameters !== undefined && !Array.isArray(definition.parameters) || definition.events !== undefined && !Array.isArray(definition.events)) throw new Error("Behavior parameters and events must be arrays.");
	const names = new Set();
	for (const parameter of definition.parameters || [])
	{
		if (!parameter || !safeName(parameter.name) || names.has(parameter.name) || !parameterTypes.includes(parameter.type) || !validParameterValue(parameter.type, parameter.default))
		{
			throw new Error("Behavior has an invalid or duplicate parameter declaration.");
		}
		names.add(parameter.name);
	}
	const events = new Set();
	for (const event of definition.events || [])
	{
		if (!event || !safeName(event.name) || events.has(event.name) || !parameterTypes.includes(event.type)) throw new Error("Behavior has an invalid or duplicate event declaration.");
		events.add(event.name);
	}
	const variables = new Set();
	if (definition.variables !== undefined && !Array.isArray(definition.variables)) throw new Error("Instance variables must be an array.");
	for (const variable of definition.variables || [])
	{
		if (!variable || !safeName(variable.name) || variables.has(variable.name) ||
			!variableTypes.includes(variable.type) || !validParameterValue(variable.type, variable.default))
			throw new Error("Instance variables need a unique identifier, a type, and a matching initial value.");
		variables.add(variable.name);
	}
	const machines = new Set();
	if (definition.stateMachines !== undefined && !Array.isArray(definition.stateMachines)) throw new Error("State machines must be an array.");
	for (const machine of definition.stateMachines || [])
	{
		if (!machine || !safeName(machine.name) || machines.has(machine.name) || !Array.isArray(machine.states) ||
			!machine.states.every(safeName) || new Set(machine.states).size !== machine.states.length ||
			!machine.states.includes(machine.initial) || !Array.isArray(machine.transitions))
		{
			throw new Error("A state machine needs a unique name, named states, an initial state and transitions.");
		}
		machines.add(machine.name);
		for (const transition of machine.transitions)
		{
			if (!transition || !machine.states.includes(transition.from) || !machine.states.includes(transition.to))
				throw new Error("State transitions must reference declared states.");
		}
	}
	let graphSignature = previous?.graphSignature;
	if (graph)
	{
		graphSignature = JSON.stringify(definition.graph);
		if (previous?.graphSignature !== graphSignature)
		{
			const result = LiteGraph.validateGraphData(definition.graph, {repair: true});
			if (!result.ok) throw new Error("Behavior graph is invalid.");
		}
	}
	validatedDefinitions.set(definition, {metadata, graphSignature});
	return definition;
}

function resolveBehavior(script, graph = true)
{
	if (!script.behaviorId) return script.localBehavior ? validateBehavior(script.localBehavior, graph) : null;
	const program = script.getProgram();
	if (!program && script.localBehavior?.id === script.behaviorId) return validateBehavior(script.localBehavior, graph);
	const definitions = program?.behaviors || [];
	const matches = definitions.filter((definition) => definition.id === script.behaviorId);
	if (matches.length !== 1) throw new Error("Behavior definition \"" + script.behaviorId + "\" is missing or duplicated.");
	return validateBehavior(matches[0], graph);
}

function resolveBehaviorOwner(script)
{
	const scene = script.getScene();
	if (!scene) return null;
	const object = script.ownerUuid ? scene.getObjectByProperty("uuid", script.ownerUuid) : script.parent;
	return object && object !== scene && object.isObject3D ? object : null;
}

function parameterDeclaration(script, name)
{
	const declaration = resolveBehavior(script, false)?.parameters?.find((parameter) => parameter.name === name);
	if (!declaration) throw new Error("Behavior parameter \"" + name + "\" is not declared.");
	return declaration;
}

function parameterValue(script, declaration)
{
	const overrides = script.behaviorOverrides || {};
	const value = Object.hasOwn(overrides, declaration.name) ? overrides[declaration.name] : declaration.default;
	if (!validParameterValue(declaration.type, value)) throw new Error("Invalid override for behavior parameter \"" + declaration.name + "\".");
	return value;
}

function getBehaviorParameter(script, name)
{
	const declaration = parameterDeclaration(script, name);
	const runtime = runtimeParameters.get(script);
	const value = runtime?.has(name) ? runtime.get(name) : parameterValue(script, declaration);
	if (declaration.type === "object")
	{
		const object = value && script.getScene()?.getObjectByProperty("uuid", value);
		if (object && declaration.targetType && object.type !== declaration.targetType) throw new Error("Parameter \"" + name + "\" requires " + declaration.targetType + ".");
		return object || null;
	}
	if (declaration.type === "asset")
	{
		const program = script.getProgram();
		for (const library of assetLibraries)
		{
			const asset = Object.values(program?.[library] || {}).find((entry) => entry?.uuid === value);
			if (asset) return asset;
		}
		return null;
	}
	return Array.isArray(value) ? value.slice() : value;
}

function setBehaviorOverride(script, name, value)
{
	const declaration = parameterDeclaration(script, name);
	if (!validParameterValue(declaration.type, value)) throw new Error("Invalid value for " + declaration.type + " parameter \"" + name + "\".");
	script.behaviorOverrides = Object.assign({}, script.behaviorOverrides, {[name]: clone(value)});
}

function setRuntimeParameter(script, name, value)
{
	const declaration = parameterDeclaration(script, name);
	if (!script.started || script.lifetime.closed || declaration.runtimeEditable !== true ||
		["object", "asset"].includes(declaration.type) || !validParameterValue(declaration.type, value))
	{
		throw new Error("Choose a runtime-editable scalar or vector parameter and a valid value.");
	}
	if (!runtimeParameters.has(script))
	{
		runtimeParameters.set(script, new Map());
		script.lifetime.add(() => runtimeParameters.delete(script));
	}
	runtimeParameters.get(script).set(name, clone(value));
}

function getApplicableRuntimeParameters(source, destination)
{
	const values = {};
	const definition = resolveBehavior(destination, false);
	for (const parameter of definition?.parameters || [])
	{
		const value = runtimeParameters.get(source)?.get(parameter.name);
		if (parameter.runtimeEditable === true && !["object", "asset"].includes(parameter.type) &&
			value !== undefined && validParameterValue(parameter.type, value)) values[parameter.name] = clone(value);
	}
	return values;
}

/** A fresh graph document for every instance; definitions never hold runtime state. */
function instantiateBehavior(script)
{
	if (!script.behaviorId) return null;
	const definition = resolveBehavior(script);
	if (!definition) return null;
	for (const parameter of definition.parameters || []) parameterValue(script, parameter);
	const graph = clone(definition.graph);
	remapGraphNodes(graph, new Map(Object.entries(script.behaviorReferenceRemap || {})));
	return graph;
}

function createBehavior(script, name = script.name)
{
	const program = script.getProgram();
	if (!program) throw new Error("Attach the script to a project before creating a behavior.");
	const source = resolveBehavior(script);
	const definition = {id: MathUtils.generateUUID(), name, version: 1, graph: script.graph.serialize(),
		parameters: clone(source?.parameters || []), variables: clone(source?.variables || []), events: clone(source?.events || []),
		stateMachines: clone(source?.stateMachines || [])};
	validateBehavior(definition);
	program.behaviors = [...(program.behaviors || []), clone(definition)];
	script.behaviorId = definition.id;
	if (!source) script.behaviorOverrides = {};
	return definition;
}

function attachBehavior(script, id)
{
	const previous = script.behaviorId;
	script.behaviorId = id;
	try
	{
		const definition = resolveBehavior(script);
		if (!definition) throw new Error("Choose a behavior definition.");
		script.graph.configure(clone(definition.graph));
		script.behaviorOverrides = {};
	}
	catch (error) { script.behaviorId = previous; throw error; }
}

function makeBehaviorLocal(script)
{
	// Preserve edits currently open on the instance, even before Update Definition.
	const definition = resolveBehavior(script);
	script.localBehavior = definition ? Object.assign(clone(definition), {graph: script.graph.serialize()}) : script.localBehavior || null;
	script.behaviorId = "";
}

function variableSubject(script, scope)
{
	if (scope === "graph") return script;
	if (scope === "object") return resolveBehaviorOwner(script);
	if (scope === "scene") return script.getScene();
	if (scope === "session") return script.getProgram();
	throw new Error("Choose graph, object, scene or session variable scope.");
}

function declaredVariable(script, scope, name)
{
	return scope === "graph" ? resolveBehavior(script, false)?.variables?.find((variable) => variable.name === name) : null;
}

function getBehaviorVariable(script, scope, name, fallback = 0)
{
	if (!safeName(name)) throw new Error("Use a safe variable name.");
	const subject = variableSubject(script, scope);
	const runtime = scope === "session" ? script.getProgram() : script.getScene()?.behaviorRuntime || script.getScene();
	const store = subject && variableStores.get(subject);
	return store && store.runtime === runtime && store.values.has(name) ? clone(store.values.get(name)) : clone(declaredVariable(script, scope, name)?.default ?? fallback);
}

function setBehaviorVariable(script, scope, name, value)
{
	if (!safeName(name) || value !== null && !variableTypes.some((type) => validParameterValue(type, value))) throw new Error("Variables accept named finite scalar or vector data.");
	const declaration = declaredVariable(script, scope, name);
	if (declaration && !validParameterValue(declaration.type, value)) throw new Error("Variable " + name + " requires " + declaration.type + ".");
	const subject = variableSubject(script, scope);
	if (!subject) throw new Error("Variable scope is unavailable.");
	const runtime = scope === "session" ? script.getProgram() : script.getScene()?.behaviorRuntime || script.getScene();
	if (variableStores.get(subject)?.runtime !== runtime) variableStores.set(subject, {runtime, values: new Map()});
	variableStores.get(subject).values.set(name, clone(value));
}

function resetBehaviorVariables(subject) { if (subject) variableStores.delete(subject); }

function behaviorDiagnostics(script)
{
	const issues = [];
	let definition;
	try { definition = resolveBehavior(script); }
	catch (error) { return [{severity: "error", message: error.message}]; }
	if (script.ownerUuid && !resolveBehaviorOwner(script)) issues.push({severity: "warning", message: "Behavior owner is not in this scene."});
	for (const parameter of definition?.parameters || [])
	{
		try
		{
			parameterValue(script, parameter);
			if ((parameter.type === "object" || parameter.type === "asset") && getBehaviorParameter(script, parameter.name) === null)
			{
				issues.push({severity: "warning", message: "Behavior parameter " + parameter.name + " has no available " + parameter.type + " binding."});
			}
		}
		catch (error) { issues.push({severity: "error", message: error.message}); }
	}
	for (const name of Object.keys(script.behaviorOverrides || {}))
	{
		if (!definition?.parameters?.some((parameter) => parameter.name === name)) issues.push({severity: "warning", message: "Override " + name + " has no declared behavior parameter."});
	}
	return issues;
}

function remapGraphNodes(graph, uuids)
{
	for (const node of graph.nodes || [])
	{
		const uuid = node.properties?.nunu_uuid;
		if (uuids.has(uuid)) node.properties.nunu_uuid = uuids.get(uuid);
		if (node.subgraph && typeof node.subgraph === "object") remapGraphNodes(node.subgraph, uuids);
	}
	for (const definition of Object.values(graph.definitions?.subgraphs || {})) if (definition && typeof definition === "object") remapGraphNodes(definition, uuids);
}

/** Remap only declared object references; asset IDs and references outside a paste stay intact. */
function remapBehaviorReferences(script, uuids)
{
	if (uuids.has(script.ownerUuid)) script.ownerUuid = uuids.get(script.ownerUuid);
	const remap = Object.assign({}, script.behaviorReferenceRemap);
	for (const [original, current] of Object.entries(remap)) if (uuids.has(current)) remap[original] = uuids.get(current);
	for (const [original, current] of uuids) if (!Object.hasOwn(remap, original)) remap[original] = current;
	script.behaviorReferenceRemap = remap;
	let definition;
	try { definition = resolveBehavior(script); } catch { return; }
	for (const parameter of definition?.parameters || [])
	{
		if (parameter.type !== "object") continue;
		const current = parameterValue(script, parameter);
		if (uuids.has(current)) setBehaviorOverride(script, parameter.name, uuids.get(current));
	}
}

export {parameterTypes, variableTypes, validParameterValue, validateBehavior, resolveBehavior, resolveBehaviorOwner, instantiateBehavior,
	setRuntimeParameter, getApplicableRuntimeParameters,
	getBehaviorParameter, setBehaviorOverride, createBehavior, attachBehavior, makeBehaviorLocal,
	getBehaviorVariable, setBehaviorVariable, resetBehaviorVariables, remapBehaviorReferences, behaviorDiagnostics};

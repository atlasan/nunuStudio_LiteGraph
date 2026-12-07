import {createHash} from "node:crypto";
import {writeFileSync, readFileSync} from "node:fs";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {BoxGeometry, CylinderGeometry, Euler, Matrix4, MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3} from "three";

// Authored source for the bundled service bay. The project needs no external files or native scripts.
const id = (key) => {
	const h = createHash("sha256").update("nunu/rover-service-bay/" + key).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const matrix = (position = [0, 0, 0], scale = [1, 1, 1], rotation = [0, 0, 0]) => new Matrix4().compose(
	new Vector3(...position), new Quaternion().setFromEuler(new Euler(...rotation)), new Vector3(...scale)).toArray();
const entity = (key, name, type, position, children = [], extra = {}) => ({
	uuid: id(key), type, name, visible: true, layers: 1, matrix: matrix(position), matrixAutoUpdate: true,
	...(children.length ? {children} : {}), ...extra
});
const box = new BoxGeometry(1, 1, 1);
const cylinder = new CylinderGeometry(0.5, 0.5, 1, 18);
const geometries = [box, cylinder].map((geometry, index) => {
	geometry.uuid = id(index === 0 ? "unit box" : "unit cylinder");
	return geometry.toJSON();
});
const finishes = {
	foundation: [0x152039, 0.92], floor: [0x293950, 0.89], lane: [0x243147, 0.88], wall: [0x354763, 0.74],
	trim: [0x556b84, 0.57], dark: [0x101a2d, 0.9], rubber: [0x0b121d, 0.95], glass: [0x25445d, 0.19],
	panel: [0x163146, 0.58], amberPanel: [0x543225, 0.63], white: [0xd9e6ef, 0.4],
	cyan: [0x45e4ef, 0.45, 0x20bbc9, 0.8], amber: [0xffae4e, 0.48, 0xe87523, 0.7],
	padA: [0x1b5261, 0.65], padB: [0x64452e, 0.65]
};
const materials = Object.entries(finishes).map(([name, [color, roughness, emissive = 0, emissiveIntensity = 1]]) => {
	const material = new MeshStandardMaterial({name, color, roughness, metalness: 0.12, emissive, emissiveIntensity});
	material.uuid = id("finish/" + name);
	return material.toJSON();
});
function mesh(key, name, at, size, material, rotation, geometry = box) {
	return entity(key, name, "Mesh", at, [], {matrix: matrix(at, size, rotation), geometry: geometry.uuid, material: id("finish/" + material), receiveShadow: true, castShadow: true});
}
// Combine repeated trim within each editable assembly to keep preview draw calls low.
function batch(key, name, pieces) {
	const byMaterial = new Map();
	for (const part of pieces) {
		const geometry = (part.geometry === box.uuid ? box : cylinder).clone().applyMatrix4(new Matrix4().fromArray(part.matrix));
		if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
		byMaterial.get(part.material).push(geometry);
	}
	return Array.from(byMaterial, ([material, group], index) => {
		const geometry = mergeGeometries(group);
		geometry.uuid = id(`${key}/geometry/${index}`);
		geometries.push(geometry.toJSON());
		return entity(`${key}/${index}`, name, "Mesh", undefined, [], {material, geometry: geometry.uuid, castShadow: true, receiveShadow: true});
	});
}
function physics(key, name, at, size, type, children = []) {
	const [x, y, z] = size.map((component) => component / 2);
	return entity(key, name, "Physics", at, children, {mode: 100, body: {
		type, mass: type === 1 ? 2 : 0, linearDamping: 0, angularDamping: 0.9, allowSleep: false,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1,
		fixedRotation: true, shapes: [{type: 4, halfExtents: {x, y, z}}]
	}});
}
function solid(key, name, at, size, material) {
	return physics(key, name, at, size, 2, [mesh(key + "/surface", name + " surface", [0, 0, 0], size, material)]);
}
function text(key, name, value, at, height, color = "#dbe9f5", font = "monospace", children = [], textureTiles = 2 ** Math.ceil(Math.log2(value.length * 0.48))) {
	return entity(key, name, "TextSprite", at, children, {text: value, color, font, outline: true, outlineWidth: key.endsWith("/sign") ? 11 : 3,
		outlineColor: "#091323", resolution: 128, align: "center", scale: [height * textureTiles, height, 1], position: at, matrix: undefined});
}

const event = -1;
const specs = {
	"nunu/behavior/parameter": [0, [], [["value", 0], ["found", "boolean"]]],
	"nunu/behavior/owner": [0, [], [["owner", "nunu_object"], ["found", "boolean"]]],
	"nunu/input/action": [0, [["action name", "string"]], [["value", "boolean,number,vec2"], ["down", "boolean"], ["pressed", event], ["released", event]]],
	"nunu/transform/toggle_slide": [1, [["toggle", event], ["object", "nunu_object"], ["travel", "vec3"], ["seconds", "number"]], [["opened", event], ["closed", event], ["failed", event], ["message", "string"]]],
	"nunu/query/proximity": [1, [["target", "nunu_object"], ["center", "nunu_object"], ["radius", "number"]], [["entered", event], ["exited", event], ["inside", "boolean"]]],
	"nunu/behavior/emit": [1, [["apply", event], ["value", 0]], [["done", event], ["failed", event], ["message", "string"]]],
	"nunu/behavior/receive": [1, [], [["received", event], ["value", 0], ["sender", "nunu_object"]]],
	"nunu/text/display": [1, [["text object", "nunu_object,object"], ["text", "string"], ["apply", event]], []],
	"nunu/object/binding": [0, [], [["object", "nunu_object"], ["found", "boolean"]]],
	"nunu/phase/ready": [1, [], [["tick", event], ["delta", "number"], ["time", "number"]]],
	"nunu/phase/frame": [1, [], [["tick", event], ["delta", "number"], ["time", "number"]]],
	"nunu/behavior/possess": [1, [["apply", event], ["controller", "nunu_object"], ["target", "nunu_object"], ["release", event], ["camera", "nunu_object"]], [["done", event], ["failed", event], ["message", "string"], ["target", "nunu_object"]]],
	"nunu/behavior/move": [1, [["apply", event], ["controller", "nunu_object"], ["velocity", "vec3"], ["move input", "vec2"], ["speed", "number"]], [["done", event], ["failed", event], ["message", "string"]]]
};
function makeGraph(configure) {
	const nodes = [], links = [], groups = [];
	const node = (type, title, x, y, properties = {}, width = 190) => {
		const [mode, inputs, outputs] = specs[type];
		const item = {id: nodes.length + 1, type, title, pos: [x, y + 29], size: [width, Math.max(50, Math.max(inputs.length, outputs.length) * 20 + (type === "nunu/input/action" ? 50 : 27))], flags: {}, mode,
			inputs: inputs.map(([name, type]) => ({name, type, link: null})),
			outputs: outputs.map(([name, type]) => ({name, type, links: null})), properties};
		nodes.push(item);
		return item;
	};
	const link = (a, out, b, input) => {
		const from = a.outputs.findIndex((port) => port.name === out), to = b.inputs.findIndex((port) => port.name === input);
		if (from < 0 || to < 0 || b.inputs[to].link !== null) throw new Error(`Invalid connection ${a.title}:${out} → ${b.title}:${input}`);
		const key = links.length + 1;
		links.push([key, a.id, from, b.id, to, a.outputs[from].type || b.inputs[to].type]);
		(a.outputs[from].links ??= []).push(key);
		b.inputs[to].link = key;
	};
	const group = (title, bounding, color) => groups.push({title, bounding: [bounding[0], bounding[1] + 29, bounding[2], bounding[3]], color, font_size: 20, flags: {}});
	configure(node, link, group);
	return {last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups, config: {execution: "ancestors"}, extra: {}, version: 0.4, litegraph_modes: 2};
}
const parameter = (name, label, type, value, description, targetType) => ({name, label, type, default: value, description, ...(targetType ? {targetType} : {})});
const definition = (key, name, graph, parameters, events = []) => ({id: id(key), name, version: 1, graph, parameters, events});
const gate = definition("service-gate", "Service Gate", makeGraph((node, link, group) => {
	group("Service Gate  /  Input to motion", [20, 20, 770, 353], "#345b71");
	const actionName = node("nunu/behavior/parameter", "Gate action", 52, 86, {name: "action"});
	const action = node("nunu/input/action", "On gate press", 280, 86, {context: "Service Bay"}, 210);
	const travel = node("nunu/behavior/parameter", "Open offset", 52, 188, {name: "travel"});
	const duration = node("nunu/behavior/parameter", "Travel time", 52, 287, {name: "seconds"});
	const slide = node("nunu/transform/toggle_slide", "Raise or lower this gate", 547, 187, {}, 215);
	link(actionName, "value", action, "action name");
	link(action, "pressed", slide, "toggle");
	link(travel, "value", slide, "travel");
	link(duration, "value", slide, "seconds");
}), [parameter("action", "Gate action", "string", "Gate A", "Name of the action in the Program’s Service Bay input context."),
	parameter("travel", "Open offset (local XYZ)", "vec3", [0, 1.65, 0], "Travel from the gate’s authored closed position."),
	parameter("seconds", "Travel time (seconds)", "number", 0.62, "Seconds to travel between the two endpoints.")]);
const dock = definition("dock-sensor", "Dock Sensor", makeGraph((node, link, group) => {
	group("Report the first moment the rover enters the pad", [20, 20, 842, 280], "#2c6074");
	const target = node("nunu/behavior/parameter", "Rover to detect", 54, 80, {name: "rover"});
	const sensor = node("nunu/query/proximity", "Rover enters this pad", 310, 80, {radius: 0.98}, 205);
	const caption = node("nunu/behavior/parameter", "Status line", 310, 208, {name: "message"});
	const emit = node("nunu/behavior/emit", "Notify the status display", 586, 92, {name: "dock_arrived"}, 225);
	link(target, "value", sensor, "target");
	link(sensor, "entered", emit, "apply");
	link(caption, "value", emit, "value");
}), [parameter("rover", "Rover", "object", null, "The scene object this docking pad detects.", "Physics"),
	parameter("message", "Arrival message", "string", "ROVER DOCKED", "Text sent to the scene status display on arrival.")], [{name: "dock_arrived", type: "string"}]);
const controller = makeGraph((node, link, group) => {
	group("01   /   Take control when the scene is ready", [20, 20, 650, 220], "#2c6074");
	group("02   /   Drive from the same input action on any device", [20, 263, 650, 308], "#416481");
	const ready = node("nunu/phase/ready", "Scene is ready", 55, 75);
	const rover = node("nunu/object/binding", "Service rover", 55, 158, {nunu_uuid: id("rover")});
	const possess = node("nunu/behavior/possess", "Take the rover controls", 410, 88, {motor: "rigidbody"}, 225);
	const tick = node("nunu/phase/frame", "Every frame", 55, 319);
	const move = node("nunu/input/action", "Steering input", 55, 417, {action: "Steer Rover", context: "Service Bay"});
	const drive = node("nunu/behavior/move", "Drive in the X/Z plane", 410, 363, {speed: 3.8}, 225);
	link(ready, "tick", possess, "apply"); link(rover, "object", possess, "target");
	link(tick, "tick", drive, "apply"); link(move, "value", drive, "move input");
});
const display = makeGraph((node, link, group) => {
	group("Update the status line when a pad reports arrival", [20, 20, 700, 255], "#2c6074");
	const heard = node("nunu/behavior/receive", "Dock arrival message", 53, 78, {name: "dock_arrived"}, 210);
	const owner = node("nunu/behavior/owner", "This status label", 53, 183);
	const label = node("nunu/text/display", "Update the status text", 440, 105, {}, 230);
	link(heard, "received", label, "apply"); link(heard, "value", label, "text"); link(owner, "owner", label, "text object");
});
function script(key, name, behaviorOrGraph, overrides = {}) {
	return entity(key, name, "LiteGraphScript", undefined, [], {graphVersion: 1, ...(behaviorOrGraph.id ?
		{behaviorId: behaviorOrGraph.id, behaviorOverrides: overrides, graph: behaviorOrGraph.graph} : {graph: behaviorOrGraph})});
}

const deck = [solid("deck", "Concrete deck", [0, -0.22, -1.5], [16, 0.44, 13], "floor"),
	mesh("base", "Dark foundation", [0, -0.66, -1.5], [16.4, 0.5, 13.4], "foundation"),
	solid("rear-wall", "Rear parapet", [0, 0.56, -7.85], [16, 1.12, 0.3], "wall"),
	solid("left-wall", "West parapet", [-7.88, 0.34, -1.5], [0.24, 0.68, 13], "wall"),
	solid("right-wall", "East parapet", [7.88, 0.34, -1.5], [0.24, 0.68, 13], "wall"),
	solid("front-stop", "Staging curb", [0, 0.13, 4.86], [16, 0.26, 0.28], "wall"),
	solid("divider", "Service bay divider", [0, 0.48, -4.55], [0.3, 0.96, 6.6], "wall"),
	mesh("divider-cap", "Divider cap", [0, 1.0, -4.55], [0.34, 0.09, 6.6], "trim")];
const markings = [];
for (let index = 0; index < 17; index++) {
	markings.push(mesh(`deck-joint-${index}`, "Concrete joint", [index - 8, 0.001, -1.5], [0.015, 0.004, 12.6], "lane"));
}
for (let index = 0; index < 8; index++) {
	markings.push(mesh(`staging-${index}`, "Ready line", [index * 1.67 - 5.85, 0.009, 3.77], [0.87, 0.009, 0.06], "trim"));
}
deck.push(...batch("deck-markings", "Deck markings and joints", markings));
function makeBay(letter, x, accent, panel, padFinish, travel, seconds, hint) {
	const key = letter.toLowerCase();
	const trim = [solid(`${key}/post-l`, "Gate jamb", [x - 2.32, 1.02, -1.5], [0.34, 2.04, 0.62], "wall"),
		solid(`${key}/post-r`, "Gate jamb", [x + 2.32, 1.02, -1.5], [0.34, 2.04, 0.62], "wall"),
		mesh(`${key}/beam`, "Overhead beam", [x, 2.36, -1.5], [5.0, 0.32, 0.72], "wall"),
		mesh(`${key}/lintel`, "Bay light", [x, 2.32, -1.095], [4.67, 0.055, 0.065], accent),
		mesh(`${key}/baffle`, "Outer wing wall", [Math.sign(x) * 7.1, 0.47, -1.5], [1.45, 0.94, 0.35], "wall"),
		mesh(`${key}/face`, "Back wall shield", [x, 0.36, -7.62], [5.02, 0.49, 0.18], "dark"),
		mesh(`${key}/backlight`, "Back wall light", [x, 0.48, -7.51], [4.72, 0.065, 0.04], accent),
		mesh(`${key}/shutter-hood`, "Shutter housing", [x, 2.83, -1.32], [4.67, 0.94, 0.71], "wall"),
		text(`${key}/sign`, "Bay identifier", hint, [x, 3.57, -1.27], 0.47, accent === "cyan" ? "#92fbff" : "#ffd28c")];
	// Close the gaps between both gates and the divider, and between their jambs and side rails.
	trim.push(solid(`${key}/inner-wall`, "Inner barrier", [Math.sign(x) * 0.66, 0.53, -1.5], [1.1, 1.06, 0.35], "wall"));
	trim.push(physics(`${key}/outer-barrier`, "Outer barrier collider", [Math.sign(x) * 7.04, 0.47, -1.5], [1.66, 0.94, 0.35], 2));
	for (const side of [-1, 1]) {
		trim.push(mesh(`${key}/lane-${side}`, "Lane edge", [x + side * 2.08, 0.009, 0.75], [0.065, 0.012, 3.65], accent));
		trim.push(mesh(`${key}/pad-edge-${side}`, "Dock edge light", [x + side * 1.12, 0.046, -6.3], [0.062, 0.05, 2.12], accent));
	}
	const shutterPanels = [mesh(`${key}/shutter-face`, "Shutter skin", [0, 0, 0], [4.32, 1.44, 0.25], panel),
		mesh(`${key}/shutter-base`, "Shutter bumper", [0, -0.65, 0.025], [4.33, 0.17, 0.3], "dark")];
	for (const row of [-1, 0, 1]) shutterPanels.push(mesh(`${key}/slat-${row}`, "Horizontal rib", [0, row * 0.29, 0.14], [4.17, 0.065, 0.042], "trim"));
	for (let index = 0; index < 9; index++) shutterPanels.push(mesh(`${key}/hazard-${index}`, "Hazard stripe", [(index - 4) * 0.185, -0.54, 0.169], [0.058, 0.15, 0.02], accent, [0, 0, -0.51]));
	const shutter = batch(`${key}/shutter-assembly`, "Shutter finish", shutterPanels);
	shutter.push(script(`${key}/gate-graph`, `Gate ${letter} · Service Gate`, gate, {action: `Gate ${letter}`, travel: [0, travel, 0], seconds}));
	const gateObject = physics(`${key}/gate`, `Gate ${letter} shutter`, [x, 0.74, -1.5], [4.32, 1.46, 0.31], 4, shutter);
	const pad = entity(`${key}/dock`, `Pad ${letter}`, "Group", [x, 0.015, -6.3], [
		mesh(`${key}/pad-surface`, "Docking plate", [0, 0.018, 0], [2.28, 0.038, 2.24], padFinish),
		...[-0.74, -0.37, 0, 0.37, 0.74].map((offset, index) => mesh(`${key}/pad-grid-${index}`, "Tread strip", [0, 0.045, offset], [1.96, 0.013, 0.045], accent)),
		script(`${key}/dock-graph`, `Pad ${letter} · Dock Sensor`, dock, {rover: id("rover"), message: `LAST DOCK  /  BAY ${letter}`})]);
	const gateParts = trim.splice(0, 4);
	gateParts.push(trim.splice(trim.findIndex((part) => part.name === "Shutter housing"), 1)[0], gateObject);
	const entrance = entity(`${key}/entrance`, `Gate ${letter} entrance`, "Group", undefined, gateParts);
	return entity(`${key}/bay`, `Bay ${letter} · ${letter === "A" ? "Cyan" : "Amber"}`, "Group", undefined, [entrance, ...trim, pad]);
}

const roverParts = [mesh("rover/undercarriage", "Undercarriage", [0, -0.13, 0], [1.15, 0.27, 1.66], "dark"),
	mesh("rover/hull", "Ivory hull", [0, 0.055, 0.02], [1.19, 0.27, 1.53], "white"),
	mesh("rover/canopy", "Blue glass canopy", [0, 0.25, -0.27], [0.86, 0.32, 0.79], "glass"),
	mesh("rover/roof", "Roof console", [0, 0.429, -0.27], [0.67, 0.063, 0.6], "trim"),
	mesh("rover/cargo", "Cargo shelf", [0, 0.223, 0.49], [0.83, 0.125, 0.48], "wall"),
	mesh("rover/stop", "Tail light", [0, 0.068, 0.791], [0.73, 0.069, 0.034], "amber"),
	mesh("rover/lamps", "Forward running lights", [0, 0.074, -0.765], [0.89, 0.066, 0.064], "cyan"),
	mesh("rover/beacon", "Roof beacon", [0.19, 0.496, -0.17], [0.17, 0.085, 0.17], "cyan", undefined, cylinder)];
for (const side of [-1, 1]) for (const axle of [-1, 1]) {
	const key = `${side}/${axle}`;
	const rotation = [0, 0, Math.PI / 2];
	roverParts.push(mesh(`rover/tire/${key}`, "All-terrain tire", [side * 0.63, -0.14, axle * 0.57], [0.5, 0.22, 0.5], "rubber", rotation, cylinder));
	roverParts.push(mesh(`rover/hub/${key}`, "Wheel hub", [side * 0.75, -0.14, axle * 0.57], [0.24, 0.035, 0.24], "trim", rotation, cylinder));
}
const rover = physics("rover", "Service Rover", [0, 0.41, 2.9], [1.48, 0.8, 1.67], 1, batch("rover-assembly", "Rover finish", roverParts));
const camera = new PerspectiveCamera(38, 16 / 9, 0.08, 100);
camera.position.set(0, 19.15, 14.55);
camera.lookAt(0, 0.26, -1.5);
camera.updateMatrix();
const hud = [text("hud/title", "Service bay title", "ROVER SERVICE BAY", [0, 2.42, -8], 0.34, "#edf8ff", "system-ui", [], 8),
	text("hud/status", "Dock Status", "OPEN A GATE AND PARK ON ITS LIT PAD", [0, 2.06, -8], 0.19, "#99e7ed", "monospace", [script("hud/graph", "Show Dock Status", display)]),
	text("hud/controls", "Control hints", "MOVE: WASD / LEFT STICK     GATES: CLICK / 1–2 / GAMEPAD BUMPERS", [0, -2.37, -8], 0.19, "#d1e1f1")];
const overview = entity("overview-camera", "Service Bay Overview", "PerspectiveCamera", undefined, hud, {
	matrix: camera.matrix.toArray(), fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far,
	viewport: {offset: [0, 0], size: [1, 1], mode: 200, anchor: 301, fitAspect: 16 / 9}
});
const scene = entity("scene", "Service Bay", "Scene", undefined, [overview,
	entity("sky", "Cool sky fill", "HemisphereLight", [0, 1, 0], [], {color: 0xd4eaff, groundColor: 0x59465a, intensity: 0.62}),
	entity("key", "Warm overhead key", "DirectionalLight", [-5, 12, 7], [], {color: 0xffe6d1, intensity: 2.3, castShadow: true, shadow: {
		mapSize: {x: 1024, y: 1024}, bias: -0.0004, radius: 2, normalBias: 0.026,
		camera: {left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 40}
	}}),
	entity("rim", "Cool rim light", "DirectionalLight", [5, 7, -8], [], {color: 0x8dbdff, intensity: 0.82}),
	entity("deck-assembly", "Deck and railings", "Group", undefined, deck),
	makeBay("A", -3.55, "cyan", "panel", "padA", 1.63, 0.62, "01  /  BAY A"),
	makeBay("B", 3.55, "amber", "amberPanel", "padB", 1.73, 0.87, "02  /  BAY B"),
	rover, entity("station", "Rover Operator", "Group", undefined, [script("drive/graph", "Drive the Rover", controller)])],
	{background: 0x0e1728, cameras: [overview.uuid], usePhysics: true, behaviorScheduling: "phased",
		world: {gravity: {x: 0, y: -9.8, z: 0}, friction: 0, quatNormalizeSkip: 0, quatNormalizeFast: false, solver: {tolerance: 0.05, iterations: 7}}});
const keyboard = (key, extra = {}) => ({device: "keyboard", key, ...extra});
const clickGate = (letter) => ({device: "mouse", button: 0, target: id(letter + "/entrance")});
const button = (button) => ({device: "gamepad", pad: 0, button});
const axis = (axis) => ({device: "gamepad", pad: 0, axis, component: axis});
const program = entity("program", "Interaction Playground · Rover Service Bay", "Program", undefined, [scene], {
	author: "nunuStudio", description: "Open a service gate and dock the rover. Inspect the shared gate and sensor behaviors to see how independent instances work.",
	version: "1.0", rendererConfig: {backgroundColor: null, backend: 2, autoClear: false, autoClearColor: false,
		autoClearDepth: false, autoClearStencil: false, antialiasing: true, shadows: true, stencil: true, shadowsType: 2,
		shadowsAutoUpdate: true, toneMapping: 4, toneMappingExposure: 0.89, sortObjects: true, checkShaderErrors: true,
		gammaFactor: 2, precision: "highp", alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false,
		powerPreference: "high-performance", logarithmicDepthBuffer: false, physicallyCorrectLights: false, maxMorphTargets: 8, maxMorphNormals: 4},
	behaviors: [gate, dock], inputActions: [{name: "Service Bay", enabled: true, priority: 0, consume: false, actions: [
		{name: "Gate A", type: "boolean", bindings: [keyboard(49), button(4), clickGate("a")]},
		{name: "Gate B", type: "boolean", bindings: [keyboard(50), button(5), clickGate("b")]},
		{name: "Steer Rover", type: "vec2", deadzone: 0.17, bindings: [keyboard(65, {component: 0, scale: -1}), keyboard(68, {component: 0}),
			keyboard(87, {component: 1, scale: -1}), keyboard(83, {component: 1}), axis(0), axis(1)]}
	]}]
});
const target = new URL("../source/files/examples/interaction-playground.isp", import.meta.url);
const data = {metadata: {version: 4.7, type: "Object", generator: "Rover Service Bay"}, geometries, materials, object: program};
function format(value, depth = 0) {
	const numeric = (_key, value) => typeof value === "number" ? Number(value.toPrecision(14)) : value;
	if (value === null || typeof value !== "object" || Array.isArray(value) && value.every((part) => part === null || typeof part !== "object"))
		return JSON.stringify(value, numeric);
	const prefix = "  ".repeat(depth + 1);
	const entries = Array.isArray(value) ? value.map((part) => format(part, depth + 1)) :
		Object.entries(value).filter(([, part]) => part !== undefined).map(([key, part]) => JSON.stringify(key) + ": " + format(part, depth + 1));
	const [open, close] = Array.isArray(value) ? "[]" : "{}";
	return entries.length ? open + "\n" + prefix + entries.join(",\n" + prefix) + "\n" + prefix.slice(2) + close : open + close;
}
const source = format(data) + "\n";
if (process.argv.includes("--check")) {
	if (readFileSync(target, "utf8") !== source) throw new Error("Regenerate the Rover Service Bay example.");
} else writeFileSync(target, source);

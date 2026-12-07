/**
 * Builds the Graph Proving Ground example (source/files/examples/litegraph-proving-ground.isp and .nsp).
 *
 * The scene is written here; every graph is built with the editor's own LiteGraph build, so node slots, widgets,
 * subgraph definitions and the execution model are exactly what the editor saves.
 *
 * Two areas share one phased scene. The core arena proves the scene nodes one by one; the gameplay wing behind it
 * proves the behavior layer: shared behavior definitions, input mappings, phases, queries, templates, save slots
 * and a second scene. Every proof sets userData.proven on its row of the camera-mounted Proof board.
 *
 * Usage: start the test server (NUNU_TEST_PORT=8090 npx webpack serve --config test/webpack.test.js), then
 *   node test/tools/build-proving-ground.mjs [http://localhost:8090]
 */
import {readFileSync, writeFileSync} from "node:fs";
import {chromium} from "@playwright/test";
import {StaticPair} from "@as-com/pson";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {BoxGeometry, Matrix4} from "three";

const examples = new URL("../../source/files/examples/", import.meta.url);
const base = process.argv[2] || `http://localhost:${process.env.NUNU_TEST_PORT || 8090}`;

export const TITLE = "Graph Proving Ground";

// Deterministic UUIDs, so rebuilding only changes what the builder changed
const uuids = new Map();
function uuid(key)
{
	if (!uuids.has(key))
	{
		uuids.set(key, "9a7e5000-0000-4000-8000-" + String(uuids.size + 1).padStart(12, "0"));
	}
	return uuids.get(key);
}

const geometries = [];
const materials = [];

function geometry(key, type, parameters)
{
	geometries.push(Object.assign({uuid: uuid("geometry " + key), type: type}, parameters));
	return uuid("geometry " + key);
}

function material(key, color, options = {})
{
	materials.push(Object.assign({uuid: uuid("material " + key), type: "MeshStandardMaterial", color: color,
		roughness: 0.6, metalness: 0.1, emissive: 0}, options));
	return uuid("material " + key);
}

function object(type, name, fields = {}, children = [], key = name)
{
	const data = Object.assign({uuid: uuid(key), type: type, name: name, layers: 1, visible: true, matrixAutoUpdate: true}, fields);
	if (children.length > 0)
	{
		data.children = children;
	}
	return data;
}

function mesh(name, geometryId, materialId, fields = {}, children = [], key = name)
{
	return object("Mesh", name, Object.assign({geometry: geometryId, material: materialId, castShadow: true, receiveShadow: true}, fields), children, key);
}

function text(name, value, position, height, color = "#e6faff", key = name)
{
	return object("TextSprite", name, {text: value, color: color, outline: true, outlineWidth: 2.5, outlineColor: "#050b12",
		resolution: 96, align: "center", font: "system-ui", position: position, scale: [1, height, 1]}, [], key);
}

/** HUD text for a camera whose scene comes close to the lens: placed at depth d, sized as if it were at depth 8. */
function near(name, value, x, y, height, color, d = 2.5)
{
	const k = d / 8;
	return text(name, value, [x * k, y * k, -d], height * k, color);
}

/** A static or kinematic box collider with its visible mesh. */
function solid(name, position, size, materialId, type = 2, children = [])
{
	const shape = {type: 4, halfExtents: {x: size[0] / 2, y: size[1] / 2, z: size[2] / 2}};
	return object("Physics", name, {position, mode: 100, body: {type, mass: 0, linearDamping: 0.01, angularDamping: 0.01, allowSleep: type === 2,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: true, shapes: [shape]}},
	[mesh(name + " surface", g.unit, materialId, {scale: size, castShadow: type !== 2}), ...children]);
}

/** One merged geometry for many thin floor strips, so markings cost one draw call and one tree entry. */
function strips(key, boxes)
{
	const merged = mergeGeometries(boxes.map(([x, z, width, depth]) =>
		new BoxGeometry(width, 0.012, depth).applyMatrix4(new Matrix4().makeTranslation(x, 0.006, z))));
	merged.uuid = uuid("geometry " + key);
	geometries.push(merged.toJSON());
	return merged.uuid;
}

/** Column-major world matrix of an object at eye looking at target (cameras look along -Z). */
function lookAtMatrix(eye, target)
{
	const sub = (a, b) => a.map((v, i) => v - b[i]);
	const norm = (a) => {const l = Math.hypot(...a); return a.map((v) => v / l);};
	const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
	const z = norm(sub(eye, target));
	const x = norm(cross([0, 1, 0], z));
	const y = cross(z, x);
	return [...x, 0, ...y, 0, ...z, 0, ...eye, 1];
}

// Geometry and materials
const g = {
	unit: geometry("unit", "BoxGeometry", {width: 1, height: 1, depth: 1, widthSegments: 1, heightSegments: 1, depthSegments: 1}),
	floor: geometry("floor", "BoxGeometry", {width: 12, height: 0.3, depth: 9, widthSegments: 1, heightSegments: 1, depthSegments: 1}),
	rail: geometry("rail", "BoxGeometry", {width: 1, height: 1, depth: 1, widthSegments: 1, heightSegments: 1, depthSegments: 1}),
	rover: geometry("rover", "CylinderGeometry", {radiusTop: 0.42, radiusBottom: 0.48, height: 0.3, radialSegments: 32, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	ring: geometry("ring", "TorusGeometry", {radius: 0.72, tube: 0.03, radialSegments: 8, tubularSegments: 48, arc: Math.PI * 2}),
	beacon: geometry("beacon", "OctahedronGeometry", {radius: 0.3, detail: 0}),
	sentinel: geometry("sentinel", "CylinderGeometry", {radiusTop: 0.3, radiusBottom: 0.45, height: 0.9, radialSegments: 6, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	ball: geometry("ball", "SphereGeometry", {radius: 0.4, widthSegments: 32, heightSegments: 16, phiStart: 0, phiLength: Math.PI * 2, thetaStart: 0, thetaLength: Math.PI}),
	crystal: geometry("crystal", "IcosahedronGeometry", {radius: 0.42, detail: 0}),
	pad: geometry("pad", "CylinderGeometry", {radiusTop: 0.7, radiusBottom: 0.75, height: 0.08, radialSegments: 32, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	pole: geometry("pole", "CylinderGeometry", {radiusTop: 0.06, radiusBottom: 0.09, height: 1.6, radialSegments: 12, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	scout: geometry("scout", "SphereGeometry", {radius: 0.35, widthSegments: 32, heightSegments: 16, phiStart: 0, phiLength: Math.PI * 2, thetaStart: 0, thetaLength: Math.PI}),
	halo: geometry("halo", "TorusGeometry", {radius: 0.5, tube: 0.05, radialSegments: 8, tubularSegments: 40, arc: Math.PI * 2}),
	column: geometry("column", "CylinderGeometry", {radiusTop: 0.28, radiusBottom: 0.36, height: 1.8, radialSegments: 24, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	plinth: geometry("plinth", "CylinderGeometry", {radiusTop: 0.55, radiusBottom: 0.65, height: 0.24, radialSegments: 24, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	helper: geometry("helper", "OctahedronGeometry", {radius: 0.32, detail: 0}),
	vault: geometry("vault", "TorusGeometry", {radius: 1.6, tube: 0.16, radialSegments: 12, tubularSegments: 64, arc: Math.PI * 2})
};
const m = {
	floor: material("floor", 0x142231, {roughness: 0.92, metalness: 0}),
	wing: material("wing", 0x1a1d30, {roughness: 0.9, metalness: 0}),
	line: material("line", 0x1f3449, {roughness: 0.9}),
	wingLine: material("wing line", 0x3a2a52, {roughness: 0.9}),
	rail: material("rail", 0x40607c, {roughness: 0.6, metalness: 0.3}),
	rover: material("rover", 0x4aa3ff, {roughness: 0.4, metalness: 0.25}),
	nose: material("nose", 0xffd166, {roughness: 0.5}),
	ring: material("ring", 0x7cebc5, {emissive: 0x2a6b58}),
	beacon: material("beacon", 0x6ff3ff, {emissive: 0x1f8a99, roughness: 0.3}),
	sentinel: material("sentinel", 0x8c99a6, {roughness: 0.45, metalness: 0.5}),
	eye: material("eye", 0xff5a5a, {emissive: 0x991f1f}),
	ball: material("ball", 0xff8c42, {roughness: 0.4}),
	crystal: material("crystal", 0xb48cff, {roughness: 0.25, metalness: 0.1, emissive: 0x2b1a55}),
	pad: material("pad", 0x2c3e50, {roughness: 0.8}),
	crate: material("crate", 0x7a5a3a, {roughness: 0.85}),
	gate: material("gate", 0xf0a030, {roughness: 0.5, metalness: 0.2, emissive: 0x3a2000}),
	scout: material("scout", 0xe8f1f8, {roughness: 0.3, metalness: 0.35}),
	halo: material("halo", 0xff6fd8, {emissive: 0x8a1f70, roughness: 0.4}),
	helper: material("helper", 0x9dff7a, {emissive: 0x2c6a1a, roughness: 0.35}),
	vault: material("vault", 0xffc65c, {emissive: 0x6a4210, roughness: 0.3, metalness: 0.6})
};

/** A lit Shader Graph material with a "glow" uniform that Apply Material Uniform drives (from the Scene Lighting Lab). */
function glowMaterial(key, name, ember, shell)
{
	const id = uuid("material " + key);
	materials.push({uuid: id, type: "ShaderGraphMaterial", name, toneMapped: false, depthFunc: 3, depthTest: true, depthWrite: true, linewidth: 1,
		vertexColors: true, glslVersion: null, uniforms: {u_glow: {value: 0.05}}, lights: true, clipping: false,
		graph: {object_class: "GraphCode", type: 2, properties: [{name: "glow", type: "float", value: 0.05}], id: uuid("shader graph " + key),
			revision: 0, last_node_id: 6, last_link_id: 5, nodes: [
				{id: 1, type: "shader::input/uniform", pos: [40, 50], size: [81, 30], flags: {}, order: 0, mode: 0, inputs: [],
					outputs: [{name: "float glow", type: "float", links: [1]}], title: "Glow", properties: {name: "glow", type: "float"}},
				{id: 2, type: "shader::utils/snippet", pos: [320, 50], size: [140, 106], flags: {}, order: 2, mode: 0,
					inputs: [{name: "A", type: "float,vec2,vec3,vec4", link: 1}, {name: "B", type: "float,vec2,vec3,vec4", link: null}],
					outputs: [{name: "C", type: "vec3", links: [3]}], title: "Ember",
					properties: {code: `C = vec3(${ember.join(", ")}) * (0.08 + A * 2.6)`, type: "vec3"}},
				{id: 3, type: "shader::const/const", pos: [40, 370], size: [140, 158], flags: {}, order: 1, mode: 0, inputs: [],
					outputs: [{name: "out", type: "vec4", links: [2]}], title: "Shell", properties: {type: "vec4", value: [...shell, 1]}},
				{id: 4, type: "shader::lighting/scene", pos: [600, 50], size: [140, 210], flags: {}, order: 3, mode: 0,
					inputs: [{name: "base color", type: "vec4", link: 2}, {name: "normal", type: "vec3", link: null}, {name: "metallic", type: "float", link: null},
						{name: "roughness", type: "float", link: null}, {name: "emissive", type: "vec3", link: 3}, {name: "occlusion", type: "float", link: null}],
					outputs: [{name: "color", type: "vec4", links: [4]}], properties: {metallic: 0.2, roughness: 0.35, color_space: "sRGB"}},
				{id: 5, type: "shader::lighting/scene_fog", pos: [880, 50], size: [115, 50], flags: {}, order: 4, mode: 0,
					inputs: [{name: "color", type: "vec4", link: 4}], outputs: [{name: "color", type: "vec4", links: [5]}, {name: "factor", type: "float", links: []}], properties: {}},
				{id: 6, type: "shader::output/fragcolor", pos: [1160, 50], size: [93, 30], flags: {}, order: 5, mode: 0,
					inputs: [{name: "color", type: "float,vec2,vec3,vec4", link: 5}], outputs: [], properties: {}}],
			links: [[1, 1, 0, 2, 0, "float"], [2, 3, 0, 4, 0, "vec4"], [3, 2, 0, 4, 4, "vec3"], [4, 4, 0, 5, 0, "vec4"], [5, 5, 0, 6, 0, "vec4"]],
			groups: [], config: {}, extra: {label: name}, version: 0.4, litegraph_version: "0.18.1", litegraph_modes: 2}});
	return id;
}
const pylonMaterial = glowMaterial("pylon", "Pylon glow", [0.25, 0.9, 1.0], [0.16, 0.22, 0.3]);

const sound = JSON.parse(readFileSync(new URL("visual-script-sound.isp", examples))).audio[0];
const chimeAudio = Object.assign({}, sound, {uuid: uuid("audio chime"), name: "chime.wav"});

// Proof rows, in board order. Each row is a TextSprite whose userData.proven a script sets to 1 once it has
// exercised its part of the integration. The row's name is the label the Proof board script prints.
export const CORE = [
	["lifecycle", "Self test · spawn, delay, delete"],
	["camera", "Self test · camera projection"],
	["query", "Self test · find, info, compare"],
	["sentinel", "Sentinel · world transform + look at"],
	["drive", "WASD · keyboard, branch, translate"],
	["beacon", "Beacon · proximity, once, visibility"],
	["audio", "Beacon · audio playback"],
	["alarm", "Sentinel range · light settings"],
	["jump", "Space · collision + physics impulse"],
	["copy", "Crystal click · pointer + spawn copy"],
	["recycle", "X · delete spawned copy"],
	["animation", "P · animation playback"],
	["zoom", "Right mouse · zoom projection"]
];
export const GAMEPLAY = [
	["phases", "Clock · ready, physics, frame, late phases"],
	["sight", "Sentinel · raycast + vector math"],
	["media", "Chime · audio settings + state"],
	["loops", "Windmill · animation state loops"],
	["fly", "Arrows · input action, possess, drive"],
	["turbo", "Shift · runtime parameter"],
	["lock", "Hold L · input context"],
	["gate", "G / H · shared behavior, toggle slide"],
	["pylon", "Pylon · proximity + state machine"],
	["glow", "Pylon · tween + shader uniform"],
	["event", "Pylon · emit + receive event"],
	["variable", "Pylon · scene variable"],
	["delay", "Event line · behavior delay"],
	["save", "Both pylons · save slot record"],
	["ping", "F · call behavior interface"],
	["spawn", "E · instantiate template"],
	["despawn", "Q · destroy template"],
	["scanner", "Scanner · overlap sphere"],
	["view", "C · behavior state + activate camera"],
	["vault", "V · change scene + session variable"]
];
export const PROOFS = [...CORE, ...GAMEPLAY];
const rowName = (key) => PROOFS.find((proof) => proof[0] === key)[1];

const beaconSpots = {A: [-3.4, -0.8], B: [-1.2, -2.9], C: [3.2, -1.6]};

// The overview camera frames both areas; the HUD and the Proof board are its children, so they stay on screen
const eye = [0, 17.8, 8.2];
const view = lookAtMatrix(eye, [0, 0, -4.4]);
const hud = (x, y) => [x, y, -8];
const columnLeft = -4.45;
const columnRight = 4.45;
const coreRows = CORE.map(([, label], index) => text(label, "○ " + label, hud(columnLeft, 1.78 - index * 0.235), 0.165, "#c9d6e3"));
const gameplayRows = GAMEPLAY.map(([, label], index) => text(label, "○ " + label, hud(columnRight, 2.36 - index * 0.215), 0.155, "#c9d6e3"));

const hudTexts = [
	text("Title", TITLE, hud(columnLeft, 2.92), 0.3, "#ecf6ff"),
	text("Subtitle", "Every nunuStudio LiteGraph node, proven live", hud(columnLeft, 2.6), 0.15, "#8fb3cc"),
	text("Core heading", "CORE NODES", hud(columnLeft, 2.12), 0.2, "#ffcc8a"),
	...coreRows,
	text("Score", "Beacons 0/3 · Bounces 0 · Copies 0", hud(columnLeft, -1.38), 0.17, "#ffe7c5"),
	text("Rover readout", "Rover x 0.0 z 1.5", hud(columnLeft, -1.62), 0.17, "#7cebc5"),
	text("Input status", "Keys held: none  ·  no key events", hud(columnLeft, -1.86), 0.15, "#d2eaee"),
	text("Uptime", "Uptime 0 s", hud(columnLeft, -2.08), 0.15, "#b1c8db"),
	text("Run record", "Last wing run · none saved yet", hud(columnLeft, -2.3), 0.15, "#ffd6f2"),
	text("Gameplay heading", "GAMEPLAY LAYER", hud(columnRight, 2.7), 0.2, "#ffcc8a"),
	...gameplayRows,
	text("Proof tally", "Proven 0 / " + PROOFS.length, hud(columnRight, -1.98), 0.21, "#ffcc8a"),
	text("Clock", "Clock · waiting for the first step", hud(columnRight, -2.24), 0.14, "#b1c8db"),
	text("Sight line", "Sentinel · looking", hud(columnRight, -2.44), 0.14, "#ffb3b3"),
	text("Media line", "Windmill loops 0 · chime loading", hud(columnRight, -2.64), 0.14, "#b1c8db"),
	text("XR line", "XR · no headset tracked", hud(columnRight, -2.84), 0.14, "#8fb3cc"),
	text("Event line", "Fly the scout to a pylon", hud(0, 2.98), 0.22, "#ffe0f6"),
	text("Wing status", "Pylons 0/2", hud(0, 2.7), 0.17, "#ff9ce4"),
	text("Bay status", "Helpers 0/4 · scanner sees 0", hud(0, 2.47), 0.15, "#b9ff9e"),
	text("Controls", "CORE   WASD drive · R reset · Space jump · click crystal · X recycle · P windmill · hold right mouse zoom",
		hud(0, -2.98), 0.14, "#b1c8db"),
	text("Wing controls", "WING   Arrows fly · Shift turbo · hold L lock · G/H or click gates · F ping · E/Q helpers · C camera · V vault",
		hud(0, -3.18), 0.14, "#e0b8ff")
];

// Core arena: the original proving ground, now with walls the physics bodies respect
const rails = [
	["Rail south", [0, 0.12, 4.5], [12, 0.24, 0.12]],
	["Rail west", [-6, 0.12, 0], [0.12, 0.24, 9]],
	["Rail east", [6, 0.12, 0], [0.12, 0.24, 9]]
].map(([name, position, scale]) => mesh(name, g.rail, m.rail, {position, scale, castShadow: false}));

const arenaLines = [];
for (let x = -5; x <= 5; x++) {arenaLines.push([x, 0, 0.03, 8.9]);}
for (let z = -4; z <= 4; z++) {arenaLines.push([0, z, 11.9, 0.03]);}
const wingLines = [];
for (let x = -5; x <= 5; x++) {wingLines.push([x, -9, 0.03, 8.9]);}
for (let z = -13; z <= -5; z++) {wingLines.push([0, z, 11.9, 0.03]);}

// The divider between the core arena and the wing: two sliding gates share one behavior definition
const gateSpots = {West: -2.5, East: 2.5};
const gates = Object.entries(gateSpots).map(([side, x]) => solid("Gate " + side.toLowerCase(), [x, 0.35, -4.5], [2.2, 0.7, 0.3], m.gate, 4, [
	object("LiteGraphScript", "Gate " + side.toLowerCase() + " · Slide gate", {}, [], "script gate " + side)]));
const divider = object("Group", "Divider", {}, [
	solid("Divider west", [-4.8, 0.35, -4.5], [2.4, 0.7, 0.3], m.rail),
	solid("Divider middle", [0, 0.35, -4.5], [2.8, 0.7, 0.3], m.rail),
	solid("Divider east", [4.8, 0.35, -4.5], [2.4, 0.7, 0.3], m.rail),
	...gates
]);
const wingWalls = object("Group", "Wing walls", {}, [
	solid("Wing wall west", [-6, 0.3, -9], [0.16, 0.6, 9], m.rail),
	solid("Wing wall east", [6, 0.3, -9], [0.16, 0.6, 9], m.rail),
	solid("Wing wall north", [0, 0.3, -13.5], [12, 0.6, 0.16], m.rail)
]);

const pylonSpots = {A: [-3.6, -11.6], B: [3.6, -11.6]};
const pylons = Object.entries(pylonSpots).map(([letter, [x, z]]) => mesh("Pylon " + letter, g.column, pylonMaterial, {position: [x, 0.9, z]}, [
	mesh("Pylon " + letter + " base", g.plinth, m.pad, {position: [0, -0.84, 0], castShadow: false}),
	object("LiteGraphScript", "Pylon " + letter + " · Signal pylon", {}, [], "script pylon " + letter)
]));

const bay = object("Group", "Drone bay", {}, [
	mesh("Bay pad", g.unit, m.pad, {position: [2.2, 0.02, -7.4], scale: [5, 0.04, 1.6], castShadow: false}),
	mesh("Template plinth", g.plinth, m.pad, {position: [4.6, 0.12, -7.4]}),
	object("Group", "Helper drone", {position: [4.6, 0.85, -7.4]}, [
		mesh("Helper hull", g.helper, m.helper),
		object("LiteGraphScript", "Helper drone · spin", {}, [], "script helper")
	]),
	object("LiteGraphScript", "Drone bay", {}, [], "script bay")
]);

const scoutStart = [0, 0.36, -8.4];
const scout = object("Physics", "Scout", {position: scoutStart, mode: 100, body: {type: 1, mass: 1, linearDamping: 0, angularDamping: 0.9, allowSleep: false,
	sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: true,
	shapes: [{type: 1, radius: 0.35}]}}, [
	mesh("Scout hull", g.scout, m.scout),
	mesh("Scout halo", g.halo, m.halo, {position: [0, 0.05, 0], rotation: [-Math.PI / 2, 0, 0], castShadow: false})
]);

const wingCamera = object("PerspectiveCamera", "Wing camera", {matrix: lookAtMatrix([0, 8.6, -1.2], [0, 0, -9.6]), fov: 52, zoom: 1, near: 0.1, far: 200,
	focus: 10, aspect: 16 / 9, filmGauge: 35, filmOffset: 0, viewport: {offset: [0, 0], size: [1, 1], mode: 200, anchor: 301, fitAspect: 16 / 9}}, [
	near("Wing camera caption", "WING CAMERA · C returns to the overview", 0, 3.1, 0.3, "#ffe0f6")
]);

const sceneChildren = [
	object("PerspectiveCamera", "Camera", {matrix: view, fov: 50, zoom: 1, near: 0.1, far: 200, focus: 10, aspect: 16 / 9, filmGauge: 35, filmOffset: 0,
		viewport: {offset: [0, 0], size: [1, 1], mode: 200, anchor: 301, fitAspect: 16 / 9}}, hudTexts),
	wingCamera,
	object("DirectionalLight", "Key light", {matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 13, 4, 1], color: 0xfff1e0, intensity: 1.7, castShadow: true,
		shadow: {mapSize: {x: 2048, y: 2048}, bias: -0.0004, normalBias: 0.02, radius: 2,
			camera: {uuid: uuid("key light shadow"), type: "OrthographicCamera", layers: 1, zoom: 1, left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 50}}}),
	object("HemisphereLight", "Sky light", {position: [0, 10, 0], color: 0xbfd9ff, groundColor: 0x2a2234, intensity: 0.45}),
	object("DirectionalLight", "Rim light", {position: [-6, 6, -16], color: 0x8db8ff, intensity: 0.7}),
	object("Physics", "Arena", {position: [0, -0.15, 0], mode: 100, body: {type: 2, mass: 0, linearDamping: 0.01, angularDamping: 0.01, allowSleep: true,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: false,
		shapes: [{type: 4, halfExtents: {x: 6, y: 0.15, z: 4.5}}]}}, [
		mesh("Arena floor", g.floor, m.floor, {castShadow: false}),
		mesh("Arena grid", strips("arena grid", arenaLines), m.line, {position: [0, 0.15, 0], castShadow: false, receiveShadow: false})
	]),
	object("Group", "Arena rails", {}, rails),
	mesh("Rover", g.rover, m.rover, {position: [0, 0.15, 1.5]}, [
		mesh("Rover nose", g.rail, m.nose, {position: [0, 0.12, -0.42], scale: [0.18, 0.1, 0.28]})
	]),
	mesh("Rover marker", g.ring, m.ring, {position: [0, 0.02, 1.5], rotation: [-Math.PI / 2, 0, 0], castShadow: false}),
	...["A", "B", "C"].map((name) => mesh("Beacon " + name, g.beacon, m.beacon, {position: [beaconSpots[name][0], 0.6, beaconSpots[name][1]]})),
	mesh("Sentinel", g.sentinel, m.sentinel, {position: [0.9, 0.45, -3.4]}, [
		mesh("Sentinel eye", g.rail, m.eye, {position: [0, 0.2, 0.3], scale: [0.3, 0.12, 0.12]})
	]),
	mesh("Cover crate", g.unit, m.crate, {position: [-0.5, 0.4, -2.14], scale: [0.8, 0.8, 0.8], rotation: [0, 0.35, 0]}),
	object("PointLight", "Alarm light", {position: [0.9, 1.6, -3.4], color: 0x4dff88, intensity: 1.2, distance: 7, decay: 1}),
	mesh("Launch pad", g.pad, m.pad, {position: [3.8, 0.04, 2.3], castShadow: false}),
	object("Physics", "Bouncer", {position: [3.8, 1.2, 2.3], mode: 100, body: {type: 1, mass: 1, linearDamping: 0.01, angularDamping: 0.01, allowSleep: false,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: true,
		shapes: [{type: 1, radius: 0.4}]}}, [mesh("Bouncer ball", g.ball, m.ball)]),
	mesh("Crystal", g.crystal, m.crystal, {position: [-4.6, 0.75, 3.1]}),
	mesh("Windmill mast", g.pole, m.pad, {position: [-4.6, 0.8, -3.4]}),
	mesh("Windmill", g.rail, m.nose, {position: [-4.6, 1.6, -3.4], scale: [1.4, 0.12, 0.2], animations: [{name: "Spin", duration: 2,
		tracks: [{name: ".rotation[y]", times: [0, 2], values: [0, Math.PI * 2], type: "number"}],
		uuid: uuid("windmill clip"), blendMode: 2500, enabled: true, loop: 2201, timeScale: 1, weight: 1}]}),
	object("Audio", "Chime", {audio: chimeAudio.uuid, volume: 0.6, autoplay: false, startTime: 0, playbackRate: 1, loop: false}),
	// Gameplay wing
	object("Physics", "Wing deck", {position: [0, -0.15, -9], mode: 100, body: {type: 2, mass: 0, linearDamping: 0.01, angularDamping: 0.01, allowSleep: true,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: false,
		shapes: [{type: 4, halfExtents: {x: 6, y: 0.15, z: 4.5}}]}}, [
		mesh("Wing floor", g.floor, m.wing, {castShadow: false}),
		mesh("Wing grid", strips("wing grid", wingLines.map(([x, z, w, d]) => [x, z + 9, w, d])), m.wingLine, {position: [0, 0.15, 0], castShadow: false, receiveShadow: false})
	]),
	divider,
	wingWalls,
	scout,
	object("Group", "Scout console", {}, [object("LiteGraphScript", "Scout operator", {}, [], "script scout")]),
	...pylons,
	bay
];

// The second scene: a small vault the V key travels to and back
const vaultScene = object("Scene", "Vault", {background: 0x140d06, cameras: [uuid("Vault camera")], usePhysics: false, behaviorScheduling: "phased"}, [
	object("PerspectiveCamera", "Vault camera", {matrix: lookAtMatrix([0, 3.2, 7.5], [0, 1.2, 0]), fov: 45, zoom: 1, near: 0.1, far: 100, focus: 10,
		aspect: 16 / 9, filmGauge: 35, filmOffset: 0, viewport: {offset: [0, 0], size: [1, 1], mode: 200, anchor: 301, fitAspect: 16 / 9}}, [
		near("Vault title", "THE VAULT", 0, 2.75, 0.46, "#ffd58a"),
		near("Vault visits", "Visits 0", 0, 2.25, 0.24, "#f3e2c4"),
		near("Vault hint", "A second scene · V returns to the proving ground", 0, -2.85, 0.22, "#d8c4a0")
	]),
	object("HemisphereLight", "Vault sky", {position: [0, 10, 0], color: 0xffe2b0, groundColor: 0x3a2412, intensity: 1.2}),
	object("PointLight", "Vault lamp", {position: [0, 3, 2], color: 0xffb347, intensity: 2, distance: 12, decay: 1}),
	mesh("Vault floor", g.floor, m.floor, {position: [0, -0.15, 0], scale: [0.8, 1, 0.8], castShadow: false}),
	mesh("Vault ring", g.vault, m.vault, {position: [0, 1.4, 0]}),
	object("LiteGraphScript", "Vault keeper", {}, [], "script vault keeper")
], "Vault scene");

// Graph specifications. Links are [from, output, to, input], slots by name or index.
const ref = (id, name) => ({id, type: "nunu/object/binding", title: name, props: {nunu_uuid: uuid(name)}});
const proof = (id, key) => [{id: id + " row", type: "nunu/object/binding", title: "Proof · " + key, props: {nunu_uuid: uuid(rowName(key))}},
	{id: id + " once", type: "events/once", title: "First time"},
	{id: id, type: "nunu/data/set", title: "Prove " + key, props: {key: "proven", value: 1}}];
const proofLinks = (id, from, output) => [[from, output, id + " once", "in"], [id + " once", "out", id, "apply"], [id + " row", "object", id, "object"]];
/** Text built from parts: [node id, output] pairs and literal strings, joined left to right. */
function label(id, parts, target, options = {})
{
	const nodes = [];
	const links = [];
	const sources = parts.map((part, index) =>
	{
		if (typeof part === "string")
		{
			nodes.push({id: `${id} text ${index}`, type: "basic/string", props: {value: part}});
			return [`${id} text ${index}`, "string"];
		}
		if (part[2] === "number")
		{
			nodes.push({id: `${id} fixed ${index}`, type: "string/toFixed", props: {precision: part[3] ?? 0}});
			links.push([part[0], part[1], `${id} fixed ${index}`, "a"]);
			return [`${id} fixed ${index}`, "out"];
		}
		return part;
	});
	let last = sources[0];
	sources.slice(1).forEach((source, index) =>
	{
		nodes.push({id: `${id} join ${index}`, type: "string/concatenate"});
		links.push([last[0], last[1], `${id} join ${index}`, "a"], [source[0], source[1], `${id} join ${index}`, "b"]);
		last = [`${id} join ${index}`, "out"];
	});
	nodes.push(ref(id + " target", target), {id, type: "nunu/text/display", title: options.title || "Show " + target.toLowerCase(), mode: options.mode});
	links.push([id + " target", "object", id, "text object"], [last[0], last[1], id, "text"]);
	if (options.apply) {links.push([options.apply[0], options.apply[1], id, "apply"]);}
	return {nodes, links};
}
const merge = (...parts) => ({nodes: parts.flatMap((part) => part.nodes), links: parts.flatMap((part) => part.links)});

const scripts = [];
const definitions = [];

scripts.push({name: "Self test", nodes: [
	{id: "events", type: "nunu/script/events"},
	{id: "sequence", type: "events/sequence", title: "On start"},
	{id: "spawn", type: "nunu/object/spawn", title: "Spawn probe", props: {shape: "sphere", name: "Self-test probe", position: [0, 1.6, 1.5], size: 0.45, color: "#7cebc5", limit: 1}},
	{id: "delay", type: "events/delay", title: "Hold 0.6 s", props: {time_in_ms: 600}},
	{id: "delete", type: "nunu/object/delete", title: "Delete probe"},
	...proof("prove lifecycle", "lifecycle"),
	ref("camera", "Camera"),
	{id: "projection", type: "nunu/camera/projection", title: "Set 45° lens", props: {fov: 45, near: 0.1, far: 200}},
	...proof("prove camera", "camera"),
	{id: "context", type: "nunu/script/context"},
	{id: "find", type: "nunu/object/find", title: "Find \"Rover\"", props: {name: "Rover"}},
	ref("rover", "Rover"),
	{id: "found info", type: "nunu/object/info", title: "Found object"},
	{id: "bound info", type: "nunu/object/info", title: "Bound object"},
	{id: "same", type: "string/compare", title: "Same UUID?"},
	{id: "branch", type: "events/branch", title: "Matches"},
	...proof("prove query", "query")
], links: [
	["events", "started", "sequence", 0],
	["sequence", 0, "spawn", "apply"],
	["spawn", "done", "delay", "event"],
	["delay", "on_time", "delete", "apply"],
	["spawn", "object", "delete", "object"],
	...proofLinks("prove lifecycle", "delete", "done"),
	["sequence", 1, "projection", "apply"],
	["camera", "object", "projection", "object"],
	...proofLinks("prove camera", "projection", "done"),
	["context", "scene", "find", "root"],
	["find", "object", "found info", "object"],
	["rover", "object", "bound info", "object"],
	["found info", "uuid", "same", "a"],
	["bound info", "uuid", "same", "b"],
	["events", "update", "branch", "in"],
	["same", "out", "branch", "cond"],
	...proofLinks("prove query", "branch", "true")
]});

const drive = [["W", 87, [0, 0, -3]], ["A", 65, [-3, 0, 0]], ["S", 83, [0, 0, 3]], ["D", 68, [3, 0, 0]]];
scripts.push({name: "Rover drive", nodes: [
	{id: "events", type: "nunu/script/events"},
	ref("rover", "Rover"),
	...drive.flatMap(([key, code, velocity]) => [
		{id: "key " + key, type: "nunu/input/keyboard", title: key + " key", props: {key: code}},
		{id: "held " + key, type: "events/branch", title: key + " held"},
		{id: "move " + key, type: "nunu/transform/translate", title: "Drive " + key, props: {velocity}}
	]),
	{id: "moved", type: "events/sequence", title: "Any move"},
	...proof("prove drive", "drive"),
	{id: "key R", type: "nunu/input/keyboard", title: "R key", props: {key: 82}},
	{id: "home", type: "math3d/xyz-to-vec3", title: "Start position", props: {x: 0, y: 0.15, z: 1.5}},
	{id: "reset", type: "nunu/transform/set", title: "Return to start"},
	ref("marker", "Rover marker"),
	{id: "world", type: "nunu/object/world_transform", title: "Rover in world"},
	{id: "split", type: "math3d/vec3-to-xyz"},
	{id: "ground", type: "math3d/xyz-to-vec3", title: "On the floor", props: {x: 0, y: 0.02, z: 0}},
	{id: "follow", type: "nunu/transform/position_set", title: "Marker follows"},
	{id: "local", type: "nunu/transform/get", title: "Rover transform"},
	ref("readout", "Rover readout"),
	{id: "readout split", type: "math3d/vec3-to-xyz"},
	{id: "x text", type: "string/toFixed", props: {precision: 1}},
	{id: "z text", type: "string/toFixed", props: {precision: 1}},
	{id: "x label", type: "basic/string", props: {value: "Rover x "}},
	{id: "z label", type: "basic/string", props: {value: "  z "}},
	{id: "join x", type: "string/concatenate"},
	{id: "join z label", type: "string/concatenate"},
	{id: "join z", type: "string/concatenate"},
	{id: "show", type: "nunu/text/display", title: "Show position"}
], links: [
	...drive.flatMap(([key], index) => [
		["events", "update", "held " + key, "in"],
		["key " + key, "down", "held " + key, "cond"],
		["held " + key, "true", "move " + key, "apply"],
		["rover", "object", "move " + key, "object"],
		["move " + key, "done", "moved", index]
	]),
	...proofLinks("prove drive", "moved", 0),
	["key R", "pressed", "reset", "apply"],
	["rover", "object", "reset", "object"],
	["home", "vec3", "reset", "position"],
	["rover", "object", "world", "object"],
	["world", "position", "split", "vec3"],
	["split", "x", "ground", "x"],
	["split", "z", "ground", "z"],
	["marker", "object", "follow", "object"],
	["ground", "vec3", "follow", "position"],
	["rover", "object", "local", "object"],
	["local", "position", "readout split", "vec3"],
	["readout split", "x", "x text", "a"],
	["readout split", "z", "z text", "a"],
	["x label", "string", "join x", "a"],
	["x text", "out", "join x", "b"],
	["join x", "out", "join z label", "a"],
	["z label", "string", "join z label", "b"],
	["join z label", "out", "join z", "a"],
	["z text", "out", "join z", "b"],
	["readout", "object", "show", "text object"],
	["join z", "out", "show", "text"]
], subgraphs: [{name: "Format position", nodes: ["readout split", "x text", "z text", "x label", "z label", "join x", "join z label", "join z"],
	inputs: {vec3: "position"}, outputs: {out: "text"}}]});

const beacons = ["A", "B", "C"];
scripts.push({name: "Beacon collector", nodes: [
	ref("rover", "Rover"),
	ref("chime", "Chime"),
	ref("board", "Arena stats"),
	{id: "time", type: "basic/time"},
	{id: "bob", type: "math/trigonometry", title: "Bob", props: {amplitude: 0.12, offset: 0.62}},
	{id: "turn", type: "math3d/xyz-to-vec3", title: "Turn with time", props: {x: 0, y: 0, z: 0}},
	{id: "pulse", type: "math/trigonometry", title: "Pulse", props: {amplitude: 0.12, offset: 1}},
	{id: "pulse size", type: "math3d/xyz-to-vec3", title: "Pulse size", props: {x: 1, y: 1, z: 1}},
	...beacons.flatMap((name) => [
		ref("beacon " + name, "Beacon " + name),
		{id: "near " + name, type: "nunu/query/distance", title: "Rover near " + name, props: {radius: 0.95}},
		{id: "first " + name, type: "events/once", title: "Collect " + name + " once"},
		{id: "hide " + name, type: "nunu/object/visibility", title: "Hide " + name, props: {operation: "set", visible: false}},
		{id: "place " + name, type: "math3d/xyz-to-vec3", title: "Beacon " + name + " spot", props: {x: beaconSpots[name][0], y: 0.6, z: beaconSpots[name][1]}},
		{id: "move " + name, type: "nunu/transform/position_set", title: "Bob " + name},
		{id: "spin " + name, type: "nunu/transform/rotation_set", title: "Turn " + name},
		{id: "size " + name, type: "nunu/transform/scale_set", title: "Pulse " + name}
	]),
	{id: "collected", type: "events/sequence", title: "Collected"},
	{id: "fanout", type: "events/sequence", title: "Then"},
	{id: "count", type: "events/counter", title: "Beacons"},
	{id: "store", type: "nunu/data/set", title: "Publish score", props: {key: "beacons", value: 0}},
	{id: "play", type: "nunu/audio/playback", title: "Chime", props: {operation: "restart"}},
	...proof("prove beacon", "beacon"),
	...proof("prove audio", "audio")
], links: [
	["time", "in sec", "bob", "v"],
	["time", "in sec", "turn", "y"],
	["time", "in sec", "pulse", "v"],
	["pulse", "sin", "pulse size", "x"],
	["pulse", "sin", "pulse size", "y"],
	["pulse", "sin", "pulse size", "z"],
	...beacons.flatMap((name, index) => [
		["rover", "object", "near " + name, "a"],
		["beacon " + name, "object", "near " + name, "b"],
		["near " + name, "entered", "first " + name, "in"],
		["first " + name, "out", "hide " + name, "apply"],
		["beacon " + name, "object", "hide " + name, "object"],
		["hide " + name, "done", "collected", index],
		["bob", "sin", "place " + name, "y"],
		["beacon " + name, "object", "move " + name, "object"],
		["place " + name, "vec3", "move " + name, "position"],
		["beacon " + name, "object", "spin " + name, "object"],
		["turn", "vec3", "spin " + name, "rotation"],
		["beacon " + name, "object", "size " + name, "object"],
		["pulse size", "vec3", "size " + name, "scale"]
	]),
	["collected", 0, "fanout", 0],
	["fanout", 0, "count", "inc"],
	["fanout", 1, "play", "apply"],
	["chime", "object", "play", "object"],
	["count", "change", "store", "apply"],
	["board", "object", "store", "object"],
	["count", "num", "store", "value"],
	...proofLinks("prove beacon", "fanout", 2),
	...proofLinks("prove audio", "play", "done")
] });

scripts.push({name: "Sentinel watch", nodes: [
	{id: "events", type: "nunu/script/events"},
	ref("sentinel", "Sentinel"),
	ref("rover", "Rover"),
	ref("light", "Alarm light"),
	// On request: pulled fresh when Track rover runs, instead of holding the previous step's position
	{id: "world", type: "nunu/object/world_transform", title: "Rover in world", mode: "ON_REQUEST"},
	{id: "look", type: "nunu/object/look_at", title: "Track rover"},
	...proof("prove sentinel", "sentinel"),
	{id: "range", type: "nunu/query/distance", title: "Alarm range", props: {radius: 2.4}},
	{id: "alarm", type: "nunu/light/settings", title: "Alarm red", props: {intensity: 3, color: "#ff4d4d"}},
	{id: "calm", type: "nunu/light/settings", title: "Calm green", props: {intensity: 1.2, color: "#4dff88"}},
	...proof("prove alarm", "alarm")
], links: [
	["rover", "object", "world", "object"],
	["events", "update", "look", "apply"],
	["sentinel", "object", "look", "object"],
	["world", "position", "look", "target"],
	...proofLinks("prove sentinel", "look", "done"),
	["sentinel", "object", "range", "a"],
	["rover", "object", "range", "b"],
	["range", "entered", "alarm", "apply"],
	["range", "exited", "calm", "apply"],
	["light", "object", "alarm", "object"],
	["light", "object", "calm", "object"],
	...proofLinks("prove alarm", "alarm", "done")
]});

scripts.push({name: "Bouncer jump", nodes: [
	ref("ball", "Bouncer"),
	ref("board", "Arena stats"),
	{id: "space", type: "nunu/input/keyboard", title: "Space", props: {key: 32}},
	{id: "contact", type: "nunu/physics/collision", title: "Contacts"},
	{id: "grounded", type: "events/branch", title: "Grounded?"},
	{id: "impulse", type: "nunu/physics/body", title: "Jump", props: {operation: "apply impulse", vector: [0, 6, 0]}},
	...proof("prove jump", "jump"),
	{id: "landings", type: "events/counter", title: "Bounces"},
	{id: "store", type: "nunu/data/set", title: "Publish bounces", props: {key: "bounces", value: 0}}
], links: [
	["ball", "object", "contact", "object"],
	["space", "pressed", "grounded", "in"],
	["contact", "touching", "grounded", "cond"],
	["grounded", "true", "impulse", "apply"],
	["ball", "object", "impulse", "object"],
	...proofLinks("prove jump", "impulse", "done"),
	["contact", "began", "landings", "inc"],
	["landings", "change", "store", "apply"],
	["landings", "num", "store", "value"],
	["board", "object", "store", "object"]
]});

scripts.push({name: "Crystal pointer", nodes: [
	{id: "events", type: "nunu/script/events"},
	ref("crystal", "Crystal"),
	ref("board", "Arena stats"),
	{id: "spin", type: "nunu/transform/rotate", title: "Spin", props: {velocity: [0, 0.8, 0]}},
	{id: "pointer", type: "nunu/input/pointer", title: "Pointer on crystal"},
	{id: "hot", type: "nunu/material/color", title: "Hover gold", props: {color: "#ffd166"}},
	{id: "cool", type: "nunu/material/color", title: "Rest violet", props: {color: "#b48cff"}},
	{id: "copy", type: "nunu/object/spawn_copy", title: "Copy crystal", props: {offset: [1.1, 0, 0], stack: true, limit: 4}},
	...proof("prove copy", "copy"),
	{id: "key X", type: "nunu/input/keyboard", title: "X key", props: {key: 88}},
	{id: "recycle", type: "nunu/object/delete", title: "Recycle latest copy"},
	...proof("prove recycle", "recycle"),
	{id: "copies", type: "events/counter", title: "Live copies"},
	{id: "store", type: "nunu/data/set", title: "Publish copies", props: {key: "copies", value: 0}}
], links: [
	["events", "update", "spin", "apply"],
	["crystal", "object", "spin", "object"],
	["crystal", "object", "pointer", "object"],
	["pointer", "entered", "hot", "apply"],
	["pointer", "exited", "cool", "apply"],
	["crystal", "object", "hot", "object"],
	["crystal", "object", "cool", "object"],
	["pointer", "clicked", "copy", "apply"],
	["crystal", "object", "copy", "source"],
	...proofLinks("prove copy", "copy", "done"),
	["key X", "pressed", "recycle", "apply"],
	["copy", "object", "recycle", "object"],
	...proofLinks("prove recycle", "recycle", "done"),
	["copy", "done", "copies", "inc"],
	["recycle", "done", "copies", "dec"],
	["copies", "change", "store", "apply"],
	["copies", "num", "store", "value"],
	["board", "object", "store", "object"]
]});

scripts.push({name: "Windmill control", nodes: [
	ref("windmill", "Windmill"),
	{id: "key P", type: "nunu/input/keyboard", title: "P key", props: {key: 80}},
	{id: "toggle", type: "nunu/animation/playback", title: "Pause or resume", props: {operation: "toggle"}},
	...proof("prove animation", "animation")
], links: [
	["key P", "pressed", "toggle", "apply"],
	["windmill", "object", "toggle", "object"],
	...proofLinks("prove animation", "toggle", "done")
]});

scripts.push({name: "Camera zoom", nodes: [
	ref("camera", "Camera"),
	{id: "mouse", type: "nunu/input/mouse", title: "Right button", props: {button: 2}},
	{id: "in", type: "nunu/camera/projection", title: "Zoom in", props: {fov: 26, near: 0.1, far: 200}},
	{id: "out", type: "nunu/camera/projection", title: "Zoom out", props: {fov: 45, near: 0.1, far: 200}},
	...proof("prove zoom", "zoom")
], links: [
	["mouse", "pressed", "in", "apply"],
	["mouse", "released", "out", "apply"],
	["camera", "object", "in", "object"],
	["camera", "object", "out", "object"],
	...proofLinks("prove zoom", "in", "done")
]});

const score = label("score show", ["Beacons ", ["beacons", "value", "number"], "/3 · Bounces ", ["bounces", "value", "number"],
	" · Copies ", ["copies", "value", "number"]], "Score", {title: "Show score"});
const uptime = label("uptime show", ["Uptime ", ["seconds", "num", "number"], " s"], "Uptime", {title: "Show uptime"});
scripts.push({name: "Proof board", nodes: [
	ref("board", "Arena stats"),
	{id: "zero", type: "basic/const", title: "None proven", props: {value: 0}},
	...PROOFS.map(([key, label]) => ({id: "row " + key, type: "nunu/object/binding", title: label, props: {nunu_uuid: uuid(label)}})),
	{id: "data", type: "nunu/data/get", title: "Proven?", props: {key: "proven", fallback: 0}},
	{id: "mark", type: "logic/selector", title: "Mark"},
	{id: "todo", type: "basic/string", title: "Pending", props: {value: "○ "}},
	{id: "done", type: "basic/string", title: "Proven", props: {value: "✓ "}},
	{id: "info", type: "nunu/object/info", title: "Row label"},
	{id: "line", type: "string/concatenate", title: "Line"},
	{id: "show", type: "nunu/text/display", title: "Show row"},
	{id: "sum", type: "math/operation", title: "Count", props: {OP: "+"}},
	ref("tally", "Proof tally"),
	{id: "total", type: "string/toFixed", props: {precision: 0}},
	{id: "prefix", type: "basic/string", props: {value: "Proven "}},
	{id: "every", type: "math/operation", title: "All?", props: {OP: "/", B: PROOFS.length}},
	{id: "whole", type: "math/floor"},
	{id: "partial", type: "basic/string", props: {value: " / " + PROOFS.length}},
	{id: "complete", type: "basic/string", props: {value: " / " + PROOFS.length + " · every system proven"}},
	{id: "suffix", type: "logic/selector", title: "Suffix"},
	{id: "join count", type: "string/concatenate"},
	{id: "join suffix", type: "string/concatenate"},
	{id: "tally show", type: "nunu/text/display", title: "Show tally"},
	{id: "beacons", type: "nunu/data/get", props: {key: "beacons", fallback: 0}},
	{id: "bounces", type: "nunu/data/get", props: {key: "bounces", fallback: 0}},
	{id: "copies", type: "nunu/data/get", props: {key: "copies", fallback: 0}},
	...score.nodes,
	{id: "monitor", type: "nunu/input/monitor"},
	ref("input text", "Input status"),
	{id: "input show", type: "nunu/text/display", title: "Show input"},
	{id: "timer", type: "events/timer", title: "Every second", props: {interval: 1000}},
	{id: "seconds", type: "events/counter", title: "Uptime"},
	...uptime.nodes
], links: [
	// The first row is built from nodes, then turned into the shared "Proof row" subgraph below
	["row lifecycle", "object", "data", "object"],
	["data", "value", "mark", "sel"],
	["todo", "string", "mark", "A"],
	["done", "string", "mark", "B"],
	["row lifecycle", "object", "info", "object"],
	["mark", "out", "line", "a"],
	["info", "name", "line", "b"],
	["row lifecycle", "object", "show", "text object"],
	["line", "out", "show", "text"],
	["zero", "value", "sum", "A"],
	["data", "value", "sum", "B"],
	["sum", "=", "total", "a"],
	["prefix", "string", "join count", "a"],
	["total", "out", "join count", "b"],
	["every", "=", "whole", "in"],
	["whole", "out", "suffix", "sel"],
	["partial", "string", "suffix", "A"],
	["complete", "string", "suffix", "B"],
	["join count", "out", "join suffix", "a"],
	["suffix", "out", "join suffix", "b"],
	["tally", "object", "tally show", "text object"],
	["join suffix", "out", "tally show", "text"],
	["board", "object", "beacons", "object"],
	["board", "object", "bounces", "object"],
	["board", "object", "copies", "object"],
	...score.links,
	["monitor", "keyboard status", "input show", "text"],
	["input text", "object", "input show", "text object"],
	["timer", "on_tick", "seconds", "inc"],
	...uptime.links
], proofRows: true});

// ---- Gameplay layer -------------------------------------------------------------------------------------

const clock = label("clock show", ["Clock · fixed steps ", ["before count", "num", "number"], " → ", ["after count", "num", "number"],
	" · frames ", ["frame count", "num", "number"]], "Clock", {title: "Show clock"});
scripts.push({name: "Phase clock", nodes: [
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	{id: "before", type: "nunu/phase/beforePhysics", title: "Before physics (60 Hz)"},
	{id: "after", type: "nunu/phase/afterPhysics", title: "After physics (60 Hz)"},
	{id: "frame", type: "nunu/phase/frame", title: "Every frame"},
	{id: "late", type: "nunu/phase/late", title: "Late tick"},
	{id: "before count", type: "events/counter", title: "Fixed steps"},
	{id: "after count", type: "events/counter", title: "Settled steps"},
	{id: "frame count", type: "events/counter", title: "Frames"},
	{id: "reset", type: "events/sequence", title: "Start counting"},
	...clock.nodes,
	...proof("prove phases", "phases")
], links: [
	["ready", "tick", "reset", 0],
	["reset", 0, "before count", "reset"],
	["reset", 1, "after count", "reset"],
	["reset", 2, "frame count", "reset"],
	["before", "tick", "before count", "inc"],
	["after", "tick", "after count", "inc"],
	["frame", "tick", "frame count", "inc"],
	...clock.links,
	...proofLinks("prove phases", "late", "tick")
]});

const sight = merge(
	label("sight hidden", ["Sentinel · the rover hides behind the crate"], "Sight line", {title: "Show hidden", mode: "ON_EVENT", apply: ["seen", "true"]}),
	label("sight seen", ["Sentinel · rover in sight"], "Sight line", {title: "Show in sight", mode: "ON_EVENT", apply: ["seen", "false"]})
);
scripts.push({name: "Sentinel sight", nodes: [
	{id: "frame", type: "nunu/phase/frame", title: "Ten times a second", props: {interval: 0.1}},
	ref("sentinel", "Sentinel"),
	ref("rover", "Rover"),
	ref("crate", "Cover crate"),
	{id: "eye", type: "nunu/object/world_transform", title: "Sentinel in world"},
	{id: "target", type: "nunu/object/world_transform", title: "Rover in world"},
	{id: "lift", type: "math3d/xyz-to-vec3", title: "Eye height", props: {x: 0, y: 0.2, z: 0}},
	{id: "origin", type: "math3d/operation", title: "Eye position", props: {OP: "+"}},
	{id: "toward", type: "math3d/operation", title: "Eye → rover", props: {OP: "-"}},
	{id: "squared", type: "math3d/operation", title: "Length²", props: {OP: "dot"}},
	{id: "length", type: "math/operation", title: "Length", props: {OP: "^", B: 0.5}},
	{id: "ray", type: "nunu/query/raycast", title: "Is the crate in the way?"},
	{id: "seen", type: "events/branch", title: "Blocked?"},
	...sight.nodes,
	...proof("prove sight", "sight")
], links: [
	["sentinel", "object", "eye", "object"],
	["rover", "object", "target", "object"],
	["eye", "position", "origin", "A"],
	["lift", "vec3", "origin", "B"],
	["target", "position", "toward", "A"],
	["origin", "=", "toward", "B"],
	["toward", "=", "squared", "A"],
	["toward", "=", "squared", "B"],
	["squared", "=", "length", "A"],
	["frame", "tick", "ray", "apply"],
	["crate", "object", "ray", "object"],
	["origin", "=", "ray", "origin"],
	["toward", "=", "ray", "direction"],
	["length", "=", "ray", "distance"],
	["ray", "done", "seen", "in"],
	["ray", "hit", "seen", "cond"],
	...sight.links,
	...proofLinks("prove sight", "seen", "true")
]});

const media = label("media show", ["Windmill loops ", ["loops", "num", "number"], " · chime ", ["chime state", "out"]], "Media line", {title: "Show media"});
scripts.push({name: "Media monitor", nodes: [
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	ref("chime", "Chime"),
	ref("windmill", "Windmill"),
	{id: "volume", type: "nunu/audio/settings", title: "Chime at half volume", props: {operation: "volume", volume: 0.5}},
	{id: "audio", type: "nunu/audio/state", title: "Chime state"},
	{id: "loading", type: "basic/string", props: {value: "loading"}},
	{id: "loaded", type: "basic/string", props: {value: "loaded"}},
	{id: "ready number", type: "math/to_number", title: "Ready as 0/1"},
	{id: "chime state", type: "logic/selector", title: "Loaded?"},
	{id: "animation", type: "nunu/animation/state", title: "Windmill state"},
	{id: "loops", type: "events/counter", title: "Loops"},
	...media.nodes,
	...proof("prove media", "media"),
	...proof("prove loops", "loops")
], links: [
	["ready", "tick", "volume", "apply"],
	["chime", "object", "volume", "object"],
	["chime", "object", "audio", "object"],
	["audio", "ready", "ready number", "in"],
	["ready number", "out", "chime state", "sel"],
	["loading", "string", "chime state", "A"],
	["loaded", "string", "chime state", "B"],
	["windmill", "object", "animation", "object"],
	["animation", "looped", "loops", "inc"],
	...media.links,
	...proofLinks("prove media", "volume", "done"),
	...proofLinks("prove loops", "animation", "looped")
]});

// Shared behavior: one gate graph, two instances with their own action, travel and timing
const slideGate = {key: "slide gate", name: "Slide gate", nodes: [
	{id: "action name", type: "nunu/behavior/parameter", title: "Gate action", props: {name: "action"}},
	{id: "action", type: "nunu/input/action", title: "On gate press", props: {context: "Wing"}},
	{id: "travel", type: "nunu/behavior/parameter", title: "Open offset", props: {name: "travel"}},
	{id: "seconds", type: "nunu/behavior/parameter", title: "Travel time", props: {name: "seconds"}},
	{id: "slide", type: "nunu/transform/toggle_slide", title: "Sink or raise this gate"},
	...proof("prove gate", "gate")
], links: [
	["action name", "value", "action", "action name"],
	["action", "pressed", "slide", "toggle"],
	["travel", "value", "slide", "travel"],
	["seconds", "value", "slide", "seconds"],
	...proofLinks("prove gate", "slide", "opened")
], parameters: [
	{name: "action", label: "Gate action", type: "string", default: "Gate west", description: "Action in the Wing input context that toggles this gate."},
	{name: "travel", label: "Open offset (local XYZ)", type: "vec3", default: [0, -0.72, 0], description: "Travel from the closed position."},
	{name: "seconds", label: "Travel time (seconds)", type: "number", default: 0.5, description: "Seconds between closed and open."}
]};
definitions.push(slideGate);

// Shared behavior: a pylon charges once when the scout arrives, glows up, counts itself and tells the wing
const pylon = {key: "signal pylon", name: "Signal pylon", nodes: [
	// Always: On Proximity reads its target in the late phase, without requesting it
	{id: "scout", type: "nunu/behavior/parameter", title: "Scout to detect", props: {name: "scout"}, mode: "ALWAYS"},
	{id: "near", type: "nunu/query/proximity", title: "Scout reaches this pylon", props: {radius: 1.4}},
	{id: "charged name", type: "basic/string", title: "Charged", props: {value: "Charged"}},
	{id: "machine", type: "nunu/behavior/state_machine", title: "Pylon", props: {name: "Pylon"}},
	{id: "is charged", type: "string/compare", title: "Entered Charged?"},
	{id: "charged", type: "events/branch", title: "Charged now"},
	{id: "then", type: "events/sequence", title: "Then"},
	{id: "tween", type: "nunu/behavior/tween", title: "Glow up", props: {from: 0.05, to: 1, seconds: 1.2}},
	{id: "owner", type: "nunu/behavior/owner", title: "This pylon"},
	{id: "glow", type: "nunu/material/uniform_apply", title: "Set glow uniform", props: {name: "glow", slot: 0, value: 0.05, shared: false}},
	{id: "count", type: "nunu/behavior/variable", title: "Pylons charged", props: {name: "pylons", scope: "scene", fallback: 0}},
	{id: "one", type: "basic/const", props: {value: 1}},
	{id: "add", type: "math/operation", title: "One more", props: {OP: "+"}},
	{id: "store", type: "nunu/behavior/variable_set", title: "Store pylons", props: {name: "pylons", scope: "scene"}},
	{id: "message", type: "nunu/behavior/parameter", title: "Arrival message", props: {name: "message"}},
	{id: "emit", type: "nunu/behavior/emit", title: "Tell the wing", props: {name: "pylon_charged"}},
	// The interface: other behaviors call "Amplify" on this pylon. Its Function node runs the "Amplify" definition.
	{id: "interface", type: "nunu/behavior/interface", title: "Expose Amplify", props: {name: "Amplify", input: "number", output: "number"}},
	{id: "probe", type: "basic/const", title: "Probe", props: {value: 1}},
	{id: "double", type: "math/operation", title: "Double the signal", props: {OP: "*", B: 2}},
	{id: "sink", type: "basic/watch", title: "Sink"},
	...proof("prove pylon", "pylon"),
	...proof("prove glow", "glow"),
	...proof("prove variable", "variable")
], links: [
	["scout", "value", "near", "target"],
	["near", "entered", "machine", "transition"],
	["charged name", "string", "machine", "target"],
	["machine", "active", "is charged", "a"],
	["charged name", "string", "is charged", "b"],
	["machine", "entered", "charged", "in"],
	["is charged", "out", "charged", "cond"],
	["charged", "true", "then", 0],
	["then", 0, "tween", "apply"],
	["tween", "update", "glow", "apply"],
	["tween", "value", "glow", "value"],
	["owner", "owner", "glow", "object"],
	["count", "value", "add", "A"],
	["one", "value", "add", "B"],
	["then", 1, "store", "apply"],
	["add", "=", "store", "value"],
	["then", 2, "emit", "apply"],
	["message", "value", "emit", "value"],
	["probe", "value", "double", "A"],
	["double", "=", "sink", "value"],
	...proofLinks("prove pylon", "charged", "true"),
	...proofLinks("prove glow", "glow", "done"),
	...proofLinks("prove variable", "store", "done")
], functions: [{name: "Amplify", nodes: ["double"], inputs: {A: "signal"}, outputs: {"=": "amplified"}, scaffold: ["probe", "sink"], interface: "interface"}],
parameters: [
	{name: "scout", label: "Scout", type: "object", default: uuid("Scout"), targetType: "Physics", description: "The vehicle that charges this pylon."},
	{name: "message", label: "Arrival message", type: "string", default: "PYLON ONLINE", description: "Sent to the wing display when this pylon charges."}
], events: [{name: "pylon_charged", type: "string"}],
stateMachines: [{name: "Pylon", initial: "Idle", states: ["Idle", "Charged"], transitions: [{from: "Idle", to: "Charged"}]}]};
definitions.push(pylon);

// Shared behavior with a runtime-editable speed: Shift raises it while held
const scoutController = {key: "scout controller", name: "Scout controller", nodes: [
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	{id: "scout", type: "nunu/behavior/parameter", title: "Scout", props: {name: "scout"}},
	{id: "possess", type: "nunu/behavior/possess", title: "Take the scout controls", props: {motor: "rigidbody"}},
	{id: "frame", type: "nunu/phase/frame", title: "Every frame"},
	{id: "fly", type: "nunu/input/action", title: "Fly scout", props: {action: "Fly scout", context: "Scout"}},
	{id: "speed", type: "nunu/behavior/parameter", title: "Speed", props: {name: "speed"}},
	{id: "move", type: "nunu/behavior/move", title: "Fly in the X/Z plane", props: {speed: 3.5}},
	...proof("prove fly", "fly"),
	{id: "turbo", type: "nunu/input/action", title: "Turbo", props: {action: "Turbo", context: "Scout"}},
	{id: "turbo speed", type: "nunu/behavior/parameter", title: "Turbo speed", props: {name: "turbo"}},
	{id: "cruise speed", type: "basic/const", title: "Cruise speed", props: {value: 3.5}},
	{id: "fast", type: "nunu/behavior/parameter_set", title: "Speed up", props: {name: "speed"}},
	{id: "slow", type: "nunu/behavior/parameter_set", title: "Back to cruise", props: {name: "speed"}},
	...proof("prove turbo", "turbo"),
	{id: "ping", type: "nunu/input/action", title: "Ping", props: {action: "Ping", context: "Scout"}},
	ref("pylon", "Pylon A"),
	{id: "signal", type: "basic/const", title: "Signal", props: {value: 21}},
	{id: "call", type: "nunu/behavior/call", title: "Call Amplify on Pylon A", props: {name: "Amplify"}},
	...label("ping show", ["Pylon A amplified 21 → ", ["call", "result", "number"]], "Event line", {title: "Show answer", mode: "ON_EVENT", apply: ["call", "done"]}).nodes,
	...proof("prove ping", "ping")
], links: [
	["ready", "tick", "possess", "apply"],
	["scout", "value", "possess", "target"],
	["frame", "tick", "move", "apply"],
	["fly", "value", "move", "move input"],
	["speed", "value", "move", "speed"],
	// Pressed also catches a tap shorter than one frame
	...proofLinks("prove fly", "fly", "pressed"),
	["turbo", "pressed", "fast", "apply"],
	["turbo speed", "value", "fast", "value"],
	["turbo", "released", "slow", "apply"],
	["cruise speed", "value", "slow", "value"],
	...proofLinks("prove turbo", "fast", "done"),
	["ping", "pressed", "call", "apply"],
	["pylon", "object", "call", "target"],
	["signal", "value", "call", "value"],
	...label("ping show", ["Pylon A amplified 21 → ", ["call", "result", "number"]], "Event line", {apply: ["call", "done"]}).links,
	...proofLinks("prove ping", "call", "done")
], parameters: [
	{name: "scout", label: "Scout", type: "object", default: uuid("Scout"), targetType: "Physics", description: "The vehicle this controller flies."},
	{name: "speed", label: "Speed (units/s)", type: "number", default: 3.5, runtimeEditable: true, description: "Cruise speed; Turbo changes it while held."},
	{name: "turbo", label: "Turbo speed (units/s)", type: "number", default: 7, description: "Speed while Turbo is held."}
]};
definitions.push(scoutController);

scripts.push({name: "Input lock", nodes: [
	{id: "lock", type: "nunu/input/action", title: "Hold L", props: {action: "Lock scout", context: "Wing"}},
	{id: "off", type: "nunu/input/context", title: "Disable Scout controls", props: {context: "Scout", enabled: false}},
	{id: "on", type: "nunu/input/context", title: "Enable Scout controls", props: {context: "Scout", enabled: true}},
	...proof("prove lock", "lock")
], links: [
	["lock", "pressed", "off", "apply"],
	["lock", "released", "on", "apply"],
	...proofLinks("prove lock", "off", "done")
]});

const wingStatus = label("status show", ["Pylons ", ["pylons", "value", "number"], "/2"], "Wing status", {title: "Show pylons"});
const event = merge(
	label("event show", [["heard", "value"]], "Event line", {title: "Show the message", mode: "ON_EVENT", apply: ["heard", "received"]}),
	label("idle show", ["Fly the scout to the other pylon"], "Event line", {title: "Show a hint", mode: "ON_EVENT", apply: ["wait", "done"]})
);
const record = merge(
	label("record show", ["Last wing run · both pylons in ", ["seconds", "property", "number"], " s"], "Run record",
		{title: "Show the record", mode: "ON_EVENT", apply: ["settle", "on_time"]})
);
scripts.push({name: "Wing display", nodes: [
	{id: "heard", type: "nunu/behavior/receive", title: "A pylon charged", props: {name: "pylon_charged"}},
	{id: "then", type: "events/sequence", title: "Then"},
	{id: "wait", type: "nunu/behavior/delay", title: "Keep it 3 s", props: {seconds: 3}},
	...event.nodes,
	{id: "pylons", type: "nunu/behavior/variable", title: "Pylons charged", props: {name: "pylons", scope: "scene", fallback: 0}},
	...wingStatus.nodes,
	{id: "both", type: "math/condition", title: "Both charged?", props: {OP: "==", B: 2}},
	{id: "finished", type: "events/branch", title: "Wing done"},
	{id: "frame", type: "nunu/phase/frame", title: "Run time"},
	{id: "record", type: "basic/object", title: "Run record"},
	{id: "time", type: "objects/set_property", title: "seconds", props: {property: "seconds"}},
	{id: "save", type: "nunu/save/slot", title: "Save the run", props: {operation: "save", slot: "wing-run", version: 1}},
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	{id: "load", type: "nunu/save/slot", title: "Load the last run", props: {operation: "load", slot: "wing-run", version: 1}},
	{id: "found", type: "events/branch", title: "Saved before?"},
	// The loaded record reaches the text one step later, once the data nodes have read it
	{id: "settle", type: "events/delay", title: "Next step", props: {time_in_ms: 50}},
	{id: "seconds", type: "objects/get_property", title: "seconds", props: {value: "seconds"}},
	...record.nodes,
	...proof("prove event", "event"),
	...proof("prove delay", "delay"),
	...proof("prove save", "save")
], links: [
	["heard", "received", "then", 0],
	["then", 0, "wait", "apply"],
	...event.links,
	...wingStatus.links,
	["pylons", "value", "both", "A"],
	["then", 1, "finished", "in"],
	["both", "true", "finished", "cond"],
	["record", "obj", "time", "obj"],
	["frame", "time", "time", "value"],
	["finished", "true", "save", "apply"],
	["time", "obj", "save", "data"],
	["ready", "tick", "load", "apply"],
	["load", "done", "found", "in"],
	["load", "found", "found", "cond"],
	["found", "true", "settle", "event"],
	["load", "data", "seconds", "obj"],
	...record.links,
	...proofLinks("prove event", "heard", "received"),
	...proofLinks("prove delay", "wait", "done"),
	...proofLinks("prove save", "save", "done")
]});

const bayStatus = label("bay show", ["Helpers ", ["live", "num", "number"], "/4 · scanner sees ", ["scan", "count", "number"]], "Bay status", {title: "Show the bay"});
scripts.push({name: "Drone bay", parent: "script bay", nodes: [
	{id: "spawn key", type: "nunu/input/action", title: "Spawn helper", props: {action: "Spawn helper", context: "Wing"}},
	{id: "recycle key", type: "nunu/input/action", title: "Recycle helper", props: {action: "Recycle helper", context: "Wing"}},
	ref("template", "Helper drone"),
	{id: "live", type: "events/counter", title: "Live helpers"},
	{id: "next", type: "math/operation", title: "Next slot", props: {OP: "+", B: 1}},
	{id: "spacing", type: "math3d/xyz-to-vec3", title: "Slot spacing", props: {x: -1.2, y: 0, z: 0}},
	{id: "offset", type: "math3d/operation", title: "Slot offset", props: {OP: "*"}},
	{id: "spawn", type: "nunu/object/instantiate", title: "Instantiate helper", props: {limit: 4}},
	{id: "despawn", type: "nunu/object/destroy_template", title: "Destroy latest helper"},
	{id: "timer", type: "events/timer", title: "Scan twice a second", props: {interval: 500}},
	{id: "context", type: "nunu/script/context"},
	{id: "center", type: "math3d/xyz-to-vec3", title: "Bay center", props: {x: 2.2, y: 0.85, z: -7.4}},
	{id: "scan", type: "nunu/query/overlap_sphere", title: "Helpers in range", props: {radius: 2.8}},
	...bayStatus.nodes,
	...proof("prove spawn", "spawn"),
	...proof("prove despawn", "despawn"),
	...proof("prove scanner", "scanner")
], links: [
	["live", "num", "next", "A"],
	["next", "=", "offset", "A"],
	["spacing", "vec3", "offset", "B"],
	["spawn key", "pressed", "spawn", "apply"],
	["template", "object", "spawn", "source"],
	["offset", "=", "spawn", "offset"],
	["spawn", "done", "live", "inc"],
	["recycle key", "pressed", "despawn", "apply"],
	["spawn", "object", "despawn", "object"],
	["despawn", "done", "live", "dec"],
	["timer", "on_tick", "scan", "apply"],
	["context", "self", "scan", "object"],
	["center", "vec3", "scan", "center"],
	...bayStatus.links,
	...proofLinks("prove spawn", "spawn", "done"),
	...proofLinks("prove despawn", "despawn", "done"),
	...proofLinks("prove scanner", "scan", "done")
]});

scripts.push({name: "Helper drone · spin", parent: "script helper", nodes: [
	{id: "events", type: "nunu/script/events"},
	{id: "owner", type: "nunu/behavior/owner", title: "This helper"},
	{id: "spin", type: "nunu/transform/rotate", title: "Spin", props: {velocity: [0, 2.4, 0]}}
], links: [
	["events", "update", "spin", "apply"],
	["owner", "owner", "spin", "object"]
]});

scripts.push({name: "Camera director", nodes: [
	{id: "key", type: "nunu/input/action", title: "Camera", props: {action: "Camera", context: "Wing"}},
	{id: "state", type: "nunu/behavior/state", title: "Wing view", props: {name: "Wing view", initial: false}},
	{id: "which", type: "events/branch", title: "In the wing view?"},
	ref("overview", "Camera"),
	ref("wing", "Wing camera"),
	{id: "to wing", type: "nunu/camera/activate", title: "Look through the wing camera", props: {exclusive: true, active: true}},
	{id: "to overview", type: "nunu/camera/activate", title: "Back to the overview", props: {exclusive: true, active: true}},
	...proof("prove view", "view")
], links: [
	["key", "pressed", "which", "in"],
	["state", "active", "which", "cond"],
	["which", "false", "state", "enter"],
	["which", "true", "state", "exit"],
	["state", "entered", "to wing", "apply"],
	["wing", "object", "to wing", "object"],
	["state", "exited", "to overview", "apply"],
	["overview", "object", "to overview", "object"],
	...proofLinks("prove view", "to wing", "done")
]});

scripts.push({name: "Vault door", nodes: [
	{id: "key", type: "nunu/input/action", title: "Vault", props: {action: "Vault", context: "Wing"}},
	{id: "travel", type: "nunu/behavior/scene", title: "Go to the vault", props: {scene: uuid("Vault scene")}},
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	{id: "visits", type: "nunu/behavior/variable", title: "Vault visits", props: {name: "vaultVisits", scope: "session", fallback: 0}},
	{id: "back", type: "events/branch", title: "Back from the vault?"},
	...proof("prove vault", "vault")
], links: [
	["key", "pressed", "travel", "apply"],
	["ready", "tick", "back", "in"],
	["visits", "value", "back", "cond"],
	...proofLinks("prove vault", "back", "true")
]});

const xr = label("xr show", [["xr text", "out"]], "XR line", {title: "Show XR"});
scripts.push({name: "XR probe", nodes: [
	{id: "pose", type: "nunu/xr/pose", title: "Right controller ray", props: {hand: "right", space: "ray"}},
	{id: "absent", type: "basic/string", props: {value: "XR · no headset tracked (pose and haptics wait for one)"}},
	{id: "present", type: "basic/string", props: {value: "XR · right controller tracked · F pulses it"}},
	{id: "tracked number", type: "math/to_number", title: "Tracked as 0/1"},
	{id: "xr text", type: "logic/selector", title: "Tracked?"},
	...xr.nodes,
	{id: "ping", type: "nunu/input/action", title: "Ping", props: {action: "Ping", context: "Scout"}},
	{id: "tracked", type: "events/branch", title: "Controller tracked?"},
	{id: "pulse", type: "nunu/xr/haptic", title: "Pulse", props: {hand: "right", intensity: 0.6, milliseconds: 80}}
], links: [
	["pose", "tracked", "tracked number", "in"],
	["tracked number", "out", "xr text", "sel"],
	["absent", "string", "xr text", "A"],
	["present", "string", "xr text", "B"],
	...xr.links,
	["ping", "pressed", "tracked", "in"],
	["pose", "tracked", "tracked", "cond"],
	["tracked", "true", "pulse", "apply"]
]});

const visits = label("visits show", ["Visits ", ["visits after", "value", "number"]], "Vault visits", {title: "Show visits"});
scripts.push({name: "Vault keeper", parent: "script vault keeper", nodes: [
	{id: "ready", type: "nunu/phase/ready", title: "Scene is ready"},
	{id: "visits", type: "nunu/behavior/variable", title: "Vault visits", props: {name: "vaultVisits", scope: "session", fallback: 0}},
	{id: "one", type: "basic/const", props: {value: 1}},
	{id: "add", type: "math/operation", title: "One more", props: {OP: "+"}},
	{id: "store", type: "nunu/behavior/variable_set", title: "Count this visit", props: {name: "vaultVisits", scope: "session"}},
	{id: "visits after", type: "nunu/behavior/variable", title: "Vault visits", props: {name: "vaultVisits", scope: "session", fallback: 0}},
	...visits.nodes,
	{id: "events", type: "nunu/script/events"},
	ref("ring", "Vault ring"),
	{id: "spin", type: "nunu/transform/rotate", title: "Turn the ring", props: {velocity: [0.3, 0.6, 0]}},
	{id: "key", type: "nunu/input/action", title: "Vault", props: {action: "Vault", context: "Wing"}},
	{id: "travel", type: "nunu/behavior/scene", title: "Back to the proving ground", props: {scene: uuid("Scene")}}
], links: [
	["visits", "value", "add", "A"],
	["one", "value", "add", "B"],
	["ready", "tick", "store", "apply"],
	["add", "=", "store", "value"],
	...visits.links,
	["events", "update", "spin", "apply"],
	["ring", "object", "spin", "object"],
	["key", "pressed", "travel", "apply"]
]});

// Scripts publish their counters in this group's userData for the Proof board script to read
sceneChildren.push(object("Group", "Arena stats"));

// Behavior instances: [script object key, definition, overrides]
const instances = [
	["script gate West", slideGate, {action: "Gate west", seconds: 0.5}],
	["script gate East", slideGate, {action: "Gate east", seconds: 0.8}],
	["script pylon A", pylon, {message: "PYLON A ONLINE"}],
	["script pylon B", pylon, {message: "PYLON B ONLINE"}],
	["script scout", scoutController, {}]
];

const keyboard = (key, extra = {}) => ({device: "keyboard", key, ...extra});
const inputActions = [
	{name: "Scout", enabled: true, priority: 1, consume: false, actions: [
		{name: "Fly scout", type: "vec2", deadzone: 0.15, bindings: [keyboard(37, {component: 0, scale: -1}), keyboard(39, {component: 0}),
			keyboard(38, {component: 1, scale: -1}), keyboard(40, {component: 1}), {device: "gamepad", pad: 0, axis: 0, component: 0},
			{device: "gamepad", pad: 0, axis: 1, component: 1}]},
		{name: "Turbo", type: "boolean", bindings: [keyboard(16), {device: "gamepad", pad: 0, button: 1}]},
		{name: "Ping", type: "boolean", bindings: [keyboard(70), {device: "gamepad", pad: 0, button: 3}]}
	]},
	{name: "Wing", enabled: true, priority: 0, consume: false, actions: [
		{name: "Gate west", type: "boolean", bindings: [keyboard(71), {device: "mouse", button: 0, target: uuid("Gate west")}, {device: "gamepad", pad: 0, button: 4}]},
		{name: "Gate east", type: "boolean", bindings: [keyboard(72), {device: "mouse", button: 0, target: uuid("Gate east")}, {device: "gamepad", pad: 0, button: 5}]},
		{name: "Spawn helper", type: "boolean", bindings: [keyboard(69), {device: "gamepad", pad: 0, button: 0}]},
		{name: "Recycle helper", type: "boolean", bindings: [keyboard(81), {device: "gamepad", pad: 0, button: 2}]},
		{name: "Camera", type: "boolean", bindings: [keyboard(67)]},
		{name: "Vault", type: "boolean", bindings: [keyboard(86)]},
		{name: "Lock scout", type: "boolean", bindings: [keyboard(76)]}
	]}
];

/** Runs in the editor page: builds every graph with the editor's LiteGraph. */
function buildGraphs({specs, proofs})
{
	const {LiteGraph} = window;

	function slot(node, name, output)
	{
		if (typeof name === "number") {return name;}
		const index = output ? node.findOutputSlot(name) : node.findInputSlot(name);
		if (index < 0) {throw new Error(`${node.type} (${node.title}) has no ${output ? "output" : "input"} "${name}"`);}
		return index;
	}

	function connect(nodes, [from, output, to, input])
	{
		const a = nodes[from];
		const b = nodes[to];
		if (!a || !b) {throw new Error(`Unknown node in link ${from} -> ${to}`);}
		if (!a.connect(slot(a, output, true), b, slot(b, input, false)))
		{
			throw new Error(`Could not connect ${from}.${output} -> ${to}.${input}`);
		}
	}

	/** Place nodes in columns by their longest path from a source, then stack each column. */
	function layout(graph)
	{
		const depth = new Map();
		const visit = (node, seen = new Set()) =>
		{
			if (depth.has(node.id)) {return depth.get(node.id);}
			if (seen.has(node.id)) {return 0;}
			seen.add(node.id);
			let value = 0;
			for (const input of node.inputs || [])
			{
				const link = input.link != null ? graph.links[input.link] : null;
				if (link) {value = Math.max(value, visit(graph.getNodeById(link.origin_id), seen) + 1);}
			}
			depth.set(node.id, value);
			return value;
		};
		const columns = [];
		for (const node of graph._nodes)
		{
			const column = visit(node);
			(columns[column] = columns[column] || []).push(node);
		}
		let x = 40;
		for (const column of columns.filter(Boolean))
		{
			let y = 60;
			let width = 0;
			for (const node of column)
			{
				const size = node.computeSize ? node.computeSize() : node.size;
				node.size = [Math.max(node.size[0], size[0]), Math.max(node.size[1], size[1])];
				node.pos = [x, y];
				y += node.size[1] + LiteGraph.NODE_TITLE_HEIGHT + 30;
				width = Math.max(width, node.size[0]);
			}
			x += width + 70;
		}
	}

	/** Rename a subgraph's interface through its inner Input/Output nodes, which the saved definition follows. */
	function renameInterface(node, names)
	{
		for (const inner of node.subgraph._nodes)
		{
			if ((inner.type === "graph/input" || inner.type === "graph/output") && names[inner.properties.name])
			{
				inner.setProperty("name", names[inner.properties.name]);
			}
		}
	}

	return specs.map((spec) =>
	{
		const graph = new LiteGraph.LGraph();
		const nodes = {};
		for (const entry of spec.nodes)
		{
			if (nodes[entry.id]) {throw new Error(spec.name + ": duplicate node id " + entry.id);}
			const node = LiteGraph.createNode(entry.type);
			if (!node) {throw new Error("Unknown node type " + entry.type);}
			graph.add(node);
			if (entry.title) {node.title = entry.title;}
			if (entry.mode) {node.changeMode(LiteGraph[entry.mode]);}
			for (const [key, value] of Object.entries(entry.props || {})) {node.setProperty(key, value);}
			nodes[entry.id] = node;
		}
		spec.links.forEach((link) => connect(nodes, link));

		for (const sub of spec.subgraphs || [])
		{
			const node = graph.convertToSubgraph(sub.nodes.map((id) => nodes[id]));
			node.subgraph.name = sub.name;
			node.title = sub.name;
			renameInterface(node, Object.assign({}, sub.inputs, sub.outputs));
			layout(node.subgraph);
		}

		// A Function node calls a definition; the scaffold nodes only gave the definition its interface
		for (const fn of spec.functions || [])
		{
			const host = graph.convertToSubgraph(fn.nodes.map((id) => nodes[id]));
			host.subgraph.name = fn.name;
			renameInterface(host, Object.assign({}, fn.inputs, fn.outputs));
			layout(host.subgraph);
			const definitionId = host.properties.subgraph_id;
			graph.registerSubgraphDefinitions();
			const registered = graph.subgraphs.get(definitionId);
			if (registered) {registered.name = fn.name;}
			const call = LiteGraph.createNode("graph/function");
			graph.add(call);
			if (!call.setDefinition(definitionId)) {throw new Error(spec.name + ": could not use definition " + fn.name);}
			call.title = fn.name;
			graph.remove(host);
			fn.scaffold.forEach((id) => graph.remove(nodes[id]));
			nodes[fn.interface].setProperty("functionNode", String(call.id));
		}

		if (spec.proofRows)
		{
			// Turn the first row into the "Proof row" definition and give every other row a linked instance of it.
			// Rows chain their running count: count in + this row's flag = count out.
			const first = graph.convertToSubgraph(["data", "mark", "todo", "done", "info", "line", "show", "sum"].map((id) => nodes[id]));
			first.subgraph.name = "Proof row";
			first.title = "Proof row";
			renameInterface(first, {"object": "row", "A": "count in", "=": "count out"});
			layout(first.subgraph);
			const definition = graph.serialize().definitions.subgraphs.find((entry) => entry.id === first.properties.subgraph_id);
			let previous = first;
			for (const [key] of proofs.slice(1))
			{
				const row = graph.insertDefinition(definition, {linked: true});
				row.title = "Proof row";
				nodes["row " + key].connect(0, row, row.findInputSlot("row"));
				previous.connect(previous.findOutputSlot("count out"), row, row.findInputSlot("count in"));
				previous = row;
			}
			if (previous !== first) {previous.connect(previous.findOutputSlot("count out"), nodes.total, 0);}
			previous.connect(previous.findOutputSlot("count out"), nodes.every, 0);
		}

		layout(graph);
		const report = graph.checkExecution();
		if (report.issues.length > 0)
		{
			throw new Error(spec.name + ": " + report.issues.map((issue) => issue.message).join("; "));
		}
		return graph.serialize();
	});
}

/** Find an object by its builder key anywhere under a list of children. */
function findByKey(children, key)
{
	for (const child of children)
	{
		if (child.uuid === uuid(key)) {return child;}
		const found = findByKey(child.children || [], key);
		if (found) {return found;}
	}
	return null;
}

const browser = await chromium.launch({args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]});
try
{
	const page = await browser.newPage({viewport: {width: 1280, height: 720}});
	page.on("pageerror", (error) => console.error("page error:", error.message));
	await page.goto(base + "/");
	await page.waitForFunction(() => window.Editor && window.Editor.program && window.LiteGraph);
	const specs = [...scripts, ...definitions];
	const built = await page.evaluate(buildGraphs, {specs, proofs: PROOFS});
	const graphOf = (spec) => built[specs.indexOf(spec)];

	const behaviors = definitions.map((definition) => Object.assign({id: uuid("behavior " + definition.key), name: definition.name, version: 1,
		graph: Object.assign(graphOf(definition), {id: uuid("graph " + definition.key)}), parameters: definition.parameters, events: definition.events || []},
	definition.stateMachines ? {stateMachines: definition.stateMachines} : {}));

	const allChildren = [...sceneChildren, vaultScene];
	for (const spec of scripts)
	{
		const graph = Object.assign(graphOf(spec), {id: uuid("graph " + spec.name)});
		if (spec.parent)
		{
			Object.assign(findByKey(allChildren, spec.parent), {graph, graphVersion: 1});
		}
		else
		{
			sceneChildren.push(object("LiteGraphScript", spec.name, {graph, graphVersion: 1}, [], "script " + spec.name));
		}
	}
	for (const [key, definition, overrides] of instances)
	{
		const behavior = behaviors[definitions.indexOf(definition)];
		Object.assign(findByKey(allChildren, key), {graph: JSON.parse(JSON.stringify(behavior.graph)), graphVersion: 1,
			behaviorId: behavior.id, behaviorOverrides: overrides});
	}

	// TextSprite sizes itself to its text when drawn, but the loader then applies the saved scale: save the drawn width
	const sprites = [];
	const collectSprites = (children) => children.forEach((child) => {if (child.type === "TextSprite") {sprites.push(child);} collectSprites(child.children || []);});
	collectSprites(allChildren);
	const ratios = await page.evaluate((texts) =>
	{
		const context = document.createElement("canvas").getContext("2d");
		context.font = 96 * 0.8 + "px system-ui";
		return texts.map((value) => Math.pow(2, Math.ceil(Math.log2(context.measureText(value).width))) / 96);
	}, sprites.map((sprite) => sprite.text));
	sprites.forEach((sprite, index) => {sprite.scale[0] = Math.round(ratios[index] * sprite.scale[1] * 1e4) / 1e4;});

	const sceneId = uuid("Scene");
	let project = {
		metadata: {version: 4.5, type: "Object", generator: "Object3D.toJSON"},
		geometries,
		materials,
		audio: [chimeAudio],
		object: object("Program", TITLE, {
			author: "nunuStudio LiteGraph integration",
			description: "Every nunuStudio LiteGraph node working together: a core arena and a gameplay wing prove each part on the board.",
			version: "2.0.0", ar: false, vr: false, vrScale: 1,
			rendererConfig: {backgroundColor: null, backend: 2, autoClear: false, autoClearColor: false, autoClearDepth: false, autoClearStencil: false,
				antialiasing: true, shadows: true, stencil: true, shadowsType: 2, shadowsAutoUpdate: true, toneMapping: 4, toneMappingExposure: 0.95,
				sortObjects: true, checkShaderErrors: true, gammaFactor: 2, precision: "highp", alpha: true, premultipliedAlpha: true,
				preserveDrawingBuffer: false, powerPreference: "high-performance", logarithmicDepthBuffer: false, physicallyCorrectLights: false,
				maxMorphTargets: 8, maxMorphNormals: 4},
			behaviors,
			inputActions
		}, [object("Scene", TITLE, {background: 0x0b1420, usePhysics: true, cameras: [uuid("Camera")], behaviorScheduling: "phased",
			world: {gravity: {x: 0, y: -9.8, z: 0}, friction: 0, quatNormalizeSkip: 0, quatNormalizeFast: false, solver: {tolerance: 1e-7, iterations: 10}}},
		sceneChildren, "Scene"), vaultScene], "Program")
	};
	if (project.object.children[0].uuid !== sceneId) {throw new Error("Scene UUID mismatch");}
	const seen = new Set();
	const unique = (entry) =>
	{
		if (seen.has(entry.uuid)) {throw new Error("Duplicate UUID " + entry.uuid + " (" + entry.name + ")");}
		seen.add(entry.uuid);
		(entry.children || []).forEach(unique);
	};
	unique(project.object);

	// LiteGraph gives new subgraph definitions and their boundary slots random ids. Replace every UUID that uuid() did not
	// make, in document order, so rebuilding only changes what the builder changed. These keys come last and leave earlier
	// UUIDs in place.
	const stableIds = new Set(uuids.values());
	const generatedIds = new Map();
	let text = JSON.stringify(project);
	text = text.replace(/"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/g, (match, id) =>
	{
		if (stableIds.has(id)) {return match;}
		if (!generatedIds.has(id)) {generatedIds.set(id, uuid("generated " + generatedIds.size));}
		return JSON.stringify(generatedIds.get(id));
	});
	project = JSON.parse(text);

	// Check that the editor loads it with every node type available before writing anything. Capability notes
	// (audio, gpu, storage, xr) are information; any warning or error fails the build.
	const check = await page.evaluate(async (json) =>
	{
		window.alert = () => {};
		await window.Editor.loadProgram(new File([json], "proving-ground.isp"), false);
		await new Promise((resolve) => setTimeout(resolve, 500));
		const scripts = [];
		window.Editor.program.traverse((child) => {if (child.type === "LiteGraphScript") {scripts.push(child);}});
		return scripts.map((script) => ({name: script.name, issues: script.getDiagnostics().filter((issue) => issue.severity !== "info")
			.map((issue) => issue.message), execution: script.graph.checkExecution().issues.map((issue) => issue.message)}));
	}, JSON.stringify(project));
	for (const {name, issues, execution} of check)
	{
		if (issues.length > 0 || execution.length > 0) {throw new Error(name + ": " + [...issues, ...execution].join("; "));}
	}

	writeFileSync(new URL("litegraph-proving-ground.isp", examples), JSON.stringify(project, null, 2) + "\n");

	// Keep the starter catalog entry in step: the starter test checks the first script's node types
	const catalogFile = new URL("visual-script-examples.json", examples);
	const catalog = JSON.parse(readFileSync(catalogFile));
	const entry = {
		id: "proving-ground",
		title: TITLE,
		accepts: "Program",
		description: "A core arena and a gameplay wing use every scene, input, physics, behavior, query, template and scene node together. The Proof board marks each part once it has run.",
		nodes: graphOf(scripts[0]).nodes.map((node) => node.type),
		json: "litegraph-proving-ground.isp",
		binary: "litegraph-proving-ground.nsp"
	};
	catalog.examples = [entry, ...catalog.examples.filter((example) => example.id !== entry.id)];
	writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n");
	writeFileSync(new URL("litegraph-proving-ground.nsp", examples), Buffer.from(new StaticPair().toArrayBuffer(project)));
	console.log(`Wrote litegraph-proving-ground.isp/.nsp: ${check.length} scripts, ${behaviors.length} behaviors, ${geometries.length} geometries, ${materials.length} materials`);
}
finally
{
	await browser.close();
}

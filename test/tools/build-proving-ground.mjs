/**
 * Builds the Graph Proving Ground example (source/files/examples/litegraph-proving-ground.isp and .nsp).
 *
 * The scene is written here; every graph is built with the editor's own LiteGraph build, so node slots, widgets,
 * subgraph definitions and the execution model are exactly what the editor saves.
 *
 * Usage: start the test server (NUNU_TEST_PORT=8090 npx webpack serve --config test/webpack.test.js), then
 *   node test/tools/build-proving-ground.mjs [http://localhost:8090]
 */
import {readFileSync, writeFileSync} from "node:fs";
import {chromium} from "@playwright/test";
import {StaticPair} from "@as-com/pson";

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

function mesh(name, geometryId, materialId, fields = {}, children = [])
{
	return object("Mesh", name, Object.assign({geometry: geometryId, material: materialId, castShadow: true, receiveShadow: true}, fields), children);
}

function text(name, value, position, height, color = "#e6faff")
{
	return object("TextSprite", name, {text: value, color: color, outline: false, outlineWidth: 1, outlineColor: "#202f44",
		resolution: 96, align: "center", font: "system-ui", position: position, scale: [1, height, 1]});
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
	floor: geometry("floor", "BoxGeometry", {width: 12, height: 0.3, depth: 9, widthSegments: 1, heightSegments: 1, depthSegments: 1}),
	rail: geometry("rail", "BoxGeometry", {width: 1, height: 1, depth: 1, widthSegments: 1, heightSegments: 1, depthSegments: 1}),
	rover: geometry("rover", "CylinderGeometry", {radiusTop: 0.42, radiusBottom: 0.48, height: 0.3, radialSegments: 32, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	ring: geometry("ring", "TorusGeometry", {radius: 0.72, tube: 0.03, radialSegments: 8, tubularSegments: 48, arc: Math.PI * 2}),
	beacon: geometry("beacon", "OctahedronGeometry", {radius: 0.3, detail: 0}),
	sentinel: geometry("sentinel", "CylinderGeometry", {radiusTop: 0.3, radiusBottom: 0.45, height: 0.9, radialSegments: 6, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	ball: geometry("ball", "SphereGeometry", {radius: 0.4, widthSegments: 32, heightSegments: 16, phiStart: 0, phiLength: Math.PI * 2, thetaStart: 0, thetaLength: Math.PI}),
	crystal: geometry("crystal", "IcosahedronGeometry", {radius: 0.42, detail: 0}),
	pad: geometry("pad", "CylinderGeometry", {radiusTop: 0.7, radiusBottom: 0.75, height: 0.08, radialSegments: 32, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2}),
	pole: geometry("pole", "CylinderGeometry", {radiusTop: 0.06, radiusBottom: 0.09, height: 1.6, radialSegments: 12, heightSegments: 1, openEnded: false, thetaStart: 0, thetaLength: Math.PI * 2})
};
const m = {
	floor: material("floor", 0x1d2b3a, {roughness: 0.95, metalness: 0}),
	rail: material("rail", 0x3d5a73, {roughness: 0.7}),
	rover: material("rover", 0x4aa3ff, {roughness: 0.45, metalness: 0.2}),
	nose: material("nose", 0xffd166, {roughness: 0.5}),
	ring: material("ring", 0x7cebc5, {emissive: 0x2a6b58}),
	beacon: material("beacon", 0x6ff3ff, {emissive: 0x1f8a99, roughness: 0.3}),
	sentinel: material("sentinel", 0x8c99a6, {roughness: 0.5, metalness: 0.4}),
	eye: material("eye", 0xff5a5a, {emissive: 0x991f1f}),
	ball: material("ball", 0xff8c42, {roughness: 0.4}),
	crystal: material("crystal", 0xb48cff, {roughness: 0.25, metalness: 0.1, emissive: 0x2b1a55}),
	pad: material("pad", 0x2c3e50, {roughness: 0.8})
};

const sound = JSON.parse(readFileSync(new URL("visual-script-sound.isp", examples))).audio[0];
const chimeAudio = Object.assign({}, sound, {uuid: uuid("audio chime"), name: "chime.wav"});

// Proof rows, in board order. Each row is a TextSprite whose userData.proven a script sets to 1 once it has
// exercised its part of the integration. The row's name is the label the Proof board script prints.
export const PROOFS = [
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
const rowName = (key) => PROOFS.find((proof) => proof[0] === key)[1];

const beaconSpots = {A: [-3.4, -0.8], B: [-1.2, -2.9], C: [3.2, -1.6]};
const eye = [1.6, 9.2, 10.4];
const view = lookAtMatrix(eye, [1.6, 0, -0.2]);
// Board lines stack along the camera's up axis, so every line is the same distance from the camera
const board = (line) => [8.9, 4.4 - line * 0.4 * view[5], -1.6 - line * 0.4 * view[6]];
const rows = PROOFS.map(([, label], index) => text(label, "○ " + label, board(index + 2.4), 0.27, "#c9d6e3"));

const rails = [
	["Rail north", [0, 0.12, -4.5], [12, 0.24, 0.12]],
	["Rail south", [0, 0.12, 4.5], [12, 0.24, 0.12]],
	["Rail west", [-6, 0.12, 0], [0.12, 0.24, 9]],
	["Rail east", [6, 0.12, 0], [0.12, 0.24, 9]]
].map(([name, position, scale]) => mesh(name, g.rail, m.rail, {position, scale, castShadow: false}));

const sceneChildren = [
	object("PerspectiveCamera", "Camera", {matrix: view, fov: 50, zoom: 1, near: 0.1, far: 200, focus: 10, aspect: 1.5, filmGauge: 35, filmOffset: 0}),
	object("DirectionalLight", "Key light", {matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 9, 5, 1], color: 0xffffff, intensity: 1.5, castShadow: true,
		shadow: {camera: {uuid: uuid("key light shadow"), type: "OrthographicCamera", layers: 1, zoom: 1, left: -8, right: 8, top: 8, bottom: -8, near: 0.5, far: 50}}}),
	object("AmbientLight", "Ambient light", {color: 0xb3d4ff, intensity: 0.7}),
	object("Physics", "Arena", {position: [0, -0.15, 0], mode: 100, body: {type: 2, mass: 0, linearDamping: 0.01, angularDamping: 0.01, allowSleep: true,
		sleepSpeedLimit: 0.1, sleepTimeLimit: 1, collisionFilterGroup: 1, collisionFilterMask: -1, fixedRotation: false,
		shapes: [{type: 4, halfExtents: {x: 6, y: 0.15, z: 4.5}}]}}, [mesh("Arena floor", g.floor, m.floor, {castShadow: false})]),
	object("Group", "Arena rails", {}, rails),
	mesh("Rover", g.rover, m.rover, {position: [0, 0.15, 1.5]}, [
		mesh("Rover nose", g.rail, m.nose, {position: [0, 0.12, -0.42], scale: [0.18, 0.1, 0.28]})
	]),
	mesh("Rover marker", g.ring, m.ring, {position: [0, 0.02, 1.5], rotation: [-Math.PI / 2, 0, 0], castShadow: false}),
	...["A", "B", "C"].map((name) => mesh("Beacon " + name, g.beacon, m.beacon, {position: [beaconSpots[name][0], 0.6, beaconSpots[name][1]]})),
	mesh("Sentinel", g.sentinel, m.sentinel, {position: [0.9, 0.45, -3.4]}, [
		mesh("Sentinel eye", g.rail, m.eye, {position: [0, 0.2, 0.3], scale: [0.3, 0.12, 0.12]})
	]),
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
	text("Title", TITLE, [0.4, 3.62, -5.4], 0.56, "#ecf6ff"),
	text("Controls", "WASD drive · R reset · Space jump · click crystal · X recycle · P windmill · hold right mouse to zoom", [0.4, 3.1, -5.4], 0.3, "#b1c8db"),
	text("Score", "Beacons 0/3 · Bounces 0 · Copies 0", [-2.6, 2.5, -5.4], 0.36, "#ffe7c5"),
	text("Rover readout", "Rover x 0.0 z 1.5", [3.4, 2.5, -5.4], 0.36, "#7cebc5"),
	text("Input status", "Keys held: none  ·  no key events", [0.4, 1.95, -5.4], 0.28, "#d2eaee"),
	text("Uptime", "Uptime 0 s", board(0), 0.26, "#b1c8db"),
	text("Proof heading", "PROOF BOARD", board(1.1), 0.34, "#ffcc8a"),
	...rows,
	text("Proof tally", "Proven 0 / " + PROOFS.length, board(PROOFS.length + 2.8), 0.34, "#ffcc8a")
];

// Graph specifications. Links are [from, output, to, input], slots by name or index.
const ref = (id, name) => ({id, type: "nunu/object", title: name, props: {nunu_uuid: uuid(name)}});
const proof = (id, key) => [{id: id + " row", type: "nunu/object", title: "Proof · " + key, props: {nunu_uuid: uuid(rowName(key))}},
	{id: id + " once", type: "events/once", title: "First time"},
	{id: id, type: "nunu/data/set", title: "Prove " + key, props: {key: "proven", value: 1}}];
const proofLinks = (id, from, output) => [[from, output, id + " once", "in"], [id + " once", "out", id, "apply"], [id + " row", "object", id, "object"]];

const scripts = [];

scripts.push({name: "Self test", nodes: [
	{id: "events", type: "nunu/events"},
	{id: "sequence", type: "events/sequence", title: "On start"},
	{id: "spawn", type: "nunu/objects/spawn", title: "Spawn probe", props: {shape: "sphere", name: "Self-test probe", position: [0, 1.6, 1.5], size: 0.45, color: "#7cebc5", limit: 1}},
	{id: "delay", type: "events/delay", title: "Hold 0.6 s", props: {time_in_ms: 600}},
	{id: "delete", type: "nunu/objects/delete", title: "Delete probe"},
	...proof("prove lifecycle", "lifecycle"),
	ref("camera", "Camera"),
	{id: "projection", type: "nunu/camera/projection", title: "Set 45° lens", props: {fov: 45, near: 0.1, far: 200}},
	...proof("prove camera", "camera"),
	{id: "context", type: "nunu/context"},
	{id: "find", type: "nunu/objects/find", title: "Find \"Rover\"", props: {name: "Rover"}},
	ref("rover", "Rover"),
	{id: "found info", type: "nunu/objects/info", title: "Found object"},
	{id: "bound info", type: "nunu/objects/info", title: "Bound object"},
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
	{id: "events", type: "nunu/events"},
	ref("rover", "Rover"),
	...drive.flatMap(([key, code, velocity]) => [
		{id: "key " + key, type: "nunu/keyboard", title: key + " key", props: {key: code}},
		{id: "held " + key, type: "events/branch", title: key + " held"},
		{id: "move " + key, type: "nunu/translate", title: "Drive " + key, props: {velocity}}
	]),
	{id: "moved", type: "events/sequence", title: "Any move"},
	...proof("prove drive", "drive"),
	{id: "key R", type: "nunu/keyboard", title: "R key", props: {key: 82}},
	{id: "home", type: "math3d/xyz-to-vec3", title: "Start position", props: {x: 0, y: 0.15, z: 1.5}},
	{id: "reset", type: "nunu/transform_set", title: "Return to start"},
	ref("marker", "Rover marker"),
	{id: "world", type: "nunu/objects/world_transform", title: "Rover in world"},
	{id: "split", type: "math3d/vec3-to-xyz"},
	{id: "ground", type: "math3d/xyz-to-vec3", title: "On the floor", props: {x: 0, y: 0.02, z: 0}},
	{id: "follow", type: "nunu/position_set", title: "Marker follows"},
	{id: "local", type: "nunu/transform_get", title: "Rover transform"},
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
	["ground", "vec3", "follow", "vec3"],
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
	...beacons.flatMap((name) => [
		ref("beacon " + name, "Beacon " + name),
		{id: "near " + name, type: "nunu/objects/proximity", title: "Rover near " + name, props: {radius: 0.95}},
		{id: "first " + name, type: "events/once", title: "Collect " + name + " once"},
		{id: "hide " + name, type: "nunu/objects/visibility", title: "Hide " + name, props: {operation: "set", visible: false}},
		{id: "place " + name, type: "math3d/xyz-to-vec3", title: "Beacon " + name + " spot", props: {x: beaconSpots[name][0], y: 0.6, z: beaconSpots[name][1]}},
		{id: "move " + name, type: "nunu/position_set", title: "Bob " + name}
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
	...beacons.flatMap((name, index) => [
		["rover", "object", "near " + name, "a"],
		["beacon " + name, "object", "near " + name, "b"],
		["near " + name, "entered", "first " + name, "in"],
		["first " + name, "out", "hide " + name, "apply"],
		["beacon " + name, "object", "hide " + name, "object"],
		["hide " + name, "done", "collected", index],
		["bob", "sin", "place " + name, "y"],
		["beacon " + name, "object", "move " + name, "object"],
		["place " + name, "vec3", "move " + name, "vec3"]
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
	{id: "events", type: "nunu/events"},
	ref("sentinel", "Sentinel"),
	ref("rover", "Rover"),
	ref("light", "Alarm light"),
	// On request: pulled fresh when Track rover runs, instead of holding the previous step's position
	{id: "world", type: "nunu/objects/world_transform", title: "Rover in world", mode: "ON_REQUEST"},
	{id: "look", type: "nunu/objects/look_at", title: "Track rover"},
	...proof("prove sentinel", "sentinel"),
	{id: "range", type: "nunu/objects/proximity", title: "Alarm range", props: {radius: 2.4}},
	{id: "alarm", type: "nunu/lights/settings", title: "Alarm red", props: {intensity: 3, color: "#ff4d4d"}},
	{id: "calm", type: "nunu/lights/settings", title: "Calm green", props: {intensity: 1.2, color: "#4dff88"}},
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
	{id: "space", type: "nunu/keyboard", title: "Space", props: {key: 32}},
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
	{id: "events", type: "nunu/events"},
	ref("crystal", "Crystal"),
	ref("board", "Arena stats"),
	{id: "spin", type: "nunu/rotate", title: "Spin", props: {velocity: [0, 0.8, 0]}},
	{id: "pointer", type: "nunu/input/pointer", title: "Pointer on crystal"},
	{id: "hot", type: "nunu/materials/color", title: "Hover gold", props: {color: "#ffd166"}},
	{id: "cool", type: "nunu/materials/color", title: "Rest violet", props: {color: "#b48cff"}},
	{id: "copy", type: "nunu/objects/spawn_copy", title: "Copy crystal", props: {offset: [1.1, 0, 0], stack: true, limit: 4}},
	...proof("prove copy", "copy"),
	{id: "key X", type: "nunu/keyboard", title: "X key", props: {key: 88}},
	{id: "recycle", type: "nunu/objects/delete", title: "Recycle latest copy"},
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
	{id: "key P", type: "nunu/keyboard", title: "P key", props: {key: 80}},
	{id: "toggle", type: "nunu/animation/playback", title: "Pause or resume", props: {operation: "toggle"}},
	...proof("prove animation", "animation")
], links: [
	["key P", "pressed", "toggle", "apply"],
	["windmill", "object", "toggle", "object"],
	...proofLinks("prove animation", "toggle", "done")
]});

scripts.push({name: "Camera zoom", nodes: [
	ref("camera", "Camera"),
	{id: "mouse", type: "nunu/mouse", title: "Right button", props: {button: 2}},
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

scripts.push({name: "Proof board", nodes: [
	ref("board", "Arena stats"),
	{id: "zero", type: "basic/const", title: "None proven", props: {value: 0}},
	...PROOFS.map(([key, label]) => ({id: "row " + key, type: "nunu/object", title: label, props: {nunu_uuid: uuid(label)}})),
	{id: "data", type: "nunu/data/get", title: "Proven?", props: {key: "proven", fallback: 0}},
	{id: "mark", type: "logic/selector", title: "Mark"},
	{id: "todo", type: "basic/string", title: "Pending", props: {value: "○ "}},
	{id: "done", type: "basic/string", title: "Proven", props: {value: "✓ "}},
	{id: "info", type: "nunu/objects/info", title: "Row label"},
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
	ref("score", "Score"),
	{id: "beacons", type: "nunu/data/get", props: {key: "beacons", fallback: 0}},
	{id: "bounces", type: "nunu/data/get", props: {key: "bounces", fallback: 0}},
	{id: "copies", type: "nunu/data/get", props: {key: "copies", fallback: 0}},
	{id: "beacons text", type: "string/toFixed", props: {precision: 0}},
	{id: "bounces text", type: "string/toFixed", props: {precision: 0}},
	{id: "copies text", type: "string/toFixed", props: {precision: 0}},
	{id: "beacons label", type: "basic/string", props: {value: "Beacons "}},
	{id: "bounces label", type: "basic/string", props: {value: "/3 · Bounces "}},
	{id: "copies label", type: "basic/string", props: {value: " · Copies "}},
	{id: "score 1", type: "string/concatenate"},
	{id: "score 2", type: "string/concatenate"},
	{id: "score 3", type: "string/concatenate"},
	{id: "score 4", type: "string/concatenate"},
	{id: "score 5", type: "string/concatenate"},
	{id: "score show", type: "nunu/text/display", title: "Show score"},
	{id: "monitor", type: "nunu/input/monitor"},
	ref("input text", "Input status"),
	{id: "input show", type: "nunu/text/display", title: "Show input"},
	{id: "timer", type: "events/timer", title: "Every second", props: {interval: 1000}},
	{id: "seconds", type: "events/counter", title: "Uptime"},
	{id: "seconds text", type: "string/toFixed", props: {precision: 0}},
	{id: "uptime label", type: "basic/string", props: {value: "Uptime "}},
	{id: "uptime unit", type: "basic/string", props: {value: " s"}},
	{id: "uptime 1", type: "string/concatenate"},
	{id: "uptime 2", type: "string/concatenate"},
	ref("uptime", "Uptime"),
	{id: "uptime show", type: "nunu/text/display", title: "Show uptime"}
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
	["beacons", "value", "beacons text", "a"],
	["bounces", "value", "bounces text", "a"],
	["copies", "value", "copies text", "a"],
	["beacons label", "string", "score 1", "a"],
	["beacons text", "out", "score 1", "b"],
	["score 1", "out", "score 2", "a"],
	["bounces label", "string", "score 2", "b"],
	["score 2", "out", "score 3", "a"],
	["bounces text", "out", "score 3", "b"],
	["score 3", "out", "score 4", "a"],
	["copies label", "string", "score 4", "b"],
	["score 4", "out", "score 5", "a"],
	["copies text", "out", "score 5", "b"],
	["score", "object", "score show", "text object"],
	["score 5", "out", "score show", "text"],
	["monitor", "keyboard status", "input show", "text"],
	["input text", "object", "input show", "text object"],
	["timer", "on_tick", "seconds", "inc"],
	["seconds", "num", "seconds text", "a"],
	["uptime label", "string", "uptime 1", "a"],
	["seconds text", "out", "uptime 1", "b"],
	["uptime 1", "out", "uptime 2", "a"],
	["uptime unit", "string", "uptime 2", "b"],
	["uptime", "object", "uptime show", "text object"],
	["uptime 2", "out", "uptime show", "text"]
], proofRows: true});

// Scripts publish their counters in this group's userData for the Proof board script to read
sceneChildren.push(object("Group", "Arena stats"));

/** Runs in the editor page: builds every graph with the editor's LiteGraph. */
function buildGraphs({scripts, proofs})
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

	return scripts.map((spec) =>
	{
		const graph = new LiteGraph.LGraph();
		const nodes = {};
		for (const entry of spec.nodes)
		{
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

const browser = await chromium.launch({args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]});
try
{
	const page = await browser.newPage({viewport: {width: 1280, height: 720}});
	await page.goto(base + "/");
	await page.waitForFunction(() => window.Editor && window.Editor.program && window.LiteGraph);
	const graphs = await page.evaluate(buildGraphs, {scripts, proofs: PROOFS});

	scripts.forEach((spec, index) =>
	{
		sceneChildren.push(object("LiteGraphScript", spec.name, {graph: Object.assign(graphs[index], {id: uuid("graph " + spec.name)}), graphVersion: 1}, [], "script " + spec.name));
	});

	// TextSprite sizes itself to its text when drawn, but the loader then applies the saved scale: save the drawn width
	const sprites = sceneChildren.filter((child) => child.type === "TextSprite");
	const ratios = await page.evaluate((texts) =>
	{
		const context = document.createElement("canvas").getContext("2d");
		context.font = 96 * 0.8 + "px system-ui";
		return texts.map((value) => Math.pow(2, Math.ceil(Math.log2(context.measureText(value).width))) / 96);
	}, sprites.map((sprite) => sprite.text));
	sprites.forEach((sprite, index) => {sprite.scale[0] = Math.round(ratios[index] * sprite.scale[1] * 1e4) / 1e4;});

	const sceneId = uuid("Scene");
	const project = {
		metadata: {version: 4.5, type: "Object", generator: "Object3D.toJSON"},
		geometries,
		materials,
		audio: [chimeAudio],
		object: object("Program", TITLE, {
			author: "nunuStudio LiteGraph integration",
			description: "Every nunuStudio LiteGraph node working together: nine scripts drive the arena and prove each part on the board.",
			version: "1.0.0", ar: false, vr: false, vrScale: 1,
			rendererConfig: {backgroundColor: null, backend: 2, autoClear: false, autoClearColor: false, autoClearDepth: false, autoClearStencil: false,
				antialiasing: true, shadows: true, stencil: true, shadowsType: 2, shadowsAutoUpdate: true, toneMapping: 0, toneMappingExposure: 1,
				sortObjects: true, checkShaderErrors: true, gammaFactor: 2, precision: "highp", alpha: true, premultipliedAlpha: true,
				preserveDrawingBuffer: false, powerPreference: "high-performance", logarithmicDepthBuffer: false, physicallyCorrectLights: false,
				maxMorphTargets: 8, maxMorphNormals: 4}
		}, [object("Scene", TITLE, {background: 0x0f1a26, usePhysics: true, cameras: [uuid("Camera")],
			world: {gravity: {x: 0, y: -9.8, z: 0}, quatNormalizeSkip: 0, quatNormalizeFast: false, solver: {tolerance: 1e-7, iterations: 10}}}, sceneChildren, "Scene")], "Program")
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

	// Check that the editor loads it with every node type available before writing anything
	const check = await page.evaluate(async (json) =>
	{
		window.alert = () => {};
		await window.Editor.loadProgram(new File([json], "proving-ground.isp"), false);
		await new Promise((resolve) => setTimeout(resolve, 500));
		const scripts = [];
		window.Editor.program.traverse((child) => {if (child.type === "LiteGraphScript") {scripts.push(child);}});
		return scripts.map((script) => ({name: script.name, issues: script.getDiagnostics().map((issue) => issue.message)}));
	}, JSON.stringify(project));
	for (const {name, issues} of check)
	{
		if (issues.length > 0) {throw new Error(name + ": " + issues.join("; "));}
	}

	writeFileSync(new URL("litegraph-proving-ground.isp", examples), JSON.stringify(project, null, 2) + "\n");

	// Keep the starter catalog entry in step: the starter test checks the first script's node types
	const catalogFile = new URL("visual-script-examples.json", examples);
	const catalog = JSON.parse(readFileSync(catalogFile));
	const entry = {
		id: "proving-ground",
		title: TITLE,
		accepts: "Program",
		description: "Nine scripts use every scene, input, physics, lifecycle, audio and animation node together. The Proof board marks each part once it has run.",
		nodes: graphs[0].nodes.map((node) => node.type),
		json: "litegraph-proving-ground.isp",
		binary: "litegraph-proving-ground.nsp"
	};
	catalog.examples = [entry, ...catalog.examples.filter((example) => example.id !== entry.id)];
	writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n");
	writeFileSync(new URL("litegraph-proving-ground.nsp", examples), Buffer.from(new StaticPair().toArrayBuffer(project)));
	console.log(`Wrote litegraph-proving-ground.isp/.nsp: ${check.length} scripts, ${geometries.length} geometries, ${materials.length} materials`);
}
finally
{
	await browser.close();
}

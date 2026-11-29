import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {access, mkdir, mkdtemp, readdir, readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {basename, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {chromium} from "@playwright/test";

const {values} = parseArgs({
	options: {
		webglstudio: {type: "string"},
		classic: {type: "string"},
		chromium: {type: "string"},
		output: {type: "string"},
		help: {type: "boolean"}
	}
});
if (values.help)
{
	console.log("npm run test:shader-parity -- [--webglstudio DIR] [--classic FILE] [--chromium FILE] [--output DIR]");
	process.exit(0);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const webglStudio = values.webglstudio ? resolve(values.webglstudio) : resolve(root, "../webglstudio.js");
const verifier = join(webglStudio, "test/legacy-compat/verify.mjs");
const classic = values.classic ? resolve(values.classic) : resolve(root, "../litegraph.js/.lg/classic-build/litegraph.classic.js");
const browser = values.chromium ? resolve(values.chromium) : chromium.executablePath();
await Promise.all([verifier, classic, browser].map((file) => access(file)));
const output = values.output ? resolve(values.output) : tmpdir();
await mkdir(output, {recursive: true});
const runDirectory = await mkdtemp(join(output, "shader-parity-"));
const exports = join(runDirectory, "exports");
console.log("Shader parity results in " + runDirectory);

function run(script, args, cwd)
{
	return new Promise((finish, reject) =>
	{
		const child = spawn(process.execPath, [script, ...args], {cwd, stdio: "inherit"});
		child.once("error", reject);
		child.once("close", (code, signal) =>
		{
			if (code === 0) finish();
			else reject(new Error(`${basename(script)} stopped with ${signal || code}`));
		});
	});
}

const playwright = createRequire(import.meta.url).resolve("@playwright/test/cli");
await run(playwright, [
	"test", "--project=current", "--workers=2", "--output", exports, "--grep", "@shader-parity"
], root);
const caseSuffix = ".material-case.json";
const exportedFiles = await readdir(exports, {recursive: true});
const manifests = exportedFiles.filter((file) => file.endsWith(caseSuffix)).sort();
const cases = manifests.map((file) => ({name: basename(file, caseSuffix), manifest: join(exports, file)}));
const caseNames = new Set(cases.map(({name}) => name));
assert.equal(caseNames.size, cases.length, "Material case names must be unique");
for (const name of ["animated-screen", "band-finish", "clockwork-panel", "copper-finish", "copper-finish-tuned", "environment-swatch", "operation", "painted-tiles", "ridged-ceramic", "screen-printed-enamel", "shifted-panel", "transform-finish", "view-angle-glaze", "viewport-grid", "viewport-mask"])
{
	assert.ok(caseNames.has(name), `Missing exported ${name} material case`);
}

const failures = [];
for (let start = 0; start < cases.length; start += 2)
{
	const batch = cases.slice(start, start + 2);
	const results = await Promise.allSettled(batch.map(({name, manifest}) => run(verifier, [
		"--runtime", "all", "--classic", classic, "--chromium", browser, "--material-case", manifest,
		"--report", join(runDirectory, name + "-webglstudio.json")
	], webglStudio)));
	results.forEach((result, index) =>
	{
		if (result.status === "rejected") failures.push(new Error(batch[index].name + ": " + result.reason.message));
	});
}
if (failures.length) throw new AggregateError(failures, "Shader parity verification failed");

const shaderCases = {"canvas-weave": "shader-code", "duotone-fx": "shader-fx", "legacy-skybox": "shader-skybox",
	"legacy-light-and-deformers": "shader-lighting", "legacy-distance-fog": "shader-distance-fog",
	"legacy-point-particles": "shader-point-particles", "legacy-probe-light": "shader-irradiance",
	"legacy-shadow-variants": "shader-shadow-variants", "legacy-picking-marker": "shader-picking-marker",
	"stock-flat": "shader-stock-flat", "stock-textured": "shader-stock-textured",
	"stock-fake-light": "shader-stock-fake-light", "stock-fx": "shader-stock-fx", "planar-foil": "shader-planar", "planar-reflection": "shader-planar-graph"};
const sharedShaderFixtures = [
	"legacy-distance-fog.glsl", "legacy-point-particles.glsl", "legacy-probe-light.glsl", "legacy-shadow-variants.glsl",
	"legacy-picking-marker.glsl", "legacy-marker-utils.glsl", "stock-flat.glsl", "stock-textured.glsl",
	"stock-fake-light.glsl", "stock-fx.glsl", "stock-template-swatch.png"
];
for (const name of sharedShaderFixtures)
{
	const [nunuFixture, webglFixture] = await Promise.all([
		readFile(join(root, "test/harness", name)),
		readFile(join(webglStudio, "test/legacy-compat/fixtures", name))
	]);
	assert.deepEqual(nunuFixture, webglFixture, `${name} fixtures differ`);
}
const depthEffectNames = ["tilt-shift-signals", "depth-edge-upscale"];
const planarGraph = exportedFiles.find((file) => basename(file) === "portable-planar-reflection.GRAPH.json");
assert.ok(planarGraph, "Missing the exported Planar Reflection graph");
const shaderReport = join(runDirectory, "shader-code-webglstudio.json");
await run(verifier, [
	"--runtime", "all", "--classic", classic, "--chromium", browser,
	"--planar-graph", join(exports, planarGraph),
	...Object.values(shaderCases).flatMap((suite) => ["--suite", suite]),
	"--suite", "texture-depth-effects", "--report", shaderReport
], webglStudio);
const {runtimes} = JSON.parse(await readFile(shaderReport, "utf8"));
for (const [name, suite] of Object.entries(shaderCases))
{
	const path = exportedFiles.find((file) => basename(file) === name + ".shader-code-pixels.json");
	assert.ok(path, `Missing the ${name} samples from nunuStudio`);
	const samples = JSON.parse(await readFile(join(exports, path), "utf8"));
	if (suite === "shader-fx")
	{
		const surface = exportedFiles.find((file) => basename(file) === name + ".surface-pixels.json");
		assert.ok(surface, `Missing the ${name} surface samples from nunuStudio`);
		samples.surface = JSON.parse(await readFile(join(exports, surface), "utf8"));
	}
	for (const runtime of ["bundled", "classic"])
	{
		const {exported, ...editorSamples} = runtimes[runtime].suites[suite].evidence;
		assert.deepEqual(editorSamples, samples, `${name} differed on WebGLStudio ${runtime}`);
		if (suite === "shader-code") assert.deepEqual(exported, samples.reopened, `${name} offline playback differed on WebGLStudio ${runtime}`);
	}
}
for (const name of depthEffectNames)
{
	const path = exportedFiles.find((file) => basename(file) === name + ".depth-effect-pixels.json");
	assert.ok(path, `Missing the ${name} samples from nunuStudio`);
	const samples = JSON.parse(await readFile(join(exports, path), "utf8"));
	const fixtureName = name + ".GRAPH.json";
	const [nunuGraph, webglGraph] = await Promise.all([
		readFile(join(root, "test/harness", fixtureName)),
		readFile(join(webglStudio, "test/legacy-compat/fixtures", fixtureName))
	]);
	assert.deepEqual(nunuGraph, webglGraph, `${name} fixtures differ`);
	for (const runtime of ["bundled", "classic"])
	{
		assert.deepEqual(runtimes[runtime].suites["texture-depth-effects"].evidence[name], samples,
			`${name} differed on WebGLStudio ${runtime}`);
	}
}
console.log(`nunuStudio and both WebGLStudio runtimes matched for ${[...caseNames, ...Object.keys(shaderCases), ...depthEffectNames].join(", ")}.`);

// Copy a LiteGraph build into source/lib/litegraph and record the revision it came from.
//
// Usage: node scripts/sync-litegraph.mjs [--source <litegraph checkout>] [--local]
//   --source  LiteGraph checkout (default: ../litegraph.js next to this repository)
//   --local   use the unreleased build from `npm run build` (.lg/local-build/build) instead of the milestone build/
import {execFileSync} from "node:child_process";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name) =>
{
	const index = args.indexOf(name);
	return index >= 0 ? args[index + 1] : undefined;
};
const source = path.resolve(root, option("--source") || "../litegraph.js");
const local = args.includes("--local");
const git = (...command) => execFileSync("git", ["-C", source, ...command], {encoding: "utf8"}).trim();

if (!existsSync(path.join(source, "package.json")))
{
	console.error("No LiteGraph checkout at " + source + ". Pass --source <path>.");
	process.exit(1);
}

const bundle = path.join(source, local ? ".lg/local-build/build" : "build", "litegraph.mini.js");
const stylesheet = path.join(source, "css", "litegraph.css");
if (!existsSync(bundle))
{
	console.error("Missing " + bundle + (local ? ". Run `npm run build` in the LiteGraph checkout first." : "."));
	process.exit(1);
}

const version = JSON.parse(readFileSync(path.join(source, "package.json"), "utf8")).version;
const revision = git("rev-parse", "--short=8", "HEAD");
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
const dirty = git("status", "--porcelain", "--untracked-files=no") !== "";
if (dirty)
{
	console.warn("Warning: the LiteGraph checkout has uncommitted changes; the recorded revision does not describe them.");
}

const target = path.join(root, "source", "lib", "litegraph");
// Write contents only, so the vendored files keep their own permissions.
writeFileSync(path.join(target, "litegraph.mini.js"), readFileSync(bundle));
writeFileSync(path.join(target, "litegraph.css"), readFileSync(stylesheet));

// The editor extensions module imports litegraph.mini.js and registers nothing on load; the
// graph editors pick extensions with registerBundledExtensions, so the runtime does not load them.
const extensionsBundle = path.join(path.dirname(bundle), "litegraph.extensions.mini.js");
if (!existsSync(extensionsBundle))
{
	console.error("Missing " + extensionsBundle + ". This LiteGraph build has no extensions module; use LiteGraph LG/dev from 2026-12-20 or later.");
	process.exit(1);
}
writeFileSync(path.join(target, "litegraph.extensions.mini.js"), readFileSync(extensionsBundle));

// The README names the vendored build; keep that line in step with the copied files.
const readme = path.join(target, "README.md");
const pattern = /The build is the Atlasan LiteGraph [^\n]*? build \(`[^`]+` on `[^`]+`\)\./;
const text = readFileSync(readme, "utf8");
if (!pattern.test(text))
{
	console.error("Could not find the vendored build line in " + readme + "; update it by hand.");
	process.exit(1);
}
const kind = local ? "development" : "milestone";
writeFileSync(readme, text.replace(pattern, "The build is the Atlasan LiteGraph " + version + " " + kind + " build (`" + revision + "` on `" + branch + "`)."));

console.log("Vendored LiteGraph " + version + " " + kind + " build " + revision + " (" + branch + ")" + (dirty ? " with uncommitted changes" : "") + ".");
console.log("Next: check the editor, Play and Stop, and exported playback; run `npm run test:e2e -- test/e2e/litegraph`.");

// Rewrite renamed nunuStudio LiteGraph node types in stored projects and catalogs.
//
// Usage: node scripts/migrate-litegraph-node-types.mjs [file or directory ...]
//   Default: source/files/examples. Rewrites .isp and .json files in place and re-encodes the .nsp binary project
//   next to each rewritten .isp. The rename table is source/core/objects/script/LiteGraphNodeRenames.js; the editor
//   and runtime also load old types through it, so migrating stored files is optional and keeps them current.
//   Leave test fixtures that prove old projects load on their old types.
import {existsSync, readFileSync, readdirSync, statSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {StaticPair} from "@as-com/pson";
import {renamedNodeTypes} from "../source/core/objects/script/LiteGraphNodeRenames.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targets = process.argv.slice(2);
const files = [];
for (const target of targets.length ? targets : ["source/files/examples"])
{
	const location = path.resolve(root, target);
	if (statSync(location).isDirectory())
	{
		files.push(...readdirSync(location).filter((name) => /\.(isp|json)$/.test(name)).map((name) => path.join(location, name)));
	}
	else
	{
		files.push(location);
	}
}

// Node types are stored as exact JSON string values, so replacing the quoted strings keeps each file's formatting.
const pattern = new RegExp("\"(" + Object.keys(renamedNodeTypes).map((type) => type.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|") + ")\"", "g");
let changed = 0;
for (const file of files)
{
	const text = readFileSync(file, "utf8");
	let count = 0;
	const migrated = text.replace(pattern, (match, type) =>
	{
		count++;
		return JSON.stringify(renamedNodeTypes[type]);
	});
	if (count === 0)
	{
		continue;
	}
	const project = JSON.parse(migrated);
	writeFileSync(file, migrated);
	changed++;
	let note = "";
	const binary = file.replace(/\.isp$/, ".nsp");
	if (binary !== file && existsSync(binary))
	{
		writeFileSync(binary, Buffer.from(new StaticPair().toArrayBuffer(project)));
		note = " and " + path.basename(binary);
	}
	console.log(path.relative(root, file) + note + ": " + count + " node type(s) renamed");
}
console.log(changed ? "Migrated " + changed + " file(s)." : "No renamed node types found.");

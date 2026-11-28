const Fs = require("fs");
const Path = require("path");

const rule = {
	include: Path.resolve(__dirname, "source/lib/litegraph/litegraph.mini.js"),
	// Preserve LiteGraph's native browser imports and its guarded Node-only loaders.
	parser: {import: false, commonjs: false}
};

const licensePath = Path.resolve(__dirname, "source/lib/litegraph/LICENSE");
const notice = {
	apply(compiler)
	{
		const {Compilation, sources} = compiler.webpack;
		const name = "LiteGraphNotice";
		compiler.hooks.thisCompilation.tap(name, (compilation) =>
		{
			compilation.fileDependencies.add(licensePath);
			compilation.hooks.processAssets.tap({
				name,
				// Keep the full notice in the script itself after minification.
				stage: Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE + 1
			}, () =>
			{
				const banner = "/*!\n" + Fs.readFileSync(licensePath, "utf8").trim() + "\n*/\n";
				const files = new Set();
				for (const entry of compilation.entrypoints.values())
				{
					for (const filename of entry.getFiles())
					{
						if (filename.endsWith(".js")) {files.add(filename);}
					}
				}
				for (const filename of files)
				{
					compilation.updateAsset(filename, (source) => new sources.ConcatSource(banner, source));
				}
			});
		});
	}
};

module.exports = {rule, notice};

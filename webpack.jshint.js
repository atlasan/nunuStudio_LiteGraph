const Fs = require("fs");
const Path = require("path");
const Webpack = require("webpack");
const {createRequire} = require("module");

const fromJSHint = createRequire(require.resolve("jshint"));
const notices = [
	Fs.readFileSync(require.resolve("jshint/LICENSE"), "utf8").trim(),
	Fs.readFileSync(fromJSHint.resolve("lodash/LICENSE"), "utf8").trim(),
	Fs.readFileSync(require.resolve("events/LICENSE"), "utf8").trim()
];

// Build from installed sources so security overrides also reach the browser bundle.
module.exports = {
	mode: "production",
	target: "web",
	devtool: false,
	entry: require.resolve("jshint"),
	externals: {"console-browserify": "console"},
	resolve: {fallback: {events: require.resolve("events/")}},
	output: {
		hashFunction: "sha256",
		filename: "jshint.js",
		path: Path.resolve(__dirname, "docs/editor"),
		library: {name: "JSHINT", type: "var", export: "JSHINT"}
	},
	performance: {hints: false},
	plugins: [new Webpack.BannerPlugin({banner: notices.join("\n\n")})]
};

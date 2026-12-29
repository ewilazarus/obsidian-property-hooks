import esbuild from "esbuild";
import { builtinModules } from "node:module";

const watch = process.argv.includes("--watch");
const context = await esbuild.context({
	entryPoints: ["src/main.ts"],
	bundle: true,
	external: ["obsidian", "electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
	format: "cjs",
	platform: "node",
	target: "es2022",
	sourcemap: watch ? "inline" : false,
	outfile: "main.js",
});
if (watch) {
	await context.watch();
} else {
	await context.rebuild();
	await context.dispose();
}

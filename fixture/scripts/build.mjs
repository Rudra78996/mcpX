import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixtureDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const outputDirectory = path.join(fixtureDirectory, "dist");

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await cp(path.join(fixtureDirectory, "public"), outputDirectory, {
  recursive: true,
});
await build({
  entryPoints: [path.join(fixtureDirectory, "src/client.jsx")],
  outfile: path.join(outputDirectory, "fixture.js"),
  bundle: true,
  minify: false,
  sourcemap: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  legalComments: "none",
});

console.log(`Browser fixture built at ${outputDirectory}`);

import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixtureDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

await build({
  entryPoints: [path.join(fixtureDirectory, "src/client.jsx")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: ["chrome120"],
  logLevel: "silent",
});

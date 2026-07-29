import { build as bundle } from "esbuild";
import { cp, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const extensionDirectory = path.resolve(scriptDirectory, "..");
const outputDirectory = path.join(extensionDirectory, "dist");

const runtimeEntries = [
  "manifest.json",
  "popup.html",
  "popup.js",
  "style.css",
  "public",
];

async function assertFileExists(relativePath) {
  const absolutePath = path.join(extensionDirectory, relativePath);
  const file = await stat(absolutePath);

  if (!file.isFile()) {
    throw new Error(`Expected runtime file: ${relativePath}`);
  }
}

async function validateManifest() {
  const manifestPath = path.join(extensionDirectory, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

  if (manifest.manifest_version !== 3) {
    throw new Error("The extension build requires Manifest V3.");
  }

  await assertFileExists(manifest.background.service_worker);
  await assertFileExists(manifest.action.default_popup);
}

async function build() {
  await validateManifest();
  await rm(outputDirectory, { recursive: true, force: true });
  await mkdir(outputDirectory, { recursive: true });

  for (const entry of runtimeEntries) {
    await cp(
      path.join(extensionDirectory, entry),
      path.join(outputDirectory, entry),
      { recursive: true }
    );
  }

  const runtimeOutputDirectory = path.join(outputDirectory, "src");
  await mkdir(runtimeOutputDirectory, { recursive: true });
  await bundle({
    entryPoints: {
      background: path.join(extensionDirectory, "src/background.js"),
      "page-agent": path.join(extensionDirectory, "src/page-agent.js"),
    },
    outdir: runtimeOutputDirectory,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["chrome120"],
    legalComments: "none",
  });

  console.log(`Extension runtime built at ${outputDirectory}`);
}

await build();

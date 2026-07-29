import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(testDirectory, "..");

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(path.join(repositoryRoot, relativePath), "utf8")
  );
}

test("root workspace includes every application", async () => {
  const rootPackage = await readJson("package.json");

  assert.deepEqual(rootPackage.workspaces, [
    "protocol",
    "server",
    "extension",
    "fixture",
    "docs",
    "web",
  ]);
  assert.equal(
    rootPackage.devDependencies["@modelcontextprotocol/inspector"],
    "0.21.2"
  );
  assert.match(rootPackage.scripts.inspector, /mcp-inspector/);
});

test("release-facing workspaces use one product version", async () => {
  const packagePaths = [
    "package.json",
    "protocol/package.json",
    "server/package.json",
    "extension/package.json",
    "fixture/package.json",
    "docs/package.json",
    "web/package.json",
  ];
  const packages = await Promise.all(packagePaths.map(readJson));
  const productVersion = packages[0].version;
  const manifest = await readJson("extension/manifest.json");
  const lockfile = await readJson("package-lock.json");

  assert.match(productVersion, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(
    packages.map((packageJson) => packageJson.version),
    packagePaths.map(() => productVersion)
  );
  assert.equal(manifest.version, productVersion);
  assert.equal(lockfile.version, productVersion);
  assert.equal(lockfile.packages[""].version, productVersion);
  assert.equal(
    packages[1].name,
    "@rpx_/mcpx-protocol"
  );
  assert.equal(
    packages[2].dependencies["@rpx_/mcpx-protocol"],
    productVersion
  );
  assert.equal(
    packages[3].dependencies["@rpx_/mcpx-protocol"],
    productVersion
  );
});

test("extension manifest runtime entry points exist", async () => {
  const manifest = await readJson("extension/manifest.json");

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.minimum_chrome_version, "120");
  await access(
    path.join(
      repositoryRoot,
      "extension",
      manifest.background.service_worker
    )
  );
  await access(
    path.join(repositoryRoot, "extension", manifest.action.default_popup)
  );
});

test("server exposes the expected CLI entry", async () => {
  const serverPackage = await readJson("server/package.json");

  assert.equal(serverPackage.bin.mcpx, "./dist/index.js");
  assert.equal(serverPackage.engines.node, ">=20");
});

test("server tools no longer use the internal HTTP bridge", async () => {
  const helperSource = await readFile(
    path.join(repositoryRoot, "server", "src", "utils", "helpers.ts"),
    "utf8"
  );
  const serverSource = await readFile(
    path.join(repositoryRoot, "server", "src", "server.ts"),
    "utf8"
  );

  assert.equal(helperSource.includes("fetch("), false);
  assert.equal(helperSource.includes("postJson"), false);
  assert.equal(serverSource.includes("app.post("), false);
  let handlerFiles = [];
  try {
    handlerFiles = await readdir(
      path.join(repositoryRoot, "server", "src", "handlers")
    );
  } catch (error) {
    assert.equal(error.code, "ENOENT");
  }
  assert.deepEqual(
    handlerFiles.filter((file) => file.endsWith(".ts")),
    []
  );
});

test("extension popup contains no remotely hosted runtime assets", async () => {
  const popup = await readFile(
    path.join(repositoryRoot, "extension", "popup.html"),
    "utf8"
  );

  assert.equal(popup.includes("fonts.googleapis.com"), false);
  assert.equal(popup.includes("fonts.gstatic.com"), false);
  assert.equal(popup.includes("<script src=\"http"), false);
  assert.equal(popup.includes("Discover and pair"), true);
  assert.equal(popup.includes("Connect browser"), true);
  assert.equal(popup.includes("Advanced options"), true);
});

test("ordinary server startup does not print the pairing credential", async () => {
  const indexSource = await readFile(
    path.join(repositoryRoot, "server", "src", "index.ts"),
    "utf8"
  );

  assert.equal(indexSource.includes("Generated pairing token:"), false);
  assert.equal(indexSource.includes("Loaded pairing token:"), false);
  assert.equal(indexSource.includes("pairing-token show"), true);
});

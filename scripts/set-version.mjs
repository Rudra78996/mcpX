#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const packagePaths = [
  "package.json",
  "protocol/package.json",
  "server/package.json",
  "extension/package.json",
  "fixture/package.json",
  "docs/package.json",
  "web/package.json",
];
const protocolConsumers = [
  "server/package.json",
  "extension/package.json",
];
const stableVersionPattern = /^\d+\.\d+\.\d+$/;

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(path.join(repositoryRoot, relativePath), "utf8")
  );
}

async function writeJson(relativePath, value) {
  await writeFile(
    path.join(repositoryRoot, relativePath),
    `${JSON.stringify(value, null, 2)}\n`,
    "utf8"
  );
}

async function currentProductVersion() {
  return (await readJson("package.json")).version;
}

async function consistencyErrors(expectedVersion) {
  const errors = [];
  for (const relativePath of packagePaths) {
    const packageJson = await readJson(relativePath);
    if (packageJson.version !== expectedVersion) {
      errors.push(
        `${relativePath} is ${packageJson.version}; expected ${expectedVersion}`
      );
    }
  }

  const manifest = await readJson("extension/manifest.json");
  if (manifest.version !== expectedVersion) {
    errors.push(
      `extension/manifest.json is ${manifest.version}; expected ${expectedVersion}`
    );
  }

  for (const relativePath of protocolConsumers) {
    const packageJson = await readJson(relativePath);
    if (
      packageJson.dependencies?.["@rpx_/mcpx-protocol"] !== expectedVersion
    ) {
      errors.push(
        `${relativePath} must depend on @rpx_/mcpx-protocol ${expectedVersion}`
      );
    }
  }

  const versionSource = await readFile(
    path.join(repositoryRoot, "protocol/src/version.ts"),
    "utf8"
  );
  if (
    !versionSource.includes(
      `PRODUCT_VERSION = "${expectedVersion}" as const`
    )
  ) {
    errors.push("protocol/src/version.ts does not match the product version");
  }

  const lockfile = await readJson("package-lock.json");
  if (lockfile.version !== expectedVersion) {
    errors.push(
      `package-lock.json is ${lockfile.version}; expected ${expectedVersion}`
    );
  }
  for (const relativePath of [
    "",
    "protocol",
    "server",
    "extension",
    "fixture",
    "docs",
    "web",
  ]) {
    if (lockfile.packages?.[relativePath]?.version !== expectedVersion) {
      errors.push(
        `package-lock.json workspace "${relativePath || "root"}" does not match ${expectedVersion}`
      );
    }
  }

  return errors;
}

async function checkVersion() {
  const version = await currentProductVersion();
  const errors = await consistencyErrors(version);
  if (errors.length > 0) {
    throw new Error(`Version consistency check failed:\n- ${errors.join("\n- ")}`);
  }
  console.log(`All mcpX workspaces use version ${version}`);
}

async function setVersion(version) {
  if (!stableVersionPattern.test(version)) {
    throw new Error(
      "Version must be a stable semantic version in MAJOR.MINOR.PATCH form"
    );
  }

  for (const relativePath of packagePaths) {
    const packageJson = await readJson(relativePath);
    packageJson.version = version;
    if (protocolConsumers.includes(relativePath)) {
      packageJson.dependencies["@rpx_/mcpx-protocol"] = version;
    }
    await writeJson(relativePath, packageJson);
  }

  const manifest = await readJson("extension/manifest.json");
  manifest.version = version;
  await writeJson("extension/manifest.json", manifest);

  await writeFile(
    path.join(repositoryRoot, "protocol/src/version.ts"),
    `export const PRODUCT_VERSION = "${version}" as const;\n`,
    "utf8"
  );

  const lockfile = await readJson("package-lock.json");
  lockfile.version = version;
  for (const relativePath of ["", "protocol", "server", "extension", "fixture", "docs", "web"]) {
    if (lockfile.packages?.[relativePath]) {
      lockfile.packages[relativePath].version = version;
    }
  }
  for (const relativePath of ["server", "extension"]) {
    lockfile.packages[relativePath].dependencies["@rpx_/mcpx-protocol"] =
      version;
  }
  await writeJson("package-lock.json", lockfile);

  await checkVersion();
  console.log(`Set the mcpX product version to ${version}`);
}

const argument = process.argv[2];
if (argument === "--check") {
  await checkVersion();
} else if (argument) {
  await setVersion(argument);
} else {
  throw new Error("Usage: npm run version:set -- <major.minor.patch>");
}

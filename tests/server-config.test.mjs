import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  isAllowedAutomaticPairingOrigin,
  isAllowedWebSocketOrigin,
  loadServerConfiguration,
  loadRuntimeServerConfiguration,
  OFFICIAL_CHROME_EXTENSION_ID,
  pairingTokensEqual,
} from "../server/dist/server-config.js";

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

test("server configuration uses explicit loopback port and pairing values", () => {
  const configuration = loadServerConfiguration({
    MCPX_PORT: "4567",
    MCPX_PAIRING_TOKEN: "configured-pairing-token-1234",
    MCPX_EXTENSION_ID: "a".repeat(32),
  });

  assert.equal(configuration.host, "127.0.0.1");
  assert.equal(configuration.port, 4567);
  assert.equal(configuration.portExplicitlyConfigured, true);
  assert.equal(configuration.pairingTokenGenerated, false);
  assert.equal(configuration.extensionId, "a".repeat(32));
});

test("server configuration generates a strong token when none is supplied", () => {
  const configuration = loadServerConfiguration({});

  assert.equal(configuration.port, 3000);
  assert.equal(configuration.portExplicitlyConfigured, false);
  assert.equal(configuration.pairingTokenGenerated, true);
  assert.ok(configuration.pairingToken.length >= 16);
});

test("generated runtime pairing token persists with owner-only permissions", async () => {
  const configurationDirectory = await mkdtemp(
    path.join(os.tmpdir(), "mcpx-phase-4-config-")
  );

  try {
    const first = loadRuntimeServerConfiguration({
      MCPX_CONFIG_DIR: configurationDirectory,
    });
    const second = loadRuntimeServerConfiguration({
      MCPX_CONFIG_DIR: configurationDirectory,
    });
    const tokenFile = await stat(first.pairingTokenPath);

    assert.equal(first.pairingTokenGenerated, true);
    assert.equal(second.pairingTokenGenerated, false);
    assert.equal(second.pairingToken, first.pairingToken);
    assert.equal(
      (await readFile(first.pairingTokenPath, "utf8")).trim(),
      first.pairingToken
    );
    assert.equal(tokenFile.mode & 0o777, 0o600);
  } finally {
    await rm(configurationDirectory, { recursive: true, force: true });
  }
});

test("invalid ports, short tokens, and malformed extension IDs fail early", () => {
  assert.throws(() =>
    loadServerConfiguration({
      MCPX_PORT: "70000",
      MCPX_PAIRING_TOKEN: "configured-pairing-token-1234",
    })
  );
  assert.throws(() =>
    loadServerConfiguration({ MCPX_PAIRING_TOKEN: "short" })
  );
  assert.throws(() =>
    loadServerConfiguration({
      MCPX_PAIRING_TOKEN: "configured-pairing-token-1234",
      MCPX_EXTENSION_ID: "not-an-extension-id",
    })
  );
});

test("origin policy rejects webpages and can restrict one Chrome extension", () => {
  const extensionId = "a".repeat(32);

  assert.equal(isAllowedWebSocketOrigin(undefined), true);
  assert.equal(
    isAllowedWebSocketOrigin(`chrome-extension://${extensionId}`),
    true
  );
  assert.equal(
    isAllowedWebSocketOrigin("https://malicious.example"),
    false
  );
  assert.equal(
    isAllowedWebSocketOrigin(
      `chrome-extension://${"b".repeat(32)}`,
      extensionId
    ),
    false
  );
  assert.equal(
    isAllowedWebSocketOrigin(
      `chrome-extension://${extensionId}`,
      extensionId
    ),
    true
  );
});

test("automatic pairing requires the official or explicitly trusted extension origin", () => {
  const developmentExtensionId = "c".repeat(32);

  assert.equal(
    isAllowedAutomaticPairingOrigin(
      `chrome-extension://${OFFICIAL_CHROME_EXTENSION_ID}`
    ),
    true
  );
  assert.equal(isAllowedAutomaticPairingOrigin(undefined), false);
  assert.equal(
    isAllowedAutomaticPairingOrigin("https://malicious.example"),
    false
  );
  assert.equal(
    isAllowedAutomaticPairingOrigin(
      `chrome-extension://${developmentExtensionId}`
    ),
    false
  );
  assert.equal(
    isAllowedAutomaticPairingOrigin(
      `chrome-extension://${developmentExtensionId}`,
      developmentExtensionId
    ),
    true
  );
});

test("pairing-token comparison accepts only an exact value", () => {
  assert.equal(
    pairingTokensEqual(
      "configured-pairing-token-1234",
      "configured-pairing-token-1234"
    ),
    true
  );
  assert.equal(
    pairingTokensEqual(
      "configured-pairing-token-1234",
      "configured-pairing-token-1235"
    ),
    false
  );
  assert.equal(
    pairingTokensEqual(
      "configured-pairing-token-1234",
      "shorter-token-value"
    ),
    false
  );
});

test("pairing-token show is an explicit recovery command", async () => {
  const configurationDirectory = await mkdtemp(
    path.join(os.tmpdir(), "mcpx-pairing-command-")
  );

  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      [
        path.join(repositoryRoot, "server", "dist", "index.js"),
        "pairing-token",
        "show",
      ],
      {
        env: {
          ...process.env,
          MCPX_CONFIG_DIR: configurationDirectory,
        },
      }
    );
    const token = stdout.trim();

    assert.ok(token.length >= 16);
    assert.equal(stderr, "");
    assert.equal(
      (await readFile(path.join(configurationDirectory, "pairing-token"), "utf8")).trim(),
      token
    );
  } finally {
    await rm(configurationDirectory, { recursive: true, force: true });
  }
});

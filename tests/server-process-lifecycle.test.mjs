import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      const address = server.address();
      assert.ok(address && typeof address === "object");
      resolve(address.port);
    });
  });
}

function close(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function waitForOutput(stream, expected, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for server output: ${output}`));
    }, timeoutMs);
    const onData = (chunk) => {
      output += chunk.toString();
      if (output.includes(expected)) {
        cleanup();
        resolve(output);
      }
    };
    const cleanup = () => {
      clearTimeout(timeout);
      stream.off("data", onData);
    };
    stream.on("data", onData);
  });
}

function waitForExit(child, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("mcpX did not exit after its MCP client closed stdin"));
    }, timeoutMs);
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal });
    });
  });
}

test("stdio closure shuts down the child server and releases its browser port", async () => {
  const configurationDirectory = await mkdtemp(
    path.join(os.tmpdir(), "mcpx-process-lifecycle-")
  );
  const reservation = createServer();
  const port = await listen(reservation);
  await close(reservation);

  const child = spawn(
    process.execPath,
    [path.join(repositoryRoot, "server", "dist", "index.js")],
    {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        MCPX_CONFIG_DIR: configurationDirectory,
        MCPX_PORT: String(port),
      },
      stdio: ["pipe", "pipe", "pipe"],
    }
  );

  try {
    await waitForOutput(
      child.stderr,
      `Browser connection server listening on ws://127.0.0.1:${port}`
    );
    const exitPromise = waitForExit(child);
    child.stdin.end();
    assert.deepEqual(await exitPromise, { code: 0, signal: null });

    const verificationServer = createServer();
    try {
      assert.equal(await listen(verificationServer, port), port);
    } finally {
      await close(verificationServer);
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
    await rm(configurationDirectory, { recursive: true, force: true });
  }
});

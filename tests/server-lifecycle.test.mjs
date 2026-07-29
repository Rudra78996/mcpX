import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  automaticPortCandidates,
  listenForBrowserConnections,
} from "../server/dist/server-lifecycle.js";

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

test("automatic port candidates prefer the requested port and remain bounded", () => {
  assert.deepEqual(automaticPortCandidates(3000), [
    3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010,
  ]);
  assert.deepEqual(automaticPortCandidates(4100), [
    4100, 3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010,
  ]);
});

test("browser server falls back when the preferred port is occupied", async () => {
  const blocker = createServer();
  const server = createServer();
  const occupiedPort = await listen(blocker);
  const reserve = createServer();
  const availablePort = await listen(reserve);
  await close(reserve);

  try {
    const selectedPort = await listenForBrowserConnections(server, {
      host: "127.0.0.1",
      preferredPort: occupiedPort,
      candidates: [occupiedPort, availablePort],
    });
    assert.equal(selectedPort, availablePort);
  } finally {
    await Promise.all([close(server), close(blocker)]);
  }
});

test("an explicitly configured occupied port fails without falling back", async () => {
  const blocker = createServer();
  const server = createServer();
  const occupiedPort = await listen(blocker);

  try {
    await assert.rejects(
      listenForBrowserConnections(server, {
        host: "127.0.0.1",
        preferredPort: occupiedPort,
        portExplicitlyConfigured: true,
      }),
      new RegExp(`MCPX_PORT ${occupiedPort} is already in use`)
    );
  } finally {
    await Promise.all([close(server), close(blocker)]);
  }
});

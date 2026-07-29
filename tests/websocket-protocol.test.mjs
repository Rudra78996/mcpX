import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import {
  createDiscoveryProofPayload,
  createHeartbeatMessage,
  createHelloMessage,
  createPairingRequestMessage,
  createSuccessResponse,
  safeParseServerMessage,
} from "@rpx_/mcpx-protocol";
import { WebSocket } from "ws";
import { BrowserRequestBroker } from "../server/dist/browser-request-broker.js";
import { createBrowserControlServer } from "../server/dist/server.js";

const PAIRING_TOKEN = "phase-4-test-pairing-token-1234";
const EXTENSION_ORIGIN = `chrome-extension://${"a".repeat(32)}`;

function listen(runtime) {
  return new Promise((resolve, reject) => {
    runtime.server.once("error", reject);
    runtime.server.listen(0, "127.0.0.1", () => {
      runtime.server.off("error", reject);
      resolve();
    });
  });
}

async function closeRuntime(runtime) {
  for (const client of runtime.webSocketServer.clients) {
    client.terminate();
  }
  await new Promise((resolve) => runtime.webSocketServer.close(() => resolve()));
  if (runtime.server.listening) {
    await new Promise((resolve, reject) => {
      runtime.server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

function serverAddress(runtime) {
  const address = runtime.server.address();
  assert.equal(typeof address, "object");
  assert.ok(address);
  return `ws://127.0.0.1:${address.port}`;
}

function httpServerAddress(runtime) {
  return serverAddress(runtime).replace("ws://", "http://");
}

function connect(runtime, origin = EXTENSION_ORIGIN) {
  return new WebSocket(serverAddress(runtime), { origin });
}

function waitForServerMessage(socket, predicate, timeoutMs = 1000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for server protocol message"));
    }, timeoutMs);
    const onMessage = (payload) => {
      const parsed = safeParseServerMessage(payload.toString());
      if (parsed.success && predicate(parsed.data)) {
        cleanup();
        resolve(parsed.data);
      }
    };
    const onClose = () => {
      cleanup();
      reject(new Error("WebSocket closed before the expected message"));
    };
    const cleanup = () => {
      clearTimeout(timeout);
      socket.off("message", onMessage);
      socket.off("close", onClose);
    };
    socket.on("message", onMessage);
    socket.on("close", onClose);
  });
}

test("extension discovery identifies the selected port with a token proof", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
    extensionId: "a".repeat(32),
    serverVersion: "1.1.0-test",
  });
  await listen(runtime);
  const address = runtime.server.address();
  assert.ok(address && typeof address === "object");
  const nonce = "discovery_nonce_1234567890";

  try {
    const response = await fetch(
      `${httpServerAddress(runtime)}/discover?nonce=${nonce}`,
      { headers: { Origin: EXTENSION_ORIGIN } }
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), EXTENSION_ORIGIN);
    assert.equal(response.headers.get("cache-control"), "no-store");

    const discovery = await response.json();
    assert.deepEqual(
      {
        name: discovery.name,
        version: discovery.version,
        protocolVersion: discovery.protocolVersion,
        serverVersion: discovery.serverVersion,
        port: discovery.port,
        nonce: discovery.nonce,
      },
      {
        name: "mcpx",
        version: 1,
        protocolVersion: 1,
        serverVersion: "1.1.0-test",
        port: address.port,
        nonce,
      }
    );
    assert.equal(
      discovery.proof,
      createHmac("sha256", PAIRING_TOKEN)
        .update(createDiscoveryProofPayload(nonce, address.port, 1))
        .digest("base64url")
    );
  } finally {
    await closeRuntime(runtime);
  }
});

test("web pages cannot use the extension discovery endpoint", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);

  try {
    const response = await fetch(
      `${httpServerAddress(runtime)}/discover?nonce=discovery_nonce_1234567890`,
      { headers: { Origin: "https://example.com" } }
    );
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);

    const missingOriginResponse = await fetch(
      `${httpServerAddress(runtime)}/discover?nonce=discovery_nonce_1234567890`
    );
    assert.equal(missingOriginResponse.status, 200);
    assert.equal(
      missingOriginResponse.headers.get("access-control-allow-origin"),
      null
    );
  } finally {
    await closeRuntime(runtime);
  }
});

test("authenticated extension stays connected through idle heartbeats and broker traffic", async () => {
  const broker = new BrowserRequestBroker();
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
    broker,
    heartbeatIntervalMs: 15,
    heartbeatTimeoutMs: 70,
  });
  await listen(runtime);
  const socket = connect(runtime);
  let heartbeatCount = 0;

  try {
    await once(socket, "open");
    socket.send(
      JSON.stringify(
        createHelloMessage(
          "1.0.0-test",
          ["tabs", "dom", "screenshots"],
          PAIRING_TOKEN
        )
      )
    );

    const acknowledgement = await waitForServerMessage(
      socket,
      (message) => message.type === "hello-ack"
    );
    assert.equal(acknowledgement.accepted, true);

    socket.on("message", (payload) => {
      const parsed = safeParseServerMessage(payload.toString());
      if (parsed.success && parsed.data.type === "ping") {
        heartbeatCount++;
        socket.send(
          JSON.stringify(
            createHeartbeatMessage("pong", parsed.data.timestamp)
          )
        );
      }
    });

    const requestMessage = waitForServerMessage(
      socket,
      (message) => message.type === "request"
    );
    const brokerPromise = broker.request("open-tab", {
      url: "https://example.com",
      active: true,
    });
    const request = await requestMessage;
    socket.send(
      JSON.stringify(createSuccessResponse(request.id, { tabId: 23 }))
    );

    assert.deepEqual(await brokerPromise, { tabId: 23 });
    await new Promise((resolve) => setTimeout(resolve, 55));
    assert.ok(heartbeatCount >= 2);
    assert.equal(socket.readyState, WebSocket.OPEN);
  } finally {
    socket.close();
    await closeRuntime(runtime);
  }
});

test("trusted extension origin automatically pairs before authenticated registration", async () => {
  const extensionId = "a".repeat(32);
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
    extensionId,
  });
  await listen(runtime);
  const socket = connect(runtime, `chrome-extension://${extensionId}`);

  try {
    await once(socket, "open");
    const pairingRequest = createPairingRequestMessage(
      "1.0.0-test",
      ["tabs"],
      "req_auto_pair"
    );
    socket.send(JSON.stringify(pairingRequest));

    const pairingResult = await waitForServerMessage(
      socket,
      (message) =>
        message.type === "pair-result" &&
        message.id === pairingRequest.id
    );
    assert.equal(pairingResult.accepted, true);
    assert.equal(pairingResult.pairingToken, PAIRING_TOKEN);
    assert.equal(runtime.broker.connected, false);

    socket.send(
      JSON.stringify(
        createHelloMessage(
          "1.0.0-test",
          ["tabs"],
          pairingResult.pairingToken
        )
      )
    );
    const acknowledgement = await waitForServerMessage(
      socket,
      (message) => message.type === "hello-ack"
    );
    assert.equal(acknowledgement.accepted, true);
    assert.equal(runtime.broker.connected, true);
  } finally {
    socket.close();
    await closeRuntime(runtime);
  }
});

test("missing and untrusted origins cannot request automatic pairing credentials", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);
  const missingOriginSocket = new WebSocket(serverAddress(runtime));
  let untrustedSocket;

  try {
    await once(missingOriginSocket, "open");
    const missingOriginRequest = createPairingRequestMessage(
      "1.0.0-test",
      ["tabs"],
      "req_missing_origin"
    );
    missingOriginSocket.send(JSON.stringify(missingOriginRequest));
    const missingOriginResult = await waitForServerMessage(
      missingOriginSocket,
      (message) =>
        message.type === "pair-result" &&
        message.id === missingOriginRequest.id
    );
    assert.equal(missingOriginResult.accepted, false);
    assert.equal(missingOriginResult.error.code, "UNAUTHORIZED");
    assert.equal("pairingToken" in missingOriginResult, false);

    untrustedSocket = connect(
      runtime,
      `chrome-extension://${"b".repeat(32)}`
    );
    await once(untrustedSocket, "open");
    const untrustedRequest = createPairingRequestMessage(
      "1.0.0-test",
      ["tabs"],
      "req_untrusted_origin"
    );
    untrustedSocket.send(JSON.stringify(untrustedRequest));
    const untrustedResult = await waitForServerMessage(
      untrustedSocket,
      (message) =>
        message.type === "pair-result" &&
        message.id === untrustedRequest.id
    );
    assert.equal(untrustedResult.accepted, false);
    assert.equal(untrustedResult.error.code, "UNAUTHORIZED");
    assert.equal("pairingToken" in untrustedResult, false);
  } finally {
    missingOriginSocket.close();
    untrustedSocket?.close();
    await closeRuntime(runtime);
  }
});

test("an unauthenticated socket cannot remain open indefinitely", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
    handshakeTimeoutMs: 15,
  });
  await listen(runtime);
  const socket = connect(runtime);

  try {
    await once(socket, "open");
    const [closeCode, closeReason] = await once(socket, "close");
    assert.equal(closeCode, 1008);
    assert.equal(
      closeReason.toString(),
      "Authentication handshake timed out"
    );
  } finally {
    await closeRuntime(runtime);
  }
});

test("wrong pairing token is rejected and the socket is closed", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);
  const socket = connect(runtime);

  try {
    await once(socket, "open");
    socket.send(
      JSON.stringify(
        createHelloMessage(
          "1.0.0-test",
          ["tabs"],
          "wrong-pairing-token-value"
        )
      )
    );
    const acknowledgement = await waitForServerMessage(
      socket,
      (message) => message.type === "hello-ack"
    );

    assert.equal(acknowledgement.accepted, false);
    assert.equal(acknowledgement.error.code, "UNAUTHORIZED");
    const [closeCode] = await once(socket, "close");
    assert.equal(closeCode, 1008);
  } finally {
    await closeRuntime(runtime);
  }
});

test("incompatible protocol version receives a clear rejection", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);
  const socket = connect(runtime);

  try {
    await once(socket, "open");
    socket.send(
      JSON.stringify({
        ...createHelloMessage("1.0.0-test", ["tabs"], PAIRING_TOKEN),
        protocolVersion: 99,
      })
    );
    const acknowledgement = await waitForServerMessage(
      socket,
      (message) => message.type === "hello-ack"
    );

    assert.equal(acknowledgement.accepted, false);
    assert.equal(
      acknowledgement.error.code,
      "INCOMPATIBLE_VERSION"
    );
  } finally {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    await closeRuntime(runtime);
  }
});

test("only one authenticated extension session is accepted", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);
  const firstSocket = connect(runtime);
  let secondSocket;

  try {
    await once(firstSocket, "open");
    firstSocket.send(
      JSON.stringify(
        createHelloMessage("first-extension", ["tabs"], PAIRING_TOKEN)
      )
    );
    const firstAcknowledgement = await waitForServerMessage(
      firstSocket,
      (message) => message.type === "hello-ack"
    );
    assert.equal(firstAcknowledgement.accepted, true);

    secondSocket = connect(runtime);
    await once(secondSocket, "open");
    secondSocket.send(
      JSON.stringify(
        createHelloMessage("second-extension", ["tabs"], PAIRING_TOKEN)
      )
    );
    const secondAcknowledgement = await waitForServerMessage(
      secondSocket,
      (message) => message.type === "hello-ack"
    );
    assert.equal(secondAcknowledgement.accepted, false);
    assert.equal(secondAcknowledgement.error.code, "UNAUTHORIZED");
    assert.equal(firstSocket.readyState, WebSocket.OPEN);
  } finally {
    firstSocket.close();
    secondSocket?.close();
    await closeRuntime(runtime);
  }
});

test("ordinary webpage origins are rejected during WebSocket upgrade", async () => {
  const runtime = createBrowserControlServer({
    pairingToken: PAIRING_TOKEN,
  });
  await listen(runtime);
  const socket = connect(runtime, "https://malicious.example");

  try {
    const statusCode = await new Promise((resolve, reject) => {
      socket.once("unexpected-response", (_request, response) => {
        response.resume();
        resolve(response.statusCode);
      });
      socket.once("error", reject);
    });
    assert.equal(statusCode, 403);
    assert.equal(runtime.webSocketServer.clients.size, 0);
  } finally {
    socket.terminate();
    await closeRuntime(runtime);
  }
});

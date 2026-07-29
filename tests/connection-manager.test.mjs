import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  createDiscoveryProofPayload,
  safeParseExtensionMessage,
} from "@rpx_/mcpx-protocol";
import { ConnectionManager } from "../extension/src/utils/connection.js";

const PAIRING_TOKEN = "extension-pairing-token-123456";

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = FakeWebSocket.CONNECTING;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  receive(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  send(message) {
    this.sent.push(JSON.parse(message));
  }

  close(code = 1000, reason = "") {
    this.closeCode = code;
    this.closeReason = reason;
    this.readyState = FakeWebSocket.CLOSED;
    queueMicrotask(() => this.onclose?.({ code, reason }));
  }

  serverClose(code = 1006, reason = "Server closed") {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code, reason });
  }
}

function createChrome(initialStorage = {}) {
  const storage = { ...initialStorage };
  const statusMessages = [];
  return {
    storage,
    statusMessages,
    api: {
      runtime: {
        getManifest: () => ({ version: "1.0.0-test" }),
        sendMessage: (message) => {
          statusMessages.push(message);
          return Promise.resolve();
        },
      },
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(
              keys
                .filter((key) => key in storage)
                .map((key) => [key, storage[key]])
            );
          },
          async set(values) {
            Object.assign(storage, values);
          },
        },
      },
    },
  };
}

function acceptedAcknowledgement() {
  return {
    version: 1,
    type: "hello-ack",
    protocolVersion: 1,
    accepted: true,
    serverVersion: "1.1.0-test",
    capabilities: ["tabs", "dom"],
  };
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function discoveryResponse(url, token = PAIRING_TOKEN) {
  const parsedUrl = new URL(url);
  const port = Number(parsedUrl.port);
  const nonce = parsedUrl.searchParams.get("nonce");
  return {
    ok: true,
    async json() {
      return {
        name: "mcpx",
        version: 1,
        protocolVersion: 1,
        serverVersion: "1.1.0-test",
        port,
        nonce,
        proof: createHmac("sha256", token)
          .update(createDiscoveryProofPayload(nonce, port, 1))
          .digest("base64url"),
      };
    },
  };
}

test("saved pairing discovers a fallback port and verifies its proof", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome({
    serverPort: 3000,
    pairingToken: PAIRING_TOKEN,
    autoConnect: true,
  });
  const attemptedPorts = [];
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    fetchFunction: async (url) => {
      const port = Number(new URL(url).port);
      attemptedPorts.push(port);
      if (port === 3000) {
        return discoveryResponse(url, "wrong-pairing-token-123456");
      }
      if (port === 3001) {
        return discoveryResponse(url);
      }
      throw new Error("No server");
    },
    discoveryTimeout: 20,
  });

  await manager.initialize();

  assert.deepEqual(attemptedPorts, [
    3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010,
  ]);
  assert.equal(chrome.storage.serverPort, 3001);
  assert.equal(FakeWebSocket.instances[0].url, "ws://127.0.0.1:3001");
  manager.disconnect();
});

test("first-run automatic pairing discovers a local server before opening a socket", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome();
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    fetchFunction: async (url) => {
      const port = Number(new URL(url).port);
      if (port !== 3002) {
        throw new Error("No server");
      }
      return discoveryResponse(url);
    },
    discoveryTimeout: 20,
  });

  assert.equal(await manager.pairAutomatically({ port: 3000 }), true);
  assert.equal(chrome.storage.serverPort, 3002);
  assert.equal(FakeWebSocket.instances[0].url, "ws://127.0.0.1:3002");
  assert.equal(chrome.storage.pairingToken, undefined);
  manager.disconnect();
});

test("automatic pairing stores the granted credential and completes authenticated hello", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome();
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    discoveryEnabled: false,
    reconnectBaseDelay: 1,
    serverSilenceTimeout: 100,
  });

  await manager.initialize();
  assert.equal(await manager.pairAutomatically({ port: 3456 }), true);
  const socket = FakeWebSocket.instances[0];
  assert.equal(socket.url, "ws://127.0.0.1:3456");
  socket.open();

  const pairingRequest = safeParseExtensionMessage(socket.sent[0]);
  assert.equal(pairingRequest.success, true);
  assert.equal(pairingRequest.data.type, "pair-request");
  assert.equal("pairingToken" in pairingRequest.data, false);

  assert.equal(
    await manager.handleAutomaticPairingResult({
      version: 1,
      type: "pair-result",
      id: pairingRequest.data.id,
      protocolVersion: 1,
      accepted: true,
      serverVersion: "1.1.0-test",
      pairingToken: PAIRING_TOKEN,
    }),
    true
  );
  assert.equal(chrome.storage.pairingToken, PAIRING_TOKEN);
  assert.equal(chrome.storage.autoConnect, true);

  const hello = safeParseExtensionMessage(socket.sent[1]);
  assert.equal(hello.success, true);
  assert.equal(hello.data.type, "hello");
  assert.equal(hello.data.pairingToken, PAIRING_TOKEN);

  await manager.handleRegistrationAcknowledgement(
    acceptedAcknowledgement()
  );
  assert.equal(manager.getComputedStatus(), "Connected");
  socket.serverClose();
  await wait(3);
  assert.equal(FakeWebSocket.instances.length, 2);
  manager.disconnect();
});

test("automatic pairing rejection remains disconnected without exposing a credential", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome();
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    discoveryEnabled: false,
  });

  await manager.pairAutomatically({ port: 3000 });
  const socket = FakeWebSocket.instances[0];
  socket.open();
  const request = socket.sent[0];

  assert.equal(
    await manager.handleAutomaticPairingResult({
      version: 1,
      type: "pair-result",
      id: request.id,
      protocolVersion: 1,
      accepted: false,
      serverVersion: "1.1.0-test",
      error: {
        code: "UNAUTHORIZED",
        message: "Automatic pairing is not trusted for this extension",
      },
    }),
    false
  );
  await wait(2);

  assert.equal(manager.getComputedStatus(), "Authentication failed");
  assert.equal(manager.getStatusSnapshot().configured, false);
  assert.equal(chrome.storage.pairingToken, undefined);
  assert.equal(FakeWebSocket.instances.length, 1);
});

test("first-run configuration pairs, reports versions, tests, and manually disconnects", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome();
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    discoveryEnabled: false,
    reconnectBaseDelay: 2,
    serverSilenceTimeout: 100,
    testTimeout: 30,
  });

  await manager.initialize();
  assert.equal(manager.getComputedStatus(), "Not configured");
  assert.equal(await manager.connect(), false);

  await manager.pair({ port: 4321, pairingToken: PAIRING_TOKEN });
  const socket = FakeWebSocket.instances[0];
  assert.equal(socket.url, "ws://127.0.0.1:4321");
  socket.open();

  const hello = safeParseExtensionMessage(socket.sent[0]);
  assert.equal(hello.success, true);
  assert.equal(hello.data.type, "hello");
  assert.equal(hello.data.pairingToken, PAIRING_TOKEN);

  await manager.handleRegistrationAcknowledgement(
    acceptedAcknowledgement()
  );
  const snapshot = manager.getStatusSnapshot();
  assert.equal(snapshot.status, "Connected");
  assert.equal(snapshot.serverVersion, "1.1.0-test");
  assert.equal(snapshot.serverProtocolVersion, 1);

  const testPromise = manager.testConnection();
  const ping = socket.sent.find((message) => message.type === "ping");
  assert.ok(ping);
  manager.handlePong(ping.timestamp);
  assert.equal((await testPromise).success, true);

  manager.disconnect();
  await wait(5);
  assert.equal(manager.getComputedStatus(), "Disconnected");
  assert.equal(chrome.storage.autoConnect, false);
  assert.equal(FakeWebSocket.instances.length, 1);
});

test("automatic reconnect is bounded and ends in Server unavailable", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome({
    serverPort: 3000,
    pairingToken: PAIRING_TOKEN,
    autoConnect: true,
  });
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    discoveryEnabled: false,
    maxReconnectAttempts: 2,
    reconnectBaseDelay: 1,
    reconnectMaxDelay: 1,
    serverSilenceTimeout: 100,
  });

  await manager.initialize();
  assert.equal(FakeWebSocket.instances.length, 1);

  FakeWebSocket.instances[0].serverClose();
  await wait(3);
  assert.equal(FakeWebSocket.instances.length, 2);
  FakeWebSocket.instances[1].serverClose();
  await wait(3);
  assert.equal(FakeWebSocket.instances.length, 3);
  FakeWebSocket.instances[2].serverClose();
  await wait(3);

  assert.equal(manager.getComputedStatus(), "Server unavailable");
  assert.equal(manager.reconnectAttempts, 2);
});

test("authentication failure disables reconnect until the user pairs again", async () => {
  FakeWebSocket.instances = [];
  const chrome = createChrome();
  const manager = new ConnectionManager({
    chromeApi: chrome.api,
    WebSocketClass: FakeWebSocket,
    discoveryEnabled: false,
    reconnectBaseDelay: 1,
  });

  await manager.pair({ port: 3000, pairingToken: PAIRING_TOKEN });
  const socket = FakeWebSocket.instances[0];
  socket.open();
  await manager.handleRegistrationAcknowledgement({
    version: 1,
    type: "hello-ack",
    protocolVersion: 1,
    accepted: false,
    serverVersion: "1.1.0-test",
    capabilities: [],
    error: {
      code: "UNAUTHORIZED",
      message: "Invalid pairing token",
    },
  });
  await wait(3);

  assert.equal(manager.getComputedStatus(), "Authentication failed");
  assert.equal(manager.shouldReconnect, false);
  assert.equal(chrome.storage.autoConnect, false);
  assert.equal(FakeWebSocket.instances.length, 1);
});

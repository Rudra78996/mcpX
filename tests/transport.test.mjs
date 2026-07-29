import assert from "node:assert/strict";
import test from "node:test";
import {
  createErrorResponse,
  createSuccessResponse,
  safeParseExtensionMessage,
} from "@rpx_/mcpx-protocol";
import {
  BrowserRequestBroker,
  BrowserRequestError,
} from "../server/dist/browser-request-broker.js";
import { browserRequestBroker } from "../server/dist/browser-runtime.js";
import { navigateToUrl } from "../server/dist/tools/navigation.js";

class MockConnection {
  constructor(onSend = () => {}) {
    this.open = true;
    this.sent = [];
    this.onSend = onSend;
  }

  isOpen() {
    return this.open;
  }

  send(message) {
    this.sent.push(message);
    this.onSend(message);
  }
}

function requestMessages(connection) {
  return connection.sent.filter((message) => message.type === "request");
}

function cancellationMessages(connection) {
  return connection.sent.filter((message) => message.type === "cancel");
}

test("broker rejects requests when no extension is connected", async () => {
  const broker = new BrowserRequestBroker();

  await assert.rejects(
    broker.request("open-tab", { url: "https://example.com" }),
    (error) =>
      error instanceof BrowserRequestError && error.code === "NOT_CONNECTED"
  );
  assert.equal(broker.pendingCount, 0);
});

test("broker validates, sends, and resolves one request exactly once", async () => {
  const broker = new BrowserRequestBroker();
  const connection = new MockConnection();
  broker.attachConnection(connection);

  const resultPromise = broker.request("open-tab", {
    url: "https://example.com",
    active: true,
  });
  const [request] = requestMessages(connection);

  assert.equal(broker.pendingCount, 1);
  assert.equal(
    broker.handleResponse(createSuccessResponse(request.id, { tabId: 7 })),
    true
  );
  assert.deepEqual(await resultPromise, { tabId: 7 });
  assert.equal(broker.pendingCount, 0);
  assert.equal(
    broker.handleResponse(createSuccessResponse(request.id, { tabId: 8 })),
    false
  );
});

test("concurrent broker requests resolve only their matching callers", async () => {
  const broker = new BrowserRequestBroker();
  const connection = new MockConnection();
  broker.attachConnection(connection);

  const firstPromise = broker.request("tab-back", { tabId: 11 });
  const secondPromise = broker.request("tab-forward", { tabId: 22 });
  const [firstRequest, secondRequest] = requestMessages(connection);

  broker.handleResponse(
    createSuccessResponse(secondRequest.id, { tabId: 22, order: "second" })
  );
  broker.handleResponse(
    createSuccessResponse(firstRequest.id, { tabId: 11, order: "first" })
  );

  assert.deepEqual(await firstPromise, { tabId: 11, order: "first" });
  assert.deepEqual(await secondPromise, { tabId: 22, order: "second" });
  assert.equal(broker.pendingCount, 0);
});

test("broker turns extension errors into typed request errors", async () => {
  const broker = new BrowserRequestBroker();
  const connection = new MockConnection();
  broker.attachConnection(connection);

  const resultPromise = broker.request("tab-click", {
    selector: "#missing",
  });
  const [request] = requestMessages(connection);
  broker.handleResponse(
    createErrorResponse(
      request.id,
      "ELEMENT_NOT_FOUND",
      "Element #missing was not found",
      false
    )
  );

  await assert.rejects(
    resultPromise,
    (error) =>
      error instanceof BrowserRequestError &&
      error.code === "ELEMENT_NOT_FOUND" &&
      error.message === "Element #missing was not found"
  );
});

test("broker timeout rejects and sends cancellation centrally", async () => {
  const broker = new BrowserRequestBroker(20);
  const connection = new MockConnection();
  broker.attachConnection(connection);

  const resultPromise = broker.request("snapshot", {
    tabId: null,
    includeInteractive: false,
  });

  await assert.rejects(
    resultPromise,
    (error) => error instanceof BrowserRequestError && error.code === "TIMEOUT"
  );
  assert.equal(broker.pendingCount, 0);
  assert.equal(cancellationMessages(connection).length, 1);
});

test("disconnect rejects every pending request and clears the map", async () => {
  const broker = new BrowserRequestBroker();
  const connection = new MockConnection();
  broker.attachConnection(connection);

  const firstPromise = broker.request("tab-back", {});
  const secondPromise = broker.request("tab-forward", {});
  broker.detachConnection(connection, "Test connection closed");

  await assert.rejects(
    firstPromise,
    (error) =>
      error instanceof BrowserRequestError && error.code === "DISCONNECTED"
  );
  await assert.rejects(
    secondPromise,
    (error) =>
      error instanceof BrowserRequestError && error.code === "DISCONNECTED"
  );
  assert.equal(broker.pendingCount, 0);
  assert.equal(broker.connected, false);
});

test("AbortSignal cancellation notifies the extension and suppresses late results", async () => {
  const broker = new BrowserRequestBroker();
  const connection = new MockConnection();
  const controller = new AbortController();
  broker.attachConnection(connection);

  const resultPromise = broker.request(
    "screenshot",
    { format: "png" },
    { signal: controller.signal }
  );
  const [request] = requestMessages(connection);
  controller.abort();

  await assert.rejects(
    resultPromise,
    (error) =>
      error instanceof BrowserRequestError && error.code === "CANCELLED"
  );
  assert.equal(cancellationMessages(connection).length, 1);
  assert.equal(
    broker.handleResponse(createSuccessResponse(request.id, { dataUrl: "late" })),
    false
  );
});

test("an MCP tool handler reaches the extension through the broker without HTTP", async () => {
  const connection = new MockConnection((message) => {
    if (message.type === "request") {
      queueMicrotask(() => {
        browserRequestBroker.handleResponse(
          createSuccessResponse(message.id, { tabId: 31 })
        );
      });
    }
  });
  browserRequestBroker.attachConnection(connection);

  try {
    const toolResponse = await navigateToUrl({
      url: "https://example.com",
      active: true,
    });
    const result = JSON.parse(toolResponse.content[0].text);

    assert.deepEqual(result, { success: true, tabId: 31 });
    assert.equal(requestMessages(connection)[0].method, "open-tab");
  } finally {
    browserRequestBroker.detachConnection(connection);
  }
});

test("extension response adapter emits validated success and error envelopes", async () => {
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = { OPEN: 1 };

  try {
    const { markRequestCancelled, sendResponse } = await import(
      "../extension/src/utils/connection.js"
    );
    const messages = [];
    const socket = {
      readyState: 1,
      send(message) {
        messages.push(JSON.parse(message));
      },
    };

    assert.equal(
      sendResponse(socket, "open-tab-result", "req_success", {
        success: true,
        tabId: 7,
      }),
      true
    );
    assert.equal(
      sendResponse(socket, "tab-click-result", "req_failure", {
        success: false,
        error: "Element not found for selector #missing",
      }),
      true
    );

    const success = safeParseExtensionMessage(messages[0]);
    const failure = safeParseExtensionMessage(messages[1]);
    assert.equal(success.success, true);
    assert.equal(success.data.ok, true);
    assert.deepEqual(success.data.result, { tabId: 7 });
    assert.equal(failure.success, true);
    assert.equal(failure.data.ok, false);
    assert.equal(failure.data.error.code, "ELEMENT_NOT_FOUND");

    markRequestCancelled("req_cancelled");
    assert.equal(
      sendResponse(socket, "snapshot-result", "req_cancelled", {
        success: true,
        result: "late",
      }),
      false
    );
    assert.equal(messages.length, 2);
  } finally {
    globalThis.WebSocket = originalWebSocket;
  }
});

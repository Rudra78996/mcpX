import assert from "node:assert/strict";
import test from "node:test";

import {
  ExtensionRoutingError,
  MethodRegistry,
} from "../extension/src/routing/method-registry.js";
import { ElementReferenceStore } from "../extension/src/page-agent/element-store.js";
import { assertScriptableTab } from "../extension/src/sessions/page-access.js";
import {
  PAGE_AGENT_PORT_NAME,
  TabSessionManager,
} from "../extension/src/sessions/tab-session-manager.js";

class FakeChromeEvent {
  constructor() {
    this.listeners = [];
  }

  addListener(listener) {
    this.listeners.push(listener);
  }

  emit(...args) {
    for (const listener of this.listeners) {
      listener(...args);
    }
  }
}

class FakePort {
  constructor(tabId) {
    this.name = PAGE_AGENT_PORT_NAME;
    this.sender = { tab: { id: tabId }, frameId: 0 };
    this.onMessage = new FakeChromeEvent();
    this.onDisconnect = new FakeChromeEvent();
    this.sent = [];
    this.disconnected = false;
  }

  postMessage(message) {
    this.sent.push(message);
    if (message.type === "agent-request") {
      queueMicrotask(() => {
        this.onMessage.emit({
          type: "agent-response",
          id: message.id,
          success: true,
          result: { method: message.method, reachable: true },
        });
      });
    }
  }

  disconnect() {
    if (!this.disconnected) {
      this.disconnected = true;
      this.onDisconnect.emit();
    }
  }

  agentMessage(message) {
    this.onMessage.emit(message);
  }
}

function createChrome(tabId = 9) {
  return {
    tabs: {
      async get(requestedTabId) {
        return {
          id: requestedTabId,
          url: "https://example.test/page",
          title: "Example",
        };
      },
      async query() {
        return [{ id: tabId, url: "https://example.test/page" }];
      },
    },
    scripting: {
      calls: [],
      async executeScript(details) {
        this.calls.push(details);
      },
    },
  };
}

test("method registry dispatches service-worker routes and rejects duplicates", async () => {
  const registry = new MethodRegistry();
  const requests = [];
  registry.register("tabs.open", {
    group: "tabs",
    target: "service-worker",
    handler: async (request) => {
      requests.push(request);
      return { tabId: 12 };
    },
  });

  assert.deepEqual(await registry.dispatch("tabs.open", { url: "https://example.test" }), {
    tabId: 12,
  });
  assert.deepEqual(requests, [{ url: "https://example.test" }]);
  assert.deepEqual(registry.describe(), [
    { method: "tabs.open", group: "tabs", target: "service-worker" },
  ]);

  assert.throws(
    () =>
      registry.register("tabs.open", {
        group: "tabs",
        target: "service-worker",
        handler() {},
      }),
    (error) => error instanceof ExtensionRoutingError && error.code === "DUPLICATE_ROUTE",
  );
  await assert.rejects(
    registry.dispatch("missing", {}),
    (error) => error.code === "METHOD_NOT_FOUND",
  );
});

test("tab session injects the page agent on demand and reaches it over a port", async () => {
  const chromeApi = createChrome();
  const manager = new TabSessionManager(chromeApi, {
    readyTimeoutMs: 100,
    requestTimeoutMs: 100,
  });
  const port = new FakePort(9);

  chromeApi.scripting.executeScript = async function executeScript(details) {
    this.calls.push(details);
    manager.attachPort(port);
    port.agentMessage({
      type: "agent-ready",
      url: "https://example.test/page",
      title: "Example",
      generation: 1,
    });
  };

  const [result, secondResult] = await Promise.all([
    manager.request(9, "page.ping"),
    manager.request(9, "dom.resolve", { selector: "body" }),
  ]);
  assert.deepEqual(result, { method: "page.ping", reachable: true });
  assert.deepEqual(secondResult, { method: "dom.resolve", reachable: true });
  assert.equal(manager.has(9), true);
  assert.equal(chromeApi.scripting.calls.length, 1);
  assert.deepEqual(chromeApi.scripting.calls[0], {
    target: { tabId: 9, frameIds: [0] },
    files: ["src/page-agent.js"],
    world: "ISOLATED",
    injectImmediately: true,
  });
});

test("navigation and tab closure clear sessions and advance page generations", async () => {
  const chromeApi = createChrome();
  const manager = new TabSessionManager(chromeApi);
  const port = new FakePort(9);
  manager.attachPort(port);
  port.agentMessage({ type: "agent-ready", generation: 1 });

  assert.equal(manager.invalidate(9, "navigation"), true);
  assert.equal(manager.has(9), false);
  assert.equal(manager.generationFor(9), 2);
  assert.equal(port.disconnected, true);

  const replacement = new FakePort(9);
  manager.attachPort(replacement);
  replacement.agentMessage({ type: "agent-ready", generation: 2 });
  assert.equal(manager.remove(9), true);
  assert.equal(manager.size, 0);
  assert.equal(manager.generationFor(9), 1);
});

test("same-document navigation lets an in-flight interaction report its result before invalidating refs", async () => {
  const chromeApi = createChrome();
  const manager = new TabSessionManager(chromeApi, {
    readyTimeoutMs: 100,
    requestTimeoutMs: 100,
  });
  const port = new FakePort(9);
  port.postMessage = function postMessage(message) {
    this.sent.push(message);
  };
  manager.attachPort(port);
  port.agentMessage({ type: "agent-ready", generation: 1 });

  const interaction = manager.request(9, "dom.click", {
    ref: "e_document.1_1",
  });
  await new Promise((resolve) => setImmediate(resolve));
  const request = port.sent.find(
    (message) => message.type === "agent-request"
  );
  assert.ok(request?.id);

  assert.equal(
    manager.invalidateSameDocument(9, "same-document navigation"),
    true
  );
  assert.equal(
    port.sent.some((message) => message.type === "agent-invalidate"),
    false
  );

  port.agentMessage({
    type: "agent-response",
    id: request.id,
    success: true,
    result: {
      action: "click",
      beforeUrl: "https://example.test/page",
      afterUrl: "https://example.test/next",
      navigated: true,
    },
  });

  assert.equal((await interaction).navigated, true);
  assert.equal(manager.has(9), true);
  assert.equal(manager.generationFor(9), 2);
  assert.equal(
    port.sent.some((message) => message.type === "agent-invalidate"),
    true
  );
});

test("external cancellation aborts the matching page-agent request", async () => {
  const chromeApi = createChrome();
  const manager = new TabSessionManager(chromeApi, {
    readyTimeoutMs: 100,
    requestTimeoutMs: 1_000,
  });
  const port = new FakePort(9);
  port.postMessage = function postMessage(message) {
    this.sent.push(message);
  };
  manager.attachPort(port);
  port.agentMessage({ type: "agent-ready", generation: 1 });

  const pendingWait = manager.request(
    9,
    "dom.wait",
    { type: "time", durationMs: 500 },
    1_000,
    "req_wait_cancel",
  );
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(manager.cancelExternal("req_wait_cancel"), true);
  await assert.rejects(
    pendingWait,
    (error) => error.code === "CANCELLED",
  );
  assert.equal(
    port.sent.some(
      (message) =>
        message.type === "agent-cancel" &&
        message.id ===
          port.sent.find((candidate) => candidate.type === "agent-request").id,
    ),
    true,
  );
  assert.equal(manager.cancelExternal("req_wait_cancel"), false);
});

test("navigation waits survive old page-agent disconnection and resolve from the tab URL event", async () => {
  const chromeApi = createChrome();
  const manager = new TabSessionManager(chromeApi, {
    readyTimeoutMs: 100,
    requestTimeoutMs: 1_000,
  });
  const port = new FakePort(9);
  port.postMessage = function postMessage(message) {
    this.sent.push(message);
  };
  manager.attachPort(port);
  port.agentMessage({
    type: "agent-ready",
    url: "https://example.test/page",
    generation: 1,
  });

  const navigationWait = manager.request(
    9,
    "dom.wait",
    {
      type: "navigation",
      fromUrl: "https://example.test/page",
      url: "/next",
    },
    1_000,
    "req_navigation",
  );
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(manager.invalidate(9, "navigation"), true);
  port.disconnect();
  assert.equal(manager.handleNavigation(9, "https://example.test/next"), 1);
  const result = await navigationWait;
  assert.equal(result.url, "https://example.test/next");
  assert.equal(result.fromUrl, "https://example.test/page");
  assert.equal(manager.has(9), false);
});

test("a reconnecting page agent restores a session after service-worker restart", async () => {
  const chromeApi = createChrome();
  const restartedManager = new TabSessionManager(chromeApi, {
    readyTimeoutMs: 100,
    requestTimeoutMs: 100,
  });
  const reconnectingPort = new FakePort(9);

  restartedManager.attachPort(reconnectingPort);
  reconnectingPort.agentMessage({
    type: "agent-ready",
    url: "https://example.test/page",
    generation: 1,
  });

  const result = await restartedManager.request(9, "page.ping");
  assert.equal(result.reachable, true);
  assert.equal(chromeApi.scripting.calls.length, 0);
});

test("element references are invalid after a document generation changes", () => {
  const element = { tagName: "BUTTON", isConnected: true };
  const store = new ElementReferenceStore({
    querySelector(selector) {
      return selector === "#save" ? element : null;
    },
  });

  const { ref } = store.resolve("#save");
  const firstGeneration = store.generation;
  assert.equal(store.get(ref), element);
  assert.equal(store.size, 1);
  assert.notEqual(store.invalidate(), firstGeneration);
  assert.throws(
    () => store.get(ref),
    (error) => error.code === "ELEMENT_NOT_FOUND",
  );
});

test("protected Chrome pages are rejected before page-agent injection", () => {
  for (const url of [
    "chrome://settings/",
    "chrome-extension://abc/popup.html",
    "https://chromewebstore.google.com/detail/example/id",
    "file:///tmp/example.html",
  ]) {
    assert.throws(
      () => assertScriptableTab({ id: 3, url }),
      (error) => error.code === "RESTRICTED_PAGE",
      url,
    );
  }

  assert.equal(
    assertScriptableTab({ id: 3, url: "https://example.test" }).id,
    3,
  );
});

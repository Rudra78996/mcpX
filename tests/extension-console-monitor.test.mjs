import assert from "node:assert/strict";
import test from "node:test";

import { ConsoleMonitorHandler } from "../extension/src/handlers/console-monitor.js";

function createStorage(initial = {}) {
  const state = structuredClone(initial);
  return {
    state,
    async get(key) {
      return { [key]: structuredClone(state[key]) };
    },
    async set(values) {
      Object.assign(state, structuredClone(values));
    },
  };
}

function createChrome({
  storage = createStorage(),
  initiallyAttached = false,
} = {}) {
  const calls = [];
  let attached = initiallyAttached;
  const tab = {
    id: 7,
    windowId: 2,
    url: "https://fixture.test/",
    title: "Fixture",
  };
  const chromeApi = {
    runtime: { lastError: null },
    storage: { session: storage },
    tabs: {
      async query() {
        return [tab];
      },
      async get(tabId) {
        if (tabId !== tab.id) throw new Error("No tab");
        return { ...tab };
      },
    },
    debugger: {
      getTargets(callback) {
        calls.push({ operation: "getTargets" });
        callback([{ tabId: tab.id, attached }]);
      },
      attach(target, version, callback) {
        calls.push({ operation: "attach", target, version });
        attached = true;
        callback();
      },
      detach(target, callback) {
        calls.push({ operation: "detach", target });
        attached = false;
        callback();
      },
      sendCommand(target, method, params, callback) {
        calls.push({ operation: "command", target, method, params });
        callback({});
      },
    },
  };
  return {
    calls,
    chromeApi,
    storage,
    setAttached(value) {
      attached = value;
    },
  };
}

function consoleEvent(type, value, timestamp = Date.now()) {
  return {
    type,
    timestamp,
    args: [{ type: "string", value }],
    stackTrace: {
      callFrames: [
        {
          functionName: "emit",
          url: "https://fixture.test/app.js",
          lineNumber: 10,
          columnNumber: 4,
        },
      ],
    },
  };
}

test("monitoring is explicit and captures every console level with filters", async () => {
  const runtime = createChrome();
  const handler = new ConsoleMonitorHandler(runtime.chromeApi);

  await assert.rejects(
    handler.read({ tabId: 7 }),
    (error) =>
      error.code === "INVALID_REQUEST" &&
      error.details.reason === "monitoring-not-started",
  );

  const started = await handler.start({ tabId: 7, maxEntries: 25 });
  assert.equal(started.monitoring, true);
  assert.equal(started.maxEntries, 25);
  assert.match(started.limitation, /after console-start/);
  assert.deepEqual(
    runtime.calls
      .filter((call) => call.operation === "command")
      .map((call) => call.method),
    ["Runtime.enable", "Log.enable"],
  );

  const base = Date.now();
  for (const [index, level] of [
    "log",
    "info",
    "warning",
    "error",
    "debug",
  ].entries()) {
    assert.equal(
      handler.handleEvent(
        { tabId: 7 },
        "Runtime.consoleAPICalled",
        consoleEvent(level, `fixture-${level}`, base + index),
      ),
      true,
    );
  }

  const all = await handler.read({ tabId: 7 });
  assert.deepEqual(
    all.logs.map((entry) => entry.level),
    ["log", "info", "warn", "error", "debug"],
  );
  assert.equal(all.logs.every((entry) => entry.source === "console-api"), true);
  assert.equal(all.logs[0].url, "https://fixture.test/app.js");
  assert.equal(all.logs[0].lineNumber, 10);

  const filtered = await handler.read({
    tabId: 7,
    levels: ["warn", "error"],
    sources: ["console-api"],
    since: base + 2,
    text: "fixture",
    limit: 1,
  });
  assert.equal(filtered.count, 1);
  assert.equal(filtered.logs[0].level, "error");
});

test("runtime exceptions and unhandled rejections have distinct sources", async () => {
  const runtime = createChrome();
  const handler = new ConsoleMonitorHandler(runtime.chromeApi);
  await handler.start({ tabId: 7 });

  handler.handleEvent({ tabId: 7 }, "Runtime.exceptionThrown", {
    timestamp: Date.now(),
    exceptionDetails: {
      text: "Uncaught",
      exception: { description: "Error: MCPX_FIXTURE_THROWN" },
      url: "https://fixture.test/app.js",
      lineNumber: 30,
    },
  });
  handler.handleEvent({ tabId: 7 }, "Runtime.exceptionThrown", {
    timestamp: Date.now(),
    exceptionDetails: {
      text: "Uncaught (in promise)",
      exception: {
        description: "Error: MCPX_FIXTURE_REJECTION",
      },
    },
  });
  handler.handleEvent({ tabId: 7 }, "Log.entryAdded", {
    entry: {
      level: "warning",
      text: "MCPX_BROWSER_WARNING",
      timestamp: Date.now(),
    },
  });

  const result = await handler.read({ tabId: 7 });
  assert.deepEqual(
    result.logs.map((entry) => entry.source),
    ["runtime-exception", "unhandled-rejection", "browser-log"],
  );
  assert.deepEqual(
    result.logs.map((entry) => entry.level),
    ["error", "error", "warn"],
  );
});

test("bounded storage, clear, stop, navigation, and tab cleanup are deterministic", async () => {
  const runtime = createChrome();
  const handler = new ConsoleMonitorHandler(runtime.chromeApi);
  await handler.start({ tabId: 7, maxEntries: 10 });
  handler.handleNavigation(7, "https://fixture.test/reloaded");

  for (let index = 0; index < 12; index += 1) {
    handler.handleEvent(
      { tabId: 7 },
      "Runtime.consoleAPICalled",
      consoleEvent("log", `entry-${index}`),
    );
  }
  const bounded = await handler.read({ tabId: 7, limit: 100 });
  assert.equal(bounded.url, "https://fixture.test/reloaded");
  assert.equal(bounded.totalStored, 10);
  assert.equal(bounded.dropped, 2);
  assert.equal(bounded.logs[0].text, "entry-2");

  const cleared = await handler.clear({ tabId: 7 });
  assert.equal(cleared.cleared, 10);
  assert.equal((await handler.read({ tabId: 7 })).totalStored, 0);

  handler.handleEvent(
    { tabId: 7 },
    "Runtime.consoleAPICalled",
    consoleEvent("log", "preserved-after-stop"),
  );
  const stopped = await handler.stop({ tabId: 7, clear: false });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.cleared, 0);
  assert.equal((await handler.read({ tabId: 7 })).logs.length, 1);
  assert.equal(runtime.calls.at(-1).operation, "detach");

  await handler.start({ tabId: 7 });
  const closed = await handler.stopTab(7, { reason: "tab-closed" });
  assert.equal(closed.reason, "tab-closed");
  await assert.rejects(handler.read({ tabId: 7 }), /has not been started/);
});

test("an existing debugger reports a conflict without detaching it", async () => {
  const runtime = createChrome({ initiallyAttached: true });
  const handler = new ConsoleMonitorHandler(runtime.chromeApi);
  await assert.rejects(
    handler.start({ tabId: 7 }),
    (error) =>
      error.code === "DEBUGGER_UNAVAILABLE" &&
      error.details.reason === "debugger-conflict",
  );
  assert.equal(
    runtime.calls.some((call) => call.operation === "detach"),
    false,
  );
  assert.equal(handler.ownedDebuggerTabs.size, 0);
});

test("service-worker reconstruction restores monitor state and debugger ownership", async () => {
  const storage = createStorage();
  const firstRuntime = createChrome({ storage });
  const first = new ConsoleMonitorHandler(firstRuntime.chromeApi);
  await first.start({ tabId: 7 });
  first.handleEvent(
    { tabId: 7 },
    "Runtime.consoleAPICalled",
    consoleEvent("info", "survives-worker-restart"),
  );
  await first.persist();

  const secondRuntime = createChrome({
    storage,
    initiallyAttached: true,
  });
  const second = new ConsoleMonitorHandler(secondRuntime.chromeApi);
  const restored = await second.restore();
  assert.equal(restored.restored, 1);
  assert.equal(second.ownedDebuggerTabs.has(7), true);
  assert.equal(
    secondRuntime.calls.some((call) => call.operation === "attach"),
    false,
  );
  assert.equal(
    (await second.read({ tabId: 7, text: "survives" })).count,
    1,
  );
});

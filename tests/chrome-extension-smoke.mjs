#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  access,
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { browserRequestBroker } from "../server/dist/browser-runtime.js";
import { createServer as createMcpServer } from "../server/dist/mcp.js";
import { createBrowserControlServer } from "../server/dist/server.js";
import { startFixtureServers } from "../fixture/server.mjs";

const PAIRING_TOKEN = "phase-4-chrome-smoke-pairing-token";
const HEARTBEAT_IDLE_MS = 52_000;
const DISCONNECT_AFTER_MS = 55_000;
const STARTUP_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 200;

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const extensionDirectory = path.join(repositoryRoot, "extension", "dist");

async function resolveChromeBinary() {
  if (process.env.MCPX_CHROME_BIN) {
    return process.env.MCPX_CHROME_BIN;
  }

  const playwrightCache = path.join(
    homedir(),
    ".cache",
    "ms-playwright"
  );
  try {
    const versions = (await readdir(playwrightCache, {
      withFileTypes: true,
    }))
      .filter(
        (entry) => entry.isDirectory() && entry.name.startsWith("chromium-")
      )
      .map((entry) => entry.name)
      .sort()
      .reverse();

    for (const version of versions) {
      for (const relativeBinary of [
        ["chrome-linux64", "chrome"],
        ["chrome-linux", "chrome"],
      ]) {
        const candidate = path.join(
          playwrightCache,
          version,
          ...relativeBinary
        );
        try {
          await access(candidate);
          return candidate;
        } catch {
          // Try the next locally installed browser.
        }
      }
    }
  } catch {
    // Playwright is optional; fall back to Chrome on PATH.
  }

  return "google-chrome";
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitFor(check, description, timeoutMs = STARTUP_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(POLL_INTERVAL_MS);
  }

  const detail = lastError instanceof Error ? `: ${lastError.message}` : "";
  throw new Error(`Timed out waiting for ${description}${detail}`);
}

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
  await new Promise((resolve) => runtime.webSocketServer.close(resolve));
  if (runtime.server.listening) {
    await new Promise((resolve, reject) => {
      runtime.server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

function runtimePort(runtime) {
  const address = runtime.server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

function waitForDevToolsEndpoint(chrome) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          `Chrome did not expose a DevTools endpoint. Output:\n${output}`
        )
      );
    }, STARTUP_TIMEOUT_MS);

    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(
        /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//
      );
      if (match) {
        cleanup();
        resolve(`http://127.0.0.1:${match[1]}`);
      }
    };
    const onExit = (code) => {
      cleanup();
      reject(
        new Error(`Chrome exited before startup with code ${code}:\n${output}`)
      );
    };
    const cleanup = () => {
      clearTimeout(timeout);
      chrome.stderr.off("data", onData);
      chrome.off("exit", onExit);
    };

    chrome.stderr.on("data", onData);
    chrome.once("exit", onExit);
  });
}

async function devToolsTargets(endpoint) {
  const response = await fetch(`${endpoint}/json/list`);
  if (!response.ok) {
    throw new Error(`DevTools target request failed with ${response.status}`);
  }
  return response.json();
}

async function evaluateTarget(target, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    const id = 1;
    const timeout = setTimeout(() => {
      socket.terminate();
      reject(new Error("DevTools evaluation timed out"));
    }, STARTUP_TIMEOUT_MS);

    socket.once("open", () => {
      socket.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: {
            expression,
            returnByValue: true,
            awaitPromise: true,
          },
        })
      );
    });
    socket.on("message", (rawMessage) => {
      const message = JSON.parse(rawMessage.toString());
      if (message.id !== id) return;
      clearTimeout(timeout);
      socket.close();
      if (message.error) {
        reject(new Error(message.error.message));
        return;
      }
      if (message.result?.exceptionDetails) {
        reject(
          new Error(
            message.result.exceptionDetails.exception?.description ||
              "DevTools evaluation failed"
          )
        );
        return;
      }
      resolve(message.result?.result?.value);
    });
    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

async function prepareSmokeExtension(sourceDirectory, targetDirectory, port) {
  await cp(sourceDirectory, targetDirectory, { recursive: true });
  const backgroundPath = path.join(
    targetDirectory,
    "src",
    "background.js"
  );
  const productionBundle = await readFile(backgroundPath, "utf8");
  const bootstrapStart = `
(async () => {
`;
  const bootstrapEnd = `
  const smokeConnectionManager = extensionManager.connectionManager;
  globalThis.__MCPX_PENDING_PAGE_REQUESTS__ = () =>
    [...extensionManager.tabSessionManager.sessions.values()]
      .reduce((count, session) => count + session.pending.size, 0);
  globalThis.__MCPX_SCHEDULE_DISCONNECT__ = () =>
    setTimeout(
      () => smokeConnectionManager.disconnect(),
      ${DISCONNECT_AFTER_MS}
    );
  let pageAgentSmokeStarted = false;
  const waitForTabComplete = async (tabId) => {
    if ((await chrome.tabs.get(tabId)).status === "complete") return;
    await new Promise(async (resolve) => {
      const listener = (updatedTabId, changeInfo) => {
        if (updatedTabId === tabId && changeInfo.status === "complete") {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      if ((await chrome.tabs.get(tabId)).status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    });
  };
  const runPageAgentSmoke = async () => {
    if (pageAgentSmokeStarted) return;
    pageAgentSmokeStarted = true;
    const tab = await chrome.tabs.create({
      url: "http://127.0.0.1:${port}/ws-status",
      active: true,
    });
    if (tab.status !== "complete") {
      await waitForTabComplete(tab.id);
    }
    const ping = await extensionManager.tabSessionManager.request(
      tab.id,
      "page.ping"
    );
    const resolved = await extensionManager.tabSessionManager.request(
      tab.id,
      "dom.resolve",
      { selector: "body" }
    );
    globalThis.__MCPX_CHROME_SMOKE_RESULT__ = {
      tabId: tab.id,
      ping,
      resolved,
    };
  };
  const attemptAutomaticPairing = async () => {
    if (!smokeConnectionManager.configuration.pairingToken) {
      await smokeConnectionManager.pairAutomatically({ port: ${port} });
    }
    if (smokeConnectionManager.getStatusSnapshot().status === "Connected") {
      await runPageAgentSmoke();
      return;
    }
    setTimeout(attemptAutomaticPairing, 1_000);
  };
  setTimeout(attemptAutomaticPairing, 250);
})().catch((error) => {
  globalThis.__MCPX_CHROME_SMOKE_ERROR__ =
    error instanceof Error ? error.message : String(error);
  console.error("mcpX Chrome smoke bootstrap failed", error);
});
`;
  await writeFile(
    backgroundPath,
    `${bootstrapStart}\n${productionBundle}\n${bootstrapEnd}`,
    "utf8"
  );
}

async function serverStatus(port) {
  const response = await fetch(`http://127.0.0.1:${port}/ws-status`);
  assert.equal(response.ok, true);
  return response.json();
}

async function stopChrome(chrome) {
  if (chrome.exitCode !== null || chrome.signalCode !== null) return;
  chrome.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => chrome.once("exit", resolve)),
    delay(3_000).then(() => chrome.kill("SIGKILL")),
  ]);
}

async function callMcpTool(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content.find((content) => content.type === "text");
  return {
    result,
    data: text ? JSON.parse(text.text) : null,
  };
}

const runtimeOptions = {
  pairingToken: PAIRING_TOKEN,
  broker: browserRequestBroker,
};
const runtime = createBrowserControlServer(runtimeOptions);
let fixtureRuntime;
const profileDirectory = await mkdtemp(
  path.join(tmpdir(), "mcpx-chrome-smoke-")
);
const smokeExtensionDirectory = path.join(
  profileDirectory,
  "unpacked-extension"
);
let chrome;
let mcpClient;
let mcpServer;

try {
  fixtureRuntime = await startFixtureServers({
    port: 0,
    crossOriginPort: 0,
  });
  await listen(runtime);
  const port = runtimePort(runtime);
  const chromeBinary = await resolveChromeBinary();
  await prepareSmokeExtension(
    extensionDirectory,
    smokeExtensionDirectory,
    port
  );

  chrome = spawn(
    chromeBinary,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDirectory}`,
      `--disable-extensions-except=${smokeExtensionDirectory}`,
      `--load-extension=${smokeExtensionDirectory}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );
  console.log(`Chrome smoke binary: ${chromeBinary}`);

  const endpoint = await waitForDevToolsEndpoint(chrome);
  const serviceWorker = await waitFor(async () => {
    const targets = await devToolsTargets(endpoint);
    return targets.find(
      (target) =>
        target.type === "service_worker" &&
        target.url.startsWith("chrome-extension://") &&
        target.url.endsWith("/src/background.js")
    );
  }, "the extension service worker");
  const extensionId = new URL(serviceWorker.url).hostname;
  runtimeOptions.extensionId = extensionId;

  await waitFor(async () => {
    const status = await serverStatus(port);
    return status.authenticated;
  }, "an authenticated extension connection");

  mcpServer = await createMcpServer();
  mcpClient = new Client({
    name: "mcpx-phase-7-journey",
    version: "1.0.0",
  });
  const [mcpClientTransport, mcpServerTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    mcpServer.connect(mcpServerTransport),
    mcpClient.connect(mcpClientTransport),
  ]);

  const pageAgentResult = await waitFor(async () => {
    const targets = await devToolsTargets(endpoint);
    const currentWorker = targets.find(
      (target) =>
        target.type === "service_worker" &&
        target.url === `chrome-extension://${extensionId}/src/background.js`
    );
    if (!currentWorker) return false;
    const smokeState = await evaluateTarget(
      currentWorker,
      `({
        result: globalThis.__MCPX_CHROME_SMOKE_RESULT__ || null,
        error: globalThis.__MCPX_CHROME_SMOKE_ERROR__ || null
      })`
    );
    if (smokeState?.error) {
      throw new Error(smokeState.error);
    }
    return smokeState?.result || false;
  }, "the real page-agent injection and port response");
  assert.equal(
    pageAgentResult.ping.url,
    `http://127.0.0.1:${port}/ws-status`
  );
  assert.equal(pageAgentResult.resolved.tag, "body");

  const semanticSnapshot = await runtime.broker.request("snapshot", {
    tabId: pageAgentResult.tabId,
    maxElements: 25,
    maxTextLength: 120,
  });
  assert.equal(semanticSnapshot.url, `http://127.0.0.1:${port}/ws-status`);
  assert.equal(typeof semanticSnapshot.generation, "string");
  assert.equal(Array.isArray(semanticSnapshot.elements), true);
  assert.equal("html" in semanticSnapshot, false);
  const resolvedBody = await runtime.broker.request("resolve-element", {
    tabId: pageAgentResult.tabId,
    selector: "body",
  });
  assert.equal(resolvedBody.tag, "body");
  assert.equal(
    (
      await runtime.broker.request("resolve-element", {
        tabId: pageAgentResult.tabId,
        ref: resolvedBody.ref,
      })
    ).ref,
    resolvedBody.ref
  );

  const listedBefore = await runtime.broker.request("tabs-list", {});
  assert.equal(Array.isArray(listedBefore.tabs), true);
  assert.equal(
    listedBefore.tabs.some((tab) => tab.id === pageAgentResult.tabId),
    true
  );
  const currentBefore = await runtime.broker.request("tab-current", {});
  assert.equal(currentBefore.tab.id, pageAgentResult.tabId);

  const opened = await runtime.broker.request("open-tab", {
    url: `http://127.0.0.1:${port}/health`,
    active: false,
  });
  assert.equal(opened.tabId, opened.tab.id);
  assert.equal(opened.tab.active, false);
  assert.equal(opened.tab.url, `http://127.0.0.1:${port}/health`);

  const activated = await runtime.broker.request("tab-activate", {
    tabId: opened.tabId,
    focusWindow: false,
  });
  assert.equal(activated.tab.active, true);
  assert.equal(
    (await runtime.broker.request("tab-current", {})).tab.id,
    opened.tabId
  );

  const navigated = await runtime.broker.request("tab-navigate", {
    tabId: opened.tabId,
    url: `http://127.0.0.1:${port}/ws-status`,
  });
  assert.equal(navigated.previousUrl, `http://127.0.0.1:${port}/health`);
  assert.equal(navigated.tab.url, `http://127.0.0.1:${port}/ws-status`);

  await assert.rejects(
    runtime.broker.request("open-tab", {
      url: "chrome://settings/",
      active: true,
    }),
    (error) => error.code === "RESTRICTED_PAGE"
  );

  const closed = await runtime.broker.request("close-tab", {
    tabId: opened.tabId,
  });
  assert.equal(closed.closed, true);
  assert.equal(closed.tab.id, opened.tabId);
  assert.equal(
    (await runtime.broker.request("tabs-list", {})).tabs.some(
      (tab) => tab.id === opened.tabId
    ),
    false
  );

  await runtime.broker.request("tab-navigate", {
    tabId: pageAgentResult.tabId,
    url: `http://127.0.0.1:${port}/health`,
  });
  await assert.rejects(
    runtime.broker.request("resolve-element", {
      tabId: pageAgentResult.tabId,
      ref: resolvedBody.ref,
    }),
    (error) => error.code === "ELEMENT_NOT_FOUND"
  );

  const fixtureTab = await runtime.broker.request("open-tab", {
    url: fixtureRuntime.url,
    active: true,
  });
  const fixtureSnapshot = await runtime.broker.request("snapshot", {
    tabId: fixtureTab.tabId,
    maxElements: 200,
  });
  const actionButton = fixtureSnapshot.elements.find(
    (element) => element.testId === "action-button"
  );
  assert.ok(actionButton?.ref);

  const singleClick = await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    ref: actionButton.ref,
  });
  assert.equal(singleClick.clickCount, 1);
  const singleClickOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "action-output",
  });
  assert.match(singleClickOutput.text || singleClickOutput.name, /count=1/);

  const hover = await runtime.broker.request("hover", {
    tabId: fixtureTab.tabId,
    testId: "hover-target",
  });
  assert.equal(hover.action, "hover");
  const hoverOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "action-output",
  });
  assert.match(hoverOutput.text || hoverOutput.name, /hover=entered/);

  const doubleClick = await runtime.broker.request("double-click", {
    tabId: fixtureTab.tabId,
    testId: "action-button",
  });
  assert.equal(doubleClick.clickCount, 2);
  const doubleClickOutput = await runtime.broker.request(
    "resolve-element",
    {
      tabId: fixtureTab.tabId,
      testId: "action-output",
    }
  );
  assert.match(doubleClickOutput.text || doubleClickOutput.name, /count=3/);

  const typedControlled = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "controlled-input",
    text: "Ada🙂",
    mode: "replace",
    delay: 2,
    timeoutMs: 10_000,
  });
  assert.equal(typedControlled.value, "Ada🙂");
  assert.equal(typedControlled.textLength, 4);
  let formOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "controlled-output",
  });
  assert.match(formOutput.text || formOutput.name, /controlled=Ada🙂/);
  assert.match(formOutput.text || formOutput.name, /inputs=4/);
  assert.match(formOutput.text || formOutput.name, /changes=1/);

  const selectAll = await runtime.broker.request("press-key", {
    tabId: fixtureTab.tabId,
    testId: "controlled-input",
    key: "a",
    modifiers: { ctrl: true },
  });
  assert.equal(selectAll.defaultAction, "select-all");
  assert.deepEqual(selectAll.selection, { start: 0, end: 5 });

  const selectionReplacement = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "controlled-input",
    text: "Grace",
    mode: "insert",
  });
  assert.equal(selectionReplacement.value, "Grace");
  const appendedControlled = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "controlled-input",
    text: " Hopper",
    mode: "append",
  });
  assert.equal(appendedControlled.value, "Grace Hopper");

  const multiline = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "notes-textarea",
    text: "line one\nline two",
    mode: "replace",
  });
  assert.equal(multiline.value, "line one\nline two");

  const editable = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "editable",
    text: "Unicode नमस्ते",
    mode: "replace",
  });
  assert.equal(editable.value, "Unicode नमस्ते");

  await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "name-input",
    text: "Form User",
    mode: "replace",
  });
  const submit = await runtime.broker.request("press-key", {
    tabId: fixtureTab.tabId,
    testId: "name-input",
    key: "Enter",
    modifiers: {},
  });
  assert.equal(submit.defaultAction, "submit-form");
  formOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "controlled-output",
  });
  assert.match(formOutput.text || formOutput.name, /notes=17 chars/);
  assert.match(
    formOutput.text || formOutput.name,
    /editable=Unicode नमस्ते/,
  );
  assert.match(formOutput.text || formOutput.name, /submitted=Form User/);

  await assert.rejects(
    runtime.broker.request("press-key", {
      tabId: fixtureTab.tabId,
      testId: "name-input",
      key: "l",
      modifiers: { ctrl: true },
    }),
    (error) =>
      error.code === "UNSUPPORTED_OPERATION" &&
      error.details?.reason === "browser-shortcut"
  );

  const clearedControlled = await runtime.broker.request("type-text", {
    tabId: fixtureTab.tabId,
    testId: "controlled-input",
    text: "",
    mode: "clear",
  });
  assert.equal(clearedControlled.value, "");

  const pageTop = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    direction: "top",
    distance: 0,
  });
  assert.equal(pageTop.after.y, 0);
  const pageDown = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    direction: "down",
    distance: 200,
  });
  assert.equal(pageDown.actual.y, 200);
  const pageUp = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    direction: "up",
    distance: 75,
  });
  assert.equal(pageUp.actual.y, -75);

  const nestedBottom = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    testId: "nested-scroll",
    direction: "bottom",
    distance: 0,
  });
  assert.equal(nestedBottom.target, "element");
  assert.ok(nestedBottom.after.y > nestedBottom.before.y);
  assert.equal(nestedBottom.after.y, nestedBottom.after.maxY);
  const nestedTop = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    testId: "nested-scroll",
    direction: "top",
    distance: 0,
  });
  assert.equal(nestedTop.after.y, 0);

  const bottomIntoView = await runtime.broker.request("scroll", {
    tabId: fixtureTab.tabId,
    testId: "page-bottom-target",
    direction: "into-view",
    distance: 0,
  });
  assert.equal(bottomIntoView.direction, "into-view");
  assert.ok(bottomIntoView.after.bounds.y >= 0);

  await assert.rejects(
    runtime.broker.request("scroll", {
      tabId: fixtureTab.tabId,
      direction: "down",
      distance: -1,
    }),
    (error) => error.code === "INVALID_REQUEST"
  );

  const boundedTimeWait = await runtime.broker.request("wait", {
    tabId: fixtureTab.tabId,
    type: "time",
    durationMs: 40,
    timeoutMs: 500,
  });
  assert.equal(boundedTimeWait.type, "time");
  assert.ok(boundedTimeWait.elapsedMs >= 30);
  assert.ok(boundedTimeWait.elapsedMs < 500);

  await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "reset-delay",
  });
  const delayedControl = await runtime.broker.request("wait", {
    tabId: fixtureTab.tabId,
    type: "element",
    testId: "delayed-button",
    state: "visible",
    pollIntervalMs: 25,
    timeoutMs: 2_000,
  });
  assert.equal(delayedControl.element.testId, "delayed-button");

  await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "start-visibility-transition",
  });
  const visibilityTransition = await runtime.broker.request("wait", {
    tabId: fixtureTab.tabId,
    type: "element",
    testId: "visibility-target",
    state: "visible",
    pollIntervalMs: 20,
    timeoutMs: 1_000,
  });
  assert.equal(visibilityTransition.state, "visible");

  const waitTimeoutStartedAt = Date.now();
  await assert.rejects(
    runtime.broker.request("wait", {
      tabId: fixtureTab.tabId,
      type: "element",
      testId: "never-created",
      state: "attached",
      pollIntervalMs: 20,
      timeoutMs: 120,
    }),
    (error) => error.code === "TIMEOUT"
  );
  assert.ok(Date.now() - waitTimeoutStartedAt < 500);

  const waitController = new AbortController();
  const cancelledWait = runtime.broker.request(
    "wait",
    {
      tabId: fixtureTab.tabId,
      type: "time",
      durationMs: 5_000,
      timeoutMs: 6_000,
    },
    { signal: waitController.signal }
  );
  await delay(50);
  waitController.abort();
  await assert.rejects(
    cancelledWait,
    (error) => error.code === "CANCELLED"
  );
  await delay(50);
  const currentWorkerTargets = await devToolsTargets(endpoint);
  const currentWorker = currentWorkerTargets.find(
    (target) =>
      target.type === "service_worker" &&
      target.url === `chrome-extension://${extensionId}/src/background.js`
  );
  assert.ok(currentWorker);
  assert.equal(
    await evaluateTarget(
      currentWorker,
      `globalThis.__MCPX_PENDING_PAGE_REQUESTS__()`
    ),
    0
  );

  const screenshotDecoy = await runtime.broker.request("open-tab", {
    url: `http://127.0.0.1:${port}/health`,
    active: true,
  });
  assert.equal(
    (await runtime.broker.request("tab-current", {})).tab.id,
    screenshotDecoy.tabId
  );

  const viewportPng = await runtime.broker.request("screenshot", {
    tabId: fixtureTab.tabId,
    format: "png",
    fullPage: false,
    maxBytes: 15_000_000,
    maxPixels: 100_000_000,
    timeoutMs: 20_000,
  });
  assert.equal(viewportPng.tabId, fixtureTab.tabId);
  assert.notEqual(viewportPng.tabId, screenshotDecoy.tabId);
  assert.match(viewportPng.url, /^http:\/\/127\.0\.0\.1:/);
  assert.equal(viewportPng.mimeType, "image/png");
  assert.ok(viewportPng.width >= viewportPng.viewport.width);
  assert.ok(viewportPng.width - viewportPng.viewport.width <= 32);
  assert.ok(viewportPng.height >= viewportPng.viewport.height);
  assert.ok(viewportPng.height - viewportPng.viewport.height <= 32);
  assert.equal(viewportPng.stateRestored, true);
  assert.deepEqual(
    [...Buffer.from(viewportPng.data, "base64").subarray(0, 4)],
    [0x89, 0x50, 0x4e, 0x47]
  );

  const viewportJpeg = await runtime.broker.request("screenshot", {
    tabId: fixtureTab.tabId,
    format: "jpeg",
    quality: 61,
    fullPage: false,
    timeoutMs: 20_000,
  });
  assert.equal(viewportJpeg.mimeType, "image/jpeg");
  assert.equal(viewportJpeg.quality, 61);
  assert.deepEqual(
    [...Buffer.from(viewportJpeg.data, "base64").subarray(0, 2)],
    [0xff, 0xd8]
  );

  const fullPagePng = await runtime.broker.request("screenshot", {
    tabId: fixtureTab.tabId,
    format: "png",
    fullPage: true,
    maxBytes: 15_000_000,
    maxPixels: 100_000_000,
    timeoutMs: 20_000,
  });
  assert.equal(fullPagePng.tabId, fixtureTab.tabId);
  assert.equal(fullPagePng.fullPage, true);
  assert.ok(fullPagePng.height > fullPagePng.viewport.height);
  assert.ok(fullPagePng.height >= fullPagePng.content.height);
  assert.deepEqual(fullPagePng.scrollAfter, fullPagePng.scrollBefore);
  assert.equal(fullPagePng.stateRestored, true);

  await assert.rejects(
    runtime.broker.request("screenshot", {
      tabId: fixtureTab.tabId,
      format: "png",
      fullPage: true,
      maxPixels: 100,
      timeoutMs: 20_000,
    }),
    (error) =>
      error.code === "IMAGE_TOO_LARGE" &&
      error.details?.reason === "pixel-limit"
  );
  await assert.rejects(
    runtime.broker.request("screenshot", {
      tabId: fixtureTab.tabId,
      format: "png",
      fullPage: false,
      maxBytes: 100,
      timeoutMs: 20_000,
    }),
    (error) =>
      error.code === "IMAGE_TOO_LARGE" &&
      error.details?.reason === "byte-limit"
  );

  const restrictedScreenshotTabId = await evaluateTarget(
    currentWorker,
    `(async () => {
      const tab = await chrome.tabs.create({
        url: "chrome://settings/",
        active: false
      });
      return tab.id;
    })()`
  );
  await assert.rejects(
    runtime.broker.request("screenshot", {
      tabId: restrictedScreenshotTabId,
      format: "png",
    }),
    (error) => error.code === "RESTRICTED_PAGE"
  );
  await evaluateTarget(
    currentWorker,
    `chrome.tabs.remove(${JSON.stringify(restrictedScreenshotTabId)})`
  );
  await runtime.broker.request("close-tab", {
    tabId: screenshotDecoy.tabId,
  });
  await runtime.broker.request("tab-activate", {
    tabId: fixtureTab.tabId,
    focusWindow: false,
  });

  await assert.rejects(
    runtime.broker.request("console-logs", {
      tabId: fixtureTab.tabId,
    }),
    (error) =>
      error.code === "INVALID_REQUEST" &&
      error.details?.reason === "monitoring-not-started"
  );
  const consoleStarted = await runtime.broker.request("console-start", {
    tabId: fixtureTab.tabId,
    maxEntries: 50,
  });
  assert.equal(consoleStarted.monitoring, true);
  assert.match(consoleStarted.limitation, /after console-start/);
  assert.equal(
    (
      await runtime.broker.request("console-logs", {
        tabId: fixtureTab.tabId,
      })
    ).totalStored,
    0
  );

  for (const testId of [
    "console-log",
    "console-info",
    "console-warning",
    "console-error",
    "console-debug",
    "console-throw",
    "console-rejection",
  ]) {
    await runtime.broker.request("tab-click", {
      tabId: fixtureTab.tabId,
      testId,
    });
  }
  await delay(200);
  const consoleEvents = await runtime.broker.request("console-logs", {
    tabId: fixtureTab.tabId,
    limit: 100,
  });
  assert.equal(consoleEvents.monitoring, true);
  for (const token of [
    "MCPX_FIXTURE_LOG",
    "MCPX_FIXTURE_INFO",
    "MCPX_FIXTURE_WARNING",
    "MCPX_FIXTURE_ERROR",
    "MCPX_FIXTURE_DEBUG",
    "MCPX_FIXTURE_THROWN",
    "MCPX_FIXTURE_REJECTION",
  ]) {
    assert.equal(
      consoleEvents.logs.some((entry) => entry.text.includes(token)),
      true,
      token
    );
  }
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    assert.equal(
      consoleEvents.logs.some((entry) => entry.level === level),
      true,
      level
    );
  }
  assert.equal(
    consoleEvents.logs.some(
      (entry) => entry.source === "runtime-exception"
    ),
    true
  );
  assert.equal(
    consoleEvents.logs.some(
      (entry) => entry.source === "unhandled-rejection"
    ),
    true
  );
  const consoleErrorFilter = await runtime.broker.request("console-logs", {
    tabId: fixtureTab.tabId,
    levels: ["error"],
    sources: ["runtime-exception", "unhandled-rejection"],
    text: "MCPX_FIXTURE",
    limit: 10,
  });
  assert.equal(consoleErrorFilter.logs.length >= 2, true);
  assert.equal(
    consoleErrorFilter.logs.every((entry) => entry.level === "error"),
    true
  );

  const sharedDebuggerScreenshot = await runtime.broker.request("screenshot", {
    tabId: fixtureTab.tabId,
    format: "png",
    fullPage: false,
    timeoutMs: 20_000,
  });
  assert.equal(sharedDebuggerScreenshot.tabId, fixtureTab.tabId);
  assert.equal(
    (
      await runtime.broker.request("console-logs", {
        tabId: fixtureTab.tabId,
      })
    ).monitoring,
    true
  );

  const consoleCleared = await runtime.broker.request("console-clear", {
    tabId: fixtureTab.tabId,
  });
  assert.equal(consoleCleared.cleared > 0, true);
  await runtime.broker.request("console-stop", {
    tabId: fixtureTab.tabId,
    clear: true,
  });
  await runtime.broker.request("console-start", {
    tabId: fixtureTab.tabId,
    maxEntries: 10,
  });
  for (let index = 0; index < 12; index += 1) {
    await runtime.broker.request("tab-click", {
      tabId: fixtureTab.tabId,
      testId: "console-log",
    });
  }
  const boundedConsoleEvents = await runtime.broker.request("console-logs", {
    tabId: fixtureTab.tabId,
    limit: 100,
  });
  assert.equal(boundedConsoleEvents.totalStored, 10);
  assert.equal(boundedConsoleEvents.dropped >= 2, true);
  await runtime.broker.request("console-clear", {
    tabId: fixtureTab.tabId,
  });

  for (const [testId, reason] of [
    ["disabled-button", "disabled"],
    ["hidden-button", "hidden"],
  ]) {
    await assert.rejects(
      runtime.broker.request("tab-click", {
        tabId: fixtureTab.tabId,
        testId,
      }),
      (error) =>
        error.code === "ELEMENT_NOT_INTERACTABLE" &&
        error.details?.reason === reason
    );
  }

  await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "shadow-button",
  });
  const shadowOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "shadow-output",
  });
  assert.equal(
    shadowOutput.text || shadowOutput.name,
    "shadow-clicked"
  );

  await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "same-origin-button",
  });
  const sameOriginOutput = await runtime.broker.request("resolve-element", {
    tabId: fixtureTab.tabId,
    testId: "same-origin-output",
  });
  assert.equal(
    sameOriginOutput.text || sameOriginOutput.name,
    "same-origin-clicked"
  );

  const navigationWait = runtime.broker.request("wait", {
    tabId: fixtureTab.tabId,
    type: "navigation",
    fromUrl: fixtureRuntime.url,
    url: "/fixture-route-a",
    pollIntervalMs: 20,
    timeoutMs: 1_000,
  });
  await delay(50);
  const spaClick = await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "spa-route-button",
  });
  assert.equal(spaClick.navigated, true);
  assert.match(spaClick.afterUrl, /fixture-route-a$/);
  const navigationResult = await navigationWait;
  assert.equal(navigationResult.type, "navigation");
  assert.match(navigationResult.url, /fixture-route-a$/);

  const hardNavigationUrl = `${fixtureRuntime.url}/fixture-route-b?hard=1`;
  const hardNavigationWait = runtime.broker.request("wait", {
    tabId: fixtureTab.tabId,
    type: "navigation",
    fromUrl: navigationResult.url,
    url: hardNavigationUrl,
    pollIntervalMs: 20,
    timeoutMs: 2_000,
  });
  await delay(50);
  await runtime.broker.request("tab-navigate", {
    tabId: fixtureTab.tabId,
    url: hardNavigationUrl,
  });
  const hardNavigationResult = await hardNavigationWait;
  assert.equal(hardNavigationResult.url, hardNavigationUrl);
  await runtime.broker.request("tab-click", {
    tabId: fixtureTab.tabId,
    testId: "console-log",
  });
  const postReloadConsole = await runtime.broker.request("console-logs", {
    tabId: fixtureTab.tabId,
    text: "MCPX_FIXTURE_LOG",
  });
  assert.equal(postReloadConsole.monitoring, true);
  assert.equal(postReloadConsole.count >= 1, true);
  assert.equal(postReloadConsole.url, hardNavigationUrl);

  const consoleStopped = await runtime.broker.request("console-stop", {
    tabId: fixtureTab.tabId,
    clear: true,
  });
  assert.equal(consoleStopped.stopped, true);
  assert.equal(consoleStopped.monitoring, false);
  await assert.rejects(
    runtime.broker.request("console-logs", {
      tabId: fixtureTab.tabId,
    }),
    (error) =>
      error.code === "INVALID_REQUEST" &&
      error.details?.reason === "monitoring-not-started"
  );
  await runtime.broker.request("close-tab", { tabId: fixtureTab.tabId });

  const journeyOpen = await callMcpTool(mcpClient, "open-tab", {
    url: fixtureRuntime.url,
    active: true,
  });
  assert.equal(journeyOpen.result.isError, undefined);
  const journeyTabId = journeyOpen.data.tabId;
  const journeySnapshotCall = await callMcpTool(mcpClient, "snapshot", {
    tabId: journeyTabId,
    maxElements: 250,
  });
  const journeyElements = journeySnapshotCall.data.elements;
  const semanticTarget = (role, name) =>
    journeyElements.find(
      (element) => element.role === role && element.name === name
    );
  const nameField = semanticTarget("textbox", "Name");
  const notesField = semanticTarget("textbox", "Notes");
  const controlledField = semanticTarget(
    "textbox",
    "React-controlled input"
  );
  const environmentField = journeyElements.find(
    (element) =>
      element.role === "combobox" && element.name.includes("Environment")
  );
  const archivedField = semanticTarget("checkbox", "Include archived");
  const channelField = semanticTarget("radio", "Two");
  const submitField = semanticTarget("button", "Save form");
  for (const [fieldName, field] of [
    ["Name", nameField],
    ["Notes", notesField],
    ["React-controlled input", controlledField],
    ["Environment", environmentField],
    ["Include archived", archivedField],
    ["Two", channelField],
    ["Save form", submitField],
  ]) {
    assert.ok(field?.ref, `Missing semantic form target: ${fieldName}`);
  }

  await callMcpTool(mcpClient, "type-text", {
    tabId: journeyTabId,
    ref: nameField.ref,
    text: "Journey User",
    mode: "replace",
  });
  await callMcpTool(mcpClient, "type-text", {
    tabId: journeyTabId,
    ref: notesField.ref,
    text: "first line\nsecond line",
    mode: "replace",
  });
  await callMcpTool(mcpClient, "type-text", {
    tabId: journeyTabId,
    ref: controlledField.ref,
    text: "React state value",
    mode: "replace",
  });
  const selectedEnvironment = await callMcpTool(
    mcpClient,
    "select-option",
    {
      tabId: journeyTabId,
      ref: environmentField.ref,
      values: ["beta"],
    }
  );
  assert.deepEqual(selectedEnvironment.data.values, ["beta"]);
  assert.equal(selectedEnvironment.data.eventsDispatched, 2);
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    ref: archivedField.ref,
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    ref: channelField.ref,
  });

  const journeyChoices = await callMcpTool(
    mcpClient,
    "resolve-element",
    {
      tabId: journeyTabId,
      testId: "choices-output",
    }
  );
  assert.match(
    journeyChoices.data.text || journeyChoices.data.name,
    /beta \/ checked \/ two/
  );
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    ref: submitField.ref,
  });

  const journeyResult = await callMcpTool(mcpClient, "resolve-element", {
    tabId: journeyTabId,
    testId: "form-result",
  });
  const journeyResultText =
    journeyResult.data.text || journeyResult.data.name;
  for (const expected of [
    "submitted",
    "name=Journey User",
    "notes=first line second line",
    "controlled=React state value",
    "environment=beta",
    "archived=true",
    "channel=two",
  ]) {
    assert.match(journeyResultText, new RegExp(expected));
  }
  const journeyLedger = await callMcpTool(mcpClient, "resolve-element", {
    tabId: journeyTabId,
    testId: "event-ledger",
  });
  assert.match(
    journeyLedger.data.text || journeyLedger.data.name,
    /form-submitted:Journey User:beta:archived:two/
  );

  const journeyScreenshot = await mcpClient.callTool({
    name: "screenshot",
    arguments: {
      tabId: journeyTabId,
      format: "png",
      fullPage: true,
    },
  });
  const journeyImage = journeyScreenshot.content.find(
    (content) => content.type === "image"
  );
  assert.ok(journeyImage?.data);
  assert.equal(journeyImage.mimeType, "image/png");

  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "open-modal",
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "close-modal",
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "dropdown-trigger",
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "dropdown-capture",
  });
  const dropdownResult = await callMcpTool(
    mcpClient,
    "resolve-element",
    {
      tabId: journeyTabId,
      testId: "dropdown-output",
    }
  );
  assert.match(
    dropdownResult.data.text || dropdownResult.data.name,
    /selection=capture/
  );
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "shadow-button",
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "same-origin-button",
  });

  for (const [testId, reason] of [
    ["disabled-button", "disabled"],
    ["hidden-button", "hidden"],
  ]) {
    const failedInteraction = await callMcpTool(
      mcpClient,
      "tab-click",
      {
        tabId: journeyTabId,
        testId,
      }
    );
    assert.equal(failedInteraction.result.isError, true);
    assert.equal(
      failedInteraction.data.code,
      "ELEMENT_NOT_INTERACTABLE"
    );
    assert.equal(failedInteraction.data.details.reason, reason);
    assert.equal(failedInteraction.data.tool, "tab-click");
    assert.equal(failedInteraction.data.target.testId, testId);
  }
  const missingStep = await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "missing-journey-target",
  });
  assert.equal(missingStep.result.isError, true);
  assert.equal(missingStep.data.code, "ELEMENT_NOT_FOUND");
  assert.equal(missingStep.data.tool, "tab-click");
  assert.equal(
    missingStep.data.target.testId,
    "missing-journey-target"
  );
  assert.equal(
    missingStep.data.details.locator.testId,
    "missing-journey-target"
  );
  assert.equal(missingStep.data.retryable, false);
  const recoveredStep = await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "action-button",
  });
  assert.equal(recoveredStep.result.isError, undefined);

  const staleRef = submitField.ref;
  const spaJourney = await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "spa-route-button",
  });
  assert.equal(
    spaJourney.result.isError,
    undefined,
    JSON.stringify(spaJourney.data)
  );
  assert.equal(spaJourney.data.navigated, true);
  assert.match(spaJourney.data.afterUrl, /fixture-route-a$/);
  const staleStep = await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    ref: staleRef,
  });
  assert.equal(staleStep.result.isError, true);
  assert.equal(staleStep.data.code, "ELEMENT_NOT_FOUND");
  const backJourneyWait = callMcpTool(mcpClient, "wait", {
    tabId: journeyTabId,
    type: "navigation",
    fromUrl: spaJourney.data.afterUrl,
    url: fixtureRuntime.url,
    timeoutMs: 2_000,
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "history-back-button",
  });
  const backJourney = await backJourneyWait;
  assert.match(backJourney.data.url, new RegExp(`${fixtureRuntime.url}/?$`));

  const forwardJourneyWait = callMcpTool(mcpClient, "wait", {
    tabId: journeyTabId,
    type: "navigation",
    fromUrl: backJourney.data.url,
    url: spaJourney.data.afterUrl,
    timeoutMs: 2_000,
  });
  await callMcpTool(mcpClient, "tab-click", {
    tabId: journeyTabId,
    testId: "history-forward-button",
  });
  const forwardJourney = await forwardJourneyWait;
  assert.match(forwardJourney.data.url, /fixture-route-a$/);
  await callMcpTool(mcpClient, "close-tab", { tabId: journeyTabId });

  await evaluateTarget(
    currentWorker,
    "globalThis.__MCPX_SCHEDULE_DISCONNECT__()"
  );
  console.log(
    `Connected Chrome extension ${extensionId} and passed Groups 1-7 plus Phase 7.1 journeys against the React fixture; idling for ${Math.round(
      HEARTBEAT_IDLE_MS / 1000
    )} seconds`
  );
  await delay(HEARTBEAT_IDLE_MS);

  const idleStatus = await serverStatus(port);
  assert.equal(idleStatus.authenticated, true);
  const workerAfterIdle = await waitFor(async () => {
    const targets = await devToolsTargets(endpoint);
    return targets.find(
      (target) =>
        target.type === "service_worker" &&
        target.url === `chrome-extension://${extensionId}/src/background.js`
    );
  }, "the extension service worker after the idle interval");
  assert.ok(workerAfterIdle);

  const disconnectedStatus = await waitFor(async () => {
    const status = await serverStatus(port);
    return status.authenticated ? false : status;
  }, "the persisted disconnect and extension reload");
  assert.equal(disconnectedStatus.authenticated, false);
  await delay(3_000);
  assert.equal((await serverStatus(port)).authenticated, false);

  console.log(
    "Chrome smoke test passed: pairing, Groups 1-7, Phase 7.1 journeys, heartbeat, and disconnect"
  );
} finally {
  if (mcpClient) await mcpClient.close();
  if (mcpServer) await mcpServer.close();
  if (chrome) await stopChrome(chrome);
  await closeRuntime(runtime);
  if (fixtureRuntime) await fixtureRuntime.close();
  await rm(profileDirectory, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@rpx_/mcpx-protocol";
import { browserRequestBroker } from "../server/dist/browser-runtime.js";
import { createServer as createMcpServer } from "../server/dist/mcp.js";

test("MCP client request crosses the server, broker, and mock extension", async () => {
  const sentMessages = [];
  let resolveScreenshotRequest;
  let resolveCancellation;
  const screenshotRequest = new Promise((resolve) => {
    resolveScreenshotRequest = resolve;
  });
  const cancellation = new Promise((resolve) => {
    resolveCancellation = resolve;
  });
  const mockConnection = {
    isOpen: () => true,
    send(message) {
      sentMessages.push(message);
      if (message.type === "request" && message.method === "open-tab") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, { tabId: 44 })
          );
        });
      }
      if (message.type === "request" && message.method === "tabs-list") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              tabs: [
                {
                  id: 44,
                  windowId: 2,
                  index: 0,
                  active: true,
                  pinned: false,
                  incognito: false,
                  url: "https://example.com",
                  title: "Example",
                  status: "complete",
                  audible: false,
                  discarded: false,
                  openerTabId: null,
                },
              ],
              count: 1,
            })
          );
        });
      }
      if (message.type === "request" && message.method === "snapshot") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              url: "https://example.com",
              title: "Example",
              generation: "document-test.1",
              elements: [
                {
                  ref: "e_document-test.1_1",
                  tag: "button",
                  role: "button",
                  name: "Save",
                  testId: "save",
                },
              ],
              totalElements: 1,
              truncated: false,
            })
          );
        });
      }
      if (message.type === "request" && message.method === "resolve-element") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              ref: "e_document-test.1_1",
              tag: "button",
              role: "button",
              name: "Save",
              testId: "save",
            })
          );
        });
      }
      if (
        message.type === "request" &&
        ["tab-click", "double-click", "hover"].includes(message.method)
      ) {
        queueMicrotask(() => {
          if (message.params.testId === "missing-target") {
            browserRequestBroker.handleResponse(
              createErrorResponse(
                message.id,
                "ELEMENT_NOT_FOUND",
                "No element matched the locator",
                false,
                { locator: { testId: "missing-target" } }
              )
            );
            return;
          }
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: message.method,
              clickCount:
                message.method === "double-click"
                  ? 2
                  : message.method === "tab-click"
                    ? 1
                    : undefined,
              element: {
                ref: "e_document-test.1_1",
                tag: "button",
                role: "button",
                name: "Save",
              },
            })
          );
        });
      }
      if (message.type === "request" && message.method === "type-text") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: "type",
              mode: message.params.mode,
              value: message.params.text,
              element: { testId: message.params.testId },
            })
          );
        });
      }
      if (
        message.type === "request" &&
        message.method === "select-option"
      ) {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: "select-option",
              values: message.params.values,
              labels: ["Beta"],
              multiple: false,
              eventsDispatched: 2,
              element: { role: "combobox", name: "Environment" },
            })
          );
        });
      }
      if (message.type === "request" && message.method === "press-key") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: "press-key",
              key: message.params.key,
              modifiers: message.params.modifiers,
              defaultAction: "submit-form",
            })
          );
        });
      }
      if (message.type === "request" && message.method === "scroll") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: "scroll",
              target: message.params.testId ? "element" : "window",
              before: { x: 0, y: 0 },
              after: { x: 0, y: 300 },
              actual: { x: 0, y: 300 },
            })
          );
        });
      }
      if (message.type === "request" && message.method === "wait") {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              action: "wait",
              type: message.params.type,
              state: message.params.state,
              elapsedMs: 25,
            })
          );
        });
      }
      if (
        message.type === "request" &&
        message.method === "console-start"
      ) {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              tabId: message.params.tabId,
              monitoring: true,
              maxEntries: message.params.maxEntries,
              startedAt: 1_700_000_000_000,
              limitation:
                "Only events emitted after console-start are available; earlier console history cannot be recovered.",
            })
          );
        });
      }
      if (
        message.type === "request" &&
        message.method === "console-logs"
      ) {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              tabId: message.params.tabId,
              monitoring: true,
              logs: [
                {
                  id: "44:1",
                  level: "error",
                  source: "runtime-exception",
                  timestamp: 1_700_000_000_001,
                  text: "MCPX_FIXTURE_THROWN",
                },
              ],
              count: 1,
              totalStored: 1,
              dropped: 0,
            })
          );
        });
      }
      if (
        message.type === "request" &&
        message.method === "console-clear"
      ) {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              tabId: message.params.tabId,
              monitoring: true,
              cleared: 1,
              totalStored: 0,
            })
          );
        });
      }
      if (
        message.type === "request" &&
        message.method === "console-stop"
      ) {
        queueMicrotask(() => {
          browserRequestBroker.handleResponse(
            createSuccessResponse(message.id, {
              tabId: message.params.tabId,
              monitoring: false,
              stopped: true,
              cleared: 0,
            })
          );
        });
      }
      if (message.type === "request" && message.method === "screenshot") {
        if (message.params.fullPage) {
          queueMicrotask(() => {
            browserRequestBroker.handleResponse(
              createSuccessResponse(message.id, {
                data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
                mimeType: "image/png",
                format: "png",
                fullPage: true,
                width: 1,
                height: 1,
                byteLength: 24,
                tabId: 44,
              })
            );
          });
        } else {
          resolveScreenshotRequest(message);
        }
      }
      if (message.type === "cancel") {
        resolveCancellation(message);
      }
    },
  };

  browserRequestBroker.attachConnection(mockConnection);
  const mcpServer = await createMcpServer();
  const client = new Client({ name: "mcpx-phase-3-test", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  try {
    await Promise.all([
      mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const result = await client.callTool({
      name: "open-tab",
      arguments: {
        url: "https://example.com",
        active: true,
      },
    });
    const textContent = result.content.find(
      (content) => content.type === "text"
    );

    assert.ok(textContent);
    assert.deepEqual(JSON.parse(textContent.text), {
      success: true,
      tabId: 44,
    });
    assert.equal(sentMessages[0].type, "request");
    assert.equal(sentMessages[0].method, "open-tab");

    const tools = await client.listTools();
    for (const toolName of [
      "tabs-list",
      "tab-current",
      "tab-activate",
      "tab-navigate",
    ]) {
      assert.equal(
        tools.tools.some((tool) => tool.name === toolName),
        true,
        toolName
      );
    }

    const tabsResult = await client.callTool({
      name: "tabs-list",
      arguments: {},
    });
    const tabsText = tabsResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(tabsText);
    const parsedTabs = JSON.parse(tabsText.text);
    assert.equal(parsedTabs.success, true);
    assert.equal(parsedTabs.count, 1);
    assert.equal(parsedTabs.tabs[0].id, 44);

    for (const toolName of ["snapshot", "resolve-element"]) {
      assert.equal(
        tools.tools.some((tool) => tool.name === toolName),
        true,
        toolName
      );
    }

    const snapshotResult = await client.callTool({
      name: "snapshot",
      arguments: { maxElements: 50 },
    });
    const snapshotText = snapshotResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(snapshotText);
    const parsedSnapshot = JSON.parse(snapshotText.text);
    assert.equal(parsedSnapshot.success, true);
    assert.equal(parsedSnapshot.generation, "document-test.1");
    assert.equal(parsedSnapshot.elements[0].ref, "e_document-test.1_1");

    const resolveResult = await client.callTool({
      name: "resolve-element",
      arguments: { testId: "save" },
    });
    const resolveText = resolveResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(resolveText);
    assert.equal(JSON.parse(resolveText.text).testId, "save");

    assert.equal(
      tools.tools.some((tool) => tool.name === "double-click"),
      true
    );
    const clickResult = await client.callTool({
      name: "tab-click",
      arguments: { ref: "e_document-test.1_1" },
    });
    const clickText = clickResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(clickText);
    assert.equal(JSON.parse(clickText.text).clickCount, 1);

    const failedClick = await client.callTool({
      name: "tab-click",
      arguments: { tabId: 44, testId: "missing-target" },
    });
    const failedClickText = failedClick.content.find(
      (content) => content.type === "text"
    );
    const parsedFailedClick = JSON.parse(failedClickText.text);
    assert.equal(failedClick.isError, true);
    assert.equal(parsedFailedClick.code, "ELEMENT_NOT_FOUND");
    assert.equal(parsedFailedClick.tool, "tab-click");
    assert.deepEqual(parsedFailedClick.target, {
      tabId: 44,
      testId: "missing-target",
    });

    const doubleClickResult = await client.callTool({
      name: "double-click",
      arguments: { testId: "save" },
    });
    const doubleClickText = doubleClickResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(doubleClickText);
    assert.equal(JSON.parse(doubleClickText.text).clickCount, 2);

    for (const toolName of ["type-text", "select-option", "press-key"]) {
      assert.equal(
        tools.tools.some((tool) => tool.name === toolName),
        true,
        toolName
      );
    }
    const typeResult = await client.callTool({
      name: "type-text",
      arguments: {
        testId: "controlled-input",
        text: "Ada🙂",
        mode: "replace",
        delay: 5,
      },
    });
    const typeTextContent = typeResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(typeTextContent);
    assert.equal(JSON.parse(typeTextContent.text).value, "Ada🙂");
    const outboundType = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "type-text"
    );
    assert.equal(outboundType.params.testId, "controlled-input");
    assert.equal(outboundType.params.delay, 5);

    const selectResult = await client.callTool({
      name: "select-option",
      arguments: {
        role: "combobox",
        name: "Environment",
        values: ["beta"],
        tabId: 44,
      },
    });
    const selectTextContent = selectResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(selectTextContent);
    assert.deepEqual(JSON.parse(selectTextContent.text).values, ["beta"]);
    const outboundSelect = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "select-option"
    );
    assert.deepEqual(outboundSelect.params.values, ["beta"]);
    assert.equal(outboundSelect.params.name, "Environment");

    const keyResult = await client.callTool({
      name: "press-key",
      arguments: {
        testId: "name-input",
        key: "Enter",
        shift: true,
      },
    });
    const keyTextContent = keyResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(keyTextContent);
    assert.equal(
      JSON.parse(keyTextContent.text).defaultAction,
      "submit-form"
    );
    const outboundKey = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "press-key"
    );
    assert.deepEqual(outboundKey.params.modifiers, {
      ctrl: false,
      alt: false,
      shift: true,
      meta: false,
    });

    for (const toolName of ["tab-scroll", "wait"]) {
      assert.equal(
        tools.tools.some((tool) => tool.name === toolName),
        true,
        toolName
      );
    }
    const scrollResult = await client.callTool({
      name: "tab-scroll",
      arguments: {
        testId: "nested-scroll",
        direction: "down",
        distance: 300,
      },
    });
    const scrollTextContent = scrollResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(scrollTextContent);
    assert.deepEqual(JSON.parse(scrollTextContent.text).actual, {
      x: 0,
      y: 300,
    });

    const waitResult = await client.callTool({
      name: "wait",
      arguments: {
        type: "element",
        testId: "delayed-button",
        state: "visible",
        timeoutMs: 2_000,
      },
    });
    const waitTextContent = waitResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(waitTextContent);
    assert.equal(JSON.parse(waitTextContent.text).state, "visible");
    const outboundWait = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "wait"
    );
    assert.equal(outboundWait.params.timeoutMs, 2_000);
    assert.equal(outboundWait.params.pollIntervalMs, 50);

    for (const toolName of [
      "console-start",
      "console-logs",
      "console-clear",
      "console-stop",
    ]) {
      assert.equal(
        tools.tools.some((tool) => tool.name === toolName),
        true,
        toolName
      );
    }
    const consoleStartResult = await client.callTool({
      name: "console-start",
      arguments: { tabId: 44, maxEntries: 250 },
    });
    const consoleStartText = consoleStartResult.content.find(
      (content) => content.type === "text"
    );
    assert.equal(JSON.parse(consoleStartText.text).monitoring, true);

    const consoleLogsResult = await client.callTool({
      name: "console-logs",
      arguments: {
        tabId: 44,
        levels: ["error"],
        sources: ["runtime-exception"],
        text: "THROWN",
      },
    });
    const consoleLogsText = consoleLogsResult.content.find(
      (content) => content.type === "text"
    );
    assert.equal(
      JSON.parse(consoleLogsText.text).logs[0].text,
      "MCPX_FIXTURE_THROWN"
    );
    const outboundConsoleRead = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "console-logs"
    );
    assert.deepEqual(outboundConsoleRead.params.sources, [
      "runtime-exception",
    ]);
    assert.equal(outboundConsoleRead.params.text, "THROWN");

    const consoleClearResult = await client.callTool({
      name: "console-clear",
      arguments: { tabId: 44 },
    });
    const consoleClearText = consoleClearResult.content.find(
      (content) => content.type === "text"
    );
    assert.equal(JSON.parse(consoleClearText.text).cleared, 1);

    const consoleStopResult = await client.callTool({
      name: "console-stop",
      arguments: { tabId: 44, clear: false },
    });
    const consoleStopText = consoleStopResult.content.find(
      (content) => content.type === "text"
    );
    assert.equal(JSON.parse(consoleStopText.text).stopped, true);
    const outboundConsoleStop = sentMessages.find(
      (message) =>
        message.type === "request" && message.method === "console-stop"
    );
    assert.equal(outboundConsoleStop.params.clear, false);

    const screenshotResult = await client.callTool({
      name: "screenshot",
      arguments: {
        tabId: 44,
        format: "png",
        fullPage: true,
      },
    });
    const imageContent = screenshotResult.content.find(
      (content) => content.type === "image"
    );
    const screenshotMetadata = screenshotResult.content.find(
      (content) => content.type === "text"
    );
    assert.ok(imageContent);
    assert.equal(imageContent.mimeType, "image/png");
    assert.equal(imageContent.data, "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB");
    assert.ok(screenshotMetadata);
    assert.deepEqual(JSON.parse(screenshotMetadata.text), {
      success: true,
      format: "png",
      fullPage: true,
      width: 1,
      height: 1,
      byteLength: 24,
      tabId: 44,
    });

    const controller = new AbortController();
    const cancelledCall = client.callTool(
      {
        name: "screenshot",
        arguments: { format: "png" },
      },
      undefined,
      { signal: controller.signal }
    );
    const pendingScreenshot = await screenshotRequest;
    controller.abort();

    await assert.rejects(cancelledCall);
    const cancellationMessage = await cancellation;
    assert.equal(cancellationMessage.id, pendingScreenshot.id);
    assert.equal(browserRequestBroker.pendingCount, 0);
  } finally {
    await client.close();
    await mcpServer.close();
    browserRequestBroker.detachConnection(mockConnection);
  }
});

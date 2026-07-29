import assert from "node:assert/strict";
import test from "node:test";

import { ScreenshotHandler } from "../extension/src/handlers/screenshot.js";

function pngData(width, height, byteLength = 64) {
  const bytes = Buffer.alloc(Math.max(24, byteLength));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(
    bytes,
  );
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes.toString("base64");
}

function jpegData(width, height) {
  const bytes = Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xd9,
  ]);
  return bytes.toString("base64");
}

function createChrome() {
  const calls = [];
  let scroll = { x: 17, y: 29 };
  const chromeApi = {
    runtime: { lastError: null },
    tabs: {
      async query() {
        return [
          {
            id: 11,
            windowId: 1,
            url: "https://active.test/",
            title: "Active",
          },
        ];
      },
      async get(tabId) {
        return {
          id: tabId,
          windowId: tabId === 22 ? 2 : 1,
          url:
            tabId === 99
              ? "chrome://settings/"
              : `https://fixture.test/tab-${tabId}`,
          title: `Tab ${tabId}`,
        };
      },
    },
    debugger: {
      attach(target, version, callback) {
        calls.push({ operation: "attach", target, version });
        callback();
      },
      detach(target, callback) {
        calls.push({ operation: "detach", target });
        callback();
      },
      sendCommand(target, method, params, callback) {
        calls.push({ operation: "command", target, method, params });
        if (method === "Page.getLayoutMetrics") {
          callback({
            cssVisualViewport: { clientWidth: 800, clientHeight: 600 },
            cssContentSize: { width: 800, height: 2_400 },
          });
          return;
        }
        if (method === "Runtime.evaluate") {
          if (params.expression.startsWith("scrollTo(")) {
            const coordinates = params.expression.match(
              /^scrollTo\((.+), (.+)\)$/,
            );
            scroll = {
              x: Number(coordinates[1]),
              y: Number(coordinates[2]),
            };
          }
          callback({ result: { value: { ...scroll } } });
          return;
        }
        if (method === "Page.captureScreenshot") {
          callback({
            data:
              params.format === "jpeg"
                ? jpegData(800, 600)
                : pngData(
                    params.clip?.width || 800,
                    params.clip?.height || 600,
                  ),
          });
          return;
        }
        callback({});
      },
    },
  };
  return { chromeApi, calls };
}

test("full-page capture targets an explicit background tab and preserves page state", async () => {
  const { chromeApi, calls } = createChrome();
  const handler = new ScreenshotHandler(chromeApi);
  const result = await handler.capture({
    tabId: 22,
    format: "png",
    fullPage: true,
    maxPixels: 5_000_000,
    maxBytes: 1_000,
  });

  assert.equal(result.tabId, 22);
  assert.equal(result.windowId, 2);
  assert.equal(result.url, "https://fixture.test/tab-22");
  assert.equal(result.width, 800);
  assert.equal(result.height, 2_400);
  assert.equal(result.height > result.viewport.height, true);
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.stateRestored, true);
  assert.deepEqual(result.scrollBefore, { x: 17, y: 29 });
  assert.deepEqual(result.scrollAfter, { x: 17, y: 29 });

  assert.equal(
    calls.every((call) => call.target?.tabId === 22),
    true,
  );
  const capture = calls.find(
    (call) => call.method === "Page.captureScreenshot",
  );
  assert.deepEqual(capture.params.clip, {
    x: 0,
    y: 0,
    width: 800,
    height: 2_400,
    scale: 1,
  });
  assert.equal(capture.params.captureBeyondViewport, true);
  assert.equal(calls.at(-1).operation, "detach");
});

test("viewport JPEG capture applies quality and reports native dimensions", async () => {
  const { chromeApi, calls } = createChrome();
  const handler = new ScreenshotHandler(chromeApi);
  const result = await handler.capture({
    format: "jpeg",
    quality: 73,
    fullPage: false,
  });

  assert.equal(result.tabId, 11);
  assert.equal(result.width, 800);
  assert.equal(result.height, 600);
  assert.equal(result.quality, 73);
  assert.equal(result.mimeType, "image/jpeg");
  const capture = calls.find(
    (call) => call.method === "Page.captureScreenshot",
  );
  assert.equal(capture.params.quality, 73);
  assert.equal(capture.params.captureBeyondViewport, false);
  assert.equal("clip" in capture.params, false);
});

test("pixel and byte limits fail before returning oversized images and always detach", async () => {
  const first = createChrome();
  const firstHandler = new ScreenshotHandler(first.chromeApi);
  await assert.rejects(
    firstHandler.capture({
      tabId: 22,
      fullPage: true,
      maxPixels: 100,
    }),
    (error) =>
      error.code === "IMAGE_TOO_LARGE" &&
      error.details.reason === "pixel-limit",
  );
  assert.equal(first.calls.at(-1).operation, "detach");
  assert.equal(
    first.calls.some((call) => call.method === "Page.captureScreenshot"),
    false,
  );

  const second = createChrome();
  second.chromeApi.debugger.sendCommand = function sendCommand(
    target,
    method,
    params,
    callback,
  ) {
    second.calls.push({ operation: "command", target, method, params });
    if (method === "Page.getLayoutMetrics") {
      callback({
        cssVisualViewport: { clientWidth: 800, clientHeight: 600 },
        cssContentSize: { width: 800, height: 2_400 },
      });
    } else if (method === "Runtime.evaluate") {
      callback({ result: { value: { x: 0, y: 0 } } });
    } else if (method === "Page.captureScreenshot") {
      callback({ data: pngData(800, 600, 200) });
    } else {
      callback({});
    }
  };
  const secondHandler = new ScreenshotHandler(second.chromeApi);
  await assert.rejects(
    secondHandler.capture({ maxBytes: 100 }),
    (error) =>
      error.code === "IMAGE_TOO_LARGE" &&
      error.details.reason === "byte-limit",
  );
  assert.equal(second.calls.at(-1).operation, "detach");
});

test("restricted tabs and debugger conflicts return typed errors", async () => {
  const restricted = createChrome();
  const restrictedHandler = new ScreenshotHandler(restricted.chromeApi);
  await assert.rejects(
    restrictedHandler.capture({ tabId: 99 }),
    (error) => error.code === "RESTRICTED_PAGE",
  );
  assert.equal(restricted.calls.length, 0);

  const conflict = createChrome();
  conflict.chromeApi.debugger.attach = function attach(
    target,
    version,
    callback,
  ) {
    conflict.calls.push({ operation: "attach", target, version });
    conflict.chromeApi.runtime.lastError = {
      message: "Another debugger is already attached",
    };
    callback();
    conflict.chromeApi.runtime.lastError = null;
  };
  const conflictHandler = new ScreenshotHandler(conflict.chromeApi);
  await assert.rejects(
    conflictHandler.capture({ tabId: 22 }),
    (error) => error.code === "DEBUGGER_UNAVAILABLE",
  );
  assert.equal(
    conflict.calls.some((call) => call.operation === "detach"),
    false,
  );
});

test("an mcpX-owned debugger session is reused without attaching or detaching", async () => {
  const { chromeApi, calls } = createChrome();
  const handler = new ScreenshotHandler(chromeApi, {
    ownedDebuggerTabs: new Set([22]),
  });
  const result = await handler.capture({ tabId: 22, format: "png" });
  assert.equal(result.tabId, 22);
  assert.equal(
    calls.some((call) => call.operation === "attach"),
    false,
  );
  assert.equal(
    calls.some((call) => call.operation === "detach"),
    false,
  );
  assert.equal(
    calls.some((call) => call.method === "Page.captureScreenshot"),
    true,
  );
});

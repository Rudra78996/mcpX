import { ExtensionRoutingError } from "../routing/method-registry.js";
import {
  assertScriptableTab,
  resolveTargetTabId,
} from "../sessions/page-access.js";

const DEBUGGER_VERSION = "1.3";
const DEFAULT_MAX_BYTES = 15_000_000;
const DEFAULT_MAX_PIXELS = 100_000_000;

function debuggerCall(chromeApi, operation, args, errorCode) {
  return new Promise((resolve, reject) => {
    operation.call(chromeApi.debugger, ...args, (result) => {
      const runtimeError = chromeApi.runtime?.lastError;
      if (runtimeError) {
        reject(
          new ExtensionRoutingError(
            errorCode,
            runtimeError.message || String(runtimeError),
          ),
        );
        return;
      }
      resolve(result);
    });
  });
}

function attachDebugger(chromeApi, target) {
  return debuggerCall(
    chromeApi,
    chromeApi.debugger.attach,
    [target, DEBUGGER_VERSION],
    "DEBUGGER_UNAVAILABLE",
  );
}

function detachDebugger(chromeApi, target) {
  return debuggerCall(
    chromeApi,
    chromeApi.debugger.detach,
    [target],
    "DEBUGGER_UNAVAILABLE",
  );
}

function sendCommand(chromeApi, target, method, params = {}) {
  return debuggerCall(
    chromeApi,
    chromeApi.debugger.sendCommand,
    [target, method, params],
    "DEBUGGER_UNAVAILABLE",
  );
}

function decodeBase64(data) {
  const binary = globalThis.atob(data);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function pngDimensions(bytes) {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
  };
}

function jpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2] << 8) + bytes[offset + 3];
    if (length < 2 || offset + length + 2 > bytes.length) return null;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      return {
        height: (bytes[offset + 5] << 8) + bytes[offset + 6],
        width: (bytes[offset + 7] << 8) + bytes[offset + 8],
      };
    }
    offset += length + 2;
  }
  return null;
}

function imageDimensions(bytes, format) {
  return format === "png"
    ? pngDimensions(bytes)
    : jpegDimensions(bytes);
}

function roundedSize(size) {
  return {
    width: Math.max(
      1,
      Math.ceil(Number(size?.width ?? size?.clientWidth ?? 0)),
    ),
    height: Math.max(
      1,
      Math.ceil(Number(size?.height ?? size?.clientHeight ?? 0)),
    ),
  };
}

function scrollPosition(evaluation) {
  const value = evaluation?.result?.value;
  return {
    x: Number(value?.x || 0),
    y: Number(value?.y || 0),
  };
}

function samePosition(first, second) {
  return first.x === second.x && first.y === second.y;
}

export class ScreenshotHandler {
  constructor(chromeApi, { ownedDebuggerTabs = new Set() } = {}) {
    this.chrome = chromeApi;
    this.ownedDebuggerTabs = ownedDebuggerTabs;
    this.inFlightTabs = new Set();
  }

  async capture(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    const tab = assertScriptableTab(await this.chrome.tabs.get(tabId));
    if (this.inFlightTabs.has(tabId)) {
      throw new ExtensionRoutingError(
        "DEBUGGER_UNAVAILABLE",
        `A screenshot capture is already running in tab ${tabId}`,
        { reason: "capture-in-progress", tabId },
      );
    }

    this.inFlightTabs.add(tabId);
    try {
      return await this.captureWithDebugger(tab, request);
    } finally {
      this.inFlightTabs.delete(tabId);
    }
  }

  async captureWithDebugger(tab, request) {
    const target = { tabId: tab.id };
    const format = request.format || "png";
    const fullPage = Boolean(request.fullPage);
    const quality = request.quality ?? 90;
    const maxBytes = request.maxBytes ?? DEFAULT_MAX_BYTES;
    const maxPixels = request.maxPixels ?? DEFAULT_MAX_PIXELS;
    let attached = false;
    const reuseOwnedDebugger = this.ownedDebuggerTabs.has(tab.id);

    try {
      if (!reuseOwnedDebugger) {
        await attachDebugger(this.chrome, target);
        attached = true;
      }
      await sendCommand(this.chrome, target, "Page.enable");
      const metrics = await sendCommand(
        this.chrome,
        target,
        "Page.getLayoutMetrics",
      );
      const viewport = roundedSize(
        metrics.cssVisualViewport ||
          metrics.visualViewport ||
          metrics.cssLayoutViewport ||
          metrics.layoutViewport,
      );
      const content = roundedSize(
        metrics.cssContentSize || metrics.contentSize || viewport,
      );
      const selectedSize = fullPage ? content : viewport;
      const pixels = selectedSize.width * selectedSize.height;
      if (pixels > maxPixels) {
        throw new ExtensionRoutingError(
          "IMAGE_TOO_LARGE",
          `Screenshot requires ${pixels} pixels, above the ${maxPixels} pixel limit`,
          {
            reason: "pixel-limit",
            pixels,
            maxPixels,
            width: selectedSize.width,
            height: selectedSize.height,
          },
        );
      }

      const beforeScroll = scrollPosition(
        await sendCommand(this.chrome, target, "Runtime.evaluate", {
          expression: "({x: scrollX, y: scrollY})",
          returnByValue: true,
        }),
      );
      const captureParams = {
        format,
        fromSurface: true,
        captureBeyondViewport: fullPage,
        ...(format === "jpeg" ? { quality } : {}),
        ...(fullPage
          ? {
              clip: {
                x: 0,
                y: 0,
                width: content.width,
                height: content.height,
                scale: 1,
              },
            }
          : {}),
      };
      const capture = await sendCommand(
        this.chrome,
        target,
        "Page.captureScreenshot",
        captureParams,
      );
      if (typeof capture?.data !== "string" || capture.data.length === 0) {
        throw new ExtensionRoutingError(
          "INTERNAL_ERROR",
          "Chrome returned an empty screenshot",
        );
      }

      const bytes = decodeBase64(capture.data);
      if (bytes.byteLength > maxBytes) {
        throw new ExtensionRoutingError(
          "IMAGE_TOO_LARGE",
          `Screenshot is ${bytes.byteLength} bytes, above the ${maxBytes} byte limit`,
          {
            reason: "byte-limit",
            byteLength: bytes.byteLength,
            maxBytes,
          },
        );
      }
      const dimensions = imageDimensions(bytes, format);
      if (!dimensions) {
        throw new ExtensionRoutingError(
          "INTERNAL_ERROR",
          `Chrome returned invalid ${format.toUpperCase()} image data`,
        );
      }

      let afterScroll = scrollPosition(
        await sendCommand(this.chrome, target, "Runtime.evaluate", {
          expression: "({x: scrollX, y: scrollY})",
          returnByValue: true,
        }),
      );
      if (!samePosition(beforeScroll, afterScroll)) {
        await sendCommand(this.chrome, target, "Runtime.evaluate", {
          expression: `scrollTo(${JSON.stringify(beforeScroll.x)}, ${JSON.stringify(beforeScroll.y)})`,
        });
        afterScroll = scrollPosition(
          await sendCommand(this.chrome, target, "Runtime.evaluate", {
            expression: "({x: scrollX, y: scrollY})",
            returnByValue: true,
          }),
        );
      }

      return {
        data: capture.data,
        mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
        format,
        quality: format === "jpeg" ? quality : null,
        fullPage,
        width: dimensions.width,
        height: dimensions.height,
        byteLength: bytes.byteLength,
        tabId: tab.id,
        windowId: tab.windowId,
        url: tab.url || null,
        title: tab.title || null,
        viewport,
        content,
        scrollBefore: beforeScroll,
        scrollAfter: afterScroll,
        stateRestored: samePosition(beforeScroll, afterScroll),
        captureMethod: "chrome-debugger",
      };
    } finally {
      if (attached) {
        try {
          await detachDebugger(this.chrome, target);
        } catch {
          // Chrome may detach automatically when the tab closes mid-capture.
        }
      }
    }
  }
}

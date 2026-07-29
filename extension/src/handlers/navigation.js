import { sendResponse } from "../utils/connection.js";

const RESTRICTED_OPEN_PROTOCOLS = new Set([
  "about:",
  "chrome:",
  "chrome-extension:",
  "data:",
  "devtools:",
  "file:",
  "javascript:",
  "view-source:",
]);

export function serializeTab(tab) {
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    active: Boolean(tab.active),
    pinned: Boolean(tab.pinned),
    incognito: Boolean(tab.incognito),
    url: tab.url || null,
    title: tab.title || null,
    status: tab.status || null,
    audible: Boolean(tab.audible),
    discarded: Boolean(tab.discarded),
    openerTabId: tab.openerTabId ?? null,
  };
}

function navigationError(code, message, retryable = false) {
  const error = new Error(message);
  error.code = code;
  error.retryable = retryable;
  return error;
}

export class NavigationHandler {
  constructor(connectionManager, chromeApi = globalThis.chrome) {
    this.connectionManager = connectionManager;
    this.chrome = chromeApi;
  }

  call(api, method, ...args) {
    return new Promise((resolve, reject) => {
      api[method](...args, (result) => {
        const lastError = this.chrome.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
        } else {
          resolve(result);
        }
      });
    });
  }

  respond(requestId, result) {
    sendResponse(
      this.connectionManager.socket,
      "navigation-result",
      requestId,
      { success: true, ...result },
    );
  }

  fail(requestId, error, fallbackCode = "INTERNAL_ERROR") {
    sendResponse(
      this.connectionManager.socket,
      "navigation-result",
      requestId,
      {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        errorCode: error?.code || fallbackCode,
        retryable: error?.retryable ?? false,
      },
    );
  }

  validateOpenUrl(rawUrl) {
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      throw navigationError("INVALID_REQUEST", `Invalid URL: ${rawUrl}`);
    }

    if (RESTRICTED_OPEN_PROTOCOLS.has(url.protocol)) {
      throw navigationError(
        "RESTRICTED_PAGE",
        `Opening ${url.protocol} URLs is not allowed through MCP`,
      );
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw navigationError(
        "RESTRICTED_PAGE",
        `Unsupported browser navigation protocol: ${url.protocol}`,
      );
    }

    return url.href;
  }

  async getTab(tabId) {
    if (!Number.isInteger(tabId) || tabId <= 0) {
      throw navigationError("TAB_NOT_FOUND", `Invalid tab ID: ${tabId}`);
    }

    try {
      return await this.call(this.chrome.tabs, "get", tabId);
    } catch {
      throw navigationError("TAB_NOT_FOUND", `Tab with ID ${tabId} was not found`);
    }
  }

  async getCurrentTab(windowId = undefined) {
    const query = Number.isInteger(windowId)
      ? { active: true, windowId }
      : { active: true, lastFocusedWindow: true };
    const tabs = await this.call(this.chrome.tabs, "query", query);
    if (!tabs?.[0]) {
      throw navigationError(
        "TAB_NOT_FOUND",
        Number.isInteger(windowId)
          ? `Window ${windowId} has no active tab`
          : "No active tab was found in the last focused window",
      );
    }
    return tabs[0];
  }

  async resolveTargetTab(tabId) {
    return Number.isInteger(tabId)
      ? this.getTab(tabId)
      : this.getCurrentTab();
  }

  waitForTabUrlChange(tabId, previousUrl, timeoutMs = 5_000) {
    const event = this.chrome.tabs.onUpdated;
    if (!event?.addListener || !event?.removeListener) {
      return { promise: null, cancel() {} };
    }

    let settled = false;
    let resolveChange;
    const cleanup = () => {
      event.removeListener(listener);
      clearTimeout(timer);
    };
    const finish = async () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        resolveChange(await this.getTab(tabId));
      } catch {
        resolveChange(null);
      }
    };
    const listener = (updatedTabId, changeInfo) => {
      if (
        updatedTabId === tabId &&
        typeof changeInfo.url === "string" &&
        changeInfo.url !== previousUrl
      ) {
        finish();
      }
    };
    const promise = new Promise((resolve) => {
      resolveChange = resolve;
    });
    event.addListener(listener);
    const timer = setTimeout(finish, timeoutMs);
    return {
      promise,
      cancel() {
        if (settled) return;
        settled = true;
        cleanup();
        resolveChange(null);
      },
    };
  }

  async waitForTabCommit(tabId, expectedUrl, timeoutMs = 8_000) {
    const event = this.chrome.tabs.onUpdated;
    if (!event?.addListener || !event?.removeListener) {
      return this.getTab(tabId);
    }

    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        event.removeListener(listener);
        clearTimeout(timer);
      };
      const finish = (tab) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(tab);
      };
      const check = async () => {
        try {
          const tab = await this.getTab(tabId);
          if (tab.url === expectedUrl && tab.status === "complete") {
            finish(tab);
          }
        } catch {
          finish(null);
        }
      };
      const listener = (updatedTabId, changeInfo) => {
        if (
          updatedTabId === tabId &&
          (changeInfo.status === "complete" || changeInfo.url === expectedUrl)
        ) {
          check();
        }
      };
      event.addListener(listener);
      const timer = setTimeout(async () => {
        try {
          finish(await this.getTab(tabId));
        } catch {
          finish(null);
        }
      }, timeoutMs);
      check();
    });
  }

  async handleTabsList(msg) {
    try {
      if (Number.isInteger(msg.windowId) && msg.currentWindow) {
        throw navigationError(
          "INVALID_REQUEST",
          "Use either windowId or currentWindow, not both",
        );
      }
      const query = Number.isInteger(msg.windowId)
        ? { windowId: msg.windowId }
        : msg.currentWindow
          ? { currentWindow: true }
          : {};
      const tabs = await this.call(this.chrome.tabs, "query", query);
      this.respond(msg.requestId, {
        tabs: tabs.map(serializeTab),
        count: tabs.length,
      });
    } catch (error) {
      this.fail(msg.requestId, error);
    }
  }

  async handleTabCurrent(msg) {
    try {
      const tab = await this.getCurrentTab(msg.windowId);
      this.respond(msg.requestId, { tab: serializeTab(tab), tabId: tab.id });
    } catch (error) {
      this.fail(msg.requestId, error, "TAB_NOT_FOUND");
    }
  }

  async handleTabActivate(msg) {
    try {
      const existing = await this.getTab(msg.tabId);
      const tab = await this.call(this.chrome.tabs, "update", existing.id, {
        active: true,
      });
      if (msg.focusWindow !== false && Number.isInteger(tab.windowId)) {
        await this.call(this.chrome.windows, "update", tab.windowId, {
          focused: true,
        });
      }
      this.respond(msg.requestId, { tab: serializeTab(tab), tabId: tab.id });
    } catch (error) {
      this.fail(msg.requestId, error, "TAB_NOT_FOUND");
    }
  }

  async handleTabNavigate(msg) {
    try {
      const url = this.validateOpenUrl(msg.url);
      const target = await this.resolveTargetTab(msg.tabId);
      let updated;
      try {
        updated = await this.call(this.chrome.tabs, "update", target.id, { url });
      } catch (error) {
        throw navigationError(
          "NAVIGATION_FAILED",
          `Could not navigate tab ${target.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      const navigated = (await this.waitForTabCommit(target.id, url)) ||
        updated ||
        (await this.getTab(target.id));
      const serialized = serializeTab(navigated);
      serialized.url ||= url;
      this.respond(msg.requestId, {
        tab: serialized,
        tabId: target.id,
        previousUrl: target.url || null,
      });
    } catch (error) {
      this.fail(msg.requestId, error, "NAVIGATION_FAILED");
    }
  }

  async handleOpenTab(msg) {
    try {
      const url = this.validateOpenUrl(msg.url);
      const createProperties = {
        url,
        active: msg.active ?? true,
        ...(Number.isInteger(msg.windowId) ? { windowId: msg.windowId } : {}),
      };
      const tab = await this.call(this.chrome.tabs, "create", createProperties);
      if (!tab || !Number.isInteger(tab.id)) {
        throw navigationError("NAVIGATION_FAILED", "Chrome did not create a tab");
      }
      const committed = (await this.waitForTabCommit(tab.id, url)) || tab;
      const serialized = serializeTab(committed);
      serialized.url ||= url;
      this.respond(msg.requestId, { tab: serialized, tabId: tab.id });
    } catch (error) {
      this.fail(msg.requestId, error, "NAVIGATION_FAILED");
    }
  }

  async handleCloseTab(msg) {
    try {
      const tab = await this.getTab(msg.tabId);
      await this.call(this.chrome.tabs, "remove", tab.id);
      this.respond(msg.requestId, {
        tab: serializeTab(tab),
        tabId: tab.id,
        closed: true,
      });
    } catch (error) {
      this.fail(msg.requestId, error, "TAB_NOT_FOUND");
    }
  }

  async moveHistory(msg, direction) {
    try {
      const target = await this.resolveTargetTab(msg.tabId);
      const method = direction === "back" ? "goBack" : "goForward";
      const navigation = this.waitForTabUrlChange(target.id, target.url);
      try {
        await this.chrome.tabs[method](target.id);
      } catch (error) {
        navigation.cancel();
        throw navigationError(
          "NAVIGATION_FAILED",
          `Cannot go ${direction} in tab ${target.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      const tab = (navigation.promise && (await navigation.promise)) ||
        (await this.getTab(target.id));
      this.respond(msg.requestId, {
        tab: serializeTab(tab),
        tabId: tab.id,
        direction,
      });
    } catch (error) {
      this.fail(msg.requestId, error, "NAVIGATION_FAILED");
    }
  }

  handleTabBack(msg) {
    return this.moveHistory(msg, "back");
  }

  handleTabForward(msg) {
    return this.moveHistory(msg, "forward");
  }
}

import { ExtensionRoutingError } from "../routing/method-registry.js";
import {
  assertScriptableTab,
  resolveTargetTabId,
} from "../sessions/page-access.js";

const DEBUGGER_VERSION = "1.3";
const STORAGE_KEY = "mcpxConsoleMonitorsV1";
const DEFAULT_MAX_ENTRIES = 1000;
const LIMITATION =
  "Only events emitted after console-start are available; earlier console history cannot be recovered.";

function debuggerCall(chromeApi, operation, args) {
  return new Promise((resolve, reject) => {
    operation.call(chromeApi.debugger, ...args, (result) => {
      const runtimeError = chromeApi.runtime?.lastError;
      if (runtimeError) {
        reject(
          new ExtensionRoutingError(
            "DEBUGGER_UNAVAILABLE",
            runtimeError.message || String(runtimeError),
          ),
        );
        return;
      }
      resolve(result);
    });
  });
}

function attach(chromeApi, target) {
  return debuggerCall(chromeApi, chromeApi.debugger.attach, [
    target,
    DEBUGGER_VERSION,
  ]);
}

function detach(chromeApi, target) {
  return debuggerCall(chromeApi, chromeApi.debugger.detach, [target]);
}

function sendCommand(chromeApi, target, method, params = {}) {
  return debuggerCall(chromeApi, chromeApi.debugger.sendCommand, [
    target,
    method,
    params,
  ]);
}

function getTargets(chromeApi) {
  return new Promise((resolve, reject) => {
    chromeApi.debugger.getTargets((targets) => {
      const runtimeError = chromeApi.runtime?.lastError;
      if (runtimeError) {
        reject(
          new ExtensionRoutingError(
            "DEBUGGER_UNAVAILABLE",
            runtimeError.message || String(runtimeError),
          ),
        );
        return;
      }
      resolve(targets || []);
    });
  });
}

function normalizedTimestamp(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return Date.now();
  return Math.floor(timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp);
}

function clipped(value, limit = 4000) {
  const text = String(value ?? "");
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function serializeRemoteObject(argument) {
  if (!argument || typeof argument !== "object") return argument ?? null;
  if ("value" in argument) return argument.value;
  if (argument.unserializableValue) return argument.unserializableValue;
  if (argument.subtype === "null") return null;
  if (argument.preview?.properties) {
    const output = {};
    for (const property of argument.preview.properties.slice(0, 50)) {
      output[property.name] = clipped(
        property.value ?? property.valuePreview?.description ?? "[Object]",
        1000,
      );
    }
    return output;
  }
  return clipped(argument.description || `[${argument.type || "value"}]`);
}

function textForArgs(args) {
  return clipped(
    args
      .map((argument) =>
        typeof argument === "string"
          ? argument
          : JSON.stringify(argument),
      )
      .join(" "),
    8000,
  );
}

function serializeStack(stackTrace) {
  return (stackTrace?.callFrames || stackTrace || [])
    .slice(0, 20)
    .map((frame) => ({
      functionName: clipped(frame.functionName || "(anonymous)", 500),
      url: clipped(frame.url || "", 2000),
      lineNumber: Number(frame.lineNumber || 0),
      columnNumber: Number(frame.columnNumber || 0),
    }));
}

function normalizeLevel(level) {
  switch (level) {
    case "warning":
      return "warn";
    case "verbose":
      return "debug";
    case "assert":
      return "error";
    case "log":
    case "info":
    case "warn":
    case "error":
    case "debug":
      return level;
    default:
      return "log";
  }
}

function monitorRecord(monitor) {
  return {
    tabId: monitor.tabId,
    windowId: monitor.windowId,
    url: monitor.url,
    title: monitor.title,
    startedAt: monitor.startedAt,
    maxEntries: monitor.maxEntries,
    entries: monitor.entries,
    dropped: monitor.dropped,
    sequence: monitor.sequence,
    attached: monitor.attached,
    desired: monitor.desired,
    stopReason: monitor.stopReason || null,
  };
}

export class ConsoleMonitorHandler {
  constructor(chromeApi, { storage = chromeApi.storage?.session } = {}) {
    this.chrome = chromeApi;
    this.storage = storage;
    this.monitors = new Map();
    this.ownedDebuggerTabs = new Set();
    this.starting = new Map();
    this.persistQueued = false;
  }

  async restore() {
    if (!this.storage) return { restored: 0 };
    const stored = await this.storage.get(STORAGE_KEY);
    const records = Array.isArray(stored?.[STORAGE_KEY])
      ? stored[STORAGE_KEY]
      : [];
    let restored = 0;
    for (const record of records) {
      try {
        const tab = assertScriptableTab(
          await this.chrome.tabs.get(record.tabId),
        );
        const monitor = {
          tabId: tab.id,
          windowId: tab.windowId,
          url: tab.url,
          title: tab.title || null,
          startedAt: Number(record.startedAt) || Date.now(),
          maxEntries: Math.min(
            Math.max(Number(record.maxEntries) || DEFAULT_MAX_ENTRIES, 10),
            5000,
          ),
          entries: Array.isArray(record.entries)
            ? record.entries.slice(-5000)
            : [],
          dropped: Number(record.dropped) || 0,
          sequence: Number(record.sequence) || 0,
          attached: false,
          desired: record.desired !== false,
          stopReason: null,
        };
        if (monitor.entries.length > monitor.maxEntries) {
          const overflow = monitor.entries.length - monitor.maxEntries;
          monitor.entries.splice(0, overflow);
          monitor.dropped += overflow;
        }
        this.monitors.set(tab.id, monitor);
        if (monitor.desired) {
          await this.resumeMonitor(monitor, { allowAttachedTarget: true });
        }
        restored += 1;
      } catch {
        this.monitors.delete(record.tabId);
        this.ownedDebuggerTabs.delete(record.tabId);
      }
    }
    await this.persist();
    return { restored };
  }

  async start(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    const tab = assertScriptableTab(await this.chrome.tabs.get(tabId));
    const existing = this.monitors.get(tabId);
    if (existing?.attached) {
      if (
        request.maxEntries &&
        request.maxEntries !== existing.maxEntries
      ) {
        existing.maxEntries = request.maxEntries;
        if (existing.entries.length > existing.maxEntries) {
          const overflow = existing.entries.length - existing.maxEntries;
          existing.entries.splice(0, overflow);
          existing.dropped += overflow;
        }
        await this.persist();
      }
      return this.status(existing, { alreadyMonitoring: true });
    }
    if (this.starting.has(tabId)) return this.starting.get(tabId);

    const operation = (async () => {
      const previousDesired = existing?.desired;
      const monitor =
        existing ||
        {
          tabId,
          windowId: tab.windowId,
          url: tab.url,
          title: tab.title || null,
          startedAt: Date.now(),
          maxEntries: request.maxEntries || DEFAULT_MAX_ENTRIES,
          entries: [],
          dropped: 0,
          sequence: 0,
          attached: false,
          desired: true,
          stopReason: null,
        };
      monitor.maxEntries = request.maxEntries || monitor.maxEntries;
      monitor.url = tab.url;
      monitor.title = tab.title || null;
      monitor.windowId = tab.windowId;
      monitor.desired = true;
      monitor.stopReason = null;
      this.monitors.set(tabId, monitor);
      try {
        await this.resumeMonitor(monitor, { allowAttachedTarget: false });
        await this.persist();
        return this.status(monitor, { alreadyMonitoring: false });
      } catch (error) {
        if (!existing) {
          this.monitors.delete(tabId);
        } else {
          monitor.desired = previousDesired;
          monitor.attached = false;
        }
        throw error;
      }
    })();
    this.starting.set(tabId, operation);
    try {
      return await operation;
    } finally {
      this.starting.delete(tabId);
    }
  }

  async resumeMonitor(monitor, { allowAttachedTarget }) {
    const target = { tabId: monitor.tabId };
    const targets = await getTargets(this.chrome);
    const attachedTarget = targets.find(
      (candidate) =>
        candidate.tabId === monitor.tabId && candidate.attached,
    );
    if (attachedTarget && !allowAttachedTarget) {
      throw new ExtensionRoutingError(
        "DEBUGGER_UNAVAILABLE",
        `Another debugger is already attached to tab ${monitor.tabId}`,
        { reason: "debugger-conflict", tabId: monitor.tabId },
      );
    }
    if (!attachedTarget) {
      await attach(this.chrome, target);
    }
    try {
      await sendCommand(this.chrome, target, "Runtime.enable");
      await sendCommand(this.chrome, target, "Log.enable");
    } catch (error) {
      if (!attachedTarget) {
        try {
          await detach(this.chrome, target);
        } catch {
          // Preserve the original domain-enable error.
        }
      }
      throw error;
    }
    monitor.attached = true;
    monitor.desired = true;
    monitor.stopReason = null;
    this.ownedDebuggerTabs.add(monitor.tabId);
  }

  async read(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    const monitor = this.monitors.get(tabId);
    if (!monitor) {
      throw new ExtensionRoutingError(
        "INVALID_REQUEST",
        `Console monitoring has not been started for tab ${tabId}`,
        { reason: "monitoring-not-started", tabId },
      );
    }
    const levels = request.levels?.length
      ? new Set(request.levels)
      : null;
    const sources = request.sources?.length
      ? new Set(request.sources)
      : null;
    const since = Number(request.since) || 0;
    const text = String(request.text || "").toLowerCase();
    const limit = Math.min(Math.max(request.limit || 100, 1), 1000);
    const entries = monitor.entries
      .filter((entry) => !levels || levels.has(entry.level))
      .filter((entry) => !sources || sources.has(entry.source))
      .filter((entry) => !since || entry.timestamp >= since)
      .filter((entry) => !text || entry.text.toLowerCase().includes(text))
      .slice(-limit);
    return {
      ...this.status(monitor),
      logs: entries,
      count: entries.length,
      totalStored: monitor.entries.length,
      dropped: monitor.dropped,
      limitation: LIMITATION,
    };
  }

  async clear(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    const monitor = this.monitors.get(tabId);
    if (!monitor) {
      throw new ExtensionRoutingError(
        "INVALID_REQUEST",
        `Console monitoring has not been started for tab ${tabId}`,
        { reason: "monitoring-not-started", tabId },
      );
    }
    const cleared = monitor.entries.length;
    monitor.entries = [];
    monitor.dropped = 0;
    await this.persist();
    return {
      ...this.status(monitor),
      cleared,
      totalStored: 0,
    };
  }

  async stop(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    return this.stopTab(tabId, {
      clear: request.clear ?? true,
      reason: "explicit-stop",
    });
  }

  async stopTab(tabId, { clear = true, reason = "tab-closed" } = {}) {
    const monitor = this.monitors.get(tabId);
    if (!monitor) {
      return {
        tabId,
        monitoring: false,
        stopped: false,
        cleared: 0,
      };
    }
    const cleared = clear ? monitor.entries.length : 0;
    monitor.desired = false;
    if (monitor.attached && this.ownedDebuggerTabs.has(tabId)) {
      try {
        await detach(this.chrome, { tabId });
      } catch {
        // A closing tab commonly detaches before this cleanup runs.
      }
    }
    this.ownedDebuggerTabs.delete(tabId);
    monitor.attached = false;
    monitor.stopReason = reason;
    if (clear) {
      this.monitors.delete(tabId);
    }
    await this.persist();
    return {
      tabId,
      monitoring: false,
      stopped: true,
      cleared,
      reason,
    };
  }

  handleDetach(tabId, reason) {
    const monitor = this.monitors.get(tabId);
    if (!monitor) return false;
    monitor.attached = false;
    monitor.stopReason = reason || "debugger-detached";
    this.ownedDebuggerTabs.delete(tabId);
    if (reason === "target_closed") {
      this.monitors.delete(tabId);
    }
    this.queuePersist();
    return true;
  }

  handleNavigation(tabId, url) {
    const monitor = this.monitors.get(tabId);
    if (!monitor) return false;
    monitor.url = url;
    this.queuePersist();
    return true;
  }

  handleEvent(source, method, params = {}) {
    const tabId = source?.tabId;
    const monitor = this.monitors.get(tabId);
    if (!monitor?.attached) return false;
    const entry = this.normalizeEntry(monitor, method, params);
    if (!entry) return false;
    monitor.entries.push(entry);
    if (monitor.entries.length > monitor.maxEntries) {
      const overflow = monitor.entries.length - monitor.maxEntries;
      monitor.entries.splice(0, overflow);
      monitor.dropped += overflow;
    }
    this.queuePersist();
    return true;
  }

  normalizeEntry(monitor, method, params) {
    let level;
    let args;
    let source;
    let url = "";
    let lineNumber = null;
    let columnNumber = null;
    let stackTrace = [];
    let timestamp;

    if (method === "Runtime.consoleAPICalled") {
      level = normalizeLevel(params.type);
      args = (params.args || []).map(serializeRemoteObject);
      source = "console-api";
      timestamp = normalizedTimestamp(params.timestamp);
      stackTrace = serializeStack(params.stackTrace);
      const top = params.stackTrace?.callFrames?.[0];
      url = clipped(top?.url || monitor.url || "", 2000);
      lineNumber = top?.lineNumber ?? null;
      columnNumber = top?.columnNumber ?? null;
    } else if (method === "Log.entryAdded") {
      const log = params.entry || {};
      level = normalizeLevel(log.level);
      args = [clipped(log.text || "Unknown browser log")];
      source = "browser-log";
      timestamp = normalizedTimestamp(log.timestamp);
      url = clipped(log.url || monitor.url || "", 2000);
      lineNumber = log.lineNumber ?? null;
      columnNumber = log.columnNumber ?? null;
      stackTrace = serializeStack(log.stackTrace);
    } else if (method === "Runtime.exceptionThrown") {
      const exception = params.exceptionDetails || {};
      const description = clipped(
        exception.exception?.description ||
          exception.text ||
          "Runtime exception",
        8000,
      );
      level = "error";
      args = [description];
      source = /uncaught\s+\(in promise\)|unhandled promise/i.test(
        `${exception.text || ""} ${description}`,
      )
        ? "unhandled-rejection"
        : "runtime-exception";
      timestamp = normalizedTimestamp(params.timestamp);
      url = clipped(exception.url || monitor.url || "", 2000);
      lineNumber = exception.lineNumber ?? null;
      columnNumber = exception.columnNumber ?? null;
      stackTrace = serializeStack(
        exception.stackTrace || exception.exception?.stackTrace,
      );
    } else {
      return null;
    }

    monitor.sequence += 1;
    return {
      id: `${monitor.tabId}:${monitor.sequence}`,
      level,
      timestamp,
      args,
      text: textForArgs(args),
      source,
      url,
      lineNumber,
      columnNumber,
      stackTrace,
    };
  }

  status(monitor, extra = {}) {
    return {
      tabId: monitor.tabId,
      windowId: monitor.windowId,
      url: monitor.url,
      title: monitor.title,
      monitoring: Boolean(monitor.attached),
      startedAt: monitor.startedAt,
      maxEntries: monitor.maxEntries,
      stopReason: monitor.stopReason || null,
      limitation: LIMITATION,
      ...extra,
    };
  }

  queuePersist() {
    if (this.persistQueued) return;
    this.persistQueued = true;
    queueMicrotask(() => {
      this.persistQueued = false;
      this.persist().catch(() => {});
    });
  }

  async persist() {
    if (!this.storage) return;
    await this.storage.set({
      [STORAGE_KEY]: [...this.monitors.values()].map(monitorRecord),
    });
  }
}

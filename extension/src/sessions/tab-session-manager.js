import { ExtensionRoutingError } from "../routing/method-registry.js";
import { assertScriptableTab } from "./page-access.js";

export const PAGE_AGENT_PORT_NAME = "mcpx-page-agent";

function pageAgentError(error) {
  return new ExtensionRoutingError(
    error?.code || "PAGE_AGENT_ERROR",
    error?.message || "The page agent request failed",
    error?.details,
  );
}

export class TabSessionManager {
  constructor(chromeApi, { readyTimeoutMs = 5_000, requestTimeoutMs = 10_000 } = {}) {
    this.chrome = chromeApi;
    this.readyTimeoutMs = readyTimeoutMs;
    this.requestTimeoutMs = requestTimeoutMs;
    this.sessions = new Map();
    this.tabGenerations = new Map();
    this.cancelledExternalRequests = new Set();
    this.nextRequestId = 0;
  }

  createSession(tabId) {
    const session = {
      tabId,
      generation: this.tabGenerations.get(tabId) || 1,
      port: null,
      ready: false,
      starting: null,
      readyWaiters: new Set(),
      pending: new Map(),
      pendingInvalidation: null,
      url: null,
      title: null,
    };
    this.sessions.set(tabId, session);
    return session;
  }

  getOrCreateSession(tabId) {
    return this.sessions.get(tabId) || this.createSession(tabId);
  }

  attachPort(port) {
    const tabId = port?.sender?.tab?.id;
    const frameId = port?.sender?.frameId ?? 0;
    if (
      port?.name !== PAGE_AGENT_PORT_NAME ||
      !Number.isInteger(tabId) ||
      frameId !== 0
    ) {
      return false;
    }

    const session = this.getOrCreateSession(tabId);
    if (session.port && session.port !== port) {
      try {
        session.port.disconnect();
      } catch {
        // The previous document may already be gone.
      }
    }

    session.port = port;
    session.ready = false;

    port.onMessage.addListener((message) => this.handlePortMessage(session, port, message));
    port.onDisconnect.addListener(() => {
      if (session.port !== port) {
        return;
      }

      session.port = null;
      session.ready = false;
      const error = new ExtensionRoutingError(
        "PAGE_AGENT_DISCONNECTED",
        `The page agent disconnected from tab ${tabId}`,
      );
      this.rejectReady(session, error);
      this.rejectPending(session, error, { preserveNavigationWaits: true });
      this.flushPendingInvalidation(session);
    });

    return true;
  }

  handlePortMessage(session, port, message) {
    if (session.port !== port) {
      return;
    }

    if (message?.type === "agent-ready") {
      session.ready = true;
      session.url = message.url || null;
      session.title = message.title || null;
      session.generation = message.generation || session.generation;
      for (const waiter of session.readyWaiters) {
        waiter.resolve(session);
      }
      session.readyWaiters.clear();
      return;
    }

    if (message?.type !== "agent-response" || !message.id) {
      return;
    }

    const pending = session.pending.get(message.id);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timer);
    session.pending.delete(message.id);
    if (message.success) {
      pending.resolve(message.result);
    } else {
      pending.reject(pageAgentError(message.error));
    }
    this.flushPendingInvalidation(session);
  }

  waitUntilReady(session) {
    if (session.ready && session.port) {
      return Promise.resolve(session);
    }

    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      waiter.timer = setTimeout(() => {
        session.readyWaiters.delete(waiter);
        reject(
          new ExtensionRoutingError(
            "PAGE_AGENT_TIMEOUT",
            `Timed out while starting the page agent in tab ${session.tabId}`,
          ),
        );
      }, this.readyTimeoutMs);
      waiter.resolve = (value) => {
        clearTimeout(waiter.timer);
        resolve(value);
      };
      waiter.reject = (error) => {
        clearTimeout(waiter.timer);
        reject(error);
      };
      session.readyWaiters.add(waiter);
    });
  }

  async ensure(tabId) {
    const tab = assertScriptableTab(await this.chrome.tabs.get(tabId));
    const existing = this.sessions.get(tabId);
    if (existing?.ready && existing.port) {
      return existing;
    }

    const session = existing || this.createSession(tabId);
    if (!session.starting) {
      session.starting = (async () => {
        try {
          await this.chrome.scripting.executeScript({
            target: { tabId, frameIds: [0] },
            files: ["src/page-agent.js"],
            world: "ISOLATED",
            injectImmediately: true,
          });
        } catch (error) {
          throw new ExtensionRoutingError(
            "PAGE_AGENT_INJECTION_FAILED",
            `Could not start the page agent in ${tab.url}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }

        return this.waitUntilReady(session);
      })();
    }

    try {
      return await session.starting;
    } finally {
      session.starting = null;
    }
  }

  async request(
    tabId,
    method,
    params = {},
    timeoutMs = this.requestTimeoutMs,
    externalRequestId = undefined,
  ) {
    if (
      externalRequestId &&
      this.cancelledExternalRequests.delete(externalRequestId)
    ) {
      throw new ExtensionRoutingError(
        "CANCELLED",
        `Request ${externalRequestId} was cancelled`,
      );
    }
    const session = await this.ensure(tabId);
    if (
      externalRequestId &&
      this.cancelledExternalRequests.delete(externalRequestId)
    ) {
      throw new ExtensionRoutingError(
        "CANCELLED",
        `Request ${externalRequestId} was cancelled`,
      );
    }
    const id = `pa_${Date.now()}_${++this.nextRequestId}`;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pending.delete(id);
        try {
          session.port?.postMessage({ type: "agent-cancel", id });
        } catch {
          // The page agent may already be disconnected.
        }
        reject(
          new ExtensionRoutingError(
            "TIMEOUT",
            `Page-agent method "${method}" timed out in tab ${tabId}`,
          ),
        );
        this.flushPendingInvalidation(session);
      }, timeoutMs);

      session.pending.set(id, {
        resolve,
        reject,
        timer,
        externalRequestId,
        method,
        params,
        startedAt: Date.now(),
      });
      try {
        session.port.postMessage({
          type: "agent-request",
          id,
          method,
          params,
          generation: session.generation,
        });
      } catch (error) {
        clearTimeout(timer);
        session.pending.delete(id);
        reject(
          new ExtensionRoutingError(
            "PAGE_AGENT_DISCONNECTED",
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
    });
  }

  cancelExternal(externalRequestId) {
    this.cancelledExternalRequests.add(externalRequestId);
    const cleanup = setTimeout(
      () => this.cancelledExternalRequests.delete(externalRequestId),
      120_000,
    );
    cleanup.unref?.();
    let cancelled = false;
    for (const session of this.sessions.values()) {
      for (const [id, pending] of session.pending) {
        if (pending.externalRequestId !== externalRequestId) continue;
        clearTimeout(pending.timer);
        session.pending.delete(id);
        try {
          session.port?.postMessage({ type: "agent-cancel", id });
        } catch {
          // The page agent may already be disconnected.
        }
        pending.reject(
          new ExtensionRoutingError(
            "CANCELLED",
            `Request ${externalRequestId} was cancelled`,
          ),
        );
        this.flushPendingInvalidation(session);
        this.cancelledExternalRequests.delete(externalRequestId);
        cancelled = true;
      }
    }
    return cancelled;
  }

  handleNavigation(tabId, url) {
    const session = this.sessions.get(tabId);
    if (!session || typeof url !== "string") {
      return 0;
    }

    let resolved = 0;
    for (const [id, pending] of session.pending) {
      if (
        pending.method !== "dom.wait" ||
        pending.params?.type !== "navigation"
      ) {
        continue;
      }
      const fromUrl = pending.params.fromUrl || session.url || "";
      let expectedUrl = null;
      if (pending.params.url) {
        try {
          expectedUrl = new URL(pending.params.url, fromUrl || url).href;
        } catch {
          continue;
        }
      }
      if (
        (expectedUrl && url !== expectedUrl) ||
        (!expectedUrl && url === fromUrl)
      ) {
        continue;
      }

      clearTimeout(pending.timer);
      session.pending.delete(id);
      try {
        session.port?.postMessage({ type: "agent-cancel", id });
      } catch {
        // A hard navigation may already have closed the old page agent.
      }
      pending.resolve({
        action: "wait",
        type: "navigation",
        fromUrl,
        url,
        elapsedMs: Date.now() - pending.startedAt,
      });
      resolved += 1;
    }
    this.flushPendingInvalidation(session);
    return resolved;
  }

  invalidate(tabId, reason = "navigation") {
    const session = this.sessions.get(tabId);
    const generation = (this.tabGenerations.get(tabId) || 1) + 1;
    this.tabGenerations.set(tabId, generation);
    if (!session) {
      return false;
    }

    if (session.pending.size > 0) {
      session.pendingInvalidation = { generation, reason, hard: true };
      return true;
    }

    this.finishHardInvalidation(session, generation, reason);
    return true;
  }

  finishHardInvalidation(session, generation, reason) {
    const { tabId } = session;
    const error = new ExtensionRoutingError(
      "PAGE_CONTEXT_INVALIDATED",
      `The page context in tab ${tabId} was invalidated by ${reason}`,
    );
    this.rejectReady(session, error);
    this.rejectPending(session, error);
    try {
      session.port?.postMessage({ type: "agent-invalidate", reason });
      session.port?.disconnect();
    } catch {
      // Navigation commonly closes the port before cleanup runs.
    }
    this.sessions.delete(tabId);
  }

  invalidateSameDocument(tabId, reason = "same-document navigation") {
    const session = this.sessions.get(tabId);
    const generation = (this.tabGenerations.get(tabId) || 1) + 1;
    this.tabGenerations.set(tabId, generation);
    if (!session) {
      return false;
    }

    session.pendingInvalidation = { generation, reason, hard: false };
    this.flushPendingInvalidation(session);
    return true;
  }

  flushPendingInvalidation(session) {
    if (!session.pendingInvalidation || session.pending.size > 0) {
      return false;
    }

    const { generation, reason, hard } = session.pendingInvalidation;
    session.pendingInvalidation = null;
    if (hard) {
      this.finishHardInvalidation(session, generation, reason);
      return true;
    }

    session.generation = generation;
    try {
      session.port?.postMessage({ type: "agent-invalidate", reason });
    } catch {
      // A subsequent request will establish a fresh page-agent session.
    }
    return true;
  }

  remove(tabId) {
    const removed = this.invalidate(tabId, "tab closure");
    this.tabGenerations.delete(tabId);
    return removed;
  }

  rejectReady(session, error) {
    for (const waiter of session.readyWaiters) {
      waiter.reject(error);
    }
    session.readyWaiters.clear();
  }

  rejectPending(
    session,
    error,
    { preserveNavigationWaits = false } = {},
  ) {
    for (const [id, pending] of session.pending) {
      if (
        preserveNavigationWaits &&
        pending.method === "dom.wait" &&
        pending.params?.type === "navigation"
      ) {
        continue;
      }
      clearTimeout(pending.timer);
      pending.reject(error);
      session.pending.delete(id);
    }
  }

  has(tabId) {
    return this.sessions.has(tabId);
  }

  get size() {
    return this.sessions.size;
  }

  generationFor(tabId) {
    return this.tabGenerations.get(tabId) || 1;
  }
}

import { ElementReferenceStore } from "./page-agent/element-store.js";
import {
  createSemanticSnapshot,
  resolveLocator,
} from "./page-agent/locator-engine.js";
import {
  clickElement,
  focusElement,
  hoverElement,
} from "./page-agent/interaction-engine.js";
import {
  prepareTextInput,
  readTextInput,
  typeText,
} from "./page-agent/input-engine.js";
import { selectOption } from "./page-agent/selection-engine.js";
import { pressKey } from "./page-agent/keyboard-engine.js";
import { scroll } from "./page-agent/scroll-engine.js";
import { waitFor } from "./page-agent/wait-engine.js";

const AGENT_KEY = "__MCPX_PAGE_AGENT__";
const PORT_NAME = "mcpx-page-agent";

function createPageAgent() {
  const store = new ElementReferenceStore(document);
  let port = null;
  let reconnectTimer = null;
  let reconnectDelay = 100;
  const activeRequests = new Map();

  const post = (message) => {
    try {
      port?.postMessage(message);
    } catch {
      scheduleReconnect();
    }
  };

  const execute = async (method, params = {}, signal = undefined) => {
    switch (method) {
      case "page.ping":
        return {
          url: location.href,
          title: document.title,
          generation: store.generation,
        };
      case "dom.resolve": {
        return resolveLocator(document, store, params);
      }
      case "dom.snapshot":
        return createSemanticSnapshot(document, store, params);
      case "dom.click":
        return clickElement(document, store, params, 1);
      case "dom.doubleClick":
        return clickElement(document, store, params, 2);
      case "dom.focus":
        return focusElement(document, store, params);
      case "dom.hover":
        return hoverElement(document, store, params);
      case "dom.typeText":
        return typeText(document, store, params);
      case "dom.prepareTextInput":
        return prepareTextInput(document, store, params);
      case "dom.readTextInput":
        return readTextInput(document, store, params);
      case "dom.selectOption":
        return selectOption(document, store, params);
      case "dom.pressKey":
        return pressKey(document, store, params);
      case "dom.scroll":
        return scroll(document, store, params);
      case "dom.wait":
        return waitFor(document, store, params, signal);
      case "dom.invalidate":
        return { generation: store.invalidate() };
      default: {
        const error = new Error(`Unsupported page-agent method: ${method}`);
        error.code = "METHOD_NOT_FOUND";
        throw error;
      }
    }
  };

  const handleMessage = async (message) => {
    if (message?.type === "agent-invalidate") {
      store.invalidate();
      return;
    }

    if (message?.type === "agent-cancel" && message.id) {
      activeRequests.get(message.id)?.abort();
      return;
    }

    if (message?.type !== "agent-request" || !message.id) {
      return;
    }

    const controller = new AbortController();
    activeRequests.set(message.id, controller);
    try {
      const result = await execute(
        message.method,
        message.params,
        controller.signal,
      );
      post({ type: "agent-response", id: message.id, success: true, result });
    } catch (error) {
      post({
        type: "agent-response",
        id: message.id,
        success: false,
        error: {
          code: error.code || "PAGE_AGENT_ERROR",
          message: error.message || "Page agent request failed",
          details: error.details,
        },
      });
    } finally {
      activeRequests.delete(message.id);
    }
  };

  const connect = () => {
    if (port) {
      return;
    }

    try {
      const nextPort = chrome.runtime.connect({ name: PORT_NAME });
      port = nextPort;
      reconnectDelay = 100;
      nextPort.onMessage.addListener(handleMessage);
      nextPort.onDisconnect.addListener(() => {
        if (port === nextPort) {
          port = null;
        }
        for (const controller of activeRequests.values()) {
          controller.abort();
        }
        scheduleReconnect();
      });
      nextPort.postMessage({
        type: "agent-ready",
        url: location.href,
        title: document.title,
        generation: store.generation,
      });
    } catch {
      port = null;
      scheduleReconnect();
    }
  };

  function scheduleReconnect() {
    if (reconnectTimer) {
      return;
    }

    const delay = reconnectDelay;
    reconnectDelay = Math.min(reconnectDelay * 2, 2_000);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  connect();
  return { connect, execute, store };
}

if (globalThis[AGENT_KEY]) {
  globalThis[AGENT_KEY].connect();
} else {
  globalThis[AGENT_KEY] = createPageAgent();
}

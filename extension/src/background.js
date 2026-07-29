import {
  createErrorResponse,
  createHeartbeatMessage,
  createSuccessResponse,
  safeParseServerMessage,
} from "@rpx_/mcpx-protocol";
import {
  ConnectionManager,
  consumeRequestCancellation,
  markRequestCancelled,
} from "./utils/connection.js";
import { NavigationHandler } from "./handlers/navigation.js";
import { ConsoleMonitorHandler } from "./handlers/console-monitor.js";
import { ScreenshotHandler } from "./handlers/screenshot.js";
import { NativeInputHandler } from "./handlers/native-input.js";
import { createExtensionMethodRegistry } from "./routing/create-method-registry.js";
import { PageAgentRouter } from "./routing/page-agent-router.js";
import { TabSessionManager } from "./sessions/tab-session-manager.js";

const PROTOCOL_ERROR_CODES = new Set([
  "INVALID_REQUEST",
  "TAB_NOT_FOUND",
  "RESTRICTED_PAGE",
  "ELEMENT_NOT_FOUND",
  "AMBIGUOUS_ELEMENT",
  "ELEMENT_NOT_INTERACTABLE",
  "UNSUPPORTED_OPERATION",
  "IMAGE_TOO_LARGE",
  "NAVIGATION_FAILED",
  "TIMEOUT",
  "DEBUGGER_UNAVAILABLE",
  "DISCONNECTED",
  "CANCELLED",
  "INTERNAL_ERROR",
]);

const POPUP_ACTIONS = new Set([
  "autoPair",
  "connect",
  "disconnect",
  "forgetPairing",
  "getStatus",
  "pair",
  "testConnection",
]);

function candidateRequestId(rawMessage) {
  try {
    const candidate = JSON.parse(rawMessage);
    return typeof candidate?.id === "string" ? candidate.id : null;
  } catch {
    return null;
  }
}

class ExtensionManager {
  constructor() {
    this.connectionManager = new ConnectionManager();
    this.navigationHandler = new NavigationHandler(this.connectionManager);
    this.consoleMonitor = new ConsoleMonitorHandler(chrome);
    this.screenshotHandler = new ScreenshotHandler(chrome, {
      ownedDebuggerTabs: this.consoleMonitor.ownedDebuggerTabs,
    });
    this.tabSessionManager = new TabSessionManager(chrome);
    this.pageAgentRouter = new PageAgentRouter(chrome, this.tabSessionManager);
    this.nativeInputHandler = new NativeInputHandler(chrome, {
      pageAgentRouter: this.pageAgentRouter,
      ownedDebuggerTabs: this.consoleMonitor.ownedDebuggerTabs,
    });
    this.methodRegistry = createExtensionMethodRegistry({
      navigationHandler: this.navigationHandler,
      consoleMonitor: this.consoleMonitor,
      screenshotHandler: this.screenshotHandler,
      pageAgentRouter: this.pageAgentRouter,
      nativeInputHandler: this.nativeInputHandler,
    });

    this.setupEventListeners();
    this.setupMessageHandler();
  }

  setupEventListeners() {
    chrome.runtime.onConnect.addListener((port) => {
      this.tabSessionManager.attachPort(port);
    });

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!POPUP_ACTIONS.has(message.action)) return false;

      this.handleRuntimeMessage(message)
        .then(sendResponse)
        .catch((error) => {
          sendResponse({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      return true;
    });

    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId) {
        this.consoleMonitor.handleEvent(source, method, params);
      }
    });

    chrome.tabs.onRemoved.addListener((tabId) => {
      this.tabSessionManager.remove(tabId);
      this.consoleMonitor
        .stopTab(tabId, { reason: "tab-closed" })
        .catch(() => {});
    });

    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (changeInfo.url) {
        this.tabSessionManager.handleNavigation(tabId, changeInfo.url);
        this.consoleMonitor.handleNavigation(tabId, changeInfo.url);
      }
      if (changeInfo.status === "loading") {
        this.tabSessionManager.invalidate(tabId, "navigation");
      } else if (changeInfo.url) {
        this.tabSessionManager.invalidateSameDocument(
          tabId,
          "same-document navigation"
        );
      }
    });

    chrome.debugger.onDetach.addListener((source, reason) => {
      console.log(
        `Debugger detached from tab ${source.tabId}, reason: ${reason}`
      );
      if (source.tabId) {
        this.consoleMonitor.handleDetach(source.tabId, reason);
      }
    });
  }

  async handleRuntimeMessage(message) {
    switch (message.action) {
      case "autoPair": {
        const success = await this.connectionManager.pairAutomatically({
          port: message.port,
        });
        return {
          success,
          ...this.connectionManager.getStatusSnapshot(),
        };
      }
      case "connect": {
        const success = await this.connectionManager.connect({ manual: true });
        return {
          success,
          ...this.connectionManager.getStatusSnapshot(),
        };
      }
      case "disconnect":
        this.connectionManager.disconnect();
        return {
          success: true,
          ...this.connectionManager.getStatusSnapshot(),
        };
      case "forgetPairing":
        return {
          success: true,
          ...(await this.connectionManager.forgetPairing()),
        };
      case "getStatus":
        return {
          success: true,
          ...this.connectionManager.getStatusSnapshot(),
        };
      case "pair": {
        const success = await this.connectionManager.pair({
          port: message.port,
          pairingToken: message.pairingToken,
        });
        return {
          success,
          ...this.connectionManager.getStatusSnapshot(),
        };
      }
      case "testConnection":
        return this.connectionManager.testConnection();
      default:
        return { success: false, error: "Unsupported extension action" };
    }
  }

  setupMessageHandler() {
    this.connectionManager.handleMessage = async (event) => {
      const parsed = safeParseServerMessage(event.data);

      if (!parsed.success) {
        console.error("Rejected invalid server protocol message", parsed.error);
        const id = candidateRequestId(event.data);
        if (id) {
          this.connectionManager.sendProtocolMessage(
            createErrorResponse(
              id,
              "INVALID_REQUEST",
              "Server request does not match mcpX protocol version 1",
              false
            )
          );
        }
        return;
      }

      const message = parsed.data;
      console.error("[WS] protocol message received:", message.type, message);

      if (message.type === "hello-ack") {
        await this.connectionManager.handleRegistrationAcknowledgement(message);
        if (message.accepted) {
          console.error(
            `[WS] Registered with server ${message.serverVersion} using protocol ${message.protocolVersion}`
          );
        } else {
          console.error("[WS] Registration rejected", message.error);
        }
        return;
      }

      if (message.type === "pair-result") {
        await this.connectionManager.handleAutomaticPairingResult(message);
        return;
      }

      if (message.type === "ping") {
        this.connectionManager.sendProtocolMessage(
          createHeartbeatMessage("pong", message.timestamp)
        );
        return;
      }

      if (message.type === "pong") {
        this.connectionManager.handlePong(message.timestamp);
        return;
      }

      if (message.type === "response") {
        console.error("[WS] Protocol error from server", message.error);
        return;
      }

      if (message.type === "cancel") {
        markRequestCancelled(message.id);
        this.tabSessionManager.cancelExternal(message.id);
        console.warn(`[WS] Cancellation recorded for ${message.id}`);
        return;
      }

      const request = {
        ...message.params,
        requestId: message.id,
      };

      try {
        const result = await this.methodRegistry.dispatch(message.method, request);
        if (
          result !== undefined &&
          !consumeRequestCancellation(message.id)
        ) {
          this.connectionManager.sendProtocolMessage(
            createSuccessResponse(message.id, result)
          );
        }
      } catch (error) {
        if (consumeRequestCancellation(message.id)) {
          return;
        }
        console.error("Error handling request:", error);
        const code = PROTOCOL_ERROR_CODES.has(error?.code)
          ? error.code
          : "INTERNAL_ERROR";
        this.connectionManager.sendProtocolMessage(
          createErrorResponse(
            message.id,
            code,
            error instanceof Error ? error.message : String(error),
            false,
            error?.details
          )
        );
      }
    };
  }

  async initialize() {
    console.log("Extension manager initialized");
    await this.consoleMonitor.restore();
    await this.connectionManager.initialize();
  }
}

const extensionManager = new ExtensionManager();
extensionManager.initialize().catch((error) => {
  console.error("Failed to initialize extension connection", error);
});

import {
  CAPABILITIES,
  PROTOCOL_VERSION,
  createDiscoveryProofPayload,
  createErrorResponse,
  createHeartbeatMessage,
  createHelloMessage,
  createPairingRequestMessage,
  createSuccessResponse,
  discoveryResponseSchema,
  safeParseExtensionMessage,
} from "@rpx_/mcpx-protocol";

export const DEFAULT_SERVER_PORT = 3000;
export const MAX_AUTOMATIC_SERVER_PORT = 3010;
export const MIN_PAIRING_TOKEN_LENGTH = 16;

const cancelledRequestIds = new Set();

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function validPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535
    ? port
    : null;
}

function automaticPortCandidates(preferredPort) {
  const fallbackPorts = Array.from(
    { length: MAX_AUTOMATIC_SERVER_PORT - DEFAULT_SERVER_PORT + 1 },
    (_, index) => DEFAULT_SERVER_PORT + index
  );
  return [
    preferredPort,
    ...fallbackPorts.filter((port) => port !== preferredPort),
  ];
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function inferErrorCode(message) {
  const normalized = message.toLowerCase();

  if (normalized.includes("no active tab") || normalized.includes("tab with id")) {
    return "TAB_NOT_FOUND";
  }
  if (normalized.includes("restricted") || normalized.includes("cannot access")) {
    return "RESTRICTED_PAGE";
  }
  if (normalized.includes("not clickable") || normalized.includes("not interactable")) {
    return "ELEMENT_NOT_INTERACTABLE";
  }
  if (normalized.includes("unsupported")) {
    return "UNSUPPORTED_OPERATION";
  }
  if (normalized.includes("image") && normalized.includes("large")) {
    return "IMAGE_TOO_LARGE";
  }
  if (normalized.includes("selector") || normalized.includes("element not found")) {
    return "ELEMENT_NOT_FOUND";
  }
  if (normalized.includes("navigation")) {
    return "NAVIGATION_FAILED";
  }
  if (normalized.includes("timeout") || normalized.includes("timed out")) {
    return "TIMEOUT";
  }
  if (normalized.includes("debugger")) {
    return "DEBUGGER_UNAVAILABLE";
  }

  return "INTERNAL_ERROR";
}

function responseResult(data) {
  const {
    success: _success,
    error: _error,
    errorCode: _errorCode,
    retryable: _retryable,
    stack: _stack,
    ...result
  } = data;
  return result;
}

export class ConnectionManager {
  constructor(options = {}) {
    this.chromeApi = options.chromeApi ?? globalThis.chrome;
    this.WebSocketClass = options.WebSocketClass ?? globalThis.WebSocket;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
    this.reconnectBaseDelay = options.reconnectBaseDelay ?? 1000;
    this.reconnectMaxDelay = options.reconnectMaxDelay ?? 15_000;
    this.serverSilenceTimeout = options.serverSilenceTimeout ?? 70_000;
    this.testTimeout = options.testTimeout ?? 3000;
    this.discoveryTimeout = options.discoveryTimeout ?? 400;
    this.discoveryEnabled = options.discoveryEnabled ?? true;
    this.fetchFunction =
      options.fetchFunction ?? globalThis.fetch?.bind(globalThis);
    this.cryptoObject = options.cryptoObject ?? globalThis.crypto;

    this.socket = null;
    this.pairingSocket = null;
    this.connectionStatus = "Not configured";
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.watchdogTimer = null;
    this.shouldReconnect = false;
    this.manuallyDisconnected = false;
    this.initialized = false;
    this.connectionGeneration = 0;
    this.pendingPings = new Map();
    this.pendingPairingRequestId = null;
    this.lastError = null;
    this.configuration = {
      port: DEFAULT_SERVER_PORT,
      pairingToken: null,
      autoConnect: false,
    };
    this.serverInfo = {
      version: null,
      protocolVersion: null,
      capabilities: [],
    };
  }

  async initialize() {
    if (this.initialized) {
      return this.getStatusSnapshot();
    }

    const stored = await this.chromeApi.storage.local.get([
      "serverPort",
      "pairingToken",
      "autoConnect",
    ]);
    const port = validPort(stored.serverPort) ?? DEFAULT_SERVER_PORT;
    const pairingToken =
      typeof stored.pairingToken === "string" &&
      stored.pairingToken.length >= MIN_PAIRING_TOKEN_LENGTH
        ? stored.pairingToken
        : null;

    this.configuration = {
      port,
      pairingToken,
      autoConnect:
        pairingToken !== null &&
        (stored.autoConnect === true || stored.autoConnect === undefined),
    };
    this.initialized = true;

    if (!pairingToken) {
      this.updateStatus("Not configured");
      return this.getStatusSnapshot();
    }

    this.updateStatus("Disconnected");
    if (this.configuration.autoConnect) {
      await this.connect({ manual: false });
    }
    return this.getStatusSnapshot();
  }

  async saveConfiguration({ port, pairingToken }) {
    const nextPort = validPort(port);
    if (nextPort === null) {
      throw new Error("Port must be an integer between 1 and 65535");
    }

    const suppliedToken =
      typeof pairingToken === "string" ? pairingToken.trim() : "";
    const nextToken = suppliedToken || this.configuration.pairingToken;
    if (
      typeof nextToken !== "string" ||
      nextToken.length < MIN_PAIRING_TOKEN_LENGTH ||
      nextToken.length > 512
    ) {
      throw new Error(
        `Pairing token must contain ${MIN_PAIRING_TOKEN_LENGTH}-512 characters`
      );
    }

    this.configuration = {
      port: nextPort,
      pairingToken: nextToken,
      autoConnect: true,
    };
    this.initialized = true;
    await this.chromeApi.storage.local.set({
      serverPort: nextPort,
      pairingToken: nextToken,
      autoConnect: true,
    });
    return this.getStatusSnapshot();
  }

  async pair(configuration) {
    this.disconnect({ remember: false });
    await this.saveConfiguration(configuration);
    return this.connect({ manual: true, discover: false });
  }

  async pairAutomatically({
    port = this.configuration.port,
    discover = true,
  } = {}) {
    const nextPort = validPort(port);
    if (nextPort === null) {
      throw new Error("Port must be an integer between 1 and 65535");
    }

    this.disconnect({ remember: false });
    this.configuration = {
      ...this.configuration,
      port: nextPort,
      autoConnect: false,
    };
    this.initialized = true;
    this.lastError = null;
    await this.chromeApi.storage.local.set({
      serverPort: nextPort,
      autoConnect: false,
    });
    return this.connect({
      manual: true,
      automaticPairing: true,
      discover,
    });
  }

  async connect({
    manual = true,
    automaticPairing = false,
    discover = true,
  } = {}) {
    if (!this.initialized) {
      await this.initialize();
    }

    if (!this.configuration.pairingToken && !automaticPairing) {
      this.updateStatus("Not configured");
      return false;
    }

    if (
      this.socket &&
      (this.socket.readyState === this.WebSocketClass.OPEN ||
        this.socket.readyState === this.WebSocketClass.CONNECTING)
    ) {
      return true;
    }

    if (automaticPairing) {
      this.reconnectAttempts = 0;
      this.manuallyDisconnected = false;
      this.shouldReconnect = false;
      this.configuration.autoConnect = false;
      await this.chromeApi.storage.local.set({ autoConnect: false });
    } else if (manual) {
      this.reconnectAttempts = 0;
      this.manuallyDisconnected = false;
      this.shouldReconnect = true;
      this.configuration.autoConnect = true;
      await this.chromeApi.storage.local.set({ autoConnect: true });
    } else if (this.manuallyDisconnected || !this.configuration.autoConnect) {
      return false;
    } else {
      this.shouldReconnect = true;
    }

    this.clearReconnectTimer();
    this.lastError = null;
    this.updateStatus(
      automaticPairing
        ? "Pairing"
        : this.reconnectAttempts > 0
        ? "Reconnecting"
        : "Connecting"
    );

    if (discover && this.discoveryEnabled) {
      try {
        const discoveredPort = await this.discoverServer({
          preferredPort: this.configuration.port,
          requireProof: Boolean(this.configuration.pairingToken),
        });
        if (discoveredPort !== this.configuration.port) {
          this.configuration.port = discoveredPort;
          await this.chromeApi.storage.local.set({
            serverPort: discoveredPort,
          });
        }
      } catch (error) {
        this.lastError = errorMessage(error);
        if (
          !automaticPairing &&
          this.shouldReconnect &&
          !this.manuallyDisconnected
        ) {
          this.scheduleReconnect();
        } else {
          this.updateStatus("Server unavailable");
        }
        return false;
      }
    }

    const generation = ++this.connectionGeneration;
    const url = `ws://127.0.0.1:${this.configuration.port}`;
    let socket;
    try {
      socket = new this.WebSocketClass(url);
    } catch (error) {
      console.error("Unable to create WebSocket", error);
      this.scheduleReconnect();
      return false;
    }
    this.socket = socket;
    if (automaticPairing) {
      this.pairingSocket = socket;
    }

    socket.onopen = () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      if (automaticPairing) {
        const pairingRequest = createPairingRequestMessage(
          this.chromeApi.runtime.getManifest().version,
          CAPABILITIES
        );
        this.pendingPairingRequestId = pairingRequest.id;
        this.sendProtocolMessage(pairingRequest);
        return;
      }
      this.updateStatus("Pairing");
      this.sendProtocolMessage(
        createHelloMessage(
          this.chromeApi.runtime.getManifest().version,
          CAPABILITIES,
          this.configuration.pairingToken
        )
      );
    };

    socket.onmessage = (event) => {
      if (!this.isCurrentSocket(socket, generation)) return;
      this.recordServerActivity();
      this.handleMessage(event);
    };

    socket.onclose = () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      const pairingOnlySocket = this.pairingSocket === socket;
      if (pairingOnlySocket) {
        this.pairingSocket = null;
      }
      this.socket = null;
      this.pendingPairingRequestId = null;
      this.stopWatchdog();
      this.rejectPendingPings("Connection closed");

      if (pairingOnlySocket) {
        if (this.connectionStatus === "Pairing") {
          this.lastError =
            "The local server could not complete automatic pairing";
          this.updateStatus("Server unavailable");
        }
        return;
      }

      if (!this.shouldReconnect || this.manuallyDisconnected) {
        this.updateStatus("Disconnected");
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = (error) => {
      if (!this.isCurrentSocket(socket, generation)) return;
      console.error("WebSocket error:", error);
    };

    return true;
  }

  async discoverServer({
    preferredPort = this.configuration.port,
    requireProof = Boolean(this.configuration.pairingToken),
  } = {}) {
    if (
      !this.fetchFunction ||
      !this.cryptoObject?.getRandomValues ||
      !this.cryptoObject?.subtle
    ) {
      throw new Error("Secure local server discovery is unavailable");
    }

    const nonceBytes = new Uint8Array(24);
    this.cryptoObject.getRandomValues(nonceBytes);
    const nonce = bytesToBase64Url(nonceBytes);

    const candidates = automaticPortCandidates(preferredPort);
    const discoveries = await Promise.all(
      candidates.map(async (port) => {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          this.discoveryTimeout
        );
        try {
          const response = await this.fetchFunction(
            `http://127.0.0.1:${port}/discover?nonce=${encodeURIComponent(
              nonce
            )}`,
            {
              cache: "no-store",
              signal: controller.signal,
            }
          );
          if (!response.ok) {
            return null;
          }
          const parsed = discoveryResponseSchema.safeParse(
            await response.json()
          );
          if (
            !parsed.success ||
            parsed.data.port !== port ||
            parsed.data.nonce !== nonce
          ) {
            return null;
          }
          if (
            requireProof &&
            !(await this.verifyDiscoveryProof(
              parsed.data.proof,
              nonce,
              port,
              parsed.data.protocolVersion
            ))
          ) {
            return null;
          }
          return port;
        } catch {
          return null;
        } finally {
          clearTimeout(timeout);
        }
      })
    );
    const selectedPort = discoveries.find((port) => port !== null);
    if (selectedPort !== undefined) {
      return selectedPort;
    }

    throw new Error(
      `No authenticated mcpX server was found on ports ${DEFAULT_SERVER_PORT}-${MAX_AUTOMATIC_SERVER_PORT}`
    );
  }

  async verifyDiscoveryProof(proof, nonce, port, protocolVersion) {
    const token = this.configuration.pairingToken;
    if (!token) {
      return false;
    }
    const encoder = new TextEncoder();
    const key = await this.cryptoObject.subtle.importKey(
      "raw",
      encoder.encode(token),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const normalizedProof = proof.replaceAll("-", "+").replaceAll("_", "/");
    const padding = "=".repeat((4 - (normalizedProof.length % 4)) % 4);
    const binary = atob(normalizedProof + padding);
    const proofBytes = Uint8Array.from(binary, (character) =>
      character.charCodeAt(0)
    );
    return this.cryptoObject.subtle.verify(
      "HMAC",
      key,
      proofBytes,
      encoder.encode(
        createDiscoveryProofPayload(nonce, port, protocolVersion)
      )
    );
  }

  disconnect({ remember = true } = {}) {
    this.shouldReconnect = false;
    this.manuallyDisconnected = true;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.stopWatchdog();
    this.rejectPendingPings("Disconnected");
    this.pendingPairingRequestId = null;

    const socket = this.socket;
    this.socket = null;
    if (this.pairingSocket === socket) {
      this.pairingSocket = null;
    }
    this.connectionGeneration++;
    if (
      socket &&
      (socket.readyState === this.WebSocketClass.OPEN ||
        socket.readyState === this.WebSocketClass.CONNECTING)
    ) {
      socket.close(1000, "Manual disconnect");
    }

    this.configuration.autoConnect = false;
    if (remember) {
      this.chromeApi.storage.local
        .set({ autoConnect: false })
        .catch?.(() => {});
    }
    this.updateStatus(
      this.configuration.pairingToken ? "Disconnected" : "Not configured"
    );
  }

  async forgetPairing() {
    this.disconnect({ remember: false });
    this.configuration = {
      port: this.configuration.port,
      pairingToken: null,
      autoConnect: false,
    };
    this.serverInfo = {
      version: null,
      protocolVersion: null,
      capabilities: [],
    };
    this.lastError = null;
    await this.chromeApi.storage.local.set({
      pairingToken: null,
      autoConnect: false,
    });
    this.updateStatus("Not configured");
    return this.getStatusSnapshot();
  }

  async handleAutomaticPairingResult(message) {
    if (
      !this.pendingPairingRequestId ||
      message.id !== this.pendingPairingRequestId
    ) {
      return false;
    }
    this.pendingPairingRequestId = null;

    if (!message.accepted) {
      this.shouldReconnect = false;
      this.configuration.autoConnect = false;
      this.lastError =
        message.error?.message || "The server rejected automatic pairing";
      await this.chromeApi.storage.local.set({ autoConnect: false });
      const status =
        message.error?.code === "INCOMPATIBLE_VERSION"
          ? "Incompatible version"
          : "Authentication failed";
      this.updateStatus(status);
      const socket = this.socket;
      if (this.pairingSocket === socket) {
        this.pairingSocket = null;
      }
      this.socket = null;
      this.connectionGeneration++;
      socket?.close(1008, status);
      return false;
    }

    await this.saveConfiguration({
      port: this.configuration.port,
      pairingToken: message.pairingToken,
    });
    this.shouldReconnect = true;
    this.manuallyDisconnected = false;
    if (this.pairingSocket === this.socket) {
      this.pairingSocket = null;
    }
    this.lastError = null;
    this.serverInfo = {
      version: message.serverVersion,
      protocolVersion: message.protocolVersion,
      capabilities: [],
    };
    this.sendProtocolMessage(
      createHelloMessage(
        this.chromeApi.runtime.getManifest().version,
        CAPABILITIES,
        message.pairingToken
      )
    );
    return true;
  }

  async handleRegistrationAcknowledgement(message) {
    if (message.accepted) {
      this.reconnectAttempts = 0;
      this.shouldReconnect = true;
      this.manuallyDisconnected = false;
      this.serverInfo = {
        version: message.serverVersion,
        protocolVersion: message.protocolVersion,
        capabilities: message.capabilities,
      };
      this.lastError = null;
      this.updateStatus("Connected");
      this.startWatchdog();
      return;
    }

    this.shouldReconnect = false;
    this.configuration.autoConnect = false;
    await this.chromeApi.storage.local.set({ autoConnect: false });
    const status =
      message.error?.code === "INCOMPATIBLE_VERSION"
        ? "Incompatible version"
        : "Authentication failed";
    this.lastError =
      message.error?.message || "The server rejected registration";
    this.updateStatus(status);
    const socket = this.socket;
    this.socket = null;
    this.connectionGeneration++;
    socket?.close(1008, status);
  }

  async testConnection() {
    if (
      this.connectionStatus !== "Connected" ||
      !this.socket ||
      this.socket.readyState !== this.WebSocketClass.OPEN
    ) {
      return { success: false, error: "Extension is not connected" };
    }

    let timestamp = Date.now();
    while (this.pendingPings.has(timestamp)) timestamp++;
    const startedAt = performance.now();

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingPings.delete(timestamp);
        resolve({ success: false, error: "Connection test timed out" });
      }, this.testTimeout);

      this.pendingPings.set(timestamp, {
        succeed: () => {
          clearTimeout(timeout);
          resolve({
            success: true,
            latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
            serverVersion: this.serverInfo.version,
            protocolVersion: this.serverInfo.protocolVersion,
          });
        },
        fail: (reason) => {
          clearTimeout(timeout);
          resolve({ success: false, error: reason });
        },
      });
      this.sendProtocolMessage(createHeartbeatMessage("ping", timestamp));
    });
  }

  handlePong(timestamp) {
    this.recordServerActivity();
    const pending = this.pendingPings.get(timestamp);
    if (pending) {
      this.pendingPings.delete(timestamp);
      pending.succeed();
      return true;
    }
    return false;
  }

  recordServerActivity() {
    if (this.connectionStatus === "Connected") {
      this.startWatchdog();
    }
  }

  getStatusSnapshot() {
    return {
      status: this.connectionStatus,
      configured: Boolean(this.configuration.pairingToken),
      port: this.configuration.port,
      hasPairingToken: Boolean(this.configuration.pairingToken),
      autoConnect: this.configuration.autoConnect,
      extensionVersion:
        this.chromeApi?.runtime?.getManifest?.().version ?? "unknown",
      protocolVersion: PROTOCOL_VERSION,
      serverVersion: this.serverInfo.version,
      serverProtocolVersion: this.serverInfo.protocolVersion,
      capabilities: this.serverInfo.capabilities,
      reconnectAttempt: this.reconnectAttempts,
      maxReconnectAttempts: this.maxReconnectAttempts,
      lastError: this.lastError,
    };
  }

  getComputedStatus() {
    return this.connectionStatus;
  }

  updateStatus(status) {
    this.connectionStatus = status;
    this.updatePopupStatus();
  }

  updatePopupStatus() {
    try {
      const sent = this.chromeApi.runtime.sendMessage({
        action: "status",
        ...this.getStatusSnapshot(),
      });
      sent?.catch?.(() => {});
    } catch {
      // The popup is not necessarily open.
    }
  }

  sendProtocolMessage(data) {
    const parsed = safeParseExtensionMessage(data);
    if (!parsed.success) {
      console.error("Refusing to send an invalid protocol message", parsed.error);
      return false;
    }

    if (
      this.socket &&
      this.socket.readyState === this.WebSocketClass.OPEN
    ) {
      this.socket.send(JSON.stringify(parsed.data));
      return true;
    }
    return false;
  }

  send(data) {
    return this.sendProtocolMessage(data);
  }

  handleMessage(event) {
    console.log("Received message:", event.data);
  }

  scheduleReconnect() {
    if (!this.shouldReconnect || this.manuallyDisconnected) {
      this.updateStatus("Disconnected");
      return;
    }
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.updateStatus("Server unavailable");
      return;
    }

    this.reconnectAttempts++;
    this.updateStatus("Reconnecting");
    const delay = Math.min(
      this.reconnectBaseDelay * 2 ** (this.reconnectAttempts - 1),
      this.reconnectMaxDelay
    );
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect({ manual: false });
    }, delay);
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  startWatchdog() {
    this.stopWatchdog();
    this.watchdogTimer = setTimeout(() => {
      this.watchdogTimer = null;
      if (
        this.socket &&
        this.socket.readyState === this.WebSocketClass.OPEN
      ) {
        console.error("Server heartbeat timed out");
        this.socket.close(1011, "Server heartbeat timeout");
      }
    }, this.serverSilenceTimeout);
  }

  stopWatchdog() {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  rejectPendingPings(reason) {
    for (const pending of this.pendingPings.values()) {
      pending.fail(reason);
    }
    this.pendingPings.clear();
  }

  isCurrentSocket(socket, generation) {
    return this.socket === socket && this.connectionGeneration === generation;
  }
}

export function markRequestCancelled(requestId) {
  cancelledRequestIds.add(requestId);
  const cleanup = setTimeout(
    () => cancelledRequestIds.delete(requestId),
    120_000
  );
  cleanup.unref?.();
}

export function consumeRequestCancellation(requestId) {
  return cancelledRequestIds.delete(requestId);
}

export function sendResponse(socket, _legacyType, requestId, data) {
  if (cancelledRequestIds.delete(requestId)) {
    console.warn(`Suppressing response for cancelled request ${requestId}`);
    return false;
  }

  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return false;
  }

  try {
    const protocolResponse =
      data.success === false || typeof data.error === "string"
        ? createErrorResponse(
            requestId,
            data.errorCode || inferErrorCode(data.error || "Unknown error"),
            data.error || "The extension request failed",
            data.retryable ?? false,
            data.errorDetails ?? data.details
          )
        : createSuccessResponse(requestId, responseResult(data));

    socket.send(JSON.stringify(protocolResponse));
    return true;
  } catch (error) {
    console.error("Unable to construct protocol response", errorMessage(error));
    return false;
  }
}

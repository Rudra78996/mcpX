import {
  CAPABILITIES,
  createDiscoveryProofPayload,
  createDiscoveryResponse,
  createErrorResponse,
  createHeartbeatMessage,
  createPairingResultMessage,
  helloAcknowledgementSchema,
  isCompatibleProtocolVersion,
  MESSAGE_VERSION,
  PRODUCT_VERSION,
  PROTOCOL_VERSION,
  safeParseExtensionMessage,
  type HelloAcknowledgement,
  type PairingResultMessage,
  type ServerMessage,
} from "@rpx_/mcpx-protocol";
import express from "express";
import { createHmac } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import type { BrowserConnection } from "./browser-request-broker.js";
import { BrowserRequestBroker } from "./browser-request-broker.js";
import {
  isAllowedAutomaticPairingOrigin,
  isAllowedWebSocketOrigin,
  pairingTokensEqual,
} from "./server-config.js";
import { WebSocket, WebSocketServer } from "ws";

const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const HANDSHAKE_TIMEOUT_MS = 10_000;

export interface BrowserControlServerOptions {
  pairingToken: string;
  extensionId?: string;
  broker?: BrowserRequestBroker;
  serverVersion?: string;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  handshakeTimeoutMs?: number;
}

export interface BrowserControlRuntime {
  server: HttpServer;
  webSocketServer: WebSocketServer;
  broker: BrowserRequestBroker;
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const body = `${message}\n`;
  socket.write(
    `HTTP/1.1 ${status} ${message}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: text/plain; charset=utf-8\r\n" +
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
      body
  );
  socket.destroy();
}

function candidateMessageId(rawMessage: string): string | undefined {
  try {
    const candidate: unknown = JSON.parse(rawMessage);
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      "id" in candidate &&
      typeof candidate.id === "string"
    ) {
      return candidate.id;
    }
  } catch {
    // The caller closes connections that do not contain usable JSON.
  }
  return undefined;
}

function rejectPairing(
  ws: WebSocket,
  result: PairingResultMessage,
  closeReason: string
): void {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(JSON.stringify(result), () => {
    ws.close(1008, closeReason);
  });
}

export function createBrowserControlServer(
  options: BrowserControlServerOptions
): BrowserControlRuntime {
  const app = express();
  const server = createServer(app);
  const webSocketServer = new WebSocketServer({ noServer: true });
  const broker = options.broker ?? new BrowserRequestBroker();
  const serverVersion = options.serverVersion ?? PRODUCT_VERSION;
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
  const heartbeatTimeoutMs =
    options.heartbeatTimeoutMs ?? HEARTBEAT_TIMEOUT_MS;
  const handshakeTimeoutMs =
    options.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS;

  if (options.pairingToken.length < 16 || options.pairingToken.length > 512) {
    throw new Error("The pairing token must contain 16-512 characters");
  }
  if (
    !Number.isFinite(heartbeatIntervalMs) ||
    heartbeatIntervalMs <= 0 ||
    !Number.isFinite(heartbeatTimeoutMs) ||
    heartbeatTimeoutMs <= heartbeatIntervalMs
  ) {
    throw new Error(
      "Heartbeat timeout must be greater than its positive interval"
    );
  }
  if (!Number.isFinite(handshakeTimeoutMs) || handshakeTimeoutMs <= 0) {
    throw new Error("Handshake timeout must be a positive number");
  }

  let extensionSocket: WebSocket | null = null;

  function listeningPort(): number | null {
    const address = server.address();
    return address && typeof address !== "string" ? address.port : null;
  }

  function sendProtocolMessage(
    ws: WebSocket,
    message: ServerMessage
  ): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  function rejectRegistration(
    ws: WebSocket,
    acknowledgement: HelloAcknowledgement,
    closeReason: string
  ): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    ws.send(JSON.stringify(acknowledgement), () => {
      ws.close(1008, closeReason);
    });
  }

  server.on("upgrade", (request, socket, head) => {
    const origin =
      typeof request.headers.origin === "string"
        ? request.headers.origin
        : undefined;

    if (request.url !== "/") {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }
    if (!isAllowedWebSocketOrigin(origin, options.extensionId)) {
      rejectUpgrade(socket, 403, "Forbidden");
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (ws) => {
      webSocketServer.emit("connection", ws, request);
    });
  });

  webSocketServer.on("connection", (ws, request) => {
    console.error(
      `[WS] Incoming connection from ${request.headers.origin ?? "no origin"}`
    );
    let registered = false;
    let pairingAttempted = false;
    let brokerConnection: BrowserConnection | null = null;
    let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    let lastPongAt = Date.now();
    let handshakeTimeout: ReturnType<typeof setTimeout> | null = setTimeout(
      () => {
        if (!registered && ws.readyState === WebSocket.OPEN) {
          ws.close(1008, "Authentication handshake timed out");
        }
      },
      handshakeTimeoutMs
    );
    handshakeTimeout.unref?.();

    const stopHandshakeTimeout = () => {
      if (handshakeTimeout) {
        clearTimeout(handshakeTimeout);
        handshakeTimeout = null;
      }
    };

    const stopHeartbeat = () => {
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
    };

    const startHeartbeat = () => {
      stopHeartbeat();
      lastPongAt = Date.now();
      heartbeatInterval = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          stopHeartbeat();
          return;
        }
        if (Date.now() - lastPongAt > heartbeatTimeoutMs) {
          console.error("[WS] Extension heartbeat timed out");
          ws.close(1011, "Heartbeat timeout");
          stopHeartbeat();
          return;
        }
        sendProtocolMessage(ws, createHeartbeatMessage("ping"));
      }, heartbeatIntervalMs);
    };

    ws.on("message", (message) => {
      const rawMessage = message.toString();
      const parsed = safeParseExtensionMessage(rawMessage);

      if (!parsed.success) {
        const id = candidateMessageId(rawMessage);
        console.error("[WS] Rejected invalid protocol message", parsed.error);

        if (id) {
          sendProtocolMessage(
            ws,
            createErrorResponse(
              id,
              "INVALID_REQUEST",
              "Message does not match mcpX protocol version 1",
              false
            )
          );
        } else {
          ws.close(1008, "Invalid mcpX protocol message");
        }
        return;
      }

      const data = parsed.data;

      if (data.type === "pair-request") {
        if (registered || pairingAttempted) {
          ws.close(1008, "Pairing has already been attempted");
          return;
        }
        pairingAttempted = true;

        if (!isCompatibleProtocolVersion(data.protocolVersion)) {
          rejectPairing(
            ws,
            createPairingResultMessage(data.id, serverVersion, {
              accepted: false,
              error: {
                code: "INCOMPATIBLE_VERSION",
                message: `Server protocol ${PROTOCOL_VERSION} cannot pair with extension protocol ${data.protocolVersion}`,
              },
            }),
            "Incompatible protocol version"
          );
          return;
        }

        const origin =
          typeof request.headers.origin === "string"
            ? request.headers.origin
            : undefined;
        if (
          !isAllowedAutomaticPairingOrigin(origin, options.extensionId)
        ) {
          rejectPairing(
            ws,
            createPairingResultMessage(data.id, serverVersion, {
              accepted: false,
              error: {
                code: "UNAUTHORIZED",
                message:
                  "Automatic pairing is available only to the trusted mcpX extension",
              },
            }),
            "Automatic pairing is not allowed"
          );
          return;
        }

        if (
          extensionSocket &&
          extensionSocket !== ws &&
          extensionSocket.readyState === WebSocket.OPEN
        ) {
          rejectPairing(
            ws,
            createPairingResultMessage(data.id, serverVersion, {
              accepted: false,
              error: {
                code: "UNAUTHORIZED",
                message: "Another extension session is already connected",
              },
            }),
            "Extension session already connected"
          );
          return;
        }

        sendProtocolMessage(
          ws,
          createPairingResultMessage(data.id, serverVersion, {
            accepted: true,
            pairingToken: options.pairingToken,
          })
        );
        console.error(
          `[WS] Issued an automatic pairing credential to ${origin}`
        );
        return;
      }

      if (data.type === "hello") {
        if (registered) {
          ws.close(1008, "Extension is already registered");
          return;
        }

        if (!isCompatibleProtocolVersion(data.protocolVersion)) {
          rejectRegistration(
            ws,
            helloAcknowledgementSchema.parse({
              version: MESSAGE_VERSION,
              type: "hello-ack",
              protocolVersion: PROTOCOL_VERSION,
              accepted: false,
              serverVersion,
              capabilities: CAPABILITIES,
              error: {
                code: "INCOMPATIBLE_VERSION",
                message: `Server protocol ${PROTOCOL_VERSION} cannot accept extension protocol ${data.protocolVersion}`,
              },
            }),
            "Incompatible protocol version"
          );
          return;
        }

        if (!pairingTokensEqual(options.pairingToken, data.pairingToken)) {
          rejectRegistration(
            ws,
            helloAcknowledgementSchema.parse({
              version: MESSAGE_VERSION,
              type: "hello-ack",
              protocolVersion: PROTOCOL_VERSION,
              accepted: false,
              serverVersion,
              capabilities: CAPABILITIES,
              error: {
                code: "UNAUTHORIZED",
                message: "The pairing token is invalid",
              },
            }),
            "Authentication failed"
          );
          return;
        }

        if (
          extensionSocket &&
          extensionSocket !== ws &&
          extensionSocket.readyState === WebSocket.OPEN
        ) {
          rejectRegistration(
            ws,
            helloAcknowledgementSchema.parse({
              version: MESSAGE_VERSION,
              type: "hello-ack",
              protocolVersion: PROTOCOL_VERSION,
              accepted: false,
              serverVersion,
              capabilities: CAPABILITIES,
              error: {
                code: "UNAUTHORIZED",
                message: "Another extension session is already connected",
              },
            }),
            "Extension session already connected"
          );
          return;
        }

        extensionSocket = ws;
        registered = true;
        stopHandshakeTimeout();
        brokerConnection = {
          isOpen: () => ws.readyState === WebSocket.OPEN,
          send: (message) => sendProtocolMessage(ws, message),
        };
        broker.attachConnection(brokerConnection);
        sendProtocolMessage(
          ws,
          helloAcknowledgementSchema.parse({
            version: MESSAGE_VERSION,
            type: "hello-ack",
            protocolVersion: PROTOCOL_VERSION,
            accepted: true,
            serverVersion,
            capabilities: CAPABILITIES,
          })
        );
        startHeartbeat();
        console.error(
          `[WS] Extension ${data.extensionVersion} authenticated with protocol ${data.protocolVersion}`
        );
        return;
      }

      if (!registered) {
        if (data.type === "response") {
          sendProtocolMessage(
            ws,
            createErrorResponse(
              data.id,
              "UNAUTHORIZED",
              "Authenticate with a hello message before sending responses",
              false
            )
          );
        } else {
          ws.close(1008, "Extension is not authenticated");
        }
        return;
      }

      if (data.type === "ping") {
        sendProtocolMessage(ws, createHeartbeatMessage("pong", data.timestamp));
        return;
      }

      if (data.type === "response") {
        if (!broker.handleResponse(data)) {
          console.error(`[Broker] Ignored late or unknown response ${data.id}`);
        }
        return;
      }

      if (data.type === "pong") {
        lastPongAt = Date.now();
        return;
      }

      if (data.type === "event") {
        console.error(`[WS] Extension event: ${data.event}`, data.payload);
      }
    });

    ws.on("error", (error) => {
      console.error("[WS] WebSocket error:", error);
      stopHandshakeTimeout();
      stopHeartbeat();
    });

    ws.on("close", (code, reason) => {
      console.error(`[WS] Connection closed: ${code} - ${reason.toString()}`);
      stopHandshakeTimeout();
      stopHeartbeat();
      if (ws === extensionSocket) {
        extensionSocket = null;
        if (brokerConnection) {
          broker.detachConnection(
            brokerConnection,
            "The browser extension WebSocket disconnected"
          );
        }
        console.error("[WS] Extension disconnected");
      }
    });
  });

  app.get("/discover", (req, res) => {
    const origin =
      typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    if (!isAllowedWebSocketOrigin(origin, options.extensionId)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const nonce = typeof req.query.nonce === "string" ? req.query.nonce : "";
    const port = listeningPort();
    if (!port) {
      res.status(503).json({ error: "Server is not listening" });
      return;
    }

    try {
      const proof = createHmac("sha256", options.pairingToken)
        .update(createDiscoveryProofPayload(nonce, port))
        .digest("base64url");
      if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      res.setHeader("Cache-Control", "no-store");
      res.json(createDiscoveryResponse(serverVersion, port, nonce, proof));
    } catch {
      res.status(400).json({ error: "Invalid discovery request" });
    }
  });

  app.get("/", (_req, res) => {
    res.json({
      name: "mcpX browser connection server",
      serverVersion,
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  app.get("/ws-status", (_req, res) => {
    const state = extensionSocket?.readyState;
    const status =
      state === WebSocket.OPEN
        ? "open"
        : state === WebSocket.CONNECTING
        ? "connecting"
        : state === WebSocket.CLOSED
        ? "closed"
        : state === WebSocket.CLOSING
        ? "closing"
        : "unknown";
    res.json({
      connected: status === "open",
      authenticated: registeredSocketIsOpen(extensionSocket),
      status,
      protocolVersion: PROTOCOL_VERSION,
      pendingRequests: broker.pendingCount,
      timestamp: Date.now(),
      clients: webSocketServer.clients.size,
    });
  });

  app.get("/health", (_req, res) => {
    res.json({
      status: "healthy",
      uptime: process.uptime(),
      timestamp: Date.now(),
      serverVersion,
      protocolVersion: PROTOCOL_VERSION,
      pendingRequests: broker.pendingCount,
      websocket: {
        connected: registeredSocketIsOpen(extensionSocket),
        clients: webSocketServer.clients.size,
      },
    });
  });

  return { server, webSocketServer, broker };
}

function registeredSocketIsOpen(socket: WebSocket | null): boolean {
  return socket?.readyState === WebSocket.OPEN;
}

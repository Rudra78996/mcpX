import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CAPABILITIES,
  createAuthenticationMessage,
  createCancellationMessage,
  createErrorResponse,
  createEventMessage,
  createHeartbeatMessage,
  createHelloMessage,
  createPairingRequestMessage,
  createPairingResultMessage,
  createRequest,
  createSuccessResponse,
  ERROR_CODES,
  extensionMessageSchema,
  helloAcknowledgementSchema,
  isCompatibleProtocolVersion,
  MESSAGE_VERSION,
  PROTOCOL_VERSION,
  REQUEST_METHODS,
  safeParseProtocolMessage,
  serverMessageSchema,
} from "@rpx_/mcpx-protocol";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(testDirectory, "..");

const validParams = {
  "tabs-list": {},
  "tab-current": {},
  "tab-activate": { tabId: 7, focusWindow: true },
  "tab-navigate": { tabId: 7, url: "https://example.com/next" },
  "open-tab": { url: "https://example.com", active: true },
  "close-tab": { tabId: 7 },
  "tab-back": { tabId: 7 },
  "tab-forward": {},
  "tab-click": { selector: "#submit", tabId: 7, timeoutMs: 5000 },
  "double-click": { ref: "e_document.1_1" },
  hover: { selector: "[data-testid=menu]" },
  "type-text": {
    text: "hello",
    testId: "controlled-input",
    mode: "replace",
    delay: 25,
  },
  "select-option": {
    values: ["beta"],
    role: "combobox",
    name: "Environment",
    tabId: 7,
  },
  scroll: {
    direction: "bottom",
    testId: "nested-scroll",
    distance: 300,
  },
  wait: {
    type: "element",
    testId: "delayed-button",
    state: "visible",
    timeoutMs: 2_000,
  },
  "press-key": {
    key: "Enter",
    testId: "name-input",
    modifiers: { ctrl: false },
  },
  screenshot: {
    format: "png",
    quality: 90,
    fullPage: false,
    maxBytes: 15_000_000,
    maxPixels: 100_000_000,
    timeoutMs: 20_000,
  },
  "console-start": { tabId: 7, maxEntries: 1000 },
  "console-logs": {
    levels: ["error"],
    sources: ["runtime-exception"],
    text: "fixture",
    limit: 100,
  },
  "console-clear": { tabId: 7 },
  "console-stop": { tabId: 7, clear: true },
  snapshot: { tabId: null, includeInteractive: true },
  "resolve-element": { role: "button", name: "Save", exact: true },
};

test("protocol exposes stable message, protocol, method, and capability versions", () => {
  assert.equal(MESSAGE_VERSION, 1);
  assert.equal(PROTOCOL_VERSION, 1);
  assert.equal(REQUEST_METHODS.length, 23);
  assert.ok(CAPABILITIES.includes("tabs"));
  assert.ok(CAPABILITIES.includes("dom"));
});

test("registration and authentication messages validate in the extension direction", () => {
  const hello = createHelloMessage(
    "1.1.0-alpha.1",
    ["tabs", "dom", "screenshots"],
    "secret"
  );
  const authentication = createAuthenticationMessage("secret");

  assert.equal(extensionMessageSchema.parse(hello).type, "hello");
  assert.equal(extensionMessageSchema.parse(authentication).type, "auth");
  assert.equal(isCompatibleProtocolVersion(hello.protocolVersion), true);
  assert.equal(isCompatibleProtocolVersion(PROTOCOL_VERSION + 1), false);
});

test("registration acknowledgements express accepted and rejected outcomes", () => {
  const accepted = helloAcknowledgementSchema.parse({
    version: 1,
    type: "hello-ack",
    protocolVersion: 1,
    accepted: true,
    serverVersion: "1.1.0",
    capabilities: ["tabs"],
  });
  const rejected = helloAcknowledgementSchema.parse({
    version: 1,
    type: "hello-ack",
    protocolVersion: 1,
    accepted: false,
    serverVersion: "1.1.0",
    capabilities: [],
    error: {
      code: "INCOMPATIBLE_VERSION",
      message: "Unsupported protocol version",
    },
  });

  assert.equal(serverMessageSchema.parse(accepted).accepted, true);
  assert.equal(serverMessageSchema.parse(rejected).accepted, false);
  assert.throws(() =>
    helloAcknowledgementSchema.parse({
      ...accepted,
      error: { code: "UNAUTHORIZED", message: "Impossible state" },
    })
  );
});

test("automatic pairing contracts bind one request to an accepted or rejected result", () => {
  const request = createPairingRequestMessage(
    "1.0.0",
    ["tabs", "dom"],
    "req_pair"
  );
  const accepted = createPairingResultMessage("req_pair", "1.1.0", {
    accepted: true,
    pairingToken: "automatic-pairing-token-1234",
  });
  const rejected = createPairingResultMessage("req_pair_denied", "1.1.0", {
    accepted: false,
    error: {
      code: "UNAUTHORIZED",
      message: "The extension origin is not trusted",
    },
  });

  assert.equal(extensionMessageSchema.parse(request).type, "pair-request");
  assert.equal(serverMessageSchema.parse(accepted).accepted, true);
  assert.equal(serverMessageSchema.parse(rejected).accepted, false);
  assert.throws(() =>
    createPairingResultMessage("req_pair_invalid", "1.1.0", {
      accepted: true,
      pairingToken: "short",
    })
  );
});

test("every request method has a validated parameter contract", () => {
  for (const method of REQUEST_METHODS) {
    const request = createRequest(method, validParams[method], `req_${method}`);
    assert.equal(serverMessageSchema.parse(request).type, "request");
    assert.equal(request.method, method);
  }
});

test("request validation rejects malformed and unknown messages deterministically", () => {
  assert.throws(() =>
    createRequest("open-tab", { url: "not-a-url" }, "req_invalid_url")
  );
  assert.throws(() =>
    createRequest("close-tab", { tabId: -1 }, "req_invalid_tab")
  );
  assert.throws(() =>
    createRequest(
      "screenshot",
      { format: "webp" },
      "req_invalid_screenshot_format",
    )
  );
  assert.throws(() =>
    createRequest(
      "screenshot",
      { format: "jpeg", quality: 100.5 },
      "req_invalid_screenshot_quality",
    )
  );
  assert.throws(() =>
    createRequest("tab-activate", { tabId: 0 }, "req_invalid_activate")
  );

  const invalidVersion = safeParseProtocolMessage({
    version: 2,
    type: "ping",
    timestamp: Date.now(),
  });
  const unknownField = safeParseProtocolMessage({
    version: 1,
    type: "cancel",
    id: "req_1",
    unexpected: true,
  });
  const invalidJson = safeParseProtocolMessage("{");

  assert.equal(invalidVersion.success, false);
  assert.equal(unknownField.success, false);
  assert.equal(invalidJson.success, false);
});

test("success and every required structured error code validate", () => {
  const success = createSuccessResponse("req_success", { tabId: 7 });
  assert.deepEqual(extensionMessageSchema.parse(success), success);

  for (const code of ERROR_CODES) {
    const failure = createErrorResponse(
      `req_${code}`,
      code,
      `${code} example`,
      code === "TIMEOUT" || code === "DISCONNECTED"
    );
    const parsed = extensionMessageSchema.parse(failure);
    assert.equal(parsed.type, "response");
    assert.equal(parsed.ok, false);
    assert.equal(parsed.error.code, code);
  }

  const interactabilityFailure = createErrorResponse(
    "req_interactable",
    "ELEMENT_NOT_INTERACTABLE",
    "The target element is disabled",
    false,
    { reason: "disabled", tag: "button" }
  );
  assert.deepEqual(interactabilityFailure.error.details, {
    reason: "disabled",
    tag: "button",
  });
});

test("event, cancellation, and heartbeat contracts validate in their directions", () => {
  const event = createEventMessage("tab.updated", { tabId: 7 });
  const cancellation = createCancellationMessage(
    "req_cancel",
    "Caller disconnected"
  );
  const ping = createHeartbeatMessage("ping", 123);
  const pong = createHeartbeatMessage("pong", 123);

  assert.deepEqual(extensionMessageSchema.parse(event), event);
  assert.deepEqual(serverMessageSchema.parse(cancellation), cancellation);
  assert.deepEqual(serverMessageSchema.parse(ping), ping);
  assert.deepEqual(extensionMessageSchema.parse(pong), pong);
});

test("the publishable JSON Schema is generated with the protocol build", async () => {
  await access(
    path.join(
      repositoryRoot,
      "protocol",
      "dist",
      "schema",
      "protocol-v1.schema.json"
    )
  );
});

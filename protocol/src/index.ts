import { z } from "zod";

export { PRODUCT_VERSION } from "./version.js";

export const MESSAGE_VERSION = 1 as const;
export const PROTOCOL_VERSION = 1 as const;

export const CAPABILITIES = [
  "tabs",
  "dom",
  "screenshots",
  "keyboard",
  "console",
  "history",
] as const;

export const REQUEST_METHODS = [
  "tabs-list",
  "tab-current",
  "tab-activate",
  "tab-navigate",
  "open-tab",
  "close-tab",
  "tab-back",
  "tab-forward",
  "tab-click",
  "double-click",
  "hover",
  "type-text",
  "select-option",
  "scroll",
  "wait",
  "press-key",
  "screenshot",
  "console-start",
  "console-logs",
  "console-clear",
  "console-stop",
  "snapshot",
  "resolve-element",
] as const;

export const ERROR_CODES = [
  "NOT_CONNECTED",
  "INCOMPATIBLE_VERSION",
  "UNAUTHORIZED",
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
] as const;

export type Capability = (typeof CAPABILITIES)[number];
export type RequestMethod = (typeof REQUEST_METHODS)[number];
export type ProtocolErrorCode = (typeof ERROR_CODES)[number];

const messageVersionSchema = z.literal(MESSAGE_VERSION);
const messageIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, "Message IDs contain unsupported characters");
const tabIdSchema = z.number().int().positive();
const timeoutSchema = z.number().int().positive().max(120_000);
const selectorSchema = z.string().trim().min(1).max(10_000);
const capabilitySchema = z.enum(CAPABILITIES);
const discoveryNonceSchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "Discovery nonce must be base64url text");
const discoveryProofSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]+$/, "Discovery proof must be base64url text");
const requestBase = {
  version: messageVersionSchema,
  type: z.literal("request"),
  id: messageIdSchema,
};

export const helloMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("hello"),
    extensionVersion: z.string().trim().min(1).max(64),
    protocolVersion: z.number().int().positive(),
    capabilities: z.array(capabilitySchema).min(1),
    pairingToken: z.string().min(1).max(512),
  })
  .strict();

export const helloAcknowledgementSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("hello-ack"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
    accepted: z.boolean(),
    serverVersion: z.string().trim().min(1).max(64),
    capabilities: z.array(capabilitySchema),
    error: z
      .object({
        code: z.enum(["INCOMPATIBLE_VERSION", "UNAUTHORIZED"]),
        message: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((message, context) => {
    if (message.accepted && message.error) {
      context.addIssue({
        code: "custom",
        message: "Accepted registrations cannot contain an error",
        path: ["error"],
      });
    }
    if (!message.accepted && !message.error) {
      context.addIssue({
        code: "custom",
        message: "Rejected registrations must contain an error",
        path: ["error"],
      });
    }
  });

export const authenticationMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("auth"),
    pairingToken: z.string().min(1).max(512),
  })
  .strict();

export const pairingRequestMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("pair-request"),
    id: messageIdSchema,
    extensionVersion: z.string().trim().min(1).max(64),
    protocolVersion: z.number().int().positive(),
    capabilities: z.array(capabilitySchema).min(1),
  })
  .strict();

export const pairingResultMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("pair-result"),
    id: messageIdSchema,
    protocolVersion: z.literal(PROTOCOL_VERSION),
    accepted: z.boolean(),
    serverVersion: z.string().trim().min(1).max(64),
    pairingToken: z.string().min(16).max(512).optional(),
    error: z
      .object({
        code: z.enum(["INCOMPATIBLE_VERSION", "UNAUTHORIZED"]),
        message: z.string().min(1).max(1000),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((message, context) => {
    if (message.accepted && !message.pairingToken) {
      context.addIssue({
        code: "custom",
        message: "Accepted pairing results must contain a pairing token",
        path: ["pairingToken"],
      });
    }
    if (message.accepted && message.error) {
      context.addIssue({
        code: "custom",
        message: "Accepted pairing results cannot contain an error",
        path: ["error"],
      });
    }
    if (!message.accepted && !message.error) {
      context.addIssue({
        code: "custom",
        message: "Rejected pairing results must contain an error",
        path: ["error"],
      });
    }
    if (!message.accepted && message.pairingToken) {
      context.addIssue({
        code: "custom",
        message: "Rejected pairing results cannot contain a pairing token",
        path: ["pairingToken"],
      });
    }
  });

export const discoveryResponseSchema = z
  .object({
    name: z.literal("mcpx"),
    version: messageVersionSchema,
    protocolVersion: z.literal(PROTOCOL_VERSION),
    serverVersion: z.string().trim().min(1).max(64),
    port: z.number().int().min(1).max(65_535),
    nonce: discoveryNonceSchema,
    proof: discoveryProofSchema,
  })
  .strict();

const openTabRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("open-tab"),
    params: z
      .object({
        url: z.url(),
        active: z.boolean().optional(),
        windowId: tabIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

const tabsListRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("tabs-list"),
    params: z
      .object({
        windowId: tabIdSchema.optional(),
        currentWindow: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const tabCurrentRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("tab-current"),
    params: z
      .object({
        windowId: tabIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

const tabActivateRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("tab-activate"),
    params: z
      .object({
        tabId: tabIdSchema,
        focusWindow: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const tabNavigateRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("tab-navigate"),
    params: z
      .object({
        url: z.url(),
        tabId: tabIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

const closeTabRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("close-tab"),
    params: z.object({ tabId: tabIdSchema }).strict(),
  })
  .strict();

const tabHistoryRequestSchema = (method: "tab-back" | "tab-forward") =>
  z
    .object({
      ...requestBase,
      method: z.literal(method),
      params: z.object({ tabId: tabIdSchema.optional() }).strict(),
    })
    .strict();

const selectorRequestSchema = (
  method: "tab-click" | "double-click" | "hover"
) =>
  z
    .object({
      ...requestBase,
      method: z.literal(method),
      params: z
        .object({
          ref: z.string().trim().min(1).max(256).optional(),
          selector: selectorSchema.optional(),
          testId: z.string().trim().min(1).max(1000).optional(),
          role: z.string().trim().min(1).max(128).optional(),
          name: z.string().trim().min(1).max(1000).optional(),
          text: z.string().trim().min(1).max(2000).optional(),
          exact: z.boolean().optional(),
          nth: z.number().int().nonnegative().max(10_000).optional(),
          tabId: tabIdSchema.optional(),
          timeoutMs: timeoutSchema.optional(),
        })
        .strict(),
    })
    .strict();

const typeTextRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("type-text"),
    params: z
      .object({
        text: z.string().max(1_000_000),
        ref: z.string().trim().min(1).max(256).optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        locatorText: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
        mode: z.enum(["replace", "append", "clear", "insert"]).optional(),
        delay: z.number().int().nonnegative().max(1_000).optional(),
        tabId: tabIdSchema.optional(),
        timeoutMs: timeoutSchema.optional(),
      })
      .strict(),
  })
  .strict();

const selectOptionRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("select-option"),
    params: z
      .object({
        values: z.array(z.string().max(10_000)).min(1).max(100),
        ref: z.string().trim().min(1).max(256).optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        text: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
        tabId: tabIdSchema.optional(),
        timeoutMs: timeoutSchema.optional(),
      })
      .strict(),
  })
  .strict();

const scrollRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("scroll"),
    params: z
      .object({
        direction: z.enum([
          "up",
          "down",
          "left",
          "right",
          "top",
          "bottom",
          "into-view",
        ]),
        distance: z.number().nonnegative().max(10_000_000).optional(),
        ref: z.string().trim().min(1).max(256).optional(),
        tabId: tabIdSchema.optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        text: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
        timeoutMs: timeoutSchema.optional(),
      })
      .strict(),
  })
  .strict();

const waitRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("wait"),
    params: z
      .object({
        type: z.enum(["time", "element", "navigation"]).optional(),
        value: z
          .union([z.number().nonnegative(), z.string().min(1)])
          .optional(),
        durationMs: z.number().int().nonnegative().max(120_000).optional(),
        state: z
          .enum([
            "attached",
            "detached",
            "visible",
            "hidden",
            "enabled",
            "disabled",
          ])
          .optional(),
        ref: z.string().trim().min(1).max(256).optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        text: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
        url: z.string().trim().min(1).max(10_000).optional(),
        fromUrl: z.string().trim().min(1).max(10_000).optional(),
        pollIntervalMs: z.number().int().min(10).max(1_000).optional(),
        timeoutMs: timeoutSchema.optional(),
        tabId: tabIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

const pressKeyRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("press-key"),
    params: z
      .object({
        key: z.string().min(1).max(128),
        ref: z.string().trim().min(1).max(256).optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        text: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
        modifiers: z
          .object({
            ctrl: z.boolean().optional(),
            alt: z.boolean().optional(),
            shift: z.boolean().optional(),
            meta: z.boolean().optional(),
          })
          .strict()
          .optional(),
        tabId: tabIdSchema.optional(),
        timeoutMs: timeoutSchema.optional(),
      })
      .strict(),
  })
  .strict();

const screenshotRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("screenshot"),
    params: z
      .object({
        format: z.enum(["png", "jpeg"]).optional(),
        quality: z.number().int().min(0).max(100).optional(),
        fullPage: z.boolean().optional(),
        tabId: tabIdSchema.optional(),
        maxBytes: z
          .number()
          .int()
          .positive()
          .max(50_000_000)
          .optional(),
        maxPixels: z
          .number()
          .int()
          .positive()
          .max(200_000_000)
          .optional(),
        timeoutMs: timeoutSchema.optional(),
      })
      .strict(),
  })
  .strict();

const consoleLogsRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("console-logs"),
    params: z
      .object({
        tabId: tabIdSchema.optional(),
        levels: z
          .array(z.enum(["log", "info", "warn", "error", "debug"]))
          .optional(),
        since: z.number().nonnegative().optional(),
        limit: z.number().int().min(1).max(1000).optional(),
        sources: z
          .array(
            z.enum([
              "console-api",
              "browser-log",
              "runtime-exception",
              "unhandled-rejection",
            ]),
          )
          .optional(),
        text: z.string().max(2000).optional(),
      })
      .strict(),
  })
  .strict();

const consoleStartRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("console-start"),
    params: z
      .object({
        tabId: tabIdSchema.optional(),
        maxEntries: z.number().int().min(10).max(5000).optional(),
      })
      .strict(),
  })
  .strict();

const consoleClearRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("console-clear"),
    params: z
      .object({
        tabId: tabIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

const consoleStopRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("console-stop"),
    params: z
      .object({
        tabId: tabIdSchema.optional(),
        clear: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();

const snapshotRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("snapshot"),
    params: z
      .object({
        tabId: tabIdSchema.nullable().optional(),
        includeInteractive: z.boolean().optional(),
        includeHidden: z.boolean().optional(),
        maxElements: z.number().int().min(1).max(500).optional(),
        maxTextLength: z.number().int().min(20).max(2000).optional(),
      })
      .strict(),
  })
  .strict();

const resolveElementRequestSchema = z
  .object({
    ...requestBase,
    method: z.literal("resolve-element"),
    params: z
      .object({
        tabId: tabIdSchema.optional(),
        ref: z.string().trim().min(1).max(256).optional(),
        selector: selectorSchema.optional(),
        testId: z.string().trim().min(1).max(1000).optional(),
        role: z.string().trim().min(1).max(128).optional(),
        name: z.string().trim().min(1).max(1000).optional(),
        text: z.string().trim().min(1).max(2000).optional(),
        exact: z.boolean().optional(),
        nth: z.number().int().nonnegative().max(10_000).optional(),
      })
      .strict(),
  })
  .strict();

export const requestMessageSchema = z.discriminatedUnion("method", [
  tabsListRequestSchema,
  tabCurrentRequestSchema,
  tabActivateRequestSchema,
  tabNavigateRequestSchema,
  openTabRequestSchema,
  closeTabRequestSchema,
  tabHistoryRequestSchema("tab-back"),
  tabHistoryRequestSchema("tab-forward"),
  selectorRequestSchema("tab-click"),
  selectorRequestSchema("double-click"),
  selectorRequestSchema("hover"),
  typeTextRequestSchema,
  selectOptionRequestSchema,
  scrollRequestSchema,
  waitRequestSchema,
  pressKeyRequestSchema,
  screenshotRequestSchema,
  consoleStartRequestSchema,
  consoleLogsRequestSchema,
  consoleClearRequestSchema,
  consoleStopRequestSchema,
  snapshotRequestSchema,
  resolveElementRequestSchema,
]);

export const protocolErrorSchema = z
  .object({
    code: z.enum(ERROR_CODES),
    message: z.string().min(1).max(10_000),
    retryable: z.boolean(),
    details: z.unknown().optional(),
  })
  .strict();

export const successResponseMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("response"),
    id: messageIdSchema,
    ok: z.literal(true),
    result: z.unknown().optional(),
  })
  .strict();

export const errorResponseMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("response"),
    id: messageIdSchema,
    ok: z.literal(false),
    error: protocolErrorSchema,
  })
  .strict();

export const responseMessageSchema = z.discriminatedUnion("ok", [
  successResponseMessageSchema,
  errorResponseMessageSchema,
]);

export const eventMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("event"),
    event: z.string().trim().min(1).max(128),
    payload: z.unknown().optional(),
  })
  .strict();

export const cancellationMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.literal("cancel"),
    id: messageIdSchema,
    reason: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const heartbeatMessageSchema = z
  .object({
    version: messageVersionSchema,
    type: z.enum(["ping", "pong"]),
    timestamp: z.number().int().nonnegative(),
  })
  .strict();

export const serverMessageSchema = z.union([
  helloAcknowledgementSchema,
  pairingResultMessageSchema,
  requestMessageSchema,
  errorResponseMessageSchema,
  cancellationMessageSchema,
  heartbeatMessageSchema,
]);

export const extensionMessageSchema = z.union([
  helloMessageSchema,
  authenticationMessageSchema,
  pairingRequestMessageSchema,
  responseMessageSchema,
  eventMessageSchema,
  heartbeatMessageSchema,
]);

export const protocolMessageSchema = z.union([
  helloMessageSchema,
  helloAcknowledgementSchema,
  authenticationMessageSchema,
  pairingRequestMessageSchema,
  pairingResultMessageSchema,
  requestMessageSchema,
  responseMessageSchema,
  eventMessageSchema,
  cancellationMessageSchema,
  heartbeatMessageSchema,
]);

export type HelloMessage = z.infer<typeof helloMessageSchema>;
export type HelloAcknowledgement = z.infer<
  typeof helloAcknowledgementSchema
>;
export type AuthenticationMessage = z.infer<
  typeof authenticationMessageSchema
>;
export type PairingRequestMessage = z.infer<
  typeof pairingRequestMessageSchema
>;
export type PairingResultMessage = z.infer<
  typeof pairingResultMessageSchema
>;
export type DiscoveryResponse = z.infer<typeof discoveryResponseSchema>;
export type RequestMessage = z.infer<typeof requestMessageSchema>;
export type ResponseMessage = z.infer<typeof responseMessageSchema>;
export type SuccessResponseMessage = z.infer<
  typeof successResponseMessageSchema
>;
export type ErrorResponseMessage = z.infer<typeof errorResponseMessageSchema>;
export type EventMessage = z.infer<typeof eventMessageSchema>;
export type CancellationMessage = z.infer<typeof cancellationMessageSchema>;
export type HeartbeatMessage = z.infer<typeof heartbeatMessageSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type ExtensionMessage = z.infer<typeof extensionMessageSchema>;
export type ProtocolMessage = z.infer<typeof protocolMessageSchema>;

function decodeJson(input: unknown): unknown {
  if (typeof input !== "string") {
    return input;
  }

  return JSON.parse(input);
}

export function parseProtocolMessage(input: unknown): ProtocolMessage {
  return protocolMessageSchema.parse(decodeJson(input));
}

export function safeParseProtocolMessage(input: unknown) {
  try {
    return protocolMessageSchema.safeParse(decodeJson(input));
  } catch (error) {
    return {
      success: false as const,
      error:
        error instanceof Error
          ? error
          : new Error("Message is not valid JSON"),
    };
  }
}

export function safeParseServerMessage(input: unknown) {
  try {
    return serverMessageSchema.safeParse(decodeJson(input));
  } catch (error) {
    return {
      success: false as const,
      error:
        error instanceof Error
          ? error
          : new Error("Server message is not valid JSON"),
    };
  }
}

export function safeParseExtensionMessage(input: unknown) {
  try {
    return extensionMessageSchema.safeParse(decodeJson(input));
  } catch (error) {
    return {
      success: false as const,
      error:
        error instanceof Error
          ? error
          : new Error("Extension message is not valid JSON"),
    };
  }
}

export function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `req_${globalThis.crypto.randomUUID()}`;
  }

  return `req_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2)}`;
}

export function createHelloMessage(
  extensionVersion: string,
  capabilities: readonly Capability[],
  pairingToken: string
): HelloMessage {
  return helloMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "hello",
    extensionVersion,
    protocolVersion: PROTOCOL_VERSION,
    capabilities: [...capabilities],
    pairingToken,
  });
}

export function createRequest(
  method: RequestMethod,
  params: unknown,
  id = createRequestId()
): RequestMessage {
  return requestMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "request",
    id,
    method,
    params,
  });
}

export function createAuthenticationMessage(
  pairingToken: string
): AuthenticationMessage {
  return authenticationMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "auth",
    pairingToken,
  });
}

export function createPairingRequestMessage(
  extensionVersion: string,
  capabilities: readonly Capability[],
  id = createRequestId()
): PairingRequestMessage {
  return pairingRequestMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "pair-request",
    id,
    extensionVersion,
    protocolVersion: PROTOCOL_VERSION,
    capabilities: [...capabilities],
  });
}

export function createPairingResultMessage(
  id: string,
  serverVersion: string,
  result:
    | { accepted: true; pairingToken: string }
    | {
        accepted: false;
        error: {
          code: "INCOMPATIBLE_VERSION" | "UNAUTHORIZED";
          message: string;
        };
      }
): PairingResultMessage {
  return pairingResultMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "pair-result",
    id,
    protocolVersion: PROTOCOL_VERSION,
    serverVersion,
    ...result,
  });
}

export function createDiscoveryProofPayload(
  nonce: string,
  port: number,
  protocolVersion = PROTOCOL_VERSION
): string {
  discoveryNonceSchema.parse(nonce);
  z.number().int().min(1).max(65_535).parse(port);
  z.number().int().positive().parse(protocolVersion);
  return `mcpx-discovery-v1:${nonce}:${port}:${protocolVersion}`;
}

export function createDiscoveryResponse(
  serverVersion: string,
  port: number,
  nonce: string,
  proof: string
): DiscoveryResponse {
  return discoveryResponseSchema.parse({
    name: "mcpx",
    version: MESSAGE_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    serverVersion,
    port,
    nonce,
    proof,
  });
}

export function createSuccessResponse(
  id: string,
  result?: unknown
): SuccessResponseMessage {
  return successResponseMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "response",
    id,
    ok: true,
    ...(result === undefined ? {} : { result }),
  });
}

export function createErrorResponse(
  id: string,
  code: ProtocolErrorCode,
  message: string,
  retryable: boolean,
  details?: unknown
): ErrorResponseMessage {
  return errorResponseMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "response",
    id,
    ok: false,
    error: {
      code,
      message,
      retryable,
      ...(details === undefined ? {} : { details }),
    },
  });
}

export function createEventMessage(
  event: string,
  payload?: unknown
): EventMessage {
  return eventMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "event",
    event,
    ...(payload === undefined ? {} : { payload }),
  });
}

export function createCancellationMessage(
  id: string,
  reason?: string
): CancellationMessage {
  return cancellationMessageSchema.parse({
    version: MESSAGE_VERSION,
    type: "cancel",
    id,
    ...(reason === undefined ? {} : { reason }),
  });
}

export function createHeartbeatMessage(
  type: "ping" | "pong",
  timestamp = Date.now()
): HeartbeatMessage {
  return heartbeatMessageSchema.parse({
    version: MESSAGE_VERSION,
    type,
    timestamp,
  });
}

export function isCompatibleProtocolVersion(version: number): boolean {
  return version === PROTOCOL_VERSION;
}

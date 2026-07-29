import type { RequestMethod } from "@rpx_/mcpx-protocol";
import {
  BrowserRequestError,
  type BrowserRequestOptions,
} from "../browser-request-broker.js";
import { browserRequestBroker } from "../browser-runtime.js";

export interface ToolResponse {
  [key: string]: unknown;
  content: Array<{
    type: "text";
    text: string;
  }>;
  isError?: true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  return fallback;
}

function requestTarget(params: unknown): Record<string, unknown> | null {
  if (!isRecord(params)) return null;
  const targetKeys = [
    "tabId",
    "ref",
    "selector",
    "testId",
    "role",
    "name",
    "text",
    "nth",
  ];
  const target = Object.fromEntries(
    targetKeys
      .filter((key) => params[key] !== undefined)
      .map((key) => [key, params[key]]),
  );
  return Object.keys(target).length ? target : null;
}

export function createToolResponse(
  content: unknown,
  isError = false
): ToolResponse {
  const text =
    typeof content === "string" ? content : JSON.stringify(content);
  return {
    content: [{ type: "text", text }],
    ...(isError ? { isError: true as const } : {}),
  };
}

export function createErrorResponse(
  message: string,
  error?: unknown
): ToolResponse {
  return createToolResponse(
    {
      success: false,
      error: errorMessage(error, message),
      code: "INVALID_REQUEST",
      retryable: false,
    },
    true
  );
}

export async function makeExtensionRequest(
  method: RequestMethod,
  params: unknown,
  options: BrowserRequestOptions = {}
): Promise<ToolResponse> {
  try {
    const result = await browserRequestBroker.request(method, params, options);
    return createToolResponse(
      isRecord(result)
        ? { success: true, ...result }
        : { success: true, result: result ?? null }
    );
  } catch (error) {
    if (error instanceof BrowserRequestError) {
      return createToolResponse(
        {
          success: false,
          tool: method,
          target: requestTarget(params),
          error: error.message,
          code: error.code,
          retryable: error.retryable,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
        true
      );
    }

    return createToolResponse(
      {
        success: false,
        tool: method,
        target: requestTarget(params),
        error: errorMessage(error, `${method} request failed`),
        code: "INTERNAL_ERROR",
        retryable: false,
      },
      true
    );
  }
}

export function validateUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeSelector(selector: string): string {
  return selector.trim().replace(/[<>]/g, "");
}

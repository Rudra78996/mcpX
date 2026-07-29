import { z } from "zod";
import {
  BrowserRequestError,
  type BrowserRequestOptions,
} from "../browser-request-broker.js";
import { browserRequestBroker } from "../browser-runtime.js";
import { createToolResponse } from "../utils/helpers.js";

export const screenshotToolSchema = {
  format: z.enum(["png", "jpeg"]).optional().default("png"),
  quality: z.number().int().min(0).max(100).optional().default(90),
  fullPage: z.boolean().optional().default(false),
  tabId: z.number().int().positive().optional(),
  maxBytes: z
    .number()
    .int()
    .positive()
    .max(50_000_000)
    .optional()
    .default(15_000_000),
  maxPixels: z
    .number()
    .int()
    .positive()
    .max(200_000_000)
    .optional()
    .default(100_000_000),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(120_000)
    .optional()
    .default(20_000),
};

export interface ScreenshotArgs {
  format?: "png" | "jpeg";
  quality?: number;
  fullPage?: boolean;
  tabId?: number;
  maxBytes?: number;
  maxPixels?: number;
  timeoutMs?: number;
}

export async function takeScreenshot(
  args: ScreenshotArgs,
  requestOptions: BrowserRequestOptions = {},
) {
  const timeoutMs = args.timeoutMs ?? 20_000;
  try {
    const result = await browserRequestBroker.request(
      "screenshot",
      {
        format: args.format ?? "png",
        quality: args.quality ?? 90,
        fullPage: args.fullPage ?? false,
        tabId: args.tabId,
        maxBytes: args.maxBytes ?? 15_000_000,
        maxPixels: args.maxPixels ?? 100_000_000,
        timeoutMs,
      },
      { ...requestOptions, timeoutMs },
    );
    const screenshot =
      typeof result === "object" && result !== null
        ? (result as Record<string, unknown>)
        : null;
    if (
      !screenshot ||
      typeof screenshot.data !== "string" ||
      typeof screenshot.mimeType !== "string"
    ) {
      throw new Error("The extension returned an invalid screenshot result");
    }

    const { data, mimeType, ...metadata } = screenshot;
    return {
      content: [
        {
          type: "image" as const,
          data,
          mimeType,
        },
        {
          type: "text" as const,
          text: JSON.stringify({ success: true, ...metadata }),
        },
      ],
    };
  } catch (error) {
    if (error instanceof BrowserRequestError) {
      return createToolResponse(
        {
          success: false,
          error: error.message,
          code: error.code,
          retryable: error.retryable,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
        true,
      );
    }
    return createToolResponse(
      {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        code: "INTERNAL_ERROR",
        retryable: false,
      },
      true,
    );
  }
}

export const screenshotToolDef = {
  name: "screenshot",
  description:
    "Capture an explicit tab viewport or full page as native PNG/JPEG image content.",
  schema: screenshotToolSchema,
  handler: takeScreenshot,
};

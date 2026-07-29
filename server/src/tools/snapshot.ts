import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const snapshotToolSchema = {
  tabId: z.number().int().positive().optional(),
  includeHidden: z.boolean().optional().default(false),
  maxElements: z.number().int().min(1).max(500).optional().default(200),
  maxTextLength: z.number().int().min(20).max(2000).optional().default(300),
};

export async function takeSnapshot(args?: {
  tabId?: number;
  includeHidden?: boolean;
  maxElements?: number;
  maxTextLength?: number;
}, options: BrowserRequestOptions = {}) {
  const {
    tabId,
    includeHidden = false,
    maxElements = 200,
    maxTextLength = 300,
  } = args || {};
  return await makeExtensionRequest("snapshot", {
    ...(tabId === undefined ? {} : { tabId }),
    includeHidden,
    maxElements,
    maxTextLength,
  }, options);
}

export const snapshotToolDef = {
  name: "snapshot",
  description:
    "Return a concise semantic page snapshot with stable element references. Raw full-page HTML is intentionally not returned.",
  schema: snapshotToolSchema,
  handler: takeSnapshot,
};

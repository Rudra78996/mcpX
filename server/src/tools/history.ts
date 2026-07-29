import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const backToolSchema = {
  tabId: z.number().int().positive().optional(),
};

export const forwardToolSchema = {
  tabId: z.number().int().positive().optional(),
};

export async function goBack(
  { tabId }: { tabId?: number },
  options: BrowserRequestOptions = {}
) {
  return await makeExtensionRequest("tab-back", { tabId }, options);
}

export async function goForward(
  { tabId }: { tabId?: number },
  options: BrowserRequestOptions = {}
) {
  return await makeExtensionRequest("tab-forward", { tabId }, options);
}

export const backToolDef = {
  name: "tab-back",
  description: "Go back in the active tab's history. Optionally pass tabId.",
  schema: backToolSchema,
  handler: goBack,
};

export const forwardToolDef = {
  name: "tab-forward",
  description: "Go forward in the active tab's history. Optionally pass tabId.",
  schema: forwardToolSchema,
  handler: goForward,
};

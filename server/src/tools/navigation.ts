import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import {
  makeExtensionRequest,
  validateUrl,
  createErrorResponse,
} from "../utils/helpers.js";

export const navigateToolSchema = {
  url: z.string().url(),
  active: z.boolean().optional().default(true),
  windowId: z.number().int().positive().optional(),
};

export async function navigateToUrl({
  url,
  active,
  windowId,
}: {
  url: string;
  active?: boolean;
  windowId?: number;
}, options: BrowserRequestOptions = {}) {
  if (!validateUrl(url)) {
    return createErrorResponse("Invalid URL provided");
  }

  return await makeExtensionRequest("open-tab", {
    url,
    active: active ?? true,
    ...(windowId === undefined ? {} : { windowId }),
  }, options);
}

export const navigationToolDef = {
  name: "open-tab",
  description:
    "Open a new browser tab to the given URL. Pass active=true to focus it.",
  schema: navigateToolSchema,
  handler: navigateToUrl,
};

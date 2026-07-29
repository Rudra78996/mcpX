import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

const locatorSchema = {
  ref: z.string().min(1).optional(),
  selector: z.string().min(1).optional(),
  testId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
  exact: z.boolean().optional().default(true),
  nth: z.number().int().nonnegative().optional(),
  tabId: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().max(120_000).optional().default(5000),
};

export const clickToolSchema = locatorSchema;
export const doubleClickToolSchema = locatorSchema;
export const hoverToolSchema = locatorSchema;

export interface InteractionLocator {
  ref?: string;
  selector?: string;
  testId?: string;
  role?: string;
  name?: string;
  text?: string;
  exact?: boolean;
  nth?: number;
  tabId?: number;
  timeoutMs?: number;
}

function requestInteraction(
  method: "tab-click" | "double-click" | "hover",
  args: InteractionLocator,
  options: BrowserRequestOptions,
) {
  return makeExtensionRequest(
    method,
    Object.fromEntries(
      Object.entries({
        ...args,
        timeoutMs: args.timeoutMs ?? 5000,
      }).filter(([, value]) => value !== undefined),
    ),
    { ...options, timeoutMs: args.timeoutMs ?? 5000 },
  );
}

export function clickElement(
  args: InteractionLocator,
  options: BrowserRequestOptions = {},
) {
  return requestInteraction("tab-click", args, options);
}

export function doubleClickElement(
  args: InteractionLocator,
  options: BrowserRequestOptions = {},
) {
  return requestInteraction("double-click", args, options);
}

export function hoverElement(
  args: InteractionLocator,
  options: BrowserRequestOptions = {},
) {
  return requestInteraction("hover", args, options);
}

export const clickToolDef = {
  name: "tab-click",
  description:
    "Click exactly once using a snapshot reference or semantic locator. Optionally pass tabId.",
  schema: clickToolSchema,
  handler: clickElement,
};

export const doubleClickToolDef = {
  name: "double-click",
  description:
    "Double-click exactly once using a snapshot reference or semantic locator.",
  schema: doubleClickToolSchema,
  handler: doubleClickElement,
};

export const hoverToolDef = {
  name: "hover",
  description:
    "Hover using a snapshot reference or semantic locator. Optionally pass tabId.",
  schema: hoverToolSchema,
  handler: hoverElement,
};

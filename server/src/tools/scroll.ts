import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const scrollToolSchema = {
  direction: z.enum([
    "up",
    "down",
    "left",
    "right",
    "top",
    "bottom",
    "into-view",
  ]),
  distance: z.number().nonnegative().max(10_000_000).optional().default(300),
  ref: z.string().min(1).optional(),
  selector: z.string().min(1).optional(),
  testId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
  exact: z.boolean().optional().default(true),
  nth: z.number().int().nonnegative().optional(),
  tabId: z.number().int().positive().optional(),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(120_000)
    .optional()
    .default(5_000),
};

export interface ScrollArgs {
  direction:
    | "up"
    | "down"
    | "left"
    | "right"
    | "top"
    | "bottom"
    | "into-view";
  distance?: number;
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

export function scrollPage(
  args: ScrollArgs,
  options: BrowserRequestOptions = {},
) {
  const timeoutMs = args.timeoutMs ?? 5_000;
  return makeExtensionRequest(
    "scroll",
    Object.fromEntries(
      Object.entries({
        ...args,
        distance: args.distance ?? 300,
        timeoutMs,
      }).filter(([, value]) => value !== undefined),
    ),
    { ...options, timeoutMs },
  );
}

export const scrollToolDef = {
  name: "tab-scroll",
  description:
    "Scroll the window, a resolved container, or a target into view and return before/after positions.",
  schema: scrollToolSchema,
  handler: scrollPage,
};

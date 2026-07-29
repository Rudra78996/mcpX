import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const keyPressToolSchema = {
  key: z.string().min(1).max(128),
  ctrl: z.boolean().optional().default(false),
  alt: z.boolean().optional().default(false),
  shift: z.boolean().optional().default(false),
  meta: z.boolean().optional().default(false),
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

export interface PressKeyArgs {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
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

export function pressKey(
  {
    key,
    ctrl,
    alt,
    shift,
    meta,
    timeoutMs = 5_000,
    ...locator
  }: PressKeyArgs,
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "press-key",
    {
      key,
      modifiers: {
        ctrl: ctrl ?? false,
        alt: alt ?? false,
        shift: shift ?? false,
        meta: meta ?? false,
      },
      ...Object.fromEntries(
        Object.entries(locator).filter(([, value]) => value !== undefined),
      ),
      timeoutMs,
    },
    { ...options, timeoutMs },
  );
}

export const keyPressToolDef = {
  name: "press-key",
  description:
    "Press a browser-native key or modifier combination on a resolved or focused element.",
  schema: keyPressToolSchema,
  handler: pressKey,
};

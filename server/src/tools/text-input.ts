import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const typeTextToolSchema = {
  text: z.string().max(1_000_000),
  ref: z.string().min(1).optional(),
  selector: z.string().min(1).optional(),
  testId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  locatorText: z.string().min(1).optional(),
  exact: z.boolean().optional().default(true),
  nth: z.number().int().nonnegative().optional(),
  mode: z
    .enum(["replace", "append", "clear", "insert"])
    .optional()
    .default("replace"),
  delay: z.number().int().nonnegative().max(1_000).optional().default(0),
  tabId: z.number().int().positive().optional(),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(120_000)
    .optional()
    .default(120_000),
};

export interface TypeTextArgs {
  text: string;
  ref?: string;
  selector?: string;
  testId?: string;
  role?: string;
  name?: string;
  locatorText?: string;
  exact?: boolean;
  nth?: number;
  mode?: "replace" | "append" | "clear" | "insert";
  delay?: number;
  tabId?: number;
  timeoutMs?: number;
}

export function typeText(
  args: TypeTextArgs,
  options: BrowserRequestOptions = {},
) {
  const timeoutMs = args.timeoutMs ?? 120_000;
  return makeExtensionRequest(
    "type-text",
    Object.fromEntries(
      Object.entries({
        ...args,
        mode: args.mode ?? "replace",
        delay: args.delay ?? 0,
        timeoutMs,
      }).filter(([, value]) => value !== undefined),
    ),
    { ...options, timeoutMs },
  );
}

export const typeTextToolDef = {
  name: "type-text",
  description:
    "Type into an input, textarea, or contenteditable target. Textareas and rich editors use browser-native insertion; simple inputs use direct DOM input.",
  schema: typeTextToolSchema,
  handler: typeText,
};

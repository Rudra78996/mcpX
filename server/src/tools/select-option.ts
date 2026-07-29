import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const selectOptionToolSchema = {
  values: z.array(z.string().max(10_000)).min(1).max(100),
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

export interface SelectOptionArgs {
  values: string[];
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

export function selectOption(
  args: SelectOptionArgs,
  options: BrowserRequestOptions = {},
) {
  const timeoutMs = args.timeoutMs ?? 5_000;
  return makeExtensionRequest(
    "select-option",
    Object.fromEntries(
      Object.entries({ ...args, timeoutMs }).filter(
        ([, value]) => value !== undefined,
      ),
    ),
    { ...options, timeoutMs },
  );
}

export const selectOptionToolDef = {
  name: "select-option",
  description:
    "Select one or more native select options by value and dispatch application-visible input/change events.",
  schema: selectOptionToolSchema,
  handler: selectOption,
};

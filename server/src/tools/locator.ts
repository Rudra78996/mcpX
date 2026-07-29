import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const resolveElementToolSchema = {
  tabId: z.number().int().positive().optional(),
  ref: z.string().min(1).optional(),
  selector: z.string().min(1).optional(),
  testId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
  exact: z.boolean().optional().default(true),
  nth: z.number().int().nonnegative().optional(),
};

export async function resolveElement(
  args: {
    tabId?: number;
    ref?: string;
    selector?: string;
    testId?: string;
    role?: string;
    name?: string;
    text?: string;
    exact?: boolean;
    nth?: number;
  },
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "resolve-element",
    Object.fromEntries(
      Object.entries(args).filter(([, value]) => value !== undefined),
    ),
    options,
  );
}

export const resolveElementToolDef = {
  name: "resolve-element",
  description:
    "Resolve one page element by snapshot reference, test ID, CSS, role/name, or text. Ambiguous locators require nth.",
  schema: resolveElementToolSchema,
  handler: resolveElement,
};

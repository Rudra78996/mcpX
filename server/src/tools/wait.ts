import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const waitToolSchema = {
  type: z.enum(["time", "element", "navigation"]).optional().default("time"),
  value: z.union([z.number().nonnegative(), z.string().min(1)]).optional(),
  durationMs: z.number().int().nonnegative().max(110_000).optional(),
  state: z
    .enum(["attached", "detached", "visible", "hidden", "enabled", "disabled"])
    .optional()
    .default("visible"),
  ref: z.string().min(1).optional(),
  selector: z.string().min(1).optional(),
  testId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  text: z.string().min(1).optional(),
  exact: z.boolean().optional().default(true),
  nth: z.number().int().nonnegative().optional(),
  url: z.string().min(1).optional(),
  fromUrl: z.string().min(1).optional(),
  pollIntervalMs: z.number().int().min(10).max(1_000).optional().default(50),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(120_000)
    .optional()
    .default(5_000),
  tabId: z.number().int().positive().optional(),
};

export interface WaitArgs {
  type?: "time" | "element" | "navigation";
  value?: number | string;
  durationMs?: number;
  state?: "attached" | "detached" | "visible" | "hidden" | "enabled" | "disabled";
  ref?: string;
  selector?: string;
  testId?: string;
  role?: string;
  name?: string;
  text?: string;
  exact?: boolean;
  nth?: number;
  url?: string;
  fromUrl?: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
  tabId?: number;
}

export function wait(
  args: WaitArgs,
  options: BrowserRequestOptions = {},
) {
  const type = args.type ?? "time";
  const parsedValue =
    typeof args.value === "string" && /^\d+$/.test(args.value.trim())
      ? Number(args.value)
      : args.value;
  const durationMs =
    args.durationMs ?? (type === "time" && typeof parsedValue === "number"
      ? parsedValue
      : undefined);
  const timeoutMs =
    args.timeoutMs ??
    (durationMs === undefined
      ? 5_000
      : Math.min(120_000, Math.max(1_000, durationMs + 1_000)));

  return makeExtensionRequest(
    "wait",
    Object.fromEntries(
      Object.entries({
        ...args,
        type,
        value: parsedValue,
        durationMs,
        state: args.state ?? "visible",
        pollIntervalMs: args.pollIntervalMs ?? 50,
        timeoutMs,
      }).filter(([, value]) => value !== undefined),
    ),
    { ...options, timeoutMs },
  );
}

export const waitToolDef = {
  name: "wait",
  description:
    "Wait for bounded time, element state, or navigation with cancellation support.",
  schema: waitToolSchema,
  handler: wait,
};

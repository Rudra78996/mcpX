import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const consoleStartToolSchema = {
  tabId: z.number().int().positive().optional(),
  maxEntries: z.number().int().min(10).max(5000).optional().default(1000),
};

export async function startConsoleMonitoring(
  {
    tabId,
    maxEntries,
  }: {
    tabId?: number;
    maxEntries?: number;
  },
  options: BrowserRequestOptions = {},
) {
  return await makeExtensionRequest(
    "console-start",
    { tabId, maxEntries: maxEntries ?? 1000 },
    options,
  );
}

export const consoleLogsToolSchema = {
  tabId: z.number().int().positive().optional(),
  levels: z
    .array(z.enum(["log", "info", "warn", "error", "debug"]))
    .optional(),
  sources: z
    .array(
      z.enum([
        "console-api",
        "browser-log",
        "runtime-exception",
        "unhandled-rejection",
      ]),
    )
    .optional(),
  since: z.number().nonnegative().optional(),
  text: z.string().max(2000).optional(),
  limit: z.number().int().min(1).max(1000).optional().default(100),
};

export async function getConsoleLogs(
  {
    tabId,
    levels,
    sources,
    since,
    text,
    limit,
  }: {
    tabId?: number;
    levels?: ("log" | "info" | "warn" | "error" | "debug")[];
    sources?: (
      | "console-api"
      | "browser-log"
      | "runtime-exception"
      | "unhandled-rejection"
    )[];
    since?: number;
    text?: string;
    limit?: number;
  },
  options: BrowserRequestOptions = {},
) {
  return await makeExtensionRequest(
    "console-logs",
    { tabId, levels, sources, since, text, limit: limit ?? 100 },
    options,
  );
}

export const consoleClearToolSchema = {
  tabId: z.number().int().positive().optional(),
};

export async function clearConsoleLogs(
  { tabId }: { tabId?: number },
  options: BrowserRequestOptions = {},
) {
  return await makeExtensionRequest("console-clear", { tabId }, options);
}

export const consoleStopToolSchema = {
  tabId: z.number().int().positive().optional(),
  clear: z.boolean().optional().default(true),
};

export async function stopConsoleMonitoring(
  {
    tabId,
    clear,
  }: {
    tabId?: number;
    clear?: boolean;
  },
  options: BrowserRequestOptions = {},
) {
  return await makeExtensionRequest(
    "console-stop",
    { tabId, clear: clear ?? true },
    options,
  );
}

export const consoleStartToolDef = {
  name: "console-start",
  description:
    "Start explicit console monitoring. Events emitted before monitoring starts cannot be recovered.",
  schema: consoleStartToolSchema,
  handler: startConsoleMonitoring,
};

export const consoleLogsToolDef = {
  name: "console-logs",
  description:
    "Read console and runtime events captured after console-start.",
  schema: consoleLogsToolSchema,
  handler: getConsoleLogs,
};

export const consoleClearToolDef = {
  name: "console-clear",
  description: "Clear stored console events without stopping monitoring.",
  schema: consoleClearToolSchema,
  handler: clearConsoleLogs,
};

export const consoleStopToolDef = {
  name: "console-stop",
  description: "Stop monitoring and release the Chrome debugger attachment.",
  schema: consoleStopToolSchema,
  handler: stopConsoleMonitoring,
};

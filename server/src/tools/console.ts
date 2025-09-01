import { z } from "zod";
import { makeExtensionRequest } from "../utils/helpers.js";

export const consoleLogsToolSchema = {
  tabId: z
    .number()
    .optional()
    .describe(
      "Tab ID to get console logs from. If not provided, uses the active tab."
    ),
  levels: z
    .array(z.enum(["log", "info", "warn", "error", "debug"]))
    .optional()
    .default(["log", "info", "warn", "error"])
    .describe(
      "Array of log levels to include. Defaults to ['log', 'info', 'warn', 'error']."
    ),
  since: z
    .number()
    .optional()
    .describe(
      "Timestamp (in milliseconds) to filter logs from. Only logs after this time will be returned."
    ),
  limit: z
    .number()
    .min(1)
    .max(1000)
    .optional()
    .default(100)
    .describe("Maximum number of logs to return. Defaults to 100, max 1000."),
};

export async function getConsoleLogs({
  tabId,
  levels,
  since,
  limit,
}: {
  tabId?: number;
  levels?: ("log" | "info" | "warn" | "error" | "debug")[];
  since?: number;
  limit?: number;
}) {
  return await makeExtensionRequest("console-logs", {
    tabId,
    levels: levels ?? ["log", "info", "warn", "error"],
    since,
    limit: limit ?? 100,
  });
}

export const consoleLogsToolDef = {
  name: "console-logs",
  description:
    "Get console logs from a browser tab. Captures console.log, console.info, console.warn, console.error, console.debug messages, as well as uncaught errors and unhandled promise rejections. Optionally filter by log levels, time range, and limit results.",
  schema: consoleLogsToolSchema,
  handler: getConsoleLogs,
};

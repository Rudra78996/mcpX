import { z } from "zod";
import { makeExtensionRequest } from "../utils/helpers.js";

export const snapshotToolSchema = {
  tabId: z.number().optional(),
  includeInteractive: z.boolean().optional().default(false),
};

export async function takeSnapshot(args?: {
  tabId?: number;
  includeInteractive?: boolean;
}) {
  const { tabId, includeInteractive = false } = args || {};
  return await makeExtensionRequest("snapshot", {
    tabId: tabId ?? null,
    includeInteractive,
  });
}

export const snapshotToolDef = {
  name: "snapshot",
  description:
    "Take a DOM snapshot. Default returns raw HTML; set includeInteractive=true to include metadata and interactive elements.",
  schema: snapshotToolSchema,
  handler: takeSnapshot,
};

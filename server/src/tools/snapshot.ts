import { z } from "zod";
import { makeExtensionRequest } from "../utils/helpers.js";

export const snapshotToolSchema = {
  tabId: z.number().optional(),
};

export async function takeSnapshot({ tabId }: { tabId?: number }) {
  return await makeExtensionRequest("snapshot", {
    tabId,
    includeInteractive: true,
  });
}

export const snapshotToolDef = {
  name: "snapshot",
  description:
    "Take a DOM snapshot of a specific tab with interactive elements. Optionally pass tabId.",
  schema: snapshotToolSchema,
  handler: takeSnapshot,
};

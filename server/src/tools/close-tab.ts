import { z } from "zod";
import { makeExtensionRequest } from "../utils/helpers.js";

export const closeTabToolSchema = {
  tabId: z
    .number()
    .positive()
    .describe("The ID of the tab to close. Must be a positive integer."),
};

export async function closeTab({ tabId }: { tabId: number }) {
  return await makeExtensionRequest("close-tab", {
    tabId,
  });
}

export const closeTabToolDef = {
  name: "close-tab",
  description:
    "Close a specific browser tab by its tab ID. The tab will be immediately closed and any unsaved data may be lost. Use with caution.",
  schema: closeTabToolSchema,
  handler: closeTab,
};

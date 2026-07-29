import { z } from "zod";
import type { BrowserRequestOptions } from "../browser-request-broker.js";
import { makeExtensionRequest } from "../utils/helpers.js";

export const tabsListToolSchema = {
  windowId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("List tabs only from this Chrome window."),
  currentWindow: z
    .boolean()
    .optional()
    .default(false)
    .describe("List tabs only from Chrome's current window."),
};

export const tabCurrentToolSchema = {
  windowId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Return the active tab from this specific Chrome window."),
};

export const tabActivateToolSchema = {
  tabId: z.number().int().positive(),
  focusWindow: z
    .boolean()
    .optional()
    .default(true)
    .describe("Also focus the Chrome window containing the tab."),
};

export const tabNavigateToolSchema = {
  url: z.string().url(),
  tabId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Navigate this tab; defaults to the active tab in the last focused window."),
};

export async function listTabs(
  {
    windowId,
    currentWindow = false,
  }: {
    windowId?: number;
    currentWindow?: boolean;
  },
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "tabs-list",
    {
      ...(windowId === undefined ? {} : { windowId }),
      ...(currentWindow ? { currentWindow: true } : {}),
    },
    options,
  );
}

export async function getCurrentTab(
  { windowId }: { windowId?: number },
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "tab-current",
    windowId === undefined ? {} : { windowId },
    options,
  );
}

export async function activateTab(
  {
    tabId,
    focusWindow = true,
  }: {
    tabId: number;
    focusWindow?: boolean;
  },
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "tab-activate",
    { tabId, focusWindow },
    options,
  );
}

export async function navigateTab(
  {
    url,
    tabId,
  }: {
    url: string;
    tabId?: number;
  },
  options: BrowserRequestOptions = {},
) {
  return makeExtensionRequest(
    "tab-navigate",
    {
      url,
      ...(tabId === undefined ? {} : { tabId }),
    },
    options,
  );
}

export const tabsListToolDef = {
  name: "tabs-list",
  description:
    "List open browser tabs across all windows, or filter by one window.",
  schema: tabsListToolSchema,
  handler: listTabs,
};

export const tabCurrentToolDef = {
  name: "tab-current",
  description:
    "Return the active tab from the last focused window or a specified window.",
  schema: tabCurrentToolSchema,
  handler: getCurrentTab,
};

export const tabActivateToolDef = {
  name: "tab-activate",
  description: "Activate a tab and optionally focus its containing window.",
  schema: tabActivateToolSchema,
  handler: activateTab,
};

export const tabNavigateToolDef = {
  name: "tab-navigate",
  description:
    "Navigate an existing tab to an HTTP or HTTPS URL, defaulting safely to the active tab.",
  schema: tabNavigateToolSchema,
  handler: navigateTab,
};

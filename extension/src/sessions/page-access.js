import { ExtensionRoutingError } from "../routing/method-registry.js";

const RESTRICTED_SCHEMES = new Set([
  "about:",
  "chrome:",
  "chrome-extension:",
  "devtools:",
  "edge:",
  "file:",
  "view-source:",
]);

const RESTRICTED_HOSTS = new Set([
  "chrome.google.com",
  "chromewebstore.google.com",
]);

export function assertScriptableTab(tab) {
  if (!tab || !Number.isInteger(tab.id)) {
    throw new ExtensionRoutingError("TAB_NOT_FOUND", "The target tab no longer exists");
  }

  if (!tab.url) {
    throw new ExtensionRoutingError(
      "RESTRICTED_PAGE",
      "Chrome has not exposed a scriptable URL for this tab",
    );
  }

  let url;
  try {
    url = new URL(tab.url);
  } catch {
    throw new ExtensionRoutingError(
      "RESTRICTED_PAGE",
      `The page URL cannot be scripted: ${tab.url}`,
    );
  }

  if (RESTRICTED_SCHEMES.has(url.protocol) || RESTRICTED_HOSTS.has(url.hostname)) {
    throw new ExtensionRoutingError(
      "RESTRICTED_PAGE",
      `Chrome does not allow MCP page automation on ${url.protocol}//${url.host || ""}`,
      { url: tab.url },
    );
  }

  return tab;
}

export async function resolveTargetTabId(chromeApi, requestedTabId = undefined) {
  if (Number.isInteger(requestedTabId)) {
    const tab = await chromeApi.tabs.get(requestedTabId);
    return assertScriptableTab(tab).id;
  }

  const tabs = await chromeApi.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  return assertScriptableTab(tab).id;
}

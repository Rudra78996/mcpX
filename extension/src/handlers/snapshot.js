import { sendResponse } from "../utils/connection.js";

const INTERACTIVE_ROLES = [
  "button",
  "link",
  "textbox",
  "checkbox",
  "combobox",
  "radio",
  "slider",
  "switch",
  "menuitem",
  "tab",
  "listbox",
  "option",
  "searchbox",
  "textarea",
  "progressbar",
  "spinbutton",
];

// Standalone injected function (no `this` references)
function injectedSnapshotScript(includeInteractive, interactiveRoles) {
  try {
    const html = document.documentElement.outerHTML;
    if (!includeInteractive) {
      // Return raw HTML string when interactive details are not requested
      return html;
    }

    const snapshot = {
      url: window.location.href,
      title: document.title,
      timestamp: Date.now(),
      interactiveElements: [],
    };

    snapshot.interactiveElements = extractInteractiveElements(interactiveRoles);
    return snapshot;
  } catch (error) {
    return { error: error.message };
  }

  function extractInteractiveElements(interactiveRoles) {
    const elements = [];
    const visited = new Set();

    const candidates = document.querySelectorAll(
      [
        "a",
        "button",
        "input",
        "select",
        "textarea",
        "option",
        "[role]",
        "[onclick]",
        "[onmousedown]",
        "[onmouseup]",
        "[tabindex]",
        "[contenteditable]",
        ".btn",
        ".button",
        ".click",
        ".clickable",
        ".interactive",
      ].join(",")
    );

    candidates.forEach((el) => {
      if (visited.has(el)) return;
      visited.add(el);

      try {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") return;

        const element = {
          selector: generateSelector(el),
          tag: el.tagName.toLowerCase(),
          text: getElementText(el),
          role: el.getAttribute("role") || inferRole(el),
          type: el.type || null,
          placeholder: el.placeholder || null,
          value: el.value || null,
          coordinates: {
            x: Math.round(rect.left + rect.width / 2),
            y: Math.round(rect.top + rect.height / 2),
          },
        };

        if (isLikelyInteractive(el, element.role, interactiveRoles)) {
          elements.push(element);
        }
      } catch (e) {
        // ignore
      }
    });

    return elements.slice(0, 100);
  }

  function generateSelector(element) {
    if (element.id) return `#${element.id}`;
    if (element.className) {
      const classes = element.className.trim().split(/\s+/).filter(Boolean);
      if (classes.length) {
        const selector = "." + classes.join(".");
        if (document.querySelectorAll(selector).length === 1) return selector;
      }
    }
    const attributes = ["data-testid", "data-id", "name", "aria-label"];
    for (const attr of attributes) {
      const value = element.getAttribute(attr);
      if (value) {
        const selector = `[${attr}="${value}"]`;
        if (document.querySelectorAll(selector).length === 1) return selector;
      }
    }

    let selector = element.tagName.toLowerCase();
    let parent = element.parentElement;
    let current = element;
    while (parent && document.querySelectorAll(selector).length > 1) {
      const siblings = Array.from(parent.children).filter(
        (el) => el.tagName === current.tagName
      );
      const index = siblings.indexOf(current) + 1;
      selector = `${parent.tagName.toLowerCase()} > ${current.tagName.toLowerCase()}:nth-child(${index})`;
      current = parent;
      parent = parent.parentElement;
    }
    return selector;
  }

  function getElementText(element) {
    const text = (
      element.textContent ||
      element.innerText ||
      element.getAttribute("aria-label") ||
      element.getAttribute("title") ||
      element.getAttribute("alt") ||
      element.value ||
      element.placeholder ||
      ""
    ).trim();
    return text.length > 100 ? text.substring(0, 100) + "..." : text;
  }

  function inferRole(element) {
    const tag = element.tagName.toLowerCase();
    const type = element.type;
    switch (tag) {
      case "button":
        return "button";
      case "a":
        return "link";
      case "input":
        switch (type) {
          case "button":
          case "submit":
          case "reset":
            return "button";
          case "checkbox":
            return "checkbox";
          case "radio":
            return "radio";
          default:
            return "textbox";
        }
      case "textarea":
        return "textbox";
      case "select":
        return "combobox";
      case "option":
        return "option";
      default:
        if (
          element.hasAttribute("onclick") ||
          element.hasAttribute("onmousedown") ||
          window.getComputedStyle(element).cursor === "pointer"
        ) {
          return "button";
        }
        return null;
    }
  }

  function isLikelyInteractive(element, role, interactiveRoles) {
    if (role && interactiveRoles.includes(role)) return true;
    const tag = element.tagName.toLowerCase();
    if (["a", "button", "input", "select", "textarea"].includes(tag))
      return true;
    if (
      element.hasAttribute("onclick") ||
      element.hasAttribute("onmousedown") ||
      element.hasAttribute("onmouseup")
    )
      return true;
    const style = window.getComputedStyle(element);
    if (style.cursor === "pointer") return true;
    const className = element.className || "";
    const patterns = [/\bbtn\b/, /\bbutton\b/, /\bclick\b/, /\binteractive\b/];
    return patterns.some((p) => p.test(className));
  }
}

export class SnapshotHandler {
  constructor(connectionManager) {
    this.connectionManager = connectionManager;
  }

  async handleSnapshot(msg) {
    console.log(
      `Received snapshot request for tabId: ${
        msg.tabId
      } (type: ${typeof msg.tabId})`
    );

    try {
      const domSnapshot = await this.takeSnapshotOfTab(
        msg.tabId,
        msg.includeInteractive
      );
      sendResponse(
        this.connectionManager.socket,
        "snapshot-result",
        msg.requestId,
        {
          result: domSnapshot,
        }
      );
    } catch (error) {
      sendResponse(
        this.connectionManager.socket,
        "snapshot-result",
        msg.requestId,
        {
          result: { error: error.message },
        }
      );
    }
  }

  async takeSnapshotOfURL(url, includeInteractive = true) {
    return new Promise((resolve, reject) => {
      // Try to find existing tab with the URL first
      chrome.tabs.query({ url: url }, (existingTabs) => {
        if (existingTabs.length > 0) {
          this.captureTabSnapshot(existingTabs[0].id, includeInteractive)
            .then(resolve)
            .catch(reject);
          return;
        }

        // Create new tab if none exists
        chrome.tabs.create({ url: url, active: false }, (tab) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }

          // Wait for tab to load
          const listener = (tabId, changeInfo) => {
            if (tabId === tab.id && changeInfo.status === "complete") {
              chrome.tabs.onUpdated.removeListener(listener);

              this.captureTabSnapshot(tab.id, includeInteractive)
                .then((snapshot) => {
                  // Close the tab after capturing
                  chrome.tabs.remove(tab.id);
                  resolve(snapshot);
                })
                .catch((error) => {
                  chrome.tabs.remove(tab.id);
                  reject(error);
                });
            }
          };

          chrome.tabs.onUpdated.addListener(listener);

          // Timeout after 30 seconds
          setTimeout(() => {
            chrome.tabs.onUpdated.removeListener(listener);
            chrome.tabs.remove(tab.id);
            reject(new Error("Tab loading timeout"));
          }, 30000);
        });
      });
    });
  }

  async takeSnapshotOfTab(tabId, includeInteractive = true) {
    if (!tabId && tabId !== 0) {
      console.log("No tabId provided, using active tab");
      return new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (chrome.runtime.lastError)
            return reject(new Error(chrome.runtime.lastError.message));
          if (!tabs.length) return reject(new Error("No active tab found"));
          const activeId = tabs[0].id;
          this.waitForTabComplete(activeId)
            .then(() => this.captureTabSnapshot(activeId, includeInteractive))
            .then(resolve)
            .catch(reject);
        });
      });
    }

    return this.waitForTabComplete(tabId).then(() =>
      this.captureTabSnapshot(tabId, includeInteractive)
    );
  }

  waitForTabComplete(tabId) {
    return new Promise((resolve) => {
      chrome.tabs.get(tabId, (tab) => {
        if (tab?.status === "complete") return resolve(true);
        const listener = (updatedTabId, changeInfo) => {
          if (updatedTabId === tabId && changeInfo.status === "complete") {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve(true);
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
        // Safety timeout
        setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve(true);
        }, 15000);
      });
    });
  }

  async captureTabSnapshot(tabId, includeInteractive = true) {
    const tryWorld = async (world) => {
      // Quick probe to ensure we can run in this world
      const probe = await chrome.scripting
        .executeScript({
          target: { tabId, allFrames: false },
          world,
          func: () => true,
        })
        .catch((e) => ({ error: e?.message || String(e) }));
      if (probe?.error)
        throw new Error(`Probe failed in ${world}: ${probe.error}`);

      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: false },
        world,
        args: [includeInteractive, INTERACTIVE_ROLES],
        func: injectedSnapshotScript,
      });

      if (!results || !results.length) {
        throw new Error(`No results returned in ${world}`);
      }
      const result = results[0].result;
      if (!result) throw new Error(`Empty result in ${world}`);
      return result;
    };

    try {
      console.log(`Capturing snapshot for tab: ${tabId}`);
      // Prefer ISOLATED (default) to avoid site CSP quirks
      try {
        const res = await tryWorld("ISOLATED");
        console.log(`Snapshot captured in ISOLATED world for tab: ${tabId}`);
        return res;
      } catch (e1) {
        console.warn(
          `ISOLATED world failed: ${e1?.message}. Retrying in MAIN world...`
        );
        const res = await tryWorld("MAIN");
        console.log(`Snapshot captured in MAIN world for tab: ${tabId}`);
        return res;
      }
    } catch (error) {
      console.error(`Error capturing snapshot for tab ${tabId}:`, error);
      return { error: error.message };
    }
  }
}

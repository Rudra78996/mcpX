import { sendResponse } from "../utils/connection.js";

export class UtilityHandler {
  constructor(connectionManager) {
    this.connectionManager = connectionManager;
  }

  async handleWait(msg) {
    console.log(`⏱️ Waiting for ${msg.value}ms`);

    try {
      // Simple time wait - always treat as time type
      await this.waitForTime(msg.value);

      sendResponse(
        this.connectionManager.socket,
        "wait-result",
        msg.requestId,
        {
          success: true,
          type: "time",
          value: msg.value,
          message: `Successfully waited for ${msg.value}ms`,
        }
      );
    } catch (error) {
      console.error(`❌ Wait failed:`, error);
      sendResponse(
        this.connectionManager.socket,
        "wait-result",
        msg.requestId,
        {
          success: false,
          type: "time",
          error: error.message,
        }
      );
    }
  }

  async waitForTime(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  async waitForElement(selector, tabId, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();

      const checkElement = async () => {
        try {
          const results = await chrome.scripting.executeScript({
            target: {
              tabId: tabId || (await this.getActiveTabId()),
              allFrames: true,
            },
            args: [selector],
            func: (sel) => {
              const element = document.querySelector(sel);
              if (!element) return false;

              // Check if element is clickable (visible and enabled)
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);

              return (
                rect.width > 0 &&
                rect.height > 0 &&
                style.visibility !== "hidden" &&
                style.display !== "none" &&
                !element.disabled
              );
            },
          });

          if (results && results[0] && results[0].result) {
            resolve(true);
          } else if (Date.now() - startTime >= timeout) {
            reject(
              new Error(`Element not found or not clickable: ${selector}`)
            );
          } else {
            setTimeout(checkElement, 100);
          }
        } catch (error) {
          reject(error);
        }
      };

      checkElement();
    });
  }

  async handlePressKey(msg) {
    console.log(`Pressing key: ${msg.key}`);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "press-key-result",
          msg.requestId,
          {
            success: false,
            error: "No active tab",
          }
        );
        return;
      }

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          args: [msg.key, msg.modifiers || {}],
          func: this.pressKeyScript,
        });

        const result = results[0]?.result;
        sendResponse(
          this.connectionManager.socket,
          "press-key-result",
          msg.requestId,
          {
            success: result?.success || false,
            error: result?.error,
            ...result,
          }
        );
      } catch (error) {
        sendResponse(
          this.connectionManager.socket,
          "press-key-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
          }
        );
      }
    });
  }

  async handleScreenshot(msg) {
    console.log("Taking screenshot");
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "screenshot-result",
          msg.requestId,
          {
            success: false,
            error: "No active tab",
          }
        );
        return;
      }

      // Mark this tab as active since we're taking a screenshot of it
      this.markTabAsActive(tabId);

      try {
        const options = {
          format: msg.format || "png",
          quality: msg.quality || 90,
        };

        let dataUrl;
        if (msg.fullPage) {
          // For full page screenshots, we need to handle this differently
          dataUrl = await chrome.tabs.captureVisibleTab(null, options);
        } else {
          dataUrl = await chrome.tabs.captureVisibleTab(null, options);
        }

        sendResponse(
          this.connectionManager.socket,
          "screenshot-result",
          msg.requestId,
          {
            success: true,
            dataUrl: dataUrl,
            format: msg.format || "png",
          }
        );
      } catch (error) {
        sendResponse(
          this.connectionManager.socket,
          "screenshot-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
          }
        );
      }
    });
  }

  async handleConsoleLogs(msg) {
    console.log("Getting console logs via DevTools", msg);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "console-logs-result",
          msg.requestId,
          {
            success: false,
            error: "No active tab",
          }
        );
        return;
      }

      // Mark this tab as active since we're requesting console logs from it
      this.markTabAsActive(tabId);

      try {
        // Ensure all arguments are serializable (no undefined values)
        const levels = Array.isArray(msg.levels)
          ? msg.levels
          : ["log", "info", "warn", "error"];
        const since = typeof msg.since === "number" ? msg.since : null;
        const limit = typeof msg.limit === "number" ? msg.limit : 100;

        console.log("Requesting console logs from DevTools:", {
          levels,
          since,
          limit,
        });

        // Request logs from DevTools script
        const response = await this.getConsoleLogsFromDevTools(
          tabId,
          levels,
          since,
          limit
        );

        console.log(
          `DevTools console logs retrieved: ${response.logs?.length || 0} logs`
        );

        sendResponse(
          this.connectionManager.socket,
          "console-logs-result",
          msg.requestId,
          response
        );
      } catch (error) {
        console.error("Error in handleConsoleLogs:", error);
        sendResponse(
          this.connectionManager.socket,
          "console-logs-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
            logs: [],
          }
        );
      }
    });
  }

  async waitForTime(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  async waitForElement(selector, tabId, timeout) {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();

      const checkElement = async () => {
        try {
          const results = await chrome.scripting.executeScript({
            target: {
              tabId: tabId || (await this.getActiveTabId()),
              allFrames: true,
            },
            args: [selector],
            func: (sel) => {
              return document.querySelector(sel) !== null;
            },
          });

          if (results[0]?.result) {
            resolve();
          } else if (Date.now() - startTime > timeout) {
            reject(
              new Error(`Element "${selector}" not found within ${timeout}ms`)
            );
          } else {
            setTimeout(checkElement, 500);
          }
        } catch (error) {
          reject(error);
        }
      };

      checkElement();
    });
  }

  async waitForNavigation(urlPattern, tabId, timeout) {
    return new Promise((resolve, reject) => {
      const targetTabId = tabId || null;
      let resolved = false;

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          reject(
            new Error(
              `Navigation to "${urlPattern}" not detected within ${timeout}ms`
            )
          );
        }
      }, timeout);

      const listener = (tabIdUpdated, changeInfo, tab) => {
        if (resolved) return;

        if (tabIdUpdated === targetTabId || targetTabId === null) {
          if (changeInfo.status === "complete" && tab.url) {
            const regex = new RegExp(urlPattern);
            if (regex.test(tab.url)) {
              resolved = true;
              clearTimeout(timer);
              chrome.tabs.onUpdated.removeListener(listener);
              resolve();
            }
          }
        }
      };

      chrome.tabs.onUpdated.addListener(listener);
    });
  }

  pressKeyScript(key, modifiers) {
    try {
      const element = document.activeElement || document.body;

      const keyboardEventOptions = {
        key: key,
        bubbles: true,
        cancelable: true,
        ctrlKey: modifiers.ctrl || false,
        altKey: modifiers.alt || false,
        shiftKey: modifiers.shift || false,
        metaKey: modifiers.meta || false,
      };

      element.dispatchEvent(new KeyboardEvent("keydown", keyboardEventOptions));
      element.dispatchEvent(
        new KeyboardEvent("keypress", keyboardEventOptions)
      );
      element.dispatchEvent(new KeyboardEvent("keyup", keyboardEventOptions));

      return { success: true, key, modifiers };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async getTargetTabId(explicitTabId, callback) {
    if (Number.isFinite(explicitTabId)) {
      callback(explicitTabId);
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs?.[0];
      callback(activeTab?.id ?? null);
    });
  }

  async getActiveTabId() {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        resolve(tabs?.[0]?.id ?? null);
      });
    });
  }

  async getConsoleLogsFromDevTools(tabId, levels, since, limit) {
    return new Promise((resolve, reject) => {
      console.log(
        `Console capture: Starting DevTools Protocol capture for tab ${tabId}`
      );

      // Check if we already have a debugger attached to this tab
      const existingLogs = this.getStoredLogs(tabId);

      // If we have recent logs and since filter allows them, return immediately
      if (
        existingLogs.length > 0 &&
        (!since || existingLogs[existingLogs.length - 1].timestamp >= since)
      ) {
        console.log(
          `Console capture: Using ${existingLogs.length} stored logs for tab ${tabId}`
        );
        const filteredLogs = this.filterAndLimitLogs(
          existingLogs,
          levels,
          since,
          limit
        );
        resolve({
          success: true,
          logs: filteredLogs,
          totalCaptured: existingLogs.length,
          captureStartTime: Date.now(),
          fromCache: true,
        });
        return;
      }

      let isAttached = false;
      let eventListener = null;
      const captureStartTime = Date.now();

      // Function to clean up
      const cleanup = () => {
        if (eventListener) {
          chrome.debugger.onEvent.removeListener(eventListener);
        }
        if (isAttached) {
          chrome.debugger.detach({ tabId }, () => {
            console.log("Console capture: Debugger detached from tab", tabId);
          });
        }
      };

      // Check if debugger is already attached
      chrome.debugger.getTargets((targets) => {
        const attachedTarget = targets.find(
          (target) => target.tabId === tabId && target.attached
        );

        if (attachedTarget) {
          console.log(
            "Console capture: Debugger already attached, reusing connection"
          );
          this.setupEventListenerForExistingSession(
            tabId,
            levels,
            since,
            limit,
            resolve,
            reject
          );
          return;
        }

        // Attach new debugger session
        chrome.debugger.attach({ tabId }, "1.3", () => {
          if (chrome.runtime.lastError) {
            console.error(
              "Console capture: Failed to attach debugger:",
              chrome.runtime.lastError
            );
            reject(
              new Error(
                `Failed to attach debugger: ${chrome.runtime.lastError.message}`
              )
            );
            return;
          }

          isAttached = true;
          console.log("Console capture: Debugger attached successfully");

          // Enable Runtime domain for console messages and exceptions
          chrome.debugger.sendCommand({ tabId }, "Runtime.enable", {}, () => {
            if (chrome.runtime.lastError) {
              cleanup();
              reject(
                new Error(
                  `Failed to enable Runtime: ${chrome.runtime.lastError.message}`
                )
              );
              return;
            }

            // Enable Log domain for browser-level logs
            chrome.debugger.sendCommand({ tabId }, "Log.enable", {}, () => {
              if (chrome.runtime.lastError) {
                console.warn(
                  "Console capture: Log domain not available:",
                  chrome.runtime.lastError
                );
              }

              // Set up event listener for all console events
              eventListener = (source, method, params) => {
                if (source.tabId !== tabId) return;
                this.handleConsoleEvent(source, method, params);
              };

              chrome.debugger.onEvent.addListener(eventListener);

              // Start collecting existing logs and wait for new ones
              setTimeout(() => {
                const allLogs = this.getStoredLogs(tabId);
                const filteredLogs = this.filterAndLimitLogs(
                  allLogs,
                  levels,
                  since,
                  limit
                );

                cleanup();
                resolve({
                  success: true,
                  logs: filteredLogs,
                  totalCaptured: allLogs.length,
                  captureStartTime: captureStartTime,
                });
              }, 1000); // Wait 1 second to collect logs
            });
          });
        });
      });

      // Cleanup on timeout
      setTimeout(() => {
        cleanup();
        const logs = this.getStoredLogs(tabId);
        const filteredLogs = this.filterAndLimitLogs(
          logs,
          levels,
          since,
          limit
        );
        resolve({
          success: true,
          logs: filteredLogs,
          totalCaptured: logs.length,
          captureStartTime: captureStartTime,
          timeout: true,
        });
      }, 5000); // 5 second timeout
    });
  }

  // Global storage for console logs per tab
  tabLogs = {};

  // Track which tabs are actively being monitored by mcpX tools
  activeMcpTabs = new Set();

  // Track which tabs have debugger attached
  debuggerAttachedTabs = new Set();

  // Initialize console monitoring for a tab ONLY when needed by mcpX tools
  initializeConsoleMonitoring(tabId) {
    if (!this.tabLogs[tabId]) {
      this.tabLogs[tabId] = [];
    }

    // Only attach if not already attached
    if (this.debuggerAttachedTabs.has(tabId)) {
      console.log(`Console monitor: Already attached to tab ${tabId}`);
      return;
    }

    // Check if debugger is already attached
    chrome.debugger.getTargets((targets) => {
      const attachedTarget = targets.find(
        (target) => target.tabId === tabId && target.attached
      );

      if (!attachedTarget) {
        chrome.debugger.attach({ tabId }, "1.3", () => {
          if (chrome.runtime.lastError) {
            console.log(
              `Console monitor: Could not attach to tab ${tabId}:`,
              chrome.runtime.lastError.message
            );
            return;
          }

          chrome.debugger.sendCommand({ tabId }, "Runtime.enable");
          chrome.debugger.sendCommand({ tabId }, "Log.enable");

          this.debuggerAttachedTabs.add(tabId);
          console.log(`Console monitor: Initialized for mcpX tab ${tabId}`);
        });
      } else {
        this.debuggerAttachedTabs.add(tabId);
      }
    });
  }

  // Mark a tab as being used by mcpX tools
  markTabAsActive(tabId) {
    this.activeMcpTabs.add(tabId);
    // Initialize console monitoring for this tab since it's now being used by mcpX
    this.initializeConsoleMonitoring(tabId);
  }

  // Check if a tab is being used by mcpX tools
  isTabActive(tabId) {
    return this.activeMcpTabs.has(tabId);
  }

  // Handle console events from Chrome DevTools Protocol
  handleConsoleEvent(source, method, params) {
    const tabId = source.tabId;

    // Only process events from tabs that are actively being used by mcpX
    if (!this.isTabActive(tabId)) {
      return;
    }

    if (!this.tabLogs[tabId]) {
      this.tabLogs[tabId] = [];
    }

    let logEntry = null;

    switch (method) {
      case "Runtime.consoleAPICalled":
        logEntry = {
          level: params.type,
          timestamp: params.timestamp
            ? Math.floor(params.timestamp * 1000)
            : Date.now(),
          args: this.serializeConsoleArgs(params.args),
          url: "page-context",
          stackTrace: params.stackTrace ? params.stackTrace.callFrames : null,
          source: "console-api",
        };
        break;

      case "Log.entryAdded":
        const entry = params.entry;
        logEntry = {
          level: entry.level || "log",
          timestamp: entry.timestamp
            ? Math.floor(entry.timestamp * 1000)
            : Date.now(),
          args: [entry.text || entry.message || "Unknown log message"],
          url: entry.url || "page-context",
          source: entry.source || "console",
          lineNumber: entry.lineNumber,
        };
        break;

      case "Runtime.exceptionThrown":
        const exception = params.exceptionDetails;
        logEntry = {
          level: "error",
          timestamp: params.timestamp
            ? Math.floor(params.timestamp * 1000)
            : Date.now(),
          args: [
            exception.exception?.description ||
              exception.text ||
              "Runtime Exception",
            exception.url
              ? `at ${exception.url}:${exception.lineNumber}:${exception.columnNumber}`
              : "",
          ].filter(Boolean),
          url: exception.url || "runtime-exception",
          stackTrace: exception.stackTrace
            ? exception.stackTrace.callFrames
            : null,
          source: "runtime-exception",
        };
        break;

      case "Runtime.exceptionRevoked":
        // Handle when exceptions are caught/resolved
        break;
    }

    if (logEntry) {
      this.tabLogs[tabId].push(logEntry);

      // Keep only last 1000 logs per tab to prevent memory issues
      if (this.tabLogs[tabId].length > 1000) {
        this.tabLogs[tabId] = this.tabLogs[tabId].slice(-500);
      }
    }
  }

  // Serialize console arguments for storage
  serializeConsoleArgs(args) {
    return (args || []).map((arg) => {
      try {
        switch (arg.type) {
          case "string":
          case "number":
          case "boolean":
            return arg.value;
          case "undefined":
            return "undefined";
          case "object":
            if (arg.subtype === "null") {
              return null;
            } else if (arg.preview) {
              if (arg.preview.properties) {
                const obj = {};
                arg.preview.properties.forEach((prop) => {
                  obj[prop.name] =
                    prop.value || prop.valuePreview?.description || "[Object]";
                });
                return obj;
              }
              return arg.preview.description || "[Object]";
            } else if (arg.description) {
              return arg.description;
            }
            return "[Object]";
          case "function":
            return arg.description || "[Function]";
          case "symbol":
            return arg.description || "[Symbol]";
          default:
            return arg.description || String(arg.value || arg.type);
        }
      } catch (e) {
        return "[Unserializable]";
      }
    });
  }

  // Get stored logs for a tab
  getStoredLogs(tabId) {
    return this.tabLogs[tabId] || [];
  }

  // Filter and limit logs based on criteria
  filterAndLimitLogs(logs, levels, since, limit) {
    let filteredLogs = logs;

    // Filter by levels
    if (levels && levels.length > 0) {
      filteredLogs = filteredLogs.filter((log) => levels.includes(log.level));
    }

    // Filter by timestamp
    if (since) {
      filteredLogs = filteredLogs.filter((log) => log.timestamp >= since);
    }

    // Apply limit (get most recent logs)
    if (limit && limit > 0) {
      filteredLogs = filteredLogs.slice(-limit);
    }

    return filteredLogs;
  }

  // Setup event listener for existing debugger session
  setupEventListenerForExistingSession(
    tabId,
    levels,
    since,
    limit,
    resolve,
    reject
  ) {
    const existingLogs = this.getStoredLogs(tabId);
    const filteredLogs = this.filterAndLimitLogs(
      existingLogs,
      levels,
      since,
      limit
    );

    // Wait a moment for any new logs, then return
    setTimeout(() => {
      const updatedLogs = this.getStoredLogs(tabId);
      const finalFilteredLogs = this.filterAndLimitLogs(
        updatedLogs,
        levels,
        since,
        limit
      );

      resolve({
        success: true,
        logs: finalFilteredLogs,
        totalCaptured: updatedLogs.length,
        captureStartTime: Date.now(),
        reuseSession: true,
      });
    }, 500);
  }

  // Clean up logs for a tab (called when tab is closed or no longer needed)
  cleanupTabLogs(tabId) {
    delete this.tabLogs[tabId];
    this.activeMcpTabs.delete(tabId);
    this.debuggerAttachedTabs.delete(tabId);

    chrome.debugger.detach({ tabId }, () => {
      console.log(`Console monitor: Cleaned up tab ${tabId}`);
    });
  }
}

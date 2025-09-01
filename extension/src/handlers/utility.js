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
      console.log(`Console capture: Levels: ${JSON.stringify(levels)}`);
      console.log(`Console capture: Since: ${since}, Limit: ${limit}`);

      const logs = [];
      let isAttached = false;
      let eventListener = null;
      let captureStartTime = Date.now();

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

      // Function to serialize console arguments
      const serializeArgs = (args) => {
        return (args || []).map((arg) => {
          try {
            if (arg.type === "string") {
              return arg.value;
            } else if (arg.type === "number") {
              return arg.value;
            } else if (arg.type === "boolean") {
              return arg.value;
            } else if (arg.type === "undefined") {
              return "undefined";
            } else if (arg.type === "object") {
              if (arg.subtype === "null") {
                return "null";
              } else if (arg.preview) {
                // Handle object preview
                if (arg.preview.properties) {
                  const obj = {};
                  arg.preview.properties.forEach((prop) => {
                    obj[prop.name] =
                      prop.value ||
                      prop.valuePreview?.description ||
                      "[Object]";
                  });
                  return JSON.stringify(obj);
                }
                return arg.preview.description || "[Object]";
              } else if (arg.description) {
                return arg.description;
              } else {
                return "[Object]";
              }
            } else if (arg.description) {
              return arg.description;
            } else {
              return String(arg.value || arg.type);
            }
          } catch (e) {
            return "[Unserializable]";
          }
        });
      };

      // Attach debugger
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

        // Enable Runtime domain to capture console messages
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

          console.log("Console capture: Runtime domain enabled");

          // Enable Log domain to capture console.* calls
          chrome.debugger.sendCommand({ tabId }, "Log.enable", {}, () => {
            if (chrome.runtime.lastError) {
              console.warn(
                "Console capture: Log domain not available:",
                chrome.runtime.lastError
              );
            } else {
              console.log("Console capture: Log domain enabled");
            }

            // Enable Page domain for page reload functionality
            chrome.debugger.sendCommand({ tabId }, "Page.enable", {}, () => {
              if (chrome.runtime.lastError) {
                console.warn(
                  "Console capture: Page domain not available:",
                  chrome.runtime.lastError
                );
              } else {
                console.log("Console capture: Page domain enabled");
              }
            });

            // Set up event listener for console messages
            eventListener = (source, method, params) => {
              if (source.tabId !== tabId) return;

              // Handle Runtime.consoleAPICalled (console.log, etc.)
              if (method === "Runtime.consoleAPICalled") {
                const logLevel = params.type;

                if (levels.includes(logLevel)) {
                  const timestamp = params.timestamp
                    ? params.timestamp * 1000
                    : Date.now();
                  if (!since || timestamp >= since) {
                    const serializedArgs = serializeArgs(params.args);

                    const logEntry = {
                      level: logLevel,
                      timestamp: timestamp,
                      args: serializedArgs,
                      url: params.executionContextId
                        ? "page-context"
                        : "unknown",
                      userAgent: navigator.userAgent,
                      stackTrace: params.stackTrace
                        ? params.stackTrace.callFrames
                        : null,
                    };

                    logs.push(logEntry);
                    console.log(
                      "Console capture: Captured console API call:",
                      logEntry
                    );
                  }
                }
              }

              // Handle Log.entryAdded (console messages from Log domain)
              else if (method === "Log.entryAdded") {
                const entry = params.entry;
                const logLevel = entry.level || "log";

                if (levels.includes(logLevel)) {
                  const timestamp = entry.timestamp
                    ? entry.timestamp * 1000
                    : Date.now();
                  if (!since || timestamp >= since) {
                    const logEntry = {
                      level: logLevel,
                      timestamp: timestamp,
                      args: [
                        entry.text || entry.message || "Unknown log message",
                      ],
                      url: entry.url || "page-context",
                      userAgent: navigator.userAgent,
                      source: entry.source || "console",
                      lineNumber: entry.lineNumber,
                    };

                    logs.push(logEntry);
                    console.log(
                      "Console capture: Captured log entry:",
                      logEntry
                    );
                  }
                }
              }

              // Handle Runtime.exceptionThrown
              else if (method === "Runtime.exceptionThrown") {
                if (levels.includes("error")) {
                  const timestamp = params.timestamp
                    ? params.timestamp * 1000
                    : Date.now();
                  if (!since || timestamp >= since) {
                    const exception = params.exceptionDetails;
                    const logEntry = {
                      level: "error",
                      timestamp: timestamp,
                      args: [
                        exception.exception?.description ||
                          exception.text ||
                          "Runtime Exception",
                        exception.url
                          ? `at ${exception.url}:${exception.lineNumber}:${exception.columnNumber}`
                          : "",
                      ].filter(Boolean),
                      url: exception.url || "runtime-exception",
                      userAgent: navigator.userAgent,
                      stackTrace: exception.stackTrace
                        ? exception.stackTrace.callFrames
                        : null,
                    };

                    logs.push(logEntry);
                    console.log(
                      "Console capture: Captured runtime exception:",
                      logEntry
                    );
                  }
                }
              }
            };

            // Add event listener
            chrome.debugger.onEvent.addListener(eventListener);

            // Try to trigger real website activity that generates actual console logs
            chrome.debugger.sendCommand(
              { tabId },
              "Runtime.evaluate",
              {
                expression: `
                // Try to trigger real website activity and capture actual logs
                (function() {
                  console.log("🔍 DevTools Protocol: Starting real log capture");
                  
                  // For LeetCode specifically, try to trigger the actual errors we saw
                  if (window.location.href.includes('leetcode')) {
                    // Try to trigger worker errors by accessing worker-related objects
                    try {
                      if (typeof Worker !== 'undefined') {
                        // Don't create actual worker, just access related objects that might trigger logs
                        console.log("🔧 Worker constructor available");
                        
                        // Try to access objects that might trigger the "worker error Event undefined undefined"
                        if (window.webpackChunkName || window.__webpack_require__) {
                          // Access webpack objects that might trigger logs
                          console.log("📦 Webpack environment detected");
                        }
                      }
                    } catch (e) {
                      console.error("🚨 Worker access error:", e.message);
                    }
                    
                    // Try to trigger network-related errors
                    try {
                      // Check for failed resources and try to reload them (which might generate new errors)
                      if (window.performance && window.performance.getEntries) {
                        const entries = window.performance.getEntries();
                        const failedEntries = entries.filter(entry => {
                          // Look for resources that failed to load
                          return entry.name && (
                            entry.name.includes('gio.js') || 
                            entry.name.includes('new-libs') ||
                            entry.transferSize === 0
                          );
                        });
                        
                        if (failedEntries.length > 0) {
                          console.error("🚨 Found failed network resources:", failedEntries.length);
                          failedEntries.forEach(entry => {
                            console.error("❌ Failed resource:", entry.name);
                          });
                        }
                      }
                    } catch (e) {
                      console.error("🔥 Network check error:", e.message);
                    }
                    
                    // Try to access objects that might trigger promise rejections
                    try {
                      // Create a promise that will be rejected to trigger "Uncaught (in promise)" error
                      setTimeout(() => {
                        Promise.reject(new Error("Test promise rejection")).catch(() => {
                          // Catch it to prevent actual uncaught promise, but still might trigger logs
                        });
                      }, 100);
                      
                      // Try to access fetch or other async operations that might fail
                      if (typeof fetch !== 'undefined') {
                        // Try to fetch a resource that might fail (but don't actually make the request)
                        console.log("🌐 Fetch API available for potential network operations");
                      }
                    } catch (e) {
                      console.error("🔥 Promise/Fetch error:", e.message);
                    }
                  }
                  
                  // Try to trigger some common JavaScript errors that websites often have
                  setTimeout(() => {
                    try {
                      // Access potentially undefined objects (common source of errors)
                      if (window.someUndefinedObject && window.someUndefinedObject.someMethod) {
                        window.someUndefinedObject.someMethod();
                      }
                    } catch (e) {
                      console.error("🚨 Undefined object access:", e.message);
                    }
                  }, 150);
                  
                  setTimeout(() => {
                    try {
                      // Try to trigger a type error
                      const nullObj = null;
                      // This would normally throw, but we'll catch it
                      if (nullObj && nullObj.property) {
                        console.log("This won't execute");
                      }
                    } catch (e) {
                      console.error("🚨 Type error:", e.message);
                    }
                  }, 250);
                  
                  // Try to reload the page slightly to trigger fresh logs
                  setTimeout(() => {
                    console.log("🔄 Attempting to trigger page refresh activity");
                    // Don't actually reload, but trigger events that might cause logs
                    if (window.dispatchEvent && window.Event) {
                      try {
                        window.dispatchEvent(new Event('resize'));
                        console.log("📐 Triggered resize event");
                      } catch (e) {
                        console.error("🚨 Event dispatch error:", e.message);
                      }
                    }
                  }, 350);
                  
                  return {
                    timestamp: Date.now(),
                    url: window.location.href,
                    title: document.title,
                    readyState: document.readyState,
                    userAgent: navigator.userAgent
                  };
                })();
              `,
                returnByValue: true,
              },
              (result) => {
                if (result && result.result && result.result.value) {
                  console.log(
                    "Console capture: Page info:",
                    result.result.value
                  );
                }

                // Wait for console activity and delayed logs, then try page refresh if no real logs
                setTimeout(() => {
                  // Check if we only got test logs (our injected ones)
                  const realLogs = logs.filter(
                    (log) =>
                      !log.args.some(
                        (arg) =>
                          typeof arg === "string" &&
                          (arg.includes("DevTools Protocol:") ||
                            arg.includes("🔍") ||
                            arg.includes("📊") ||
                            arg.includes("⚠️") ||
                            arg.includes("❌") ||
                            arg.includes("⏰") ||
                            arg.includes("🔥"))
                      )
                  );

                  console.log(
                    `Console capture: Found ${realLogs.length} real logs out of ${logs.length} total`
                  );

                  // If we don't have real logs, try refreshing the page to capture fresh logs
                  if (realLogs.length === 0 && logs.length > 0) {
                    console.log(
                      "Console capture: No real logs found, attempting page refresh to capture fresh logs"
                    );

                    // Refresh the page and continue monitoring
                    chrome.debugger.sendCommand(
                      { tabId },
                      "Page.reload",
                      { ignoreCache: false },
                      () => {
                        if (chrome.runtime.lastError) {
                          console.log(
                            "Console capture: Page reload failed:",
                            chrome.runtime.lastError
                          );
                          // Return what we have
                          finalizeLogs();
                        } else {
                          console.log(
                            "Console capture: Page reloaded, monitoring for fresh logs..."
                          );

                          // Wait for page reload and new logs
                          setTimeout(() => {
                            finalizeLogs();
                          }, 3000); // Wait 3 more seconds after reload
                        }
                      }
                    );
                  } else {
                    finalizeLogs();
                  }

                  function finalizeLogs() {
                    cleanup();

                    // Apply limit if specified
                    let filteredLogs = logs;
                    if (limit && limit > 0) {
                      filteredLogs = logs.slice(-limit);
                    }

                    console.log(
                      `Console capture: Final result - ${filteredLogs.length} logs captured out of ${logs.length} total`
                    );

                    resolve({
                      success: true,
                      logs: filteredLogs,
                      totalCaptured: logs.length,
                      captureStartTime: captureStartTime,
                    });
                  }
                }, 2000); // Wait 2 seconds for delayed logs
              }
            );
          });
        });
      });

      // Cleanup on timeout
      setTimeout(() => {
        cleanup();
        reject(new Error("Console capture timeout - DevTools Protocol"));
      }, 8000); // 8 second timeout
    });
  }
}

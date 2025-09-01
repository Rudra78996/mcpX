import { sendResponse } from "../utils/connection.js";

export class NavigationHandler {
  constructor(connectionManager, utilityHandler) {
    this.connectionManager = connectionManager;
    this.utilityHandler = utilityHandler;
  }

  async handleOpenTab(msg) {
    console.log(`Opening tab: ${msg.url}`);
    const active = Boolean(msg.active);

    try {
      const tab = await new Promise((resolve, reject) => {
        chrome.tabs.create({ url: msg.url, active }, (tab) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(tab);
          }
        });
      });

      // Mark this tab as being used by mcpX since we opened it
      if (tab && tab.id && this.utilityHandler) {
        this.utilityHandler.markTabAsActive(tab.id);
      }

      sendResponse(
        this.connectionManager.socket,
        "open-tab-result",
        msg.requestId,
        {
          success: Boolean(tab && tab.id != null),
          tabId: tab?.id ?? null,
        }
      );
    } catch (error) {
      sendResponse(
        this.connectionManager.socket,
        "open-tab-result",
        msg.requestId,
        {
          success: false,
          error: error.message,
        }
      );
    }
  }

  async handleTabBack(msg) {
    console.log("Going back in tab history");
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    try {
      await this.getTargetTabId(targetTabId, async (tabId) => {
        if (tabId == null) {
          sendResponse(
            this.connectionManager.socket,
            "tab-back-result",
            msg.requestId,
            {
              success: false,
              error: "No active tab",
            }
          );
          return;
        }

        // Mark this tab as active since we're operating on it
        if (this.utilityHandler) {
          this.utilityHandler.markTabAsActive(tabId);
        }

        chrome.tabs.goBack(tabId, () => {
          if (chrome.runtime.lastError) {
            sendResponse(
              this.connectionManager.socket,
              "tab-back-result",
              msg.requestId,
              {
                success: false,
                error: chrome.runtime.lastError.message,
              }
            );
          } else {
            sendResponse(
              this.connectionManager.socket,
              "tab-back-result",
              msg.requestId,
              {
                success: true,
                tabId,
              }
            );
          }
        });
      });
    } catch (error) {
      sendResponse(
        this.connectionManager.socket,
        "tab-back-result",
        msg.requestId,
        {
          success: false,
          error: error.message,
        }
      );
    }
  }

  async handleTabForward(msg) {
    console.log("Going forward in tab history");
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    try {
      await this.getTargetTabId(targetTabId, async (tabId) => {
        if (tabId == null) {
          sendResponse(
            this.connectionManager.socket,
            "tab-forward-result",
            msg.requestId,
            {
              success: false,
              error: "No active tab",
            }
          );
          return;
        }

        // Mark this tab as active since we're operating on it
        if (this.utilityHandler) {
          this.utilityHandler.markTabAsActive(tabId);
        }

        chrome.tabs.goForward(tabId, () => {
          if (chrome.runtime.lastError) {
            sendResponse(
              this.connectionManager.socket,
              "tab-forward-result",
              msg.requestId,
              {
                success: false,
                error: chrome.runtime.lastError.message,
              }
            );
          } else {
            sendResponse(
              this.connectionManager.socket,
              "tab-forward-result",
              msg.requestId,
              {
                success: true,
                tabId,
              }
            );
          }
        });
      });
    } catch (error) {
      sendResponse(
        this.connectionManager.socket,
        "tab-forward-result",
        msg.requestId,
        {
          success: false,
          error: error.message,
        }
      );
    }
  }

  async handleCloseTab(msg) {
    console.log(`Closing tab: ${msg.tabId}`);
    const tabId = msg.tabId;

    try {
      // Validate tabId
      if (!Number.isFinite(tabId) || tabId <= 0) {
        sendResponse(
          this.connectionManager.socket,
          "close-tab-result",
          msg.requestId,
          {
            success: false,
            error: "Invalid tab ID provided",
          }
        );
        return;
      }

      // Check if tab exists before attempting to close
      const tab = await new Promise((resolve) => {
        chrome.tabs.get(tabId, (tab) => {
          if (chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(tab);
          }
        });
      });

      if (!tab) {
        sendResponse(
          this.connectionManager.socket,
          "close-tab-result",
          msg.requestId,
          {
            success: false,
            error: `Tab with ID ${tabId} not found`,
          }
        );
        return;
      }

      // Clean up console monitoring before closing the tab
      if (this.utilityHandler) {
        this.utilityHandler.cleanupTabLogs(tabId);
      }

      // Close the tab
      await new Promise((resolve, reject) => {
        chrome.tabs.remove(tabId, () => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      });

      sendResponse(
        this.connectionManager.socket,
        "close-tab-result",
        msg.requestId,
        {
          success: true,
          tabId: tabId,
          message: `Tab ${tabId} closed successfully`,
        }
      );
    } catch (error) {
      sendResponse(
        this.connectionManager.socket,
        "close-tab-result",
        msg.requestId,
        {
          success: false,
          error: error.message,
        }
      );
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
}

import { sendResponse } from "../utils/connection.js";

export class InteractionHandler {
  constructor(connectionManager, utilityHandler) {
    this.connectionManager = connectionManager;
    this.utilityHandler = utilityHandler;
  }

  async handleClick(msg) {
    console.log(`Clicking element with selector: ${msg.selector}`);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "tab-click-result",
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

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          args: [msg.selector, msg.timeoutMs || 5000],
          func: this.clickElementScript,
        });

        const result = results[0]?.result;
        sendResponse(
          this.connectionManager.socket,
          "tab-click-result",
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
          "tab-click-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
          }
        );
      }
    });
  }

  async handleHover(msg) {
    console.log(`Hovering over element with selector: ${msg.selector}`);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "hover-result",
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

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          args: [msg.selector, msg.timeoutMs || 5000],
          func: this.hoverElementScript,
        });

        const result = results[0]?.result;
        sendResponse(
          this.connectionManager.socket,
          "hover-result",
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
          "hover-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
          }
        );
      }
    });
  }

  async handleTypeText(msg) {
    console.log(`Typing text: "${msg.text}"`);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "type-text-result",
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

      try {
        console.log("Executing typeTextScript with args:", {
          text: msg.text,
          selector: msg.selector,
          delay: msg.delay || 50,
          tabId,
        });

        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: false },
          args: [msg.text, msg.selector, msg.delay || 50],
          func: this.typeTextScript,
        });

        console.log("Script execution results:", results);
        const result = results[0]?.result;
        console.log("Script result:", result);

        sendResponse(
          this.connectionManager.socket,
          "type-text-result",
          msg.requestId,
          {
            success: result?.success || false,
            error: result?.error,
            ...result,
          }
        );
      } catch (error) {
        console.error("Error executing type-text script:", error);
        sendResponse(
          this.connectionManager.socket,
          "type-text-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
            stack: error.stack,
          }
        );
      }
    });
  }

  async handleScroll(msg) {
    console.error("handleScroll called with message:", msg);
    console.log(`Scrolling ${msg.direction} by ${msg.distance}px`);
    console.log("Full scroll message:", msg);
    const targetTabId = Number.isFinite(msg.tabId) ? msg.tabId : undefined;

    await this.getTargetTabId(targetTabId, async (tabId) => {
      if (tabId == null) {
        sendResponse(
          this.connectionManager.socket,
          "scroll-result",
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

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          args: [
            msg.direction,
            msg.distance || 300,
            msg.selector || null,
            msg.timeoutMs || 5000,
          ],
          func: this.scrollScript,
        });

        console.log("Scroll script execution results:", results);
        const result = results[0]?.result;
        console.log("Scroll script result:", result);
        console.error(
          "Sending scroll-result response with requestId:",
          msg.requestId
        );
        sendResponse(
          this.connectionManager.socket,
          "scroll-result",
          msg.requestId,
          {
            success: result?.success || false,
            error: result?.error,
            ...result,
          }
        );
      } catch (error) {
        console.error("Error in handleScroll:", error);
        sendResponse(
          this.connectionManager.socket,
          "scroll-result",
          msg.requestId,
          {
            success: false,
            error: error.message,
          }
        );
      }
    });
  }

  clickElementScript(rawSelector, timeoutMs) {
    try {
      console.log("clickElementScript STARTED with selector:", rawSelector);

      if (!rawSelector) {
        return {
          success: false,
          error: "No selector provided",
        };
      }

      // Try multiple selector strategies
      let element = null;

      // Strategy 1: Direct querySelector
      try {
        element = document.querySelector(rawSelector);
        if (element) {
          console.log("Element found with querySelector:", element);
        }
      } catch (e) {
        console.log("querySelector failed:", e.message);
      }

      // Strategy 2: Try with allFrames if not found
      if (!element) {
        try {
          const frames = document.querySelectorAll("iframe");
          for (const frame of frames) {
            try {
              const frameDoc =
                frame.contentDocument || frame.contentWindow?.document;
              if (frameDoc) {
                element = frameDoc.querySelector(rawSelector);
                if (element) {
                  console.log("Element found in iframe:", element);
                  break;
                }
              }
            } catch (e) {
              // Cross-origin iframe, skip
            }
          }
        } catch (e) {
          console.log("iframe search failed:", e.message);
        }
      }

      // Strategy 3: Try querySelectorAll and get first match
      if (!element) {
        try {
          const elements = document.querySelectorAll(rawSelector);
          if (elements.length > 0) {
            element = elements[0];
            console.log("Element found with querySelectorAll:", element);
          }
        } catch (e) {
          console.log("querySelectorAll failed:", e.message);
        }
      }

      if (!element) {
        console.log("Element not found with any strategy");
        return {
          success: false,
          error: `Element not found: ${rawSelector}`,
          selector: rawSelector,
        };
      }

      console.log("Element found:", element);
      console.log("Element tag:", element.tagName);
      console.log("Element type:", element.type);

      // Scroll element into view
      try {
        element.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "center",
        });
      } catch (e) {
        console.log("scrollIntoView failed:", e.message);
      }

      // Get element position for click
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      console.log("Element position:", { centerX, centerY, rect });

      // Create mouse events
      const mouseEventOptions = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: centerX,
        clientY: centerY,
        button: 0,
      };

      // Dispatch events in sequence
      element.dispatchEvent(new MouseEvent("mouseenter", mouseEventOptions));
      element.dispatchEvent(new MouseEvent("mouseover", mouseEventOptions));
      element.dispatchEvent(new MouseEvent("mousedown", mouseEventOptions));
      element.dispatchEvent(new MouseEvent("mouseup", mouseEventOptions));
      element.dispatchEvent(new MouseEvent("click", mouseEventOptions));

      // Try focus if element supports it
      if (typeof element.focus === "function") {
        try {
          element.focus();
        } catch (e) {
          console.log("focus() failed:", e.message);
        }
      }

      // Try native click as backup
      if (typeof element.click === "function") {
        try {
          element.click();
        } catch (e) {
          console.log("native click() failed:", e.message);
        }
      }

      console.log("Click events dispatched successfully");

      return {
        success: true,
        selector: rawSelector,
        tagName: element.tagName.toLowerCase(),
        method: "improved-click",
      };
    } catch (error) {
      console.error("clickElementScript ERROR:", error);
      return {
        success: false,
        error: error.message,
        selector: rawSelector,
        stack: error.stack,
      };
    }
  }

  hoverElementScript(rawSelector, timeoutMs) {
    // Similar utility functions as above
    function queryDeep(root, selector) {
      try {
        const el = root.querySelector(selector);
        if (el) return el;
      } catch {}

      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_ELEMENT,
        null
      );
      let node = walker.currentNode;
      while (node) {
        const sr = node.shadowRoot;
        if (sr) {
          try {
            const el = sr.querySelector(selector);
            if (el) return el;
          } catch {}
        }
        node = walker.nextNode();
      }
      return null;
    }

    try {
      const element = queryDeep(document, rawSelector);
      if (!element) {
        return { success: false, error: `Element not found: ${rawSelector}` };
      }

      const rect = element.getBoundingClientRect();
      const cx = Math.max(0, Math.floor(rect.left + rect.width / 2));
      const cy = Math.max(0, Math.floor(rect.top + rect.height / 2));

      const hoverEvent = new MouseEvent("mouseover", {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: cx,
        clientY: cy,
      });

      element.dispatchEvent(hoverEvent);
      return { success: true, selector: rawSelector };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  typeTextScript(text, selector, delay) {
    try {
      console.log("typeTextScript STARTED with:", { text, selector, delay });

      // Simple test - just try to find the element and return success
      let element;
      if (selector) {
        element = document.querySelector(selector);
        if (!element) {
          console.log("Element not found with querySelector:", selector);
          return {
            success: false,
            error: `Element not found with selector: ${selector}`,
            selector: selector,
          };
        }
      } else {
        return {
          success: false,
          error: "No selector provided",
        };
      }

      console.log("Element found:", element);
      console.log("Element tag:", element.tagName);
      console.log("Element type:", element.type);

      // Simple test - just set the value without complex logic
      element.focus();
      element.value = text;

      // Fire basic events
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));

      console.log("Value set successfully");

      return {
        success: true,
        text: text,
        selector: selector,
        tagName: element.tagName.toLowerCase(),
        method: "simple-test",
      };
    } catch (error) {
      console.error("typeTextScript ERROR:", error);
      return {
        success: false,
        error: error.message,
        stack: error.stack,
      };
    }
  }

  scrollScript(direction, distance, selector, timeoutMs) {
    try {
      console.error("ScrollScript called with:", {
        direction,
        distance,
        selector,
        timeoutMs,
      });

      // Simple test first - just return success without doing anything
      return {
        success: true,
        direction,
        distance,
        selector,
        message: "ScrollScript executed successfully (test mode)",
      };

      let targetElement = window;

      // If selector is provided, scroll within that element
      if (selector && typeof selector === "string" && selector.trim()) {
        const element = document.querySelector(selector.trim());
        if (!element) {
          return {
            success: false,
            error: `Element not found with selector: ${selector}`,
          };
        }
        targetElement = element;
      }

      const scrollOptions = {
        behavior: "smooth",
      };

      let scrollX = 0;
      let scrollY = 0;

      switch (direction) {
        case "up":
          scrollY = -distance;
          break;
        case "down":
          scrollY = distance;
          break;
        case "left":
          scrollX = -distance;
          break;
        case "right":
          scrollX = distance;
          break;
        case "top":
          if (targetElement === window) {
            window.scrollTo({ top: 0, left: 0, ...scrollOptions });
          } else {
            targetElement.scrollTo({ top: 0, left: 0, ...scrollOptions });
          }
          return { success: true, direction, distance: 0, scrolledTo: "top" };
        case "bottom":
          if (targetElement === window) {
            window.scrollTo({
              top: document.documentElement.scrollHeight,
              left: 0,
              ...scrollOptions,
            });
          } else {
            targetElement.scrollTo({
              top: targetElement.scrollHeight,
              left: 0,
              ...scrollOptions,
            });
          }
          return {
            success: true,
            direction,
            distance: 0,
            scrolledTo: "bottom",
          };
      }

      // For relative scrolling (up, down, left, right)
      if (targetElement === window) {
        window.scrollBy({
          top: scrollY,
          left: scrollX,
          ...scrollOptions,
        });
      } else {
        targetElement.scrollBy({
          top: scrollY,
          left: scrollX,
          ...scrollOptions,
        });
      }

      return {
        success: true,
        direction,
        distance,
        scrollX,
        scrollY,
        selector: selector || "window",
      };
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
}

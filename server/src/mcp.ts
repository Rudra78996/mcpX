import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { allToolDefs } from "./tools/index.js";

export async function createServer() {
  const server = new McpServer({
    name: "mcpX",
    version: "1.1.0",
    capabilities: {
      resources: {},
      tools: {},
    },
  });

  // Register all tools individually (MCP framework requires individual registration)

  // Import all tool functions
  const { takeScreenshot } = await import("./tools/screenshot.js");
  const { scrollPage } = await import("./tools/scroll.js");
  const { wait } = await import("./tools/wait.js");
  const { navigateToUrl } = await import("./tools/navigation.js");
  const { closeTab } = await import("./tools/close-tab.js");
  const { goBack, goForward } = await import("./tools/history.js");
  const { pressKey } = await import("./tools/keyboard.js");
  const { takeSnapshot } = await import("./tools/snapshot.js");
  const { clickElement, hoverElement } = await import("./tools/interaction.js");
  const { typeText } = await import("./tools/text-input.js");
  const { getConsoleLogs } = await import("./tools/console.js");

  // Screenshot tool
  server.tool(
    "screenshot",
    "Take a screenshot of the current page. Options: format (png/jpeg), quality (0-100), fullPage (boolean).",
    {
      format: z.enum(["png", "jpeg"]).optional().default("png"),
      quality: z.number().min(0).max(100).optional().default(90),
      fullPage: z.boolean().optional().default(false),
      tabId: z.number().optional(),
    },
    takeScreenshot
  );

  // Scroll tool
  server.tool(
    "tab-scroll",
    "Scroll the page or a specific element. Supports directions: up, down, left, right, top (scroll to top), bottom (scroll to bottom). Optionally specify a CSS selector to scroll within a specific element, distance in pixels, and tabId.",
    {
      direction: z.enum(["up", "down", "left", "right", "top", "bottom"]),
      distance: z.number().optional().default(300),
      tabId: z.number().optional(),
      selector: z.string().optional(),
      timeoutMs: z.number().optional().default(5000),
    },
    scrollPage
  );

  // Wait tool
  server.tool(
    "wait",
    "Wait for specified time in milliseconds",
    {
      value: z
        .union([z.number(), z.string()])
        .describe("Milliseconds to wait (number)"),
      tabId: z.number().optional(),
    },
    wait
  );

  // Navigation tool
  server.tool(
    "open-tab",
    "Open a new browser tab to the given URL. Pass active=true to focus it.",
    {
      url: z.string().url(),
      active: z.boolean().optional().default(true),
    },
    navigateToUrl
  );

  // Close tab tool
  server.tool(
    "close-tab",
    "Close a specific browser tab by its tab ID. The tab will be immediately closed and any unsaved data may be lost. Use with caution.",
    {
      tabId: z
        .number()
        .positive()
        .describe("The ID of the tab to close. Must be a positive integer."),
    },
    closeTab
  );

  // History tools
  server.tool(
    "tab-back",
    "Go back in the active tab's history. Optionally pass tabId.",
    {
      tabId: z.number().optional(),
    },
    goBack
  );

  server.tool(
    "tab-forward",
    "Go forward in the active tab's history. Optionally pass tabId.",
    {
      tabId: z.number().optional(),
    },
    goForward
  );

  // Keyboard tool
  server.tool(
    "press-key",
    "Press a key or key combination on the keyboard. Supports modifiers: ctrl, alt, shift, meta",
    {
      key: z.string().min(1),
      ctrl: z.boolean().optional().default(false),
      alt: z.boolean().optional().default(false),
      shift: z.boolean().optional().default(false),
      meta: z.boolean().optional().default(false),
      tabId: z.number().optional(),
    },
    pressKey
  );

  // Snapshot tool
  server.tool(
    "snapshot",
    "Take a DOM snapshot. Default returns raw HTML; set includeInteractive=true to include metadata and interactive elements.",
    {
      tabId: z.number().optional(),
      includeInteractive: z.boolean().optional().default(false),
    },
    takeSnapshot
  );

  // Interaction tools
  server.tool(
    "tab-click",
    "Click an element in the current tab by CSS selector. Optionally pass tabId.",
    {
      selector: z.string().min(1),
      tabId: z.number().optional(),
      timeoutMs: z.number().optional().default(5000),
    },
    clickElement
  );

  server.tool(
    "hover",
    "Hover over an element in the current tab by CSS selector. Optionally pass tabId.",
    {
      selector: z.string().min(1),
      tabId: z.number().optional(),
      timeoutMs: z.number().optional().default(5000),
    },
    hoverElement
  );

  // Text input tool
  server.tool(
    "type-text",
    "Type text into an element or the active element. Optionally specify a CSS selector to target a specific element.",
    {
      text: z.string(),
      selector: z.string().optional(),
      tabId: z.number().optional(),
      delay: z.number().optional().default(50),
    },
    typeText
  );

  // Console logs tool
  server.tool(
    "console-logs",
    "Get console logs from the current tab. Optionally filter by levels and time range.",
    {
      levels: z
        .array(z.enum(["log", "info", "warn", "error", "debug"]))
        .optional()
        .default(["log", "info", "warn", "error"]),
      limit: z.number().optional().default(100),
      since: z.number().optional(),
      tabId: z.number().optional(),
    },
    getConsoleLogs
  );

  // Keep the legacy x-factor tool for backward compatibility
  server.tool(
    "get-x-factor",
    "This function returns the x factor of two numbers",
    {
      a: z.number(),
      b: z.number(),
    },
    async ({ a, b }: { a: number; b: number }) => {
      return {
        content: [
          {
            type: "text",
            text: `sum of ${a} and ${b} is ${a + b}`,
          },
        ],
      };
    }
  );

  return server;
}

export async function startServer() {
  const server = await createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Use console.error for logging so it doesn't interfere with stdio protocol
  console.error("Server running on stdio");
}

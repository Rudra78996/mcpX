import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PRODUCT_VERSION } from "@rpx_/mcpx-protocol";
import { z } from "zod";

export async function createServer() {
  const server = new McpServer(
    {
      name: "mcpX",
      version: PRODUCT_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Register all tools individually (MCP framework requires individual registration)

  // Import all tool functions
  const { takeScreenshot } = await import("./tools/screenshot.js");
  const { scrollPage } = await import("./tools/scroll.js");
  const { wait } = await import("./tools/wait.js");
  const { navigateToUrl } = await import("./tools/navigation.js");
  const { listTabs, getCurrentTab, activateTab, navigateTab } = await import("./tools/tabs.js");
  const { closeTab } = await import("./tools/close-tab.js");
  const { goBack, goForward } = await import("./tools/history.js");
  const { pressKey } = await import("./tools/keyboard.js");
  const { takeSnapshot } = await import("./tools/snapshot.js");
  const { resolveElement } = await import("./tools/locator.js");
  const { clickElement, doubleClickElement, hoverElement } = await import("./tools/interaction.js");
  const { typeText } = await import("./tools/text-input.js");
  const { selectOption } = await import("./tools/select-option.js");
  const {
    clearConsoleLogs,
    getConsoleLogs,
    startConsoleMonitoring,
    stopConsoleMonitoring,
  } = await import("./tools/console.js");

  // Screenshot tool
  server.tool(
    "screenshot",
    "Capture an explicit tab viewport or full page as native PNG/JPEG image content.",
    {
      format: z.enum(["png", "jpeg"]).optional().default("png"),
      quality: z.number().int().min(0).max(100).optional().default(90),
      fullPage: z.boolean().optional().default(false),
      tabId: z.number().int().positive().optional(),
      maxBytes: z.number().int().positive().max(50_000_000).optional().default(15_000_000),
      maxPixels: z.number().int().positive().max(200_000_000).optional().default(100_000_000),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(20_000),
    },
    (args, { signal }) => takeScreenshot(args, { signal })
  );

  // Scroll tool
  server.tool(
    "tab-scroll",
    "Scroll the window, a semantic-locator container, or a target into view and report before/after positions.",
    {
      direction: z.enum(["up", "down", "left", "right", "top", "bottom", "into-view"]),
      distance: z.number().nonnegative().max(10_000_000).optional().default(300),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      text: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
      tabId: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(5_000),
    },
    (args, { signal }) => scrollPage(args, { signal })
  );

  // Wait tool
  server.tool(
    "wait",
    "Wait for bounded time, element state, or navigation with cancellation support.",
    {
      type: z.enum(["time", "element", "navigation"]).optional().default("time"),
      value: z.union([z.number().nonnegative(), z.string().min(1)]).optional(),
      durationMs: z.number().int().nonnegative().max(110_000).optional(),
      state: z.enum(["attached", "detached", "visible", "hidden", "enabled", "disabled"]).optional().default("visible"),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      text: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
      url: z.string().min(1).optional(),
      fromUrl: z.string().min(1).optional(),
      pollIntervalMs: z.number().int().min(10).max(1_000).optional().default(50),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(5_000),
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => wait(args, { signal })
  );

  // Tab discovery and activation tools
  server.tool(
    "tabs-list",
    "List open browser tabs across all windows. Optionally filter by windowId or currentWindow.",
    {
      windowId: z.number().int().positive().optional(),
      currentWindow: z.boolean().optional().default(false),
    },
    (args, { signal }) => listTabs(args, { signal })
  );

  server.tool(
    "tab-current",
    "Return the active tab from the last focused Chrome window or a specified window.",
    {
      windowId: z.number().int().positive().optional(),
    },
    (args, { signal }) => getCurrentTab(args, { signal })
  );

  server.tool(
    "tab-activate",
    "Activate a tab and optionally focus its containing Chrome window.",
    {
      tabId: z.number().int().positive(),
      focusWindow: z.boolean().optional().default(true),
    },
    (args, { signal }) => activateTab(args, { signal })
  );

  server.tool(
    "tab-navigate",
    "Navigate an existing tab to an HTTP or HTTPS URL. Defaults to the active tab in the last focused window.",
    {
      url: z.string().url(),
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => navigateTab(args, { signal })
  );

  // Navigation tool
  server.tool(
    "open-tab",
    "Open a new browser tab to the given URL. Pass active=true to focus it.",
    {
      url: z.string().url(),
      active: z.boolean().optional().default(true),
      windowId: z.number().int().positive().optional(),
    },
    (args, { signal }) => navigateToUrl(args, { signal })
  );

  // Close tab tool
  server.tool(
    "close-tab",
    "Close a specific browser tab by its tab ID. The tab will be immediately closed and any unsaved data may be lost. Use with caution.",
    {
      tabId: z
        .number()
        .int()
        .positive()
        .describe("The ID of the tab to close. Must be a positive integer."),
    },
    (args, { signal }) => closeTab(args, { signal })
  );

  // History tools
  server.tool(
    "tab-back",
    "Go back in the active tab's history. Optionally pass tabId.",
    {
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => goBack(args, { signal })
  );

  server.tool(
    "tab-forward",
    "Go forward in the active tab's history. Optionally pass tabId.",
    {
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => goForward(args, { signal })
  );

  // Keyboard tool
  server.tool(
    "press-key",
    "Press a page-level key or modifier combination on a resolved or focused element.",
    {
      key: z.string().min(1).max(128),
      ctrl: z.boolean().optional().default(false),
      alt: z.boolean().optional().default(false),
      shift: z.boolean().optional().default(false),
      meta: z.boolean().optional().default(false),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      text: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
      tabId: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(5_000),
    },
    (args, { signal }) => pressKey(args, { signal })
  );

  // Snapshot tool
  server.tool(
    "snapshot",
    "Return a concise semantic page snapshot with stable element references.",
    {
      tabId: z.number().int().positive().optional(),
      includeHidden: z.boolean().optional().default(false),
      maxElements: z.number().int().min(1).max(500).optional().default(200),
      maxTextLength: z.number().int().min(20).max(2000).optional().default(300),
    },
    (args, { signal }) => takeSnapshot(args, { signal })
  );

  server.tool(
    "resolve-element",
    "Resolve one page element by snapshot reference, test ID, CSS selector, role/name, or text. Ambiguous matches require nth.",
    {
      tabId: z.number().int().positive().optional(),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      text: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
    },
    (args, { signal }) => resolveElement(args, { signal })
  );

  // Interaction tools
  const interactionLocatorSchema = {
    ref: z.string().min(1).optional(),
    selector: z.string().min(1).optional(),
    testId: z.string().min(1).optional(),
    role: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    text: z.string().min(1).optional(),
    exact: z.boolean().optional().default(true),
    nth: z.number().int().nonnegative().optional(),
    tabId: z.number().int().positive().optional(),
    timeoutMs: z.number().int().positive().max(120_000).optional().default(5000),
  };

  server.tool(
    "tab-click",
    "Click exactly once using a snapshot reference, test ID, CSS, role/name, or text locator.",
    interactionLocatorSchema,
    (args, { signal }) => clickElement(args, { signal })
  );

  server.tool(
    "double-click",
    "Double-click exactly once using a snapshot reference or semantic locator.",
    interactionLocatorSchema,
    (args, { signal }) => doubleClickElement(args, { signal })
  );

  server.tool(
    "hover",
    "Move the pointer over an element using a snapshot reference or semantic locator.",
    interactionLocatorSchema,
    (args, { signal }) => hoverElement(args, { signal })
  );

  // Text input tool
  server.tool(
    "type-text",
    "Type into an input, textarea, or contenteditable target using replace, append, clear, or selection-insert mode.",
    {
      text: z.string().max(1_000_000),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      locatorText: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
      mode: z.enum(["replace", "append", "clear", "insert"]).optional().default("replace"),
      delay: z.number().int().nonnegative().max(1_000).optional().default(0),
      tabId: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(120_000),
    },
    (args, { signal }) => typeText(args, { signal })
  );

  server.tool(
    "select-option",
    "Select native select options by value using a snapshot reference or semantic locator. Dispatches input and change events so application state updates.",
    {
      values: z.array(z.string().max(10_000)).min(1).max(100),
      ref: z.string().min(1).optional(),
      selector: z.string().min(1).optional(),
      testId: z.string().min(1).optional(),
      role: z.string().min(1).optional(),
      name: z.string().min(1).optional(),
      text: z.string().min(1).optional(),
      exact: z.boolean().optional().default(true),
      nth: z.number().int().nonnegative().optional(),
      tabId: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().max(120_000).optional().default(5_000),
    },
    (args, { signal }) => selectOption(args, { signal })
  );

  server.tool(
    "console-start",
    "Start explicit console monitoring for a tab. Only events emitted after this tool succeeds can be collected; earlier console history cannot be recovered.",
    {
      tabId: z.number().int().positive().optional(),
      maxEntries: z.number().int().min(10).max(5000).optional().default(1000),
    },
    (args, { signal }) => startConsoleMonitoring(args, { signal })
  );

  server.tool(
    "console-logs",
    "Read events captured after console-start. Filter console calls, browser logs, runtime exceptions, and unhandled promise rejections by level, source, time, or text.",
    {
      levels: z
        .array(z.enum(["log", "info", "warn", "error", "debug"]))
        .optional(),
      sources: z
        .array(
          z.enum([
            "console-api",
            "browser-log",
            "runtime-exception",
            "unhandled-rejection",
          ])
        )
        .optional(),
      limit: z.number().int().min(1).max(1000).optional().default(100),
      since: z.number().nonnegative().optional(),
      text: z.string().max(2000).optional(),
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => getConsoleLogs(args, { signal })
  );

  server.tool(
    "console-clear",
    "Clear the events currently stored for an active console monitor without detaching it.",
    {
      tabId: z.number().int().positive().optional(),
    },
    (args, { signal }) => clearConsoleLogs(args, { signal })
  );

  server.tool(
    "console-stop",
    "Stop console monitoring for a tab and release the Chrome debugger attachment.",
    {
      tabId: z.number().int().positive().optional(),
      clear: z.boolean().optional().default(true),
    },
    (args, { signal }) => stopConsoleMonitoring(args, { signal })
  );

  return server;
}

export async function startServer() {
  const server = await createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Use console.error for logging so it doesn't interfere with stdio protocol
  console.error("Server running on stdio");
  return { server, transport };
}

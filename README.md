# mcpX

mcpX lets AI agents operate the Chrome browser you already use. It connects an
MCP-compatible application such as Cursor, Claude Desktop, VS Code, or
Windsurf to a Chrome extension running in your browser.

The agent can inspect pages, work with forms, navigate tabs, capture
screenshots, and read browser console output while you remain in control of the
browser session.

## Features

- Open, list, activate, navigate, and close browser tabs.
- Go backward and forward through tab history.
- Inspect pages through concise semantic snapshots.
- Find elements by accessible role, name, text, test ID, CSS selector, or
  snapshot reference.
- Click, double-click, hover, type text, select options, and press page-level
  keys.
- Scroll pages and containers or wait for page conditions.
- Capture viewport and full-page screenshots.
- Monitor browser console messages, errors, and unhandled exceptions.
- Use the cookies and signed-in sessions already available in your Chrome
  profile.
- Pair the local server and extension without copying credentials from a
  terminal.

## How it works

```mermaid
flowchart LR
    Agent["AI application"] -->|"MCP over stdio"| Server["mcpX local server"]
    Server -->|"Authenticated loopback connection"| Extension["Chrome extension"]
    Extension --> Browser["Your browser tabs"]
```

The AI application starts the mcpX server as a local child process. The server
exposes MCP tools and listens only on your computer for the Chrome extension.
The extension performs the requested browser operation and returns a structured
result to the agent.

## Install and connect

### 1. Install the Chrome extension

Install
[mcpX Browser Automation](https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge)
from the Chrome Web Store and pin it to the Chrome toolbar.

### 2. Add mcpX to your AI application

Add this MCP configuration:

```json
{
  "mcpServers": {
    "browser-mcpx": {
      "command": "npx",
      "args": ["-y", "@rpx_/mcpx@latest"]
    }
  }
}
```

For Cursor, save it in either:

```text
.cursor/mcp.json
```

for one project, or:

```text
~/.cursor/mcp.json
```

to make mcpX available in every project.

Restart or refresh the MCP server from your application after changing its
configuration. You do not need to start mcpX in a separate terminal—the MCP
application manages the server process.

### 3. Connect the extension

1. Make sure the MCP server shows as connected in your AI application.
2. Open the mcpX extension from the Chrome toolbar.
3. Select **Connect browser**.
4. Wait for the extension to show **Browser connected**.

The published Chrome Web Store extension is recognized automatically. Users do
not need to enter an extension ID, choose a port, or copy a pairing token. The
extension finds the local server automatically when the preferred port is
occupied by another application.

## Try it

Start with a read-only request:

```text
Use mcpX to list my open browser tabs. Return each tab's ID, title, URL,
and active state. Do not modify anything.
```

Inspect the active page:

```text
Use mcpX to inspect the current tab and summarize its interactive elements.
Do not click or type anything.
```

Run a controlled interaction:

```text
Use mcpX to open https://example.com in a new tab, record its tab ID,
inspect the page, and capture a screenshot. Use the same tab ID for every
operation.
```

For multi-tab or long-running work, ask the agent to keep and pass the same
`tabId` through the complete workflow.

## Browser capabilities

| Capability | What the agent can do |
| --- | --- |
| Tabs and history | List, select, open, close, navigate, go back, and go forward |
| Page discovery | Create semantic snapshots and resolve specific elements |
| Interaction | Click, double-click, hover, scroll, and wait |
| Forms and keyboard | Type, clear, select options, and press page-level keys |
| Screenshots | Capture the viewport or complete page as PNG or JPEG |
| Console | Start monitoring, filter events, clear captured entries, and stop monitoring |

Chrome-internal pages and local-file URLs cannot be automated. Opening DevTools
may temporarily conflict with screenshot and console operations because they
use Chrome's debugger API.

## Architecture

mcpX has three main runtime components:

1. **MCP server** — validates tool calls, correlates requests, handles
   cancellation, and communicates with the AI application over stdio.
2. **Chrome extension service worker** — manages pairing, tab operations,
   debugger-backed features, and request routing.
3. **Page agent** — performs semantic DOM discovery and page interaction in the
   selected browser tab.

The shared protocol package validates every message between the server and
extension. Browser traffic is authenticated and restricted to the loopback
interface.

Read [TECHNICAL.md](./TECHNICAL.md) for the complete request lifecycle,
repository structure, protocol model, test architecture, CI, and release
artifacts.

## Technology

| Area | Technology |
| --- | --- |
| MCP server | Node.js, TypeScript, MCP TypeScript SDK, Zod, WebSocket |
| Extension | Chrome Manifest V3, JavaScript, Chrome Tabs, Scripting, Storage, and Debugger APIs |
| Shared protocol | TypeScript, Zod, generated JSON Schema |
| Test fixture | React and esbuild |
| Documentation | Next.js, Fumadocs, MDX |
| Website | Next.js, React, Tailwind CSS |
| Testing | Node test runner and real Chromium acceptance tests |
| CI | GitHub Actions |

## Local development

Repository development requires Node.js 22.7.5 or newer.

```bash
npm install
npm run build
npm run check
```

Run the MCP Inspector:

```bash
npm run inspector
```

Run the real-browser acceptance suite:

```bash
npm run test:chrome
```

Additional development commands and workspace ownership are documented in
[TECHNICAL.md](./TECHNICAL.md).

## Links

- [Documentation](https://docs.mcpx.rudrx.cloud/docs/welcome)
- [Chrome Web Store](https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge)
- [npm package](https://www.npmjs.com/package/@rpx_/mcpx)
- [GitHub issues](https://github.com/Rudra78996/mcpX/issues)

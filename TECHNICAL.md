# mcpX technical reference

mcpX connects an MCP-compatible AI application to a user-controlled Chromium
browser. It consists of a Node.js MCP server and a Manifest V3 Chrome extension.
The MCP server exposes browser tools over standard input/output; the extension
executes those tools in Chrome and returns structured results.

This README is the repository-level source of truth. It explains the system
boundaries, request lifecycle, protocol, repository structure, development
commands, automated checks, and release artifacts. End-user guides are also
available at
[docs.mcpx.rudrx.cloud](https://docs.mcpx.rudrx.cloud/docs/welcome).

## What the project provides

mcpX gives an MCP client tools for:

- listing, selecting, opening, closing, and navigating tabs;
- moving backward and forward through tab history;
- creating semantic page snapshots and resolving elements;
- clicking, double-clicking, hovering, typing, selecting options, and pressing
  page-level keys;
- scrolling pages or containers and waiting for time, element, or navigation
  conditions;
- capturing viewport or full-page screenshots;
- starting, reading, clearing, and stopping browser console monitoring.

The server does not launch or embed a browser. It controls the Chrome instance
in which the mcpX extension is installed. This keeps the user in control of the
browser profile, tabs, cookies, and authenticated sessions used by automation.

## System architecture

```mermaid
flowchart LR
    subgraph Client["MCP client"]
        AI["AI application or MCP Inspector"]
    end

    subgraph Node["Local Node.js process"]
        MCP["MCP server\nserver/src/mcp.ts"]
        Broker["Request broker\ncorrelation, timeout,\ncancellation, disconnect"]
        WS["Loopback HTTP/WebSocket server\n127.0.0.1:3000–3010"]
        Config["Runtime configuration\npairing token, port,\nextension identity"]

        MCP --> Broker
        Broker --> WS
        Config --> WS
    end

    subgraph Chrome["Chromium browser"]
        Popup["Extension popup\npairing and connection state"]
        Worker["MV3 service worker\nrouting and tab sessions"]
        Tabs["Chrome tabs API\ntabs and navigation"]
        Debugger["Chrome debugger API\nscreenshots and console"]
        Agent["Per-tab page agent\nDOM and interaction engine"]
        Page["Web page\nDOM, forms, frames,\nshadow roots"]

        Popup --> Worker
        Worker --> Tabs
        Worker --> Debugger
        Worker --> Agent
        Agent --> Page
    end

    AI <-->|"MCP over stdio"| MCP
    WS <-->|"authenticated protocol v1 over ws:// loopback"| Worker
```

There are three transport boundaries:

1. The MCP client starts the server and communicates with it using MCP over
   standard input/output.
2. The extension discovers the selected loopback port over a typed HTTP
   endpoint. A saved pairing credential authenticates the discovery proof.
3. The server communicates with the Chrome extension using an authenticated
   WebSocket bound to `127.0.0.1`.
4. The extension service worker communicates with a page agent through a
   long-lived Chrome runtime port for DOM-level operations.

The split is intentional. The Node.js server owns MCP schemas, request
correlation, and client cancellation. The service worker owns privileged
Chrome APIs. The page agent owns page-context discovery and interaction.

## Request lifecycle

```mermaid
sequenceDiagram
    participant C as MCP client
    participant M as MCP server
    participant B as Request broker
    participant E as Extension service worker
    participant A as Page agent
    participant P as Web page

    C->>M: Call an MCP tool
    M->>M: Validate tool arguments
    M->>B: Create protocol request
    B->>E: Send request with correlation ID

    alt Tab or history operation
        E->>E: Execute through chrome.tabs
    else Screenshot or console operation
        E->>E: Execute through chrome.debugger
    else DOM or interaction operation
        E->>A: Route request to selected tab
        A->>P: Resolve and operate on page
        P-->>A: Result or typed failure
        A-->>E: Structured response
    end

    E-->>B: Protocol response with same ID
    B-->>M: Resolve pending request
    M-->>C: MCP content result

    opt Client cancels or timeout expires
        C-->>M: Abort
        M-->>B: Cancel pending request
        B-->>E: Cancellation message
        E-->>A: Cancel matching page operation
    end
```

Every browser request has a unique ID. The broker tracks concurrent requests,
enforces bounded timeouts, propagates cancellation, rejects outstanding calls
when the extension disconnects, and ignores responses that no longer have a
pending caller.

## Component responsibilities

### MCP server

The package in `server/` is both the published npm package and the `mcpx`
command-line program. One process starts:

- an MCP server over stdio for the parent MCP client;
- an HTTP/WebSocket server that prefers `127.0.0.1:3000` and automatically
  selects the first free port through `3010`;
- a browser request broker shared by every registered MCP tool.

Tool definitions live in `server/src/mcp.ts`. Each tool validates its input
with Zod and delegates to a focused adapter in `server/src/tools/`. Those
adapters translate browser protocol failures into MCP error content.

### Shared browser protocol

The `protocol/` workspace defines the only messages that may cross the
server-extension WebSocket. Zod schemas cover registration, automatic pairing,
requests, responses, cancellation, and heartbeat messages. The workspace also
generates a JSON Schema during its build.

The protocol has explicit capability and error-code lists. Incompatible
protocol versions are rejected during the handshake instead of failing after
tool execution begins.

### Chrome extension service worker

The extension in `extension/` is Manifest V3 and targets Chrome 120 or newer.
Its background service worker:

- manages pairing, reconnection, heartbeat, and connection state;
- validates every server message against the shared protocol;
- dispatches methods through a central registry;
- handles tab and navigation operations with `chrome.tabs`;
- coordinates debugger ownership for screenshots and console monitoring;
- creates and invalidates per-tab page-agent sessions.

The popup is only the connection interface. Tool execution continues in the
service worker and page agent rather than in the popup window.

### Page agent

DOM operations are routed to a page agent injected into the requested tab. The
agent is divided into engines for element storage, locator resolution,
interaction, text input, selection, keyboard input, scrolling, and waiting.

Semantic snapshots return bounded page information instead of complete HTML.
Element references belong to a document generation. Navigation invalidates the
generation, so an old reference fails with `ELEMENT_NOT_FOUND` instead of
silently operating on a different element.

Locators may use a snapshot reference, test ID, CSS selector, accessible role
and name, or visible text. Ambiguous results require an explicit `nth` value.

### Debugger-backed operations

Screenshots and console monitoring use the Chrome debugger API:

- screenshots support viewport and full-document capture in PNG or JPEG;
- console monitoring has an explicit start, read, clear, and stop lifecycle;
- a debugger session owned by mcpX can be shared by these two capabilities;
- a debugger owned by DevTools or another extension is never detached by
  mcpX and produces `DEBUGGER_UNAVAILABLE`.

Chrome does not expose console events from before monitoring begins.

### Deterministic browser fixture

The `fixture/` workspace is a small React application served on loopback ports
`4173` and `4174`. It contains stable targets for forms, overlays, scrolling,
delayed elements, same-origin and cross-origin frames, shadow DOM, navigation,
console events, and negative interaction states.

It is part of the test infrastructure, not the product website. Keeping it in
the repository makes unit, integration, MCP-client, and real-Chromium tests
repeatable.

## Pairing and connection model

The browser WebSocket binds only to `127.0.0.1`. On first use, the server
creates a random pairing credential in `~/.mcpx/pairing-token` with restrictive
file permissions. The official Chrome Web Store extension can request that
credential through automatic pairing. The extension stores it locally and
uses it for future authenticated handshakes.

An unpacked development extension has a different Chrome extension ID. Pass
that exact ID when starting the server:

```bash
MCPX_EXTENSION_ID=<extension-id-from-chrome-extensions> npm run inspector
```

Manual pairing is a recovery mechanism. The credential is displayed only when
explicitly requested:

```bash
npx @rpx_/mcpx@latest pairing-token show
```

Runtime configuration:

| Variable | Purpose | Default |
| --- | --- | --- |
| `MCPX_PORT` | Strict loopback WebSocket port override | Automatic: prefer `3000`, then `3001`–`3010` |
| `MCPX_EXTENSION_ID` | Chrome extension ID trusted for development automatic pairing | Official store extension ID |
| `MCPX_PAIRING_TOKEN` | Explicit 16–512 character pairing credential | Persistent generated credential |
| `MCPX_CONFIG_DIR` | Directory containing the persistent credential | `~/.mcpx` |

### Port discovery and process lifecycle

When `MCPX_PORT` is unset, the server tries port `3000` and then the bounded
range through `3010`. The extension probes the saved or preferred port and the
same fallback range concurrently, so an unavailable server does not create a
multi-second sequential scan. Discovery responses are validated against the
shared protocol schema. After pairing, each response also carries an
HMAC-SHA-256 proof derived from the saved pairing credential, nonce, selected
port, and protocol version. The credential itself is never placed in the
discovery URL or response.

First-run discovery identifies a candidate server, but it does not authorize
pairing. The subsequent WebSocket pairing request is still restricted by the
Chrome extension origin. Ordinary webpage origins are rejected by both the
discovery route and WebSocket upgrade.

Setting `MCPX_PORT` disables fallback intentionally. This makes container,
development, and managed deployments deterministic: an occupied explicit port
produces a clear startup error. When the parent MCP client closes stdio or
terminates the child process, mcpX closes its WebSocket clients, HTTP listener,
MCP transport, and owned port-information file before exiting.

The browser connection uses authenticated `ws://` because it is loopback-only;
it is not a TLS transport. Do not proxy or expose the WebSocket port to a
network. Chrome-internal pages and local-file URLs are rejected as restricted
targets.

## Repository structure

```text
mcpX/
├── .github/
│   └── workflows/
│       └── ci.yml                  GitHub Actions validation pipeline
├── docs/                           Public documentation application
│   ├── content/docs/               MDX guides and navigation metadata
│   ├── public/                     Documentation-only static assets
│   └── src/                        Fumadocs and Next.js application code
├── extension/                      Chrome extension workspace
│   ├── public/                     Store/runtime icons copied into the build
│   ├── scripts/build.mjs           Validates and bundles the extension
│   ├── src/background.js           Service-worker entry point
│   ├── src/handlers/               Privileged Chrome API handlers
│   ├── src/page-agent/             DOM locator and action engines
│   ├── src/routing/                Method registry and target routing
│   ├── src/sessions/               Per-tab access and session lifecycle
│   ├── src/utils/                  Connection and DOM utilities
│   ├── manifest.json               Manifest V3 declaration
│   └── popup.*                     Pairing and connection interface
├── fixture/                        Deterministic browser acceptance application
│   ├── public/                     Fixture HTML and frame documents
│   ├── scripts/                    Fixture build and structural checks
│   ├── src/client.jsx              React scenarios and observable event ledger
│   └── server.mjs                  Primary and cross-origin fixture servers
├── protocol/                       Shared versioned WebSocket protocol
│   ├── scripts/                    JSON Schema generation
│   └── src/index.ts                Messages, methods, capabilities, and errors
├── server/                         Published MCP server and CLI
│   ├── scripts/clean.mjs           Removes stale server build output
│   └── src/
│       ├── tools/                  MCP-to-browser tool adapters
│       ├── browser-request-broker.ts
│       ├── browser-runtime.ts      Shared broker instance
│       ├── mcp.ts                  MCP server and tool registration
│       ├── server-config.ts        Loopback, identity, and credential config
│       ├── server.ts               WebSocket handshake and protocol transport
│       └── index.ts                CLI and process entry point
├── tests/                          Node and real-Chromium test suites
├── web/                            Public marketing and privacy website
│   ├── public/                     Website assets used at runtime
│   └── src/                        Next.js pages, components, and styles
├── package.json                    Workspace scripts and dependency overrides
└── package-lock.json               Authoritative lockfile for all workspaces
```

Generated directories such as `dist/`, `.next/`, and `node_modules/` are not
source. The root `package-lock.json` is the only dependency lockfile because npm
workspaces are installed and resolved from the repository root.

## Requirements

- Node.js 22.7.5 or newer for repository development and the pinned MCP
  Inspector.
- npm matching the root `packageManager` declaration.
- Chrome, Chromium, or another compatible Chromium browser for extension and
  end-to-end testing.

The published server and shared protocol packages support Node.js 20 or newer.

## Use the published packages

Install the Chrome extension from the
[Chrome Web Store](https://chromewebstore.google.com/detail/fjbloajdmlfghkejmkgboceindianlge)
and add the server to an MCP client:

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

Start or restart the MCP client, open the extension popup, and select
**Pair automatically**. The MCP client owns the server process; a separate
terminal server is normally unnecessary.

## Develop the repository locally

Install all workspaces from the repository root:

```bash
npm install
```

Build every workspace:

```bash
npm run build
```

The extension build is written to `extension/dist`. Load it locally by opening
`chrome://extensions`, enabling Developer mode, choosing **Load unpacked**, and
selecting that directory.

Start the MCP Inspector against the local server:

```bash
MCPX_EXTENSION_ID=<unpacked-extension-id> npm run inspector
```

The Inspector starts the local server as its child process and serves its UI at
`http://localhost:6274`. In the extension popup, select **Connect browser**,
then use the Inspector's Tools panel to invoke browser operations. If port
`3000` belongs to another application, the server and extension negotiate the
first free port through `3010`. Do not leave a second mcpX process running,
because the extension can serve only one MCP process at a time.

Start the deterministic browser fixture in another terminal:

```bash
npm run fixture
```

The primary application is available at `http://127.0.0.1:4173`; its
cross-origin frame is served from `http://127.0.0.1:4174`.

## Root commands

All commands below run from the repository root.

| Command | What it does |
| --- | --- |
| `npm install` | Installs every npm workspace and updates the root lockfile |
| `npm ci` | Performs a clean, lockfile-exact install used by CI |
| `npm run build` | Builds all workspaces that define a build script |
| `npm run lint` | Runs workspace lint and static JavaScript checks |
| `npm run typecheck` | Runs TypeScript and fixture structural checks |
| `npm test` | Builds required workspaces and runs the Node test suite |
| `npm run check` | Runs lint, type checks, Node tests, and all production builds |
| `npm run test:chrome` | Builds runtime artifacts and runs the extension against real Chromium |
| `npm run verify:release` | Runs `check` followed by the real-Chromium suite |
| `npm run version:check` | Verifies that every release-facing version and internal dependency agrees |
| `npm run version:set -- 1.3.0` | Updates the fixed product version across every workspace and the lockfile |
| `npm run inspector` | Builds the server and opens the graphical MCP Inspector |
| `npm run inspector:cli` | Builds the server and starts Inspector in CLI mode |
| `npm run fixture` | Builds and serves the deterministic browser fixture |

Useful workspace-specific commands:

```bash
npm run build --workspace @rpx_/mcpx
npm run build --workspace @mcpx/extension
npm run dev --workspace docs
npm run dev --workspace web
```

## Testing strategy

The repository uses layered validation:

| Layer | Coverage |
| --- | --- |
| Protocol tests | Schema acceptance, rejection, versioning, and JSON Schema generation |
| Broker and transport tests | Correlation, concurrent calls, timeouts, cancellation, heartbeat, authentication, and disconnects |
| Extension unit tests | Routing, connection state, tab behavior, screenshots, and console lifecycle |
| Page-agent tests | Locators, stale references, shadow DOM, frames, interaction, input, selection, scroll, and wait behavior |
| Fixture tests | Deterministic acceptance targets and observable page state |
| Workspace tests | Package relationships, build boundaries, and repository invariants |
| Real-Chromium smoke test | Automatic pairing and complete tool journeys through the built extension |

Run the normal local gate:

```bash
npm run check
```

Run the browser-dependent gate before changing extension, transport, or
page-agent behavior:

```bash
npm run test:chrome
```

The real-Chromium test uses the Playwright Chromium binary already present in
the development environment. It loads `extension/dist`, starts the fixture and
server, pairs the extension, executes the tool groups and full form journey,
checks heartbeat behavior, and verifies a clean disconnect.

## Continuous integration

GitHub Actions is defined in `.github/workflows/ci.yml` and runs for every push
and pull request. The `validate` job:

1. checks out the repository;
2. installs Node.js 22 with npm caching;
3. installs exact dependencies using `npm ci`;
4. runs `npm run check`.

CI intentionally runs deterministic checks that work in a standard hosted
runner. The extension-loaded real-Chromium suite remains an explicit local
release gate through `npm run test:chrome` and `npm run verify:release`.

When adding a new browser tool, update all affected layers: the protocol method
schema, server MCP registration, server adapter, extension method registry,
appropriate service-worker or page-agent implementation, fixture target,
automated tests, and this README.

## Tool model

The public MCP tools are grouped by execution target:

| Group | Tools | Execution target |
| --- | --- | --- |
| Tabs | `tabs-list`, `tab-current`, `tab-activate`, `tab-navigate`, `open-tab`, `close-tab` | Extension service worker |
| History | `tab-back`, `tab-forward` | Extension service worker |
| Discovery | `snapshot`, `resolve-element` | Page agent |
| Interaction | `tab-click`, `double-click`, `hover` | Page agent |
| Input | `type-text`, `select-option`, `press-key` | Page agent |
| Synchronization | `tab-scroll`, `wait` | Page agent |
| Capture | `screenshot` | Service worker and Chrome debugger |
| Console | `console-start`, `console-logs`, `console-clear`, `console-stop` | Service worker and Chrome debugger |

Most element tools accept the same locator fields:

- `ref`: a generation-scoped reference returned by `snapshot`;
- `testId`: an application-provided test identifier;
- `selector`: a CSS selector;
- `role` and optional `name`: an accessible locator;
- `text`: visible text;
- `nth`: an explicit index when the primary locator is ambiguous;
- `tabId`: the target tab, otherwise the active tab is used;
- `timeoutMs`: a bounded operation timeout.

Tools return typed failures such as `NOT_CONNECTED`, `TAB_NOT_FOUND`,
`RESTRICTED_PAGE`, `AMBIGUOUS_ELEMENT`, `ELEMENT_NOT_INTERACTABLE`, `TIMEOUT`,
`DEBUGGER_UNAVAILABLE`, `CANCELLED`, and `DISCONNECTED`. Retryability is part of
the protocol error response.

## Build and release artifacts

The npm package is built from `server/`:

```bash
npm run build --workspace @rpx_/mcpx
npm pack --dry-run --workspace @rpx_/mcpx
```

The Chrome Web Store artifact is the contents of `extension/dist` after:

```bash
npm run build --workspace @mcpx/extension
```

The documentation and website are separate Next.js applications:

```bash
npm run build --workspace docs
npm run build --workspace web
```

Before producing either public artifact, run:

```bash
npm run verify:release
npm audit --workspaces
```

Keep the server, extension, and protocol compatibility declarations aligned.
Never package repository-only material such as tests, fixture sources,
development logs, `.next` output, or local configuration credentials into the
extension or npm artifact.

## Known browser constraints

- Chrome-internal pages and `file://` pages are not automation targets.
- Browser-owned shortcuts such as opening a new tab or focusing the address bar
  cannot be reproduced safely with synthetic page keyboard events.
- Console history begins after `console-start`; earlier messages are
  unavailable.
- Opening DevTools can conflict with debugger-backed screenshot and console
  operations.
- Cross-origin iframe DOM is isolated by the browser. Same-origin frames can be
  traversed by the page agent; cross-origin content is treated as a boundary.
- Manifest V3 service workers may suspend, so connection and tab-session code
  must tolerate lifecycle restarts and reconnect explicitly.

## Further documentation

- [Setup and product guides](https://docs.mcpx.rudrx.cloud/docs/welcome)
- [Server package notes](./server/README.md)
- [Extension privacy disclosure](./extension/PRIVACY_POLICY.md)
- [Extension publishing procedure](./extension/PUBLISHING_CHECKLIST.md)
- [Chrome Web Store listing copy](./extension/STORE_LISTING.md)
- [Issue tracker](https://github.com/Rudra78996/mcpX/issues)

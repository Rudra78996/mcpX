# Privacy Policy for mcpX Browser Automation

**Effective date:** July 28, 2026

**Last reviewed:** August 1, 2026

## Overview

mcpX connects a user-selected MCP client to Chrome through a server running on
the user’s computer. The extension does not include advertising, analytics, or
third-party tracking.

## Data processed during tool use

At the user or MCP client’s request, mcpX may process:

- tab URLs, titles, and navigation state;
- semantic page text and element metadata;
- text entered into pages and interaction results;
- screenshots;
- console messages, runtime exceptions, and stack information.

This data is returned to the connected local MCP server and MCP client so the
requested browser operation can be completed. It may contain personal or
sensitive information from the page being automated. Users should connect only
MCP clients they trust.

## Local storage

The extension stores:

- server connection configuration;
- a local pairing credential;
- connection/disconnection preference;
- bounded active console-monitor state in Chrome session storage.

The extension does not create a browsing-history database. Chrome may retain
ordinary browser history independently of mcpX.

## Network communication

The extension connects to the mcpX server on loopback (`127.0.0.1`). Local
WebSocket traffic uses authenticated `ws://`; it is not TLS-encrypted. The
server must not be exposed through a public interface, tunnel, or proxy.

mcpX does not intentionally send browser data to an mcpX-operated cloud
service. A separately installed MCP client may have its own data handling and
privacy policy.

## Chrome permissions

- `tabs` and `activeTab` target and report browser tabs.
- `scripting` injects the on-demand page agent.
- `<all_urls>` permits user-requested automation on ordinary web pages.
- `debugger` enables explicit screenshots and console monitoring.
- `storage` preserves local pairing, preferences, and session recovery.

Chrome-internal and other restricted URLs are rejected.

## Data sharing

mcpX does not sell data or share it with advertisers. Browser data is delivered
only through the user-configured local MCP connection. Any onward processing by
the MCP client is controlled by that client and user.

## Deletion

Use **Forget pairing** in the popup to remove the saved pairing credential.
Uninstalling the extension removes its Chrome-managed local and session
storage. Stop the local server to end browser-control communication.

## Changes

Material policy changes will be published with the extension documentation and
release notes.

## Contact

- Policy: https://mcpx.rudrx.cloud/privacy
- Repository: https://github.com/Rudra78996/mcpX
- Issues: https://github.com/Rudra78996/mcpX/issues

Do not include pairing credentials, page contents, screenshots containing
personal data, cookies, or other secrets in an issue.

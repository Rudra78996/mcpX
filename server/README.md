# @rpx_/mcpx

Local Model Context Protocol server for the mcpX Chrome extension.

## Run

```bash
npx -y @rpx_/mcpx@latest
```

Configure an MCP client:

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

The MCP client starts the server over stdio. The Chrome extension connects to
the loopback browser-control WebSocket and pairs automatically when its ID is
trusted.

For an unpacked development extension:

```bash
MCPX_EXTENSION_ID=<extension-id> npx -y @rpx_/mcpx@latest
```

## Pairing recovery

Normal startup does not print credentials. Show the local pairing token only
when manual recovery is required:

```bash
npx -y @rpx_/mcpx@latest pairing-token show
```

## Development

From the repository root:

```bash
npm run build --workspace @rpx_/mcpx
npm run inspector
npm run check
npm run test:chrome
```

See the root README for architecture, repository commands, tools, limitations,
CI, and release validation.

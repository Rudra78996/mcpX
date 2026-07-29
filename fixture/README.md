# mcpX browser fixture

This workspace is the deterministic acceptance environment for rebuilding mcpX
browser tools. It is not a product demo and should not depend on external
services, remote assets, or random data.

## Start it

From the repository root:

```bash
npm run fixture
```

The primary application starts at `http://127.0.0.1:4173`. Its cross-origin
iframe starts at `http://127.0.0.1:4174`. Override the ports when necessary:

```bash
MCPX_FIXTURE_PORT=5173 MCPX_FIXTURE_CROSS_ORIGIN_PORT=5174 npm run fixture
```

Both servers stop together on `Ctrl+C`. Tests can request port `0` through the
exported `startFixtureServers()` API so the operating system selects free ports.

## Stable contract

Every automation target has a stable `data-testid`. The served
[`fixture-manifest.json`](./public/fixture-manifest.json) maps test zones to
selectors and expected behavior. Change a selector only when its corresponding
tool acceptance tests and manifest entry are updated in the same change.

The fixture covers:

- ordinary buttons, links, hover targets, and native form controls;
- textarea, contenteditable, and React-controlled text input;
- select, checkbox, and radio state;
- modal and custom dropdown interaction;
- nested-container and long-page scrolling;
- open shadow DOM;
- same-origin and cross-origin iframes;
- delayed DOM insertion;
- History API navigation;
- all console levels, runtime exceptions, and unhandled promise rejections;
- disabled and hidden elements.

## Validation

The normal repository command builds the fixture, starts both origins on
ephemeral ports, verifies the served behavior contract, and stops both servers:

```bash
npm run check
```

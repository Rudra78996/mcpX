import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { startFixtureServers } from "../fixture/server.mjs";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

test("browser fixture starts both origins, publishes its contract, and stops cleanly", async () => {
  const runtime = await startFixtureServers({
    port: 0,
    crossOriginPort: 0,
  });

  try {
    assert.notEqual(runtime.url, runtime.crossOriginUrl);

    const primaryHealth = await fetch(`${runtime.url}/health`).then((response) =>
      response.json(),
    );
    const crossOriginHealth = await fetch(
      `${runtime.crossOriginUrl}/health`,
    ).then((response) => response.json());
    assert.deepEqual(primaryHealth, {
      ok: true,
      role: "primary",
      crossOriginUrl: runtime.crossOriginUrl,
    });
    assert.deepEqual(crossOriginHealth, {
      ok: true,
      role: "cross-origin",
    });

    const indexResponse = await fetch(runtime.url);
    assert.equal(indexResponse.status, 200);
    const index = await indexResponse.text();
    assert.match(index, /mcpX Browser Lab/);
    assert.match(index, /fixture\.js/);
    assert.match(index, /fixture\.css/);
    assert.equal(index.includes("__MCPX_CROSS_ORIGIN_URL__"), false);
    assert.equal(index.includes(runtime.crossOriginUrl), true);

    const clientBundle = await fetch(`${runtime.url}/fixture.js`).then(
      (response) => response.text(),
    );
    const manifest = await fetch(`${runtime.url}/fixture-manifest.json`).then(
      (response) => response.json(),
    );
    assert.equal(manifest.version, 1);
    assert.equal(manifest.zones.length, 9);
    for (const zone of manifest.zones) {
      assert.ok(zone.id);
      assert.ok(zone.expected.length > 20);
      for (const selector of zone.selectors) {
        const testId = selector.match(/data-testid='([^']+)'/)?.[1];
        assert.ok(testId, selector);
        assert.equal(clientBundle.includes(testId), true, testId);
      }
    }

    const sameOriginFrame = await fetch(
      `${runtime.url}/same-origin-frame.html`,
    ).then((response) => response.text());
    const crossOriginFrame = await fetch(
      `${runtime.crossOriginUrl}/cross-origin-frame.html`,
    ).then((response) => response.text());
    assert.match(sameOriginFrame, /same-origin-button/);
    assert.match(crossOriginFrame, /cross-origin-button/);

    const clientRouteResponse = await fetch(`${runtime.url}/fixture-route-a`);
    assert.equal(clientRouteResponse.status, 200);
    assert.match(await clientRouteResponse.text(), /mcpX Browser Lab/);

    const source = await readFile(
      path.join(repositoryRoot, "fixture", "src", "client.jsx"),
      "utf8",
    );
    for (const requiredBehavior of [
      "contentEditable",
      "showModal",
      "setTimeout",
      "history.pushState",
      "console.log",
      "console.info",
      "console.warn",
      "console.error",
      "console.debug",
      "MCPX_FIXTURE_THROWN",
      "MCPX_FIXTURE_REJECTION",
      "mcpx-shadow-fixture",
    ]) {
      assert.equal(source.includes(requiredBehavior), true, requiredBehavior);
    }
  } finally {
    await runtime.close();
  }

  assert.equal(runtime.primaryServer.listening, false);
  assert.equal(runtime.crossOriginServer.listening, false);
});

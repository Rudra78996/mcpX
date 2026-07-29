#!/usr/bin/env node

import { createReadStream } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixtureDirectory = path.dirname(fileURLToPath(import.meta.url));
const distributionDirectory = path.join(fixtureDirectory, "dist");

const MIME_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

function parsePort(value, fallback) {
  const port = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`Invalid fixture port: ${value}`);
  }
  return port;
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function closeServer(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function addressOf(server) {
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Fixture server has no TCP address");
  }
  return address;
}

async function sendFile(response, absolutePath) {
  const file = await stat(absolutePath);
  if (!file.isFile()) throw new Error("Not a file");
  response.writeHead(200, {
    "cache-control": "no-store",
    "content-length": file.size,
    "content-type":
      MIME_TYPES.get(path.extname(absolutePath)) || "application/octet-stream",
  });
  createReadStream(absolutePath).pipe(response);
}

function safeFilePath(urlPath) {
  const relativePath = decodeURIComponent(urlPath).replace(/^\/+/, "");
  const absolutePath = path.resolve(distributionDirectory, relativePath);
  if (
    absolutePath !== distributionDirectory &&
    !absolutePath.startsWith(`${distributionDirectory}${path.sep}`)
  ) {
    return null;
  }
  return absolutePath;
}

export async function startFixtureServers({
  host = "127.0.0.1",
  port = 4_173,
  crossOriginPort = 4_174,
} = {}) {
  await access(path.join(distributionDirectory, "fixture.js"));
  const crossOriginServer = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || "/", "http://fixture.local");
      if (url.pathname === "/health") {
        response.writeHead(200, {
          "access-control-allow-origin": "*",
          "content-type": "application/json; charset=utf-8",
        });
        response.end(JSON.stringify({ ok: true, role: "cross-origin" }));
        return;
      }
      if (url.pathname !== "/cross-origin-frame.html") {
        response.writeHead(404).end("Not found");
        return;
      }
      await sendFile(
        response,
        path.join(distributionDirectory, "cross-origin-frame.html"),
      );
    } catch (error) {
      response.writeHead(500).end(error instanceof Error ? error.message : String(error));
    }
  });

  await listen(crossOriginServer, crossOriginPort, host);
  const resolvedCrossOriginPort = addressOf(crossOriginServer).port;
  const crossOriginUrl = `http://${host}:${resolvedCrossOriginPort}`;

  const primaryServer = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || "/", "http://fixture.local");
      if (url.pathname === "/health") {
        response.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
        });
        response.end(
          JSON.stringify({
            ok: true,
            role: "primary",
            crossOriginUrl,
          }),
        );
        return;
      }

      if (
        url.pathname === "/" ||
        url.pathname === "/index.html" ||
        url.pathname.startsWith("/fixture-route-")
      ) {
        const html = (
          await readFile(path.join(distributionDirectory, "index.html"), "utf8")
        ).replace("__MCPX_CROSS_ORIGIN_URL__", crossOriginUrl);
        response.writeHead(200, {
          "cache-control": "no-store",
          "content-type": "text/html; charset=utf-8",
        });
        response.end(html);
        return;
      }

      const absolutePath = safeFilePath(url.pathname);
      if (!absolutePath) {
        response.writeHead(400).end("Invalid path");
        return;
      }
      await sendFile(response, absolutePath);
    } catch (error) {
      if (error?.code === "ENOENT") {
        response.writeHead(404).end("Not found");
        return;
      }
      response.writeHead(500).end(error instanceof Error ? error.message : String(error));
    }
  });

  try {
    await listen(primaryServer, port, host);
  } catch (error) {
    await closeServer(crossOriginServer);
    throw error;
  }

  const primaryAddress = addressOf(primaryServer);
  return {
    primaryServer,
    crossOriginServer,
    url: `http://${host}:${primaryAddress.port}`,
    crossOriginUrl,
    async close() {
      await Promise.all([
        closeServer(primaryServer),
        closeServer(crossOriginServer),
      ]);
    },
  };
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = parsePort(process.env.MCPX_FIXTURE_PORT, 4_173);
  const crossOriginPort = parsePort(
    process.env.MCPX_FIXTURE_CROSS_ORIGIN_PORT,
    port === 0 ? 0 : port + 1,
  );
  const runtime = await startFixtureServers({ port, crossOriginPort });
  console.log(`mcpX browser fixture: ${runtime.url}`);
  console.log(`Cross-origin frame: ${runtime.crossOriginUrl}`);

  const stop = async () => {
    await runtime.close();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

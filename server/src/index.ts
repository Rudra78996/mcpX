#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PRODUCT_VERSION } from "@rpx_/mcpx-protocol";
import { browserRequestBroker } from "./browser-runtime.js";
import { startServer as startMcpServer } from "./mcp.js";
import {
  closeBrowserControlRuntime,
  listenForBrowserConnections,
} from "./server-lifecycle.js";
import {
  loadRuntimeServerConfiguration,
  OFFICIAL_CHROME_EXTENSION_ID,
} from "./server-config.js";
import { createBrowserControlServer } from "./server.js";

function getPortFilePath(): string {
  const portDirectory = path.join(os.tmpdir(), "mcpx");
  if (!fs.existsSync(portDirectory)) {
    fs.mkdirSync(portDirectory, { recursive: true });
  }
  return path.join(portDirectory, "server-port.json");
}

function writePortInfo(host: string, port: number): void {
  const portInfo = {
    host,
    port,
    pid: process.pid,
    timestamp: Date.now(),
    status: "running",
  };

  try {
    fs.writeFileSync(getPortFilePath(), JSON.stringify(portInfo, null, 2));
    console.error(`Port information written to ${getPortFilePath()}`);
  } catch (error) {
    console.error("Failed to write port information:", error);
  }
}

function cleanupOwnedPortFile(): void {
  try {
    const portFilePath = getPortFilePath();
    if (!fs.existsSync(portFilePath)) {
      return;
    }
    const portInfo = JSON.parse(fs.readFileSync(portFilePath, "utf8")) as {
      pid?: number;
    };
    if (portInfo.pid !== process.pid) {
      return;
    }
    fs.unlinkSync(portFilePath);
    console.error("Port information removed");
  } catch (error) {
    console.error("Failed to remove port information:", error);
  }
}

async function startServers(): Promise<void> {
  const serverConfiguration = loadRuntimeServerConfiguration();
  const browserControlRuntime = createBrowserControlServer({
    pairingToken: serverConfiguration.pairingToken,
    extensionId: serverConfiguration.extensionId,
    broker: browserRequestBroker,
  });
  const mcpRuntime = await startMcpServer();
  let shutdownPromise: Promise<void> | null = null;

  const shutdown = (reason: string, exitCode = 0): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }
    shutdownPromise = (async () => {
      console.error(`Shutting down mcpX: ${reason}`);
      await Promise.allSettled([
        closeBrowserControlRuntime(browserControlRuntime),
        mcpRuntime.server.close(),
      ]);
      cleanupOwnedPortFile();
      process.exitCode = exitCode;
    })();
    return shutdownPromise;
  };

  const exitAfterShutdown = (reason: string, exitCode = 0) => {
    void shutdown(reason, exitCode).finally(() => process.exit(exitCode));
  };

  process.once("SIGINT", () => exitAfterShutdown("received SIGINT"));
  process.once("SIGTERM", () => exitAfterShutdown("received SIGTERM"));
  process.stdin.once("end", () =>
    exitAfterShutdown("MCP client closed stdio")
  );
  process.stdin.once("close", () =>
    exitAfterShutdown("MCP client closed stdin")
  );

  try {
    const selectedPort = await listenForBrowserConnections(
      browserControlRuntime.server,
      {
        host: serverConfiguration.host,
        preferredPort: serverConfiguration.port,
        portExplicitlyConfigured:
          serverConfiguration.portExplicitlyConfigured,
      }
    );

    browserControlRuntime.server.on("error", (error) => {
      console.error("Browser connection server error:", error);
      exitAfterShutdown("browser connection server failed", 1);
    });

    console.error("MCP server started");
    console.error(
      `Browser connection server listening on ws://${serverConfiguration.host}:${selectedPort}`
    );
    if (
      !serverConfiguration.portExplicitlyConfigured &&
      selectedPort !== serverConfiguration.port
    ) {
      console.error(
        `Default port ${serverConfiguration.port} was occupied; selected port ${selectedPort}`
      );
    }
    if (serverConfiguration.pairingTokenPath) {
      console.error(
        serverConfiguration.pairingTokenGenerated
          ? "Generated a local pairing credential"
          : "Loaded the local pairing credential"
      );
      console.error(
        `Pairing credential file: ${serverConfiguration.pairingTokenPath}`
      );
    } else {
      console.error("Using MCPX_PAIRING_TOKEN from the environment");
    }
    console.error(
      "Use Connect browser in the extension; no terminal token is required"
    );
    console.error(
      "Recovery only: run `mcpx pairing-token show` to display the credential"
    );
    if (serverConfiguration.extensionId) {
      console.error(
        `Restricted to Chrome extension ${serverConfiguration.extensionId}`
      );
    } else {
      console.error(
        `Automatic pairing trusts Chrome Web Store extension ${OFFICIAL_CHROME_EXTENSION_ID}`
      );
    }
    writePortInfo(serverConfiguration.host, selectedPort);
  } catch (error) {
    await shutdown("startup failed", 1);
    throw error;
  }
}

function handleUtilityCommand(): boolean {
  const [command, action] = process.argv.slice(2);
  if (command === "--version" || command === "-v" || command === "version") {
    process.stdout.write(`${PRODUCT_VERSION}\n`);
    return true;
  }

  if (command !== "pairing-token") {
    return false;
  }
  if (action !== "show") {
    console.error("Usage: mcpx pairing-token show");
    process.exitCode = 1;
    return true;
  }

  const configuration = loadRuntimeServerConfiguration();
  process.stdout.write(`${configuration.pairingToken}\n`);
  return true;
}

if (!handleUtilityCommand()) {
  startServers().catch((error) => {
    console.error(
      "Failed to start mcpX:",
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  });
}

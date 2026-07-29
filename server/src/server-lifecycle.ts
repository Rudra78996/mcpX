import type { Server as HttpServer } from "node:http";
import {
  DEFAULT_MCPX_PORT,
  MAX_AUTOMATIC_MCPX_PORT,
} from "./server-config.js";
import type { BrowserControlRuntime } from "./server.js";

export interface ListenOptions {
  host: string;
  preferredPort?: number;
  portExplicitlyConfigured?: boolean;
  candidates?: number[];
}

export function automaticPortCandidates(
  preferredPort = DEFAULT_MCPX_PORT
): number[] {
  const fallbackPorts = Array.from(
    { length: MAX_AUTOMATIC_MCPX_PORT - DEFAULT_MCPX_PORT + 1 },
    (_, index) => DEFAULT_MCPX_PORT + index
  );
  return [
    preferredPort,
    ...fallbackPorts.filter((port) => port !== preferredPort),
  ];
}

function listenOnce(
  server: HttpServer,
  host: string,
  port: number
): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Browser server did not expose a TCP address"));
        return;
      }
      resolve(address.port);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

export async function listenForBrowserConnections(
  server: HttpServer,
  options: ListenOptions
): Promise<number> {
  const preferredPort = options.preferredPort ?? DEFAULT_MCPX_PORT;
  const candidates = options.portExplicitlyConfigured
    ? [preferredPort]
    : options.candidates ?? automaticPortCandidates(preferredPort);
  const occupied: number[] = [];

  for (const port of candidates) {
    try {
      return await listenOnce(server, options.host, port);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "EADDRINUSE"
      ) {
        occupied.push(port);
        continue;
      }
      throw error;
    }
  }

  if (options.portExplicitlyConfigured) {
    throw new Error(
      `MCPX_PORT ${preferredPort} is already in use. Stop the other application or choose a different port.`
    );
  }
  throw new Error(
    `No available mcpX browser port in ${DEFAULT_MCPX_PORT}-${MAX_AUTOMATIC_MCPX_PORT}. Occupied ports: ${occupied.join(", ")}.`
  );
}

function closeHttpServer(server: HttpServer): Promise<void> {
  if (!server.listening) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export async function closeBrowserControlRuntime(
  runtime: BrowserControlRuntime
): Promise<void> {
  runtime.broker.detachConnection(
    undefined,
    "The mcpX browser server is shutting down"
  );
  for (const client of runtime.webSocketServer.clients) {
    client.close(1001, "mcpX server shutdown");
    client.terminate();
  }
  await closeHttpServer(runtime.server);
  runtime.webSocketServer.close();
}

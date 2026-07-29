import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_MCPX_PORT = 3000;
export const MAX_AUTOMATIC_MCPX_PORT = 3010;
export const LOOPBACK_HOST = "127.0.0.1";
export const MIN_PAIRING_TOKEN_LENGTH = 16;
export const OFFICIAL_CHROME_EXTENSION_ID =
  "fjbloajdmlfghkejmkgboceindianlge";

const EXTENSION_ID_PATTERN = /^[a-p]{32}$/;

export interface ServerConfiguration {
  host: typeof LOOPBACK_HOST;
  port: number;
  portExplicitlyConfigured: boolean;
  pairingToken: string;
  pairingTokenGenerated: boolean;
  pairingTokenPath?: string;
  extensionId?: string;
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_MCPX_PORT;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `MCPX_PORT must be an integer between 1 and 65535; received "${value}"`
    );
  }
  return port;
}

function validatePairingToken(token: string): string {
  if (
    token.length < MIN_PAIRING_TOKEN_LENGTH ||
    token.length > 512
  ) {
    throw new Error(
      `MCPX_PAIRING_TOKEN must contain ${MIN_PAIRING_TOKEN_LENGTH}-512 characters`
    );
  }
  return token;
}

function parseExtensionId(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === "") {
    return undefined;
  }

  const extensionId = value.trim().toLowerCase();
  if (!EXTENSION_ID_PATTERN.test(extensionId)) {
    throw new Error(
      "MCPX_EXTENSION_ID must be a 32-character Chrome extension ID"
    );
  }
  return extensionId;
}

export function loadServerConfiguration(
  environment: NodeJS.ProcessEnv = process.env
): ServerConfiguration {
  const configuredToken = environment.MCPX_PAIRING_TOKEN;
  const pairingTokenGenerated = !configuredToken;
  const pairingToken = validatePairingToken(
    configuredToken ?? randomBytes(24).toString("base64url")
  );

  return {
    host: LOOPBACK_HOST,
    port: parsePort(environment.MCPX_PORT),
    portExplicitlyConfigured:
      typeof environment.MCPX_PORT === "string" &&
      environment.MCPX_PORT.trim() !== "",
    pairingToken,
    pairingTokenGenerated,
    extensionId: parseExtensionId(environment.MCPX_EXTENSION_ID),
  };
}

function pairingTokenFile(environment: NodeJS.ProcessEnv): string {
  const configuredDirectory = environment.MCPX_CONFIG_DIR?.trim();
  const configurationDirectory =
    configuredDirectory || path.join(os.homedir(), ".mcpx");
  return path.join(configurationDirectory, "pairing-token");
}

function readPairingToken(tokenPath: string): string | undefined {
  try {
    return validatePairingToken(readFileSync(tokenPath, "utf8").trim());
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return undefined;
    }
    throw error;
  }
}

export function loadRuntimeServerConfiguration(
  environment: NodeJS.ProcessEnv = process.env
): ServerConfiguration {
  if (environment.MCPX_PAIRING_TOKEN) {
    return loadServerConfiguration(environment);
  }

  const tokenPath = pairingTokenFile(environment);
  let pairingToken = readPairingToken(tokenPath);
  let pairingTokenGenerated = false;

  if (!pairingToken) {
    pairingToken = randomBytes(24).toString("base64url");
    pairingTokenGenerated = true;
    mkdirSync(path.dirname(tokenPath), { recursive: true, mode: 0o700 });

    try {
      writeFileSync(tokenPath, `${pairingToken}\n`, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ) {
        pairingToken = readPairingToken(tokenPath);
      } else {
        throw error;
      }
    }
    chmodSync(tokenPath, 0o600);
  }

  const configuration = loadServerConfiguration({
    ...environment,
    MCPX_PAIRING_TOKEN: pairingToken,
  });
  return {
    ...configuration,
    pairingTokenGenerated,
    pairingTokenPath: tokenPath,
  };
}

export function pairingTokensEqual(
  expectedToken: string,
  receivedToken: string
): boolean {
  const expected = Buffer.from(expectedToken);
  const received = Buffer.from(receivedToken);
  return (
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
}

export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  requiredExtensionId?: string
): boolean {
  if (!origin) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "chrome-extension:") {
      return false;
    }

    const extensionId = parsed.hostname.toLowerCase();
    if (!EXTENSION_ID_PATTERN.test(extensionId)) {
      return false;
    }
    return requiredExtensionId
      ? extensionId === requiredExtensionId
      : true;
  } catch {
    return false;
  }
}

export function isAllowedAutomaticPairingOrigin(
  origin: string | undefined,
  developmentExtensionId?: string
): boolean {
  if (!origin) {
    return false;
  }

  const trustedExtensionId =
    developmentExtensionId ?? OFFICIAL_CHROME_EXTENSION_ID;
  return isAllowedWebSocketOrigin(origin, trustedExtensionId);
}

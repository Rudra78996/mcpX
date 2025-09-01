import { ExtensionRequest, ExtensionResponse } from "../types/index.js";
import fs from "fs";
import path from "path";
import os from "os";

export async function postJson(
  url: string,
  body: any,
  timeoutMs = 10000
): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { status: res.status, text };
    }
  } finally {
    clearTimeout(timeout);
  }
}

export function createToolResponse(content: any, isError = false) {
  // If content is a plain string and not an error, return as-is (no JSON stringify)
  const text = isError
    ? String(content)
    : typeof content === "string"
    ? content
    : JSON.stringify(content);
  return {
    content: [
      {
        type: "text",
        text,
      },
    ],
  };
}

export function createErrorResponse(message: string, error?: any): any {
  const errorMessage = error?.message || error || message;
  return createToolResponse(`Error: ${errorMessage}`, true);
}

// Function to get the bridge server port
function getBridgeServerPort(): number {
  try {
    const portFilePath = path.join(os.tmpdir(), "mcpx", "server-port.json");
    if (fs.existsSync(portFilePath)) {
      const portInfo = JSON.parse(fs.readFileSync(portFilePath, "utf8"));
      return portInfo.port || 3000;
    }
  } catch (error) {
    console.error("Failed to read port file:", error);
  }
  return 3000; // Default fallback
}

// Export a helper to build the base URL for the local bridge server
export function getBridgeBaseUrl(): string {
  return `http://localhost:${getBridgeServerPort()}`;
}

export async function makeExtensionRequest(
  endpoint: string,
  payload: any,
  baseUrl?: string
): Promise<any> {
  try {
    // If no baseUrl provided, get the correct port from the port file
    const finalBaseUrl = baseUrl || `http://localhost:${getBridgeServerPort()}`;
    const data = await postJson(`${finalBaseUrl}/${endpoint}`, payload);
    return createToolResponse(data);
  } catch (err: any) {
    return createErrorResponse(`${endpoint} error`, err);
  }
}

export function validateUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeSelector(selector: string): string {
  // Basic sanitization for CSS selectors
  return selector.trim().replace(/[<>]/g, "");
}

export function generateRequestId(): string {
  return Math.random().toString(36).substring(2, 15);
}

import { Request, Response } from "express";
import { WebSocket } from "ws";
import { ensureExtension, makeRequest, RequestHandler } from "./base.js";

export function createUtilityHandlers(
  getExtensionSocket: () => WebSocket | null
): RequestHandler[] {
  return [
    {
      path: "/wait",
      method: "POST",
      handler: (req: Request, res: Response) => {
        const extensionSocket = getExtensionSocket();
        if (!ensureExtension(extensionSocket, res)) return;

        const { type, value, timeout, tabId } = req.body || {};
        if (value === undefined) {
          return res.status(400).json({ error: "Missing value" });
        }

        // Always treat as time wait, set type to "time" if not provided
        const waitType = type || "time";

        makeRequest(
          extensionSocket!,
          "wait",
          { type: waitType, value, timeout, tabId },
          "wait-result",
          res
        );
      },
    },
    {
      path: "/press-key",
      method: "POST",
      handler: (req: Request, res: Response) => {
        const extensionSocket = getExtensionSocket();
        if (!ensureExtension(extensionSocket, res)) return;

        const { key, modifiers, tabId } = req.body || {};
        if (!key) return res.status(400).json({ error: "Missing key" });

        makeRequest(
          extensionSocket!,
          "press-key",
          { key, modifiers, tabId },
          "press-key-result",
          res
        );
      },
    },
    {
      path: "/screenshot",
      method: "POST",
      handler: (req: Request, res: Response) => {
        const extensionSocket = getExtensionSocket();
        if (!ensureExtension(extensionSocket, res)) return;

        const { format, quality, fullPage, tabId } = req.body || {};
        makeRequest(
          extensionSocket!,
          "screenshot",
          { format, quality, fullPage, tabId },
          "screenshot-result",
          res
        );
      },
    },
    {
      path: "/console-logs",
      method: "POST",
      handler: (req: Request, res: Response) => {
        const extensionSocket = getExtensionSocket();
        if (!ensureExtension(extensionSocket, res)) return;

        const { tabId, levels, since, limit } = req.body || {};
        makeRequest(
          extensionSocket!,
          "console-logs",
          { tabId, levels, since, limit },
          "console-logs-result",
          res
        );
      },
    },
  ];
}

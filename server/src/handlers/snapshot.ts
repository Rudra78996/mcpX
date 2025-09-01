import { Request, Response } from "express";
import { WebSocket } from "ws";
import { ensureExtension, RequestHandler } from "./base.js";

export function createSnapshotHandlers(
  getExtensionSocket: () => WebSocket | null
): RequestHandler[] {
  return [
    {
      path: "/snapshot",
      method: "POST",
      handler: async (req: Request, res: Response) => {
        const extensionSocket = getExtensionSocket();
        if (!ensureExtension(extensionSocket, res)) return;

        // Accept tabId (preferred). If not provided, extension will fall back to active tab.
        // Kept url for backward compatibility but it's ignored by the new logic.
        const { tabId, includeInteractive } = req.body as {
          tabId?: number | null;
          includeInteractive?: boolean;
        };
        const requestId = Math.random().toString(36).substring(2, 15);

        const handleMessage = (message: any) => {
          const data = JSON.parse(message.toString());
          if (data.type === "snapshot-result" && data.requestId === requestId) {
            clearTimeout(timeout);
            extensionSocket!.off("message", handleMessage);
            res.json({ result: data.result });
          }
        };

        const timeout = setTimeout(() => {
          extensionSocket!.off("message", handleMessage);
          res.status(504).json({ error: "Snapshot request timed out" });
        }, 15000);

        extensionSocket!.on("message", handleMessage);
        extensionSocket!.send(
          JSON.stringify({
            type: "snapshot",
            tabId: tabId ?? null,
            includeInteractive: includeInteractive ?? false,
            requestId,
          })
        );
      },
    },
  ];
}

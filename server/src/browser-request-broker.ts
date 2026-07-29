import {
  createCancellationMessage,
  createRequest,
  type CancellationMessage,
  type ProtocolErrorCode,
  type RequestMessage,
  type RequestMethod,
  type ResponseMessage,
} from "@rpx_/mcpx-protocol";

export type BrokerOutgoingMessage = RequestMessage | CancellationMessage;

export interface BrowserConnection {
  isOpen(): boolean;
  send(message: BrokerOutgoingMessage): void;
}

export interface BrowserRequestOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: BrowserRequestError): void;
  timeout: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  abortListener?: () => void;
}

export class BrowserRequestError extends Error {
  constructor(
    public readonly code: ProtocolErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "BrowserRequestError";
  }
}

export class BrowserRequestBroker {
  private connection: BrowserConnection | null = null;
  private readonly pending = new Map<string, PendingRequest>();

  constructor(private readonly defaultTimeoutMs = 10_000) {
    if (!Number.isFinite(defaultTimeoutMs) || defaultTimeoutMs <= 0) {
      throw new Error("The broker timeout must be a positive number");
    }
  }

  get connected(): boolean {
    return this.connection?.isOpen() === true;
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  attachConnection(connection: BrowserConnection): void {
    if (this.connection === connection) {
      return;
    }

    if (this.connection) {
      this.detachConnection(
        this.connection,
        "The browser extension connection was replaced"
      );
    }

    this.connection = connection;
  }

  detachConnection(
    connection?: BrowserConnection,
    reason = "The browser extension disconnected"
  ): boolean {
    if (connection && connection !== this.connection) {
      return false;
    }

    if (!this.connection && this.pending.size === 0) {
      return false;
    }

    this.connection = null;
    const pendingIds = [...this.pending.keys()];
    for (const id of pendingIds) {
      this.rejectPending(
        id,
        new BrowserRequestError("DISCONNECTED", reason, true),
        false
      );
    }
    return true;
  }

  request(
    method: RequestMethod,
    params: unknown,
    options: BrowserRequestOptions = {}
  ): Promise<unknown> {
    if (options.signal?.aborted) {
      return Promise.reject(
        new BrowserRequestError(
          "CANCELLED",
          "The browser request was cancelled before it was sent",
          false
        )
      );
    }

    const connection = this.connection;
    if (!connection || !connection.isOpen()) {
      return Promise.reject(
        new BrowserRequestError(
          "NOT_CONNECTED",
          "The browser extension is not connected",
          true
        )
      );
    }

    let request: RequestMessage;
    try {
      request = createRequest(method, params);
    } catch (error) {
      return Promise.reject(
        new BrowserRequestError(
          "INVALID_REQUEST",
          `Invalid ${method} request`,
          false,
          error
        )
      );
    }

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return Promise.reject(
        new BrowserRequestError(
          "INVALID_REQUEST",
          "The browser request timeout must be a positive number",
          false
        )
      );
    }

    return new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.rejectPending(
          request.id,
          new BrowserRequestError(
            "TIMEOUT",
            `${method} request timed out after ${timeoutMs}ms`,
            true
          ),
          true
        );
      }, timeoutMs);

      const pendingRequest: PendingRequest = {
        resolve,
        reject,
        timeout,
        signal: options.signal,
      };

      if (options.signal) {
        pendingRequest.abortListener = () => {
          this.rejectPending(
            request.id,
            new BrowserRequestError(
              "CANCELLED",
              `${method} request was cancelled`,
              false
            ),
            true
          );
        };
        options.signal.addEventListener(
          "abort",
          pendingRequest.abortListener,
          { once: true }
        );
      }

      this.pending.set(request.id, pendingRequest);

      try {
        connection.send(request);
      } catch (error) {
        this.rejectPending(
          request.id,
          new BrowserRequestError(
            "DISCONNECTED",
            `Failed to send ${method} request to the browser extension`,
            true,
            error
          ),
          false
        );
      }
    });
  }

  handleResponse(response: ResponseMessage): boolean {
    const pending = this.takePending(response.id);
    if (!pending) {
      return false;
    }

    if (response.ok) {
      pending.resolve(response.result);
    } else {
      pending.reject(
        new BrowserRequestError(
          response.error.code,
          response.error.message,
          response.error.retryable,
          response.error.details
        )
      );
    }
    return true;
  }

  cancel(id: string, reason = "The browser request was cancelled"): boolean {
    return this.rejectPending(
      id,
      new BrowserRequestError("CANCELLED", reason, false),
      true
    );
  }

  private rejectPending(
    id: string,
    error: BrowserRequestError,
    notifyExtension: boolean
  ): boolean {
    const pending = this.takePending(id);
    if (!pending) {
      return false;
    }

    if (notifyExtension) {
      this.sendCancellation(id, error.message);
    }

    pending.reject(error);
    return true;
  }

  private takePending(id: string): PendingRequest | undefined {
    const pending = this.pending.get(id);
    if (!pending) {
      return undefined;
    }

    this.pending.delete(id);
    clearTimeout(pending.timeout);
    if (pending.signal && pending.abortListener) {
      pending.signal.removeEventListener("abort", pending.abortListener);
    }
    return pending;
  }

  private sendCancellation(id: string, reason: string): void {
    const connection = this.connection;
    if (!connection || !connection.isOpen()) {
      return;
    }

    try {
      connection.send(createCancellationMessage(id, reason));
    } catch (error) {
      console.error(`[Broker] Failed to send cancellation for ${id}`, error);
    }
  }
}

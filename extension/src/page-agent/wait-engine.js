import {
  describeElement,
  isElementHidden,
  LocatorError,
  resolveLocator,
} from "./locator-engine.js";

function cancellationError() {
  return new LocatorError("CANCELLED", "The wait operation was cancelled");
}

function assertNotCancelled(signal) {
  if (signal?.aborted) throw cancellationError();
}

function delay(milliseconds, signal) {
  assertNotCancelled(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      reject(cancellationError());
    };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

function timeoutError(type, timeoutMs, details = {}) {
  return new LocatorError(
    "TIMEOUT",
    `Timed out after ${timeoutMs}ms while waiting for ${type}`,
    { type, timeoutMs, ...details },
  );
}

function locatorFrom(params) {
  return {
    ref: params.ref,
    selector: params.selector,
    testId: params.testId,
    role: params.role,
    name: params.name,
    text: params.text,
    exact: params.exact,
    nth: params.nth,
  };
}

function elementState(documentObject, store, params) {
  try {
    const descriptor = resolveLocator(
      documentObject,
      store,
      locatorFrom(params),
      { includeHidden: true },
    );
    const element = store.get(descriptor.ref);
    const hidden = isElementHidden(element);
    const rect = element.getBoundingClientRect?.();
    const visible =
      !hidden && (!rect || (rect.width > 0 && rect.height > 0));
    const disabled = Boolean(
      element.disabled || element.getAttribute?.("aria-disabled") === "true",
    );
    return { element, descriptor, attached: true, visible, disabled };
  } catch (error) {
    if (error?.code === "ELEMENT_NOT_FOUND") {
      return {
        element: null,
        descriptor: null,
        attached: false,
        visible: false,
        disabled: false,
      };
    }
    throw error;
  }
}

function stateMatches(current, expected) {
  switch (expected) {
    case "attached":
      return current.attached;
    case "detached":
      return !current.attached;
    case "visible":
      return current.attached && current.visible;
    case "hidden":
      return !current.attached || !current.visible;
    case "enabled":
      return current.attached && current.visible && !current.disabled;
    case "disabled":
      return current.attached && current.disabled;
    default:
      return false;
  }
}

async function pollUntil(check, {
  type,
  timeoutMs,
  pollIntervalMs,
  signal,
  details,
}) {
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  while (true) {
    assertNotCancelled(signal);
    const result = check();
    if (result) {
      return { result, elapsedMs: Date.now() - startedAt };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw timeoutError(type, timeoutMs, details);
    await delay(Math.min(pollIntervalMs, remaining), signal);
  }
}

export async function waitFor(documentObject, store, params = {}, signal) {
  const type = params.type || "time";
  const timeoutMs = params.operationTimeoutMs || 5_000;
  const pollIntervalMs = params.pollIntervalMs || 50;
  const startedAt = Date.now();

  if (type === "time") {
    const durationMs = params.durationMs ?? params.value;
    if (
      !Number.isFinite(durationMs) ||
      durationMs < 0 ||
      durationMs > timeoutMs
    ) {
      throw new LocatorError(
        "INVALID_REQUEST",
        "Time wait duration must be non-negative and no greater than timeoutMs",
        { durationMs, timeoutMs },
      );
    }
    await delay(durationMs, signal);
    return {
      action: "wait",
      type,
      durationMs,
      elapsedMs: Date.now() - startedAt,
    };
  }

  if (type === "element") {
    const state = params.state || "visible";
    const { result, elapsedMs } = await pollUntil(
      () => {
        const current = elementState(documentObject, store, params);
        return stateMatches(current, state) ? current : null;
      },
      {
        type: `element state "${state}"`,
        timeoutMs,
        pollIntervalMs,
        signal,
        details: { state },
      },
    );
    return {
      action: "wait",
      type,
      state,
      elapsedMs,
      element:
        result.element && result.descriptor
          ? describeElement(
              result.element,
              store,
              result.descriptor.context,
            )
          : null,
    };
  }

  if (type === "navigation") {
    const initialUrl = params.fromUrl || documentObject.location?.href || "";
    let expectedUrl = null;
    if (params.url) {
      try {
        expectedUrl = new URL(params.url, initialUrl).href;
      } catch {
        throw new LocatorError(
          "INVALID_REQUEST",
          `Invalid navigation URL: ${params.url}`,
        );
      }
    }
    const { result: url, elapsedMs } = await pollUntil(
      () => {
        const currentUrl = documentObject.location?.href || "";
        return expectedUrl
          ? currentUrl === expectedUrl && currentUrl
          : currentUrl !== initialUrl && currentUrl;
      },
      {
        type: "navigation",
        timeoutMs,
        pollIntervalMs,
        signal,
        details: { fromUrl: initialUrl, url: expectedUrl },
      },
    );
    return {
      action: "wait",
      type,
      fromUrl: initialUrl,
      url,
      elapsedMs,
    };
  }

  throw new LocatorError("INVALID_REQUEST", `Unsupported wait type: ${type}`);
}

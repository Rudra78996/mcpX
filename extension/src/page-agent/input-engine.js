import {
  describeElement,
  isElementHidden,
  LocatorError,
  resolveLocator,
} from "./locator-engine.js";
import { prepareInteraction } from "./interaction-engine.js";

const EDITABLE_INPUT_TYPES = new Set([
  "email",
  "number",
  "password",
  "search",
  "tel",
  "text",
  "url",
]);

function inputError(message, reason, element = undefined) {
  return new LocatorError("ELEMENT_NOT_INTERACTABLE", message, {
    reason,
    ...(element ? { tag: element.tagName?.toLowerCase() || null } : {}),
  });
}

function locatorFrom(params) {
  return {
    ref: params.ref,
    selector: params.selector,
    testId: params.testId,
    role: params.role,
    name: params.name,
    text: params.locatorText,
    exact: params.exact,
    nth: params.nth,
  };
}

function hasLocator(locator) {
  return ["ref", "selector", "testId", "role", "name", "text"].some(
    (key) => locator[key] !== undefined,
  );
}

function isContentEditable(element) {
  return Boolean(
    element.isContentEditable ||
      (element.hasAttribute?.("contenteditable") &&
        element.getAttribute?.("contenteditable") !== "false"),
  );
}

function editableKind(element) {
  const tag = element.tagName?.toLowerCase();
  if (tag === "textarea") return "textarea";
  if (tag === "input") {
    return EDITABLE_INPUT_TYPES.has((element.type || "text").toLowerCase())
      ? "input"
      : null;
  }
  return isContentEditable(element) ? "contenteditable" : null;
}

export function resolveEditableTarget(documentObject, store, params = {}) {
  const locator = locatorFrom(params);
  let prepared;
  if (hasLocator(locator)) {
    prepared = prepareInteraction(documentObject, store, locator);
  } else {
    const element = documentObject.activeElement;
    if (!element || element === documentObject.body) {
      throw new LocatorError(
        "ELEMENT_NOT_FOUND",
        "No editable target locator was provided and no editable element is focused",
      );
    }
    const descriptor = resolveLocator(documentObject, store, {
      ref: store.remember(element),
    });
    prepared = { element, descriptor };
  }

  const kind = editableKind(prepared.element);
  if (!kind) {
    throw inputError(
      "The target does not accept text input",
      "not-editable",
      prepared.element,
    );
  }
  if (prepared.element.readOnly) {
    throw inputError(
      "The target is read-only",
      "read-only",
      prepared.element,
    );
  }
  return { ...prepared, kind };
}

function resolveNativeEditableTarget(documentObject, store, params = {}) {
  const locator = locatorFrom(params);
  let element;
  let descriptor;
  if (hasLocator(locator)) {
    descriptor = resolveLocator(documentObject, store, locator, {
      includeHidden: true,
    });
    element = store.get(descriptor.ref);
  } else {
    element = documentObject.activeElement;
    if (!element || element === documentObject.body) {
      throw new LocatorError(
        "ELEMENT_NOT_FOUND",
        "No editable target locator was provided and no editable element is focused",
      );
    }
    descriptor = resolveLocator(documentObject, store, {
      ref: store.remember(element),
    });
  }

  if (element.isConnected === false) {
    throw new LocatorError("ELEMENT_NOT_FOUND", "The target element is detached");
  }
  if (isElementHidden(element)) {
    throw inputError("The target element is hidden", "hidden", element);
  }
  if (element.disabled || element.getAttribute?.("aria-disabled") === "true") {
    throw inputError("The target element is disabled", "disabled", element);
  }
  const kind = editableKind(element);
  if (!kind) {
    throw inputError(
      "The target does not accept text input",
      "not-editable",
      element,
    );
  }
  if (element.readOnly) {
    throw inputError("The target is read-only", "read-only", element);
  }
  return { element, descriptor, kind };
}

function createEvent(element, type, options = {}) {
  const view = element.ownerDocument?.defaultView;
  const EventConstructor =
    type === "beforeinput" || type === "input"
      ? view?.InputEvent || globalThis.InputEvent
      : view?.Event || globalThis.Event;
  if (!EventConstructor) {
    return { type, ...options };
  }
  try {
    return new EventConstructor(type, {
      bubbles: true,
      cancelable: type === "beforeinput",
      composed: true,
      ...options,
    });
  } catch {
    return new (view?.Event || globalThis.Event)(type, {
      bubbles: true,
      cancelable: type === "beforeinput",
      composed: true,
    });
  }
}

function dispatchInputEvent(element, type, inputType, data) {
  return element.dispatchEvent(
    createEvent(element, type, {
      inputType,
      data,
    }),
  );
}

function nativeValueSetter(element) {
  let prototype = Object.getPrototypeOf(element);
  while (prototype) {
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) return setter;
    prototype = Object.getPrototypeOf(prototype);
  }
  return null;
}

function setValue(element, kind, value) {
  if (kind === "contenteditable") {
    element.textContent = value;
    return;
  }
  const setter = nativeValueSetter(element);
  if (setter) {
    setter.call(element, value);
  } else {
    element.value = value;
  }
}

function currentValue(element, kind) {
  return kind === "contenteditable"
    ? element.textContent || ""
    : String(element.value || "");
}

function selectionFor(element, kind, mode, current) {
  if (mode === "append") {
    return { start: current.length, end: current.length };
  }
  if (
    mode === "insert" &&
    kind !== "contenteditable" &&
    Number.isInteger(element.selectionStart) &&
    Number.isInteger(element.selectionEnd)
  ) {
    return {
      start: element.selectionStart,
      end: element.selectionEnd,
    };
  }
  if (mode === "insert") {
    return { start: current.length, end: current.length };
  }
  return { start: 0, end: current.length };
}

function setSelection(element, kind, position) {
  if (kind === "contenteditable") return;
  try {
    element.setSelectionRange?.(position, position);
  } catch {
    // Number and some specialized input types do not expose selection.
  }
}

function wait(delay) {
  return delay > 0
    ? new Promise((resolve) => setTimeout(resolve, delay))
    : Promise.resolve();
}

export async function typeIntoElement(
  element,
  kind,
  text,
  { mode = "replace", delay = 0 } = {},
) {
  const current = currentValue(element, kind);
  const selection = selectionFor(element, kind, mode, current);
  const prefix = mode === "clear" ? "" : current.slice(0, selection.start);
  const suffix = mode === "clear" ? "" : current.slice(selection.end);
  const characters = mode === "clear" ? [] : Array.from(text);
  let inserted = "";
  let eventsDispatched = 0;

  element.focus?.({ preventScroll: true });

  if (mode === "clear" || characters.length === 0) {
    const nextValue = mode === "append" || mode === "insert"
      ? current
      : "";
    const inputType = "deleteContentBackward";
    if (dispatchInputEvent(element, "beforeinput", inputType, null) !== false) {
      setValue(element, kind, nextValue);
      setSelection(element, kind, nextValue.length);
      dispatchInputEvent(element, "input", inputType, null);
      eventsDispatched += 2;
    }
  } else {
    for (const [index, character] of characters.entries()) {
      if (
        dispatchInputEvent(element, "beforeinput", "insertText", character) ===
        false
      ) {
        continue;
      }
      inserted += character;
      const nextValue = `${prefix}${inserted}${suffix}`;
      setValue(element, kind, nextValue);
      setSelection(element, kind, prefix.length + inserted.length);
      dispatchInputEvent(element, "input", "insertText", character);
      eventsDispatched += 2;
      if (index < characters.length - 1) {
        await wait(delay);
      }
    }
  }

  element.dispatchEvent(createEvent(element, "change"));
  eventsDispatched += 1;
  return {
    value: currentValue(element, kind),
    eventsDispatched,
  };
}

export function prepareTextInput(documentObject, store, params = {}) {
  const { element, descriptor, kind } = resolveNativeEditableTarget(
    documentObject,
    store,
    params,
  );
  element.focus?.({ preventScroll: true });
  const value = currentValue(element, kind);
  return {
    action: "prepare-text-input",
    kind,
    value,
    valueLength: value.length,
    selection:
      kind !== "contenteditable" &&
      Number.isInteger(element.selectionStart) &&
      Number.isInteger(element.selectionEnd)
        ? {
            start: element.selectionStart,
            end: element.selectionEnd,
          }
        : null,
    element: describeElement(element, store, descriptor.context),
  };
}

export function readTextInput(documentObject, store, params = {}) {
  const { element, descriptor, kind } = resolveNativeEditableTarget(
    documentObject,
    store,
    params,
  );
  const value = currentValue(element, kind);
  return {
    action: "read-text-input",
    kind,
    value,
    valueLength: value.length,
    element: describeElement(element, store, descriptor.context),
  };
}

export async function typeText(documentObject, store, params = {}) {
  const { element, descriptor, kind } = resolveEditableTarget(
    documentObject,
    store,
    params,
  );
  const mode = params.mode || "replace";
  const delay = params.delay || 0;
  const characterCount = Array.from(params.text || "").length;
  const estimatedDelay = Math.max(0, characterCount - 1) * delay;
  if (
    params.operationTimeoutMs &&
    estimatedDelay + 1_000 > params.operationTimeoutMs
  ) {
    throw new LocatorError(
      "INVALID_REQUEST",
      "The configured typing delay exceeds the operation timeout",
      {
        reason: "delay-exceeds-timeout",
        estimatedDelay,
        timeoutMs: params.operationTimeoutMs,
      },
    );
  }
  const result = await typeIntoElement(element, kind, params.text || "", {
    mode,
    delay,
  });

  return {
    action: "type",
    inputMethod: "dom",
    mode,
    delay,
    textLength: characterCount,
    value:
      kind === "input" && (element.type || "").toLowerCase() === "password"
        ? null
        : result.value,
    valueLength: result.value.length,
    eventsDispatched: result.eventsDispatched,
    element: describeElement(element, store, descriptor.context),
  };
}

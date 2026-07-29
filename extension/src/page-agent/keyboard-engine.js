import { describeElement, LocatorError, resolveLocator } from "./locator-engine.js";
import { prepareInteraction } from "./interaction-engine.js";
import {
  resolveEditableTarget,
  typeIntoElement,
} from "./input-engine.js";

const BROWSER_SHORTCUT_KEYS = new Set(["l", "n", "r", "t", "u", "w"]);

function modifiersFrom(params) {
  return {
    ctrl: Boolean(params.modifiers?.ctrl),
    alt: Boolean(params.modifiers?.alt),
    shift: Boolean(params.modifiers?.shift),
    meta: Boolean(params.modifiers?.meta),
  };
}

function assertSupportedShortcut(key, modifiers) {
  const normalized = key.toLowerCase();
  const browserShortcut =
    ((modifiers.ctrl || modifiers.meta) &&
      BROWSER_SHORTCUT_KEYS.has(normalized)) ||
    (modifiers.ctrl &&
      modifiers.shift &&
      ["c", "i", "j"].includes(normalized)) ||
    (modifiers.alt && ["arrowleft", "arrowright", "f4"].includes(normalized)) ||
    normalized === "f5";
  if (browserShortcut) {
    throw new LocatorError(
      "UNSUPPORTED_OPERATION",
      `The browser-level shortcut ${key} cannot be dispatched safely from the page agent`,
      {
        reason: "browser-shortcut",
        key,
        modifiers,
      },
    );
  }
}

function hasLocator(params) {
  return ["ref", "selector", "testId", "role", "name", "text"].some(
    (key) => params[key] !== undefined,
  );
}

function keyboardTarget(documentObject, store, params) {
  if (hasLocator(params)) {
    return prepareInteraction(documentObject, store, params);
  }
  const element = documentObject.activeElement || documentObject.body;
  if (!element) {
    throw new LocatorError(
      "ELEMENT_NOT_FOUND",
      "The page has no keyboard target",
    );
  }
  const descriptor = resolveLocator(documentObject, store, {
    ref: store.remember(element),
  });
  return { element, descriptor };
}

function keyboardEvent(element, type, key, modifiers) {
  const view = element.ownerDocument?.defaultView;
  const KeyboardEventConstructor =
    view?.KeyboardEvent || globalThis.KeyboardEvent;
  const options = {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    ctrlKey: modifiers.ctrl,
    altKey: modifiers.alt,
    shiftKey: modifiers.shift,
    metaKey: modifiers.meta,
  };
  if (!KeyboardEventConstructor) return { type, ...options };
  return new KeyboardEventConstructor(type, options);
}

function editableParams(params) {
  return {
    ref: params.ref,
    selector: params.selector,
    testId: params.testId,
    role: params.role,
    name: params.name,
    locatorText: params.text,
    exact: params.exact,
    nth: params.nth,
  };
}

function selectionResult(element) {
  return Number.isInteger(element.selectionStart) &&
    Number.isInteger(element.selectionEnd)
    ? {
        start: element.selectionStart,
        end: element.selectionEnd,
      }
    : null;
}

export async function pressKey(documentObject, store, params = {}) {
  const key = String(params.key || "");
  const modifiers = modifiersFrom(params);
  assertSupportedShortcut(key, modifiers);
  const { element, descriptor } = keyboardTarget(documentObject, store, params);
  element.focus?.({ preventScroll: true });

  const keydownAccepted =
    element.dispatchEvent(keyboardEvent(element, "keydown", key, modifiers)) !==
    false;
  let defaultAction = "none";

  if (keydownAccepted) {
    const editable = (() => {
      try {
        return resolveEditableTarget(
          documentObject,
          store,
          editableParams(params),
        );
      } catch {
        return null;
      }
    })();

    if (
      editable &&
      (modifiers.ctrl || modifiers.meta) &&
      !modifiers.alt &&
      key.toLowerCase() === "a"
    ) {
      const length =
        editable.kind === "contenteditable"
          ? editable.element.textContent?.length || 0
          : String(editable.element.value || "").length;
      editable.element.setSelectionRange?.(0, length);
      defaultAction = "select-all";
    } else if (
      editable &&
      !modifiers.ctrl &&
      !modifiers.meta &&
      !modifiers.alt &&
      key === "Enter"
    ) {
      if (editable.kind === "textarea" || editable.kind === "contenteditable") {
        await typeIntoElement(editable.element, editable.kind, "\n", {
          mode: "insert",
        });
        defaultAction = "insert-line-break";
      } else {
        const form =
          editable.element.form || editable.element.closest?.("form") || null;
        if (form?.requestSubmit) {
          form.requestSubmit();
          defaultAction = "submit-form";
        }
      }
    } else if (
      editable &&
      !modifiers.ctrl &&
      !modifiers.meta &&
      !modifiers.alt &&
      Array.from(key).length === 1
    ) {
      await typeIntoElement(editable.element, editable.kind, key, {
        mode: "insert",
      });
      defaultAction = "insert-text";
    }
  }

  if (key === "Enter" || Array.from(key).length === 1) {
    element.dispatchEvent(keyboardEvent(element, "keypress", key, modifiers));
  }
  element.dispatchEvent(keyboardEvent(element, "keyup", key, modifiers));

  return {
    action: "press-key",
    key,
    modifiers,
    defaultAction,
    selection: selectionResult(element),
    element: describeElement(element, store, descriptor.context),
  };
}

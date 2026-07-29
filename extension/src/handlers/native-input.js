import { ExtensionRoutingError } from "../routing/method-registry.js";
import {
  assertScriptableTab,
  resolveTargetTabId,
} from "../sessions/page-access.js";

const DEBUGGER_VERSION = "1.3";
const BROWSER_SHORTCUT_KEYS = new Set(["l", "n", "r", "t", "u", "w"]);

const SPECIAL_KEYS = {
  Backspace: { code: "Backspace", keyCode: 8 },
  Tab: { code: "Tab", keyCode: 9 },
  Enter: { code: "Enter", keyCode: 13, text: "\r" },
  Escape: { code: "Escape", keyCode: 27 },
  Space: { code: "Space", keyCode: 32, text: " " },
  PageUp: { code: "PageUp", keyCode: 33 },
  PageDown: { code: "PageDown", keyCode: 34 },
  End: { code: "End", keyCode: 35 },
  Home: { code: "Home", keyCode: 36 },
  ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 },
  ArrowRight: { code: "ArrowRight", keyCode: 39 },
  ArrowDown: { code: "ArrowDown", keyCode: 40 },
  Insert: { code: "Insert", keyCode: 45 },
  Delete: { code: "Delete", keyCode: 46 },
};

for (let index = 1; index <= 12; index += 1) {
  SPECIAL_KEYS[`F${index}`] = {
    code: `F${index}`,
    keyCode: 111 + index,
  };
}

function debuggerCall(chromeApi, operation, args) {
  return new Promise((resolve, reject) => {
    operation.call(chromeApi.debugger, ...args, (result) => {
      const runtimeError = chromeApi.runtime?.lastError;
      if (runtimeError) {
        reject(
          new ExtensionRoutingError(
            "DEBUGGER_UNAVAILABLE",
            runtimeError.message || String(runtimeError),
          ),
        );
        return;
      }
      resolve(result);
    });
  });
}

function attachDebugger(chromeApi, target) {
  return debuggerCall(chromeApi, chromeApi.debugger.attach, [
    target,
    DEBUGGER_VERSION,
  ]);
}

function detachDebugger(chromeApi, target) {
  return debuggerCall(chromeApi, chromeApi.debugger.detach, [target]);
}

function sendCommand(chromeApi, target, method, params = {}) {
  return debuggerCall(chromeApi, chromeApi.debugger.sendCommand, [
    target,
    method,
    params,
  ]);
}

function modifiersFrom(request = {}) {
  return {
    ctrl: Boolean(request.modifiers?.ctrl),
    alt: Boolean(request.modifiers?.alt),
    shift: Boolean(request.modifiers?.shift),
    meta: Boolean(request.modifiers?.meta),
  };
}

function modifierMask({ ctrl, alt, shift, meta }) {
  return (alt ? 1 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0);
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
    throw new ExtensionRoutingError(
      "UNSUPPORTED_OPERATION",
      `The browser-level shortcut ${key} cannot be dispatched safely`,
      {
        reason: "browser-shortcut",
        key,
        modifiers,
      },
    );
  }
}

function keyDescription(key, modifiers) {
  const special = SPECIAL_KEYS[key];
  if (special) {
    return {
      key,
      code: special.code,
      windowsVirtualKeyCode: special.keyCode,
      nativeVirtualKeyCode: special.keyCode,
      text:
        modifiers.ctrl || modifiers.alt || modifiers.meta
          ? ""
          : special.text || "",
    };
  }

  if (Array.from(key).length !== 1) {
    throw new ExtensionRoutingError(
      "UNSUPPORTED_OPERATION",
      `The native keyboard path does not recognize key "${key}"`,
      { reason: "unsupported-key", key },
    );
  }

  const upper = key.toUpperCase();
  const isLetter = /^[A-Z]$/.test(upper);
  const isDigit = /^[0-9]$/.test(key);
  return {
    key,
    code: isLetter ? `Key${upper}` : isDigit ? `Digit${key}` : "",
    windowsVirtualKeyCode: upper.codePointAt(0),
    nativeVirtualKeyCode: upper.codePointAt(0),
    text:
      modifiers.ctrl || modifiers.alt || modifiers.meta
        ? ""
        : key,
    unmodifiedText: key,
  };
}

async function dispatchKey(chromeApi, target, key, modifiers = {}) {
  const description = keyDescription(key, modifiers);
  const common = {
    ...description,
    modifiers: modifierMask(modifiers),
  };
  await sendCommand(chromeApi, target, "Input.dispatchKeyEvent", {
    type: description.text ? "keyDown" : "rawKeyDown",
    ...common,
  });
  await sendCommand(chromeApi, target, "Input.dispatchKeyEvent", {
    type: "keyUp",
    ...common,
    text: "",
  });
}

async function insertTextAtomically(chromeApi, target, text) {
  const evaluation = await sendCommand(
    chromeApi,
    target,
    "Runtime.evaluate",
    {
      expression: `document.execCommand("insertText", false, ${JSON.stringify(text)})`,
      returnByValue: true,
      userGesture: true,
    },
  );
  if (evaluation?.result?.value === true) return "editing-command";
  await sendCommand(chromeApi, target, "Input.insertText", { text });
  return "insert-text";
}

async function replaceStructuredEditorValue(
  chromeApi,
  target,
  currentValue,
  nextValue,
) {
  const evaluation = await sendCommand(
    chromeApi,
    target,
    "Runtime.evaluate",
    {
      expression: `(() => {
        const active = document.activeElement;
        const root = active?.closest?.(".monaco-editor");
        const api = globalThis.monaco?.editor;
        if (!root || typeof api?.getModels !== "function") {
          return { handled: false };
        }
        const models = api.getModels();
        const matches = models.filter((model) => model.getValue() === ${JSON.stringify(currentValue)});
        const model = matches.length === 1
          ? matches[0]
          : models.length === 1
            ? models[0]
            : null;
        if (!model) return { handled: false };
        model.pushEditOperations(
          [],
          [{ range: model.getFullModelRange(), text: ${JSON.stringify(nextValue)} }],
          () => null,
        );
        return { handled: model.getValue() === ${JSON.stringify(nextValue)}, engine: "monaco-model" };
      })()`,
      returnByValue: true,
      userGesture: true,
    },
  );
  return evaluation?.result?.value || { handled: false };
}

function withTabId(request, tabId) {
  return { ...request, tabId };
}

function expectedValue(prepared, request) {
  const text = request.mode === "clear" ? "" : String(request.text || "");
  if (request.mode === "append") return `${prepared.value}${text}`;
  if (
    request.mode === "insert" &&
    prepared.selection &&
    Number.isInteger(prepared.selection.start) &&
    Number.isInteger(prepared.selection.end)
  ) {
    return `${prepared.value.slice(0, prepared.selection.start)}${text}${prepared.value.slice(prepared.selection.end)}`;
  }
  return request.mode === "insert" ? null : text;
}

function wait(durationMs) {
  return durationMs > 0
    ? new Promise((resolve) => setTimeout(resolve, durationMs))
    : Promise.resolve();
}

function matchesExpectedValue(observed, expected, insertedText) {
  return expected === null
    ? observed.includes(insertedText)
    : observed === expected;
}

export class NativeInputHandler {
  constructor(
    chromeApi,
    { pageAgentRouter, ownedDebuggerTabs = new Set() } = {},
  ) {
    this.chrome = chromeApi;
    this.pageAgentRouter = pageAgentRouter;
    this.ownedDebuggerTabs = ownedDebuggerTabs;
    this.inFlightTabs = new Set();
  }

  async withDebugger(tabId, operation) {
    if (this.inFlightTabs.has(tabId)) {
      throw new ExtensionRoutingError(
        "DEBUGGER_UNAVAILABLE",
        `A native input operation is already running in tab ${tabId}`,
        { reason: "native-input-in-progress", tabId },
      );
    }
    this.inFlightTabs.add(tabId);
    const target = { tabId };
    const reuseOwnedDebugger = this.ownedDebuggerTabs.has(tabId);
    let attached = false;
    try {
      if (!reuseOwnedDebugger) {
        await attachDebugger(this.chrome, target);
        attached = true;
      }
      return await operation(target);
    } finally {
      if (attached) {
        await detachDebugger(this.chrome, target).catch(() => {});
      }
      this.inFlightTabs.delete(tabId);
    }
  }

  async typeText(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    assertScriptableTab(await this.chrome.tabs.get(tabId));
    const prepared = await this.pageAgentRouter.route(
      "dom.prepareTextInput",
      withTabId(request, tabId),
    );

    if (prepared.kind === "input") {
      return this.pageAgentRouter.route(
        "dom.typeText",
        withTabId(request, tabId),
      );
    }

    const mode = request.mode || "replace";
    const delay = request.delay || 0;
    const text = mode === "clear" ? "" : String(request.text || "");
    const estimatedDelay = Math.max(0, Array.from(text).length - 1) * delay;
    if (request.timeoutMs && estimatedDelay + 1_000 > request.timeoutMs) {
      throw new ExtensionRoutingError(
        "INVALID_REQUEST",
        "The configured typing delay exceeds the operation timeout",
        {
          reason: "delay-exceeds-timeout",
          estimatedDelay,
          timeoutMs: request.timeoutMs,
        },
      );
    }

    const expected = expectedValue(prepared, { ...request, mode });
    let nativeStrategy = "keyboard";
    await this.withDebugger(tabId, async (target) => {
      if (prepared.kind === "textarea" && expected !== null) {
        const structuredResult = await replaceStructuredEditorValue(
          this.chrome,
          target,
          prepared.value,
          expected,
        );
        if (structuredResult.handled) {
          nativeStrategy = structuredResult.engine;
          return;
        }
      }

      if (mode === "replace" || mode === "clear") {
        await dispatchKey(this.chrome, target, "a", {
          ctrl: true,
          alt: false,
          shift: false,
          meta: false,
        });
      } else if (mode === "append") {
        await dispatchKey(this.chrome, target, "End", {
          ctrl: true,
          alt: false,
          shift: false,
          meta: false,
        });
      }

      if (mode === "clear" || (mode === "replace" && text.length === 0)) {
        await dispatchKey(this.chrome, target, "Backspace", {
          ctrl: false,
          alt: false,
          shift: false,
          meta: false,
        });
        return;
      }

      const characters = Array.from(text);
      const useAtomicInsertion = delay === 0 || /[\r\n]/.test(text);
      if (useAtomicInsertion) {
        await insertTextAtomically(this.chrome, target, text);
        return;
      }
      for (const [index, character] of characters.entries()) {
        await sendCommand(this.chrome, target, "Input.insertText", {
          text: character,
        });
        if (index < characters.length - 1) await wait(delay);
      }
    });

    let observed;
    let verified = false;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      observed = await this.pageAgentRouter.route(
        "dom.readTextInput",
        withTabId(request, tabId),
      );
      verified = matchesExpectedValue(observed.value, expected, text);
      if (verified) break;
      await wait(100);
    }
    if (!verified) {
      throw new ExtensionRoutingError(
        "ELEMENT_NOT_INTERACTABLE",
        "Native text insertion did not update the resolved editor",
        {
          reason: "native-input-verification-failed",
          expected,
          observed: observed?.value ?? null,
          kind: prepared.kind,
        },
      );
    }

    return {
      action: "type",
      inputMethod: "native",
      nativeStrategy,
      mode,
      delay,
      textLength: Array.from(text).length,
      value: observed.value,
      valueLength: observed.valueLength,
      verified: true,
      element: observed.element,
    };
  }

  async pressKey(request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    assertScriptableTab(await this.chrome.tabs.get(tabId));
    const modifiers = modifiersFrom(request);
    const key = String(request.key || "");
    assertSupportedShortcut(key, modifiers);

    const hasLocator = [
      "ref",
      "selector",
      "testId",
      "role",
      "name",
      "text",
    ].some((field) => request[field] !== undefined);
    let element = null;
    let focused = null;
    if (hasLocator) {
      focused = await this.pageAgentRouter.route(
        "dom.focus",
        withTabId(request, tabId),
      );
      element = focused.element;
    }

    await this.withDebugger(tabId, (target) =>
      dispatchKey(this.chrome, target, key, modifiers),
    );

    let defaultAction = "browser-dispatched";
    let selection = null;
    if (
      hasLocator &&
      (modifiers.ctrl || modifiers.meta) &&
      !modifiers.alt &&
      key.toLowerCase() === "a" &&
      focused?.editableKind
    ) {
      defaultAction = "select-all";
      const inspected = await this.pageAgentRouter.route(
        "dom.prepareTextInput",
        withTabId(
          {
            ...request,
            locatorText: request.text,
          },
          tabId,
        ),
      );
      selection = inspected.selection;
    } else if (
      key === "Enter" &&
      focused?.editableKind === "input" &&
      focused.hasForm
    ) {
      defaultAction = "submit-form";
    } else if (
      key === "Enter" &&
      ["textarea", "contenteditable"].includes(focused?.editableKind)
    ) {
      defaultAction = "insert-line-break";
    } else if (
      Array.from(key).length === 1 &&
      !modifiers.ctrl &&
      !modifiers.alt &&
      !modifiers.meta &&
      focused?.editableKind
    ) {
      defaultAction = "insert-text";
    }

    return {
      action: "press-key",
      inputMethod: "native",
      key,
      modifiers,
      defaultAction,
      selection,
      element,
    };
  }
}

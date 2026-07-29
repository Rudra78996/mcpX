import assert from "node:assert/strict";
import test from "node:test";

import { NativeInputHandler } from "../extension/src/handlers/native-input.js";

function createHarness({
  kind = "contenteditable",
  initialValue = "old value",
  reuseDebugger = false,
  structuredEditor = false,
} = {}) {
  const calls = [];
  let value = initialValue;
  let selectedAll = false;
  const chromeApi = {
    runtime: { lastError: null },
    tabs: {
      async query() {
        return [{ id: 7, url: "https://fixture.test/" }];
      },
      async get(tabId) {
        return { id: tabId, url: "https://fixture.test/" };
      },
    },
    debugger: {
      attach(target, version, callback) {
        calls.push({ operation: "attach", target, version });
        callback();
      },
      detach(target, callback) {
        calls.push({ operation: "detach", target });
        callback();
      },
      sendCommand(target, method, params, callback) {
        calls.push({ operation: "command", target, method, params });
        if (method === "Runtime.evaluate") {
          if (params.expression.includes('closest?.(".monaco-editor")')) {
            if (structuredEditor) {
              const serializedText = params.expression.match(
                /text: (".*") \}\],/,
              )?.[1];
              value = JSON.parse(serializedText);
              callback({
                result: {
                  value: { handled: true, engine: "monaco-model" },
                },
              });
              return;
            }
            callback({ result: { value: { handled: false } } });
            return;
          }
          const serializedText = params.expression.match(
            /document\.execCommand\("insertText", false, (.*)\)$/,
          )?.[1];
          if (serializedText) {
            const insertedText = JSON.parse(serializedText);
            value = selectedAll ? insertedText : `${value}${insertedText}`;
            selectedAll = false;
            callback({ result: { value: true } });
            return;
          }
        }
        if (
          method === "Input.dispatchKeyEvent" &&
          params.type !== "keyUp" &&
          params.key.toLowerCase() === "a" &&
          (params.modifiers & 2) === 2
        ) {
          selectedAll = true;
        }
        if (
          method === "Input.dispatchKeyEvent" &&
          params.type !== "keyUp" &&
          params.key === "Backspace" &&
          selectedAll
        ) {
          value = "";
          selectedAll = false;
        }
        if (method === "Input.insertText") {
          value = selectedAll ? params.text : `${value}${params.text}`;
          selectedAll = false;
        }
        callback({});
      },
    },
  };
  const pageCalls = [];
  const pageAgentRouter = {
    async route(method, request) {
      pageCalls.push({ method, request });
      if (method === "dom.prepareTextInput") {
        return {
          kind,
          value,
          valueLength: value.length,
          selection: null,
          element: { role: "textbox", name: "Editor" },
        };
      }
      if (method === "dom.readTextInput") {
        return {
          kind,
          value,
          valueLength: value.length,
          element: { role: "textbox", name: "Editor" },
        };
      }
      if (method === "dom.typeText") {
        value = request.text;
        return {
          action: "type",
          inputMethod: "dom",
          value,
          valueLength: value.length,
        };
      }
      if (method === "dom.focus") {
        return {
          action: "focus",
          editableKind: kind,
          hasForm: kind === "input",
          element: { role: request.role || null, name: request.name || null },
        };
      }
      throw new Error(`Unexpected page-agent method ${method}`);
    },
  };
  const handler = new NativeInputHandler(chromeApi, {
    pageAgentRouter,
    ownedDebuggerTabs: reuseDebugger ? new Set([7]) : new Set(),
  });
  return {
    calls,
    handler,
    pageCalls,
    value: () => value,
  };
}

test("rich contenteditable replacement uses native insertion and verifies state", async () => {
  const harness = createHarness();
  const result = await harness.handler.typeText({
    tabId: 7,
    role: "textbox",
    name: "Editor",
    text: "hello",
    mode: "replace",
  });

  assert.equal(result.inputMethod, "native");
  assert.equal(result.verified, true);
  assert.equal(result.value, "hello");
  assert.equal(harness.value(), "hello");
  assert.deepEqual(
    harness.calls
      .filter(
        (call) =>
          call.method === "Runtime.evaluate" &&
          call.params.expression.startsWith("document.execCommand"),
      )
      .map((call) => call.params.expression),
    ['document.execCommand("insertText", false, "hello")'],
  );
  assert.equal(harness.calls[0].operation, "attach");
  assert.equal(harness.calls.at(-1).operation, "detach");
});

test("empty rich-editor replacement clears with a native Backspace", async () => {
  const harness = createHarness();
  const result = await harness.handler.typeText({
    tabId: 7,
    role: "textbox",
    name: "Editor",
    text: "",
    mode: "replace",
  });

  assert.equal(result.value, "");
  assert.equal(
    harness.calls.some(
      (call) =>
        call.method === "Input.dispatchKeyEvent" &&
        call.params.key === "Backspace",
    ),
    true,
  );
});

test("simple controls keep the direct DOM input path", async () => {
  const harness = createHarness({ kind: "input" });
  const result = await harness.handler.typeText({
    tabId: 7,
    testId: "name",
    text: "Ada",
    mode: "replace",
  });

  assert.equal(result.inputMethod, "dom");
  assert.equal(result.value, "Ada");
  assert.equal(
    harness.calls.some((call) => call.operation === "attach"),
    false,
  );
});

test("textareas use native insertion for Monaco and CodeMirror compatibility", async () => {
  const harness = createHarness({ kind: "textarea" });
  const code = "class Solution {\n  return 42;\n}";
  const result = await harness.handler.typeText({
    tabId: 7,
    role: "textbox",
    name: "Editor content",
    text: code,
    mode: "replace",
    delay: 5,
  });

  assert.equal(result.inputMethod, "native");
  assert.equal(result.value, code);
  assert.deepEqual(
    harness.calls
      .filter(
        (call) =>
          call.method === "Runtime.evaluate" &&
          call.params.expression.startsWith("document.execCommand"),
      )
      .map((call) => call.params.expression),
    [
      'document.execCommand("insertText", false, "class Solution {\\n  return 42;\\n}")',
    ],
  );
});

test("Monaco replacement updates the model without simulated typing", async () => {
  const harness = createHarness({
    kind: "textarea",
    structuredEditor: true,
  });
  const code = "class Solution {\n    return 42;\n}";
  const result = await harness.handler.typeText({
    tabId: 7,
    role: "textbox",
    name: "Editor content",
    text: code,
    mode: "replace",
  });

  assert.equal(result.inputMethod, "native");
  assert.equal(result.nativeStrategy, "monaco-model");
  assert.equal(result.value, code);
  assert.equal(
    harness.calls.some(
      (call) =>
        call.method === "Input.dispatchKeyEvent" ||
        call.method === "Input.insertText",
    ),
    false,
  );
});

test("press-key focuses a locator and dispatches a browser-native key", async () => {
  const harness = createHarness({ reuseDebugger: true });
  const result = await harness.handler.pressKey({
    tabId: 7,
    role: "textbox",
    name: "Editor",
    key: "Enter",
    modifiers: {
      ctrl: false,
      alt: false,
      shift: true,
      meta: false,
    },
  });

  assert.equal(result.inputMethod, "native");
  assert.equal(result.defaultAction, "insert-line-break");
  assert.equal(harness.pageCalls[0].method, "dom.focus");
  const keyDown = harness.calls.find(
    (call) =>
      call.method === "Input.dispatchKeyEvent" &&
      call.params.type === "keyDown",
  );
  assert.equal(keyDown.params.key, "Enter");
  assert.equal(keyDown.params.modifiers, 8);
  assert.equal(
    harness.calls.some((call) => call.operation === "attach"),
    false,
  );
  assert.equal(
    harness.calls.some((call) => call.operation === "detach"),
    false,
  );
});

test("native keyboard path continues to reject dangerous browser shortcuts", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.handler.pressKey({
      tabId: 7,
      key: "w",
      modifiers: {
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
      },
    }),
    (error) =>
      error.code === "UNSUPPORTED_OPERATION" &&
      error.details.reason === "browser-shortcut",
  );
  assert.equal(harness.calls.length, 0);
});

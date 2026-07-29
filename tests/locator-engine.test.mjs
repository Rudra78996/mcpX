import assert from "node:assert/strict";
import test from "node:test";

import { ElementReferenceStore } from "../extension/src/page-agent/element-store.js";
import {
  createSemanticSnapshot,
  resolveLocator,
} from "../extension/src/page-agent/locator-engine.js";
import {
  clickElement,
  hoverElement,
} from "../extension/src/page-agent/interaction-engine.js";
import {
  prepareTextInput,
  readTextInput,
  typeText,
} from "../extension/src/page-agent/input-engine.js";
import { selectOption } from "../extension/src/page-agent/selection-engine.js";
import { pressKey } from "../extension/src/page-agent/keyboard-engine.js";
import { scroll } from "../extension/src/page-agent/scroll-engine.js";
import { waitFor } from "../extension/src/page-agent/wait-engine.js";

class FakeRoot {
  constructor(elements = []) {
    this.elements = elements;
  }

  querySelectorAll(selector) {
    if (selector === "[") throw new SyntaxError("Invalid selector");
    if (selector === "*") return this.elements;
    const testId = selector.match(/^\[data-testid="(.+)"\]$/)?.[1];
    if (testId) {
      return this.elements.filter(
        (element) => element.getAttribute("data-testid") === testId,
      );
    }
    if (selector.startsWith("#")) {
      return this.elements.filter((element) => element.id === selector.slice(1));
    }
    return this.elements.filter(
      (element) => element.tagName.toLowerCase() === selector.toLowerCase(),
    );
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

class FakeElement {
  constructor(tagName, attributes = {}, text = "") {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attributes));
    this.id = attributes.id || "";
    this.textContent = text;
    this.innerText = text;
    this.hidden = Boolean(attributes.hidden);
    this.disabled = Boolean(attributes.disabled);
    this.type = attributes.type || "";
    this.value = attributes.value || "";
    this.checked = attributes.checked ?? undefined;
    this.labels = [];
    this.isConnected = true;
    this.shadowRoot = null;
    this.contentDocument = null;
    this.events = [];
    this.clicks = 0;
    this.scrolled = false;
    this.focused = false;
    this.readOnly = Boolean(attributes.readonly);
    this.isContentEditable = attributes.contenteditable !== undefined;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.form = null;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.scrollWidth = Number(attributes.scrollWidth || 120);
    this.scrollHeight = Number(attributes.scrollHeight || 32);
    this.clientWidth = Number(attributes.clientWidth || 120);
    this.clientHeight = Number(attributes.clientHeight || 32);
  }

  getAttribute(name) {
    const value = this.attributes.get(name);
    return value === undefined ? null : String(value);
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  closest(selector) {
    if (selector.includes("[hidden]") && this.hidden) return this;
    if (
      selector.includes("[aria-hidden='true']") &&
      this.getAttribute("aria-hidden") === "true"
    ) {
      return this;
    }
    return null;
  }

  getBoundingClientRect() {
    return { x: 10, y: 20, width: 120, height: 32 };
  }

  dispatchEvent(event) {
    this.events.push(event.type);
    return true;
  }

  click() {
    this.clicks += 1;
    this.events.push("click");
  }

  focus() {
    this.focused = true;
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  scrollIntoView() {
    this.scrolled = true;
  }

  scrollTo({ left = this.scrollLeft, top = this.scrollTop }) {
    this.scrollLeft = Math.max(
      0,
      Math.min(left, this.scrollWidth - this.clientWidth),
    );
    this.scrollTop = Math.max(
      0,
      Math.min(top, this.scrollHeight - this.clientHeight),
    );
  }

  contains(candidate) {
    return candidate === this;
  }
}

class FakeDocument extends FakeRoot {
  constructor(url, title, elements = []) {
    super(elements);
    this.location = { href: url };
    this.title = title;
    this.defaultView = {
      scrollX: 0,
      scrollY: 0,
      innerWidth: 800,
      innerHeight: 600,
      getComputedStyle() {
        return { display: "block", visibility: "visible" };
      },
      scrollTo: ({ left, top }) => {
        this.defaultView.scrollX = left;
        this.defaultView.scrollY = top;
        this.scrollingElement.scrollLeft = left;
        this.scrollingElement.scrollTop = top;
      },
    };
    this.scrollingElement = {
      scrollLeft: 0,
      scrollTop: 0,
      scrollWidth: 1_600,
      scrollHeight: 2_400,
      clientWidth: 800,
      clientHeight: 600,
    };
    this.hitElement = null;
    this.activeElement = null;
    this.body = null;
    this.assignOwners();
  }

  assignOwners() {
    for (const element of this.elements) {
      element.ownerDocument = this;
    }
  }

  getElementById(id) {
    return this.elements.find((element) => element.id === id) || null;
  }

  elementFromPoint() {
    return this.hitElement;
  }
}

function createFixtureDocument() {
  const title = new FakeElement("h1", { id: "title" }, "Browser control lab");
  const save = new FakeElement(
    "button",
    { "data-testid": "save", "aria-label": "Save changes" },
    "Save",
  );
  const duplicateA = new FakeElement("button", {}, "Duplicate");
  const duplicateB = new FakeElement("button", {}, "Duplicate");
  const hidden = new FakeElement(
    "button",
    { "data-testid": "hidden", hidden: true },
    "Hidden",
  );
  const input = new FakeElement(
    "input",
    { "data-testid": "name", type: "text", value: "Ada" },
  );
  const label = new FakeElement("label", {}, "Name");
  input.labels = [label];

  const shadowButton = new FakeElement(
    "button",
    { "data-testid": "shadow-action" },
    "Shadow action",
  );
  const shadowRoot = new FakeRoot([shadowButton]);
  const shadowHost = new FakeElement(
    "mcpx-shadow-fixture",
    { "data-testid": "shadow-host" },
  );
  shadowHost.shadowRoot = shadowRoot;

  const frameButton = new FakeElement(
    "button",
    { "data-testid": "frame-action" },
    "Frame action",
  );
  const frameDocument = new FakeDocument(
    "https://fixture.test/frame",
    "Frame",
    [frameButton],
  );
  const frame = new FakeElement(
    "iframe",
    { "data-testid": "same-origin-frame" },
  );
  frame.contentDocument = frameDocument;
  const textarea = new FakeElement(
    "textarea",
    { "data-testid": "notes" },
  );
  const editable = new FakeElement(
    "div",
    { "data-testid": "editable", contenteditable: "" },
    "Edit this sentence",
  );
  const nestedScroll = new FakeElement("div", {
    "data-testid": "nested-scroll",
    scrollWidth: 600,
    scrollHeight: 1_000,
    clientWidth: 200,
    clientHeight: 200,
  });

  const documentObject = new FakeDocument(
    "https://fixture.test/",
    "Fixture",
    [
      title,
      save,
      duplicateA,
      duplicateB,
      hidden,
      label,
      input,
      shadowHost,
      frame,
      textarea,
      editable,
      nestedScroll,
    ],
  );
  shadowButton.ownerDocument = documentObject;
  shadowRoot.ownerDocument = documentObject;
  return {
    documentObject,
    save,
    hidden,
    input,
    textarea,
    editable,
    nestedScroll,
  };
}

test("semantic snapshot is concise, bounded, and traverses open boundaries", () => {
  const { documentObject } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "document-a");
  const snapshot = createSemanticSnapshot(documentObject, store, {
    maxElements: 50,
  });

  assert.equal(snapshot.url, "https://fixture.test/");
  assert.equal(snapshot.title, "Fixture");
  assert.equal(snapshot.generation, "document-a.1");
  assert.equal(
    snapshot.elements.some((element) => element.testId === "hidden"),
    false,
  );
  assert.deepEqual(
    snapshot.elements.find((element) => element.testId === "save"),
    {
      ref: "e_document-a.1_2",
      tag: "button",
      role: "button",
      name: "Save changes",
      text: "Save",
      testId: "save",
      selector: '[data-testid="save"]',
      context: [],
      hidden: false,
      disabled: false,
      checked: null,
      value: "",
      bounds: { x: 10, y: 20, width: 120, height: 32 },
    },
  );
  assert.deepEqual(
    snapshot.elements.find((element) => element.testId === "shadow-action")
      .context,
    ["shadow:shadow-host"],
  );
  assert.deepEqual(
    snapshot.elements.find((element) => element.testId === "frame-action")
      .context,
    ["frame:same-origin-frame"],
  );

  const bounded = createSemanticSnapshot(documentObject, store, {
    maxElements: 2,
    includeHidden: true,
  });
  assert.equal(bounded.elements.length, 2);
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.totalElements > 2);
});

test("locator fallbacks resolve refs, test IDs, CSS, roles, text, shadow, and frames", () => {
  const { documentObject, save } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "document-b");

  const byTestId = resolveLocator(documentObject, store, { testId: "save" });
  assert.equal(byTestId.name, "Save changes");
  assert.equal(store.get(byTestId.ref), save);
  assert.equal(
    resolveLocator(documentObject, store, { ref: byTestId.ref }).ref,
    byTestId.ref,
  );
  assert.equal(
    resolveLocator(documentObject, store, { selector: "#title" }).role,
    "heading",
  );
  assert.equal(
    resolveLocator(documentObject, store, {
      role: "textbox",
      name: "Name",
    }).testId,
    "name",
  );
  assert.equal(
    resolveLocator(documentObject, store, {
      text: "Shadow action",
      exact: true,
    }).context[0],
    "shadow:shadow-host",
  );
  assert.equal(
    resolveLocator(documentObject, store, {
      testId: "frame-action",
    }).context[0],
    "frame:same-origin-frame",
  );
});

test("ambiguous, invalid, hidden, missing, and stale locators are typed", () => {
  const { documentObject } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "document-c");

  assert.throws(
    () =>
      resolveLocator(documentObject, store, {
        role: "button",
        name: "Duplicate",
      }),
    (error) => error.code === "AMBIGUOUS_ELEMENT",
  );
  assert.equal(
    resolveLocator(documentObject, store, {
      role: "button",
      name: "Duplicate",
      nth: 1,
    }).name,
    "Duplicate",
  );
  assert.throws(
    () => resolveLocator(documentObject, store, { selector: "[" }),
    (error) => error.code === "INVALID_REQUEST",
  );
  assert.throws(
    () => resolveLocator(documentObject, store, { testId: "hidden" }),
    (error) => error.code === "ELEMENT_NOT_FOUND",
  );
  assert.throws(
    () => resolveLocator(documentObject, store, { testId: "missing" }),
    (error) => error.code === "ELEMENT_NOT_FOUND",
  );

  const ref = resolveLocator(documentObject, store, { testId: "save" }).ref;
  const previousGeneration = store.generation;
  store.invalidate();
  assert.notEqual(store.generation, previousGeneration);
  assert.throws(
    () => resolveLocator(documentObject, store, { ref }),
    (error) => error.code === "ELEMENT_NOT_FOUND",
  );
});

test("new page agents cannot accidentally reuse references from prior documents", () => {
  const { documentObject } = createFixtureDocument();
  const first = new ElementReferenceStore(documentObject, "document-first");
  const second = new ElementReferenceStore(documentObject, "document-second");
  const firstRef = resolveLocator(documentObject, first, { testId: "save" }).ref;
  const secondRef = resolveLocator(documentObject, second, { testId: "save" }).ref;
  assert.notEqual(firstRef, secondRef);
});

test("single click, double click, and hover dispatch exact event counts", () => {
  const { documentObject, save } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "interaction-a");

  const clicked = clickElement(documentObject, store, { testId: "save" });
  assert.equal(clicked.action, "click");
  assert.equal(clicked.clickCount, 1);
  assert.equal(save.clicks, 1);
  assert.equal(save.events.filter((event) => event === "click").length, 1);
  assert.equal(save.scrolled, true);
  assert.equal(save.focused, true);

  save.events = [];
  save.clicks = 0;
  const doubled = clickElement(
    documentObject,
    store,
    { ref: clicked.element.ref },
    2,
  );
  assert.equal(doubled.action, "double-click");
  assert.equal(save.clicks, 2);
  assert.equal(save.events.filter((event) => event === "click").length, 2);
  assert.equal(save.events.filter((event) => event === "dblclick").length, 1);

  save.events = [];
  const hovered = hoverElement(documentObject, store, {
    role: "button",
    name: "Save changes",
  });
  assert.equal(hovered.action, "hover");
  assert.deepEqual(save.events, ["mouseover", "mouseenter", "mousemove"]);

  const nextHoverTarget = documentObject.elements[2];
  hoverElement(documentObject, store, {
    role: "button",
    name: "Duplicate",
    nth: 0,
  });
  assert.deepEqual(save.events, [
    "mouseover",
    "mouseenter",
    "mousemove",
    "mouseout",
    "mouseleave",
  ]);
  assert.deepEqual(nextHoverTarget.events, [
    "mouseover",
    "mouseenter",
    "mousemove",
  ]);
});

test("interaction errors distinguish hidden, disabled, obstructed, and detached targets", () => {
  const { documentObject, save, hidden } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "interaction-b");

  assert.throws(
    () => clickElement(documentObject, store, { testId: "hidden" }),
    (error) =>
      error.code === "ELEMENT_NOT_INTERACTABLE" &&
      error.details.reason === "hidden",
  );

  save.disabled = true;
  assert.throws(
    () => clickElement(documentObject, store, { testId: "save" }),
    (error) =>
      error.code === "ELEMENT_NOT_INTERACTABLE" &&
      error.details.reason === "disabled",
  );
  save.disabled = false;

  const overlay = new FakeElement("div", { id: "overlay" });
  overlay.ownerDocument = documentObject;
  documentObject.hitElement = overlay;
  assert.throws(
    () => hoverElement(documentObject, store, { testId: "save" }),
    (error) =>
      error.code === "ELEMENT_NOT_INTERACTABLE" &&
      error.details.reason === "obstructed",
  );
  documentObject.hitElement = null;

  const ref = resolveLocator(documentObject, store, { testId: "save" }).ref;
  save.isConnected = false;
  assert.throws(
    () => clickElement(documentObject, store, { ref }),
    (error) => error.code === "ELEMENT_NOT_FOUND",
  );
  assert.equal(hidden.clicks, 0);
});

test("shadow-root and same-origin iframe elements are interactable by semantic locator", () => {
  const { documentObject } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "interaction-c");

  const shadow = clickElement(documentObject, store, {
    testId: "shadow-action",
  });
  const frame = clickElement(documentObject, store, {
    testId: "frame-action",
  });
  assert.deepEqual(shadow.element.context, ["shadow:shadow-host"]);
  assert.deepEqual(frame.element.context, ["frame:same-origin-frame"]);
  assert.equal(store.get(shadow.element.ref).clicks, 1);
  assert.equal(store.get(frame.element.ref).clicks, 1);
});

test("text input modes update controls, selections, Unicode, multiline, and contenteditable", async () => {
  const { documentObject, input, textarea, editable } =
    createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "input-a");

  const replaced = await typeText(documentObject, store, {
    testId: "name",
    text: "Ada🙂",
    mode: "replace",
    delay: 0,
  });
  assert.equal(replaced.value, "Ada🙂");
  assert.equal(input.value, "Ada🙂");
  assert.equal(replaced.textLength, 4);
  assert.equal(
    input.events.filter((event) => event === "input").length,
    4,
  );
  assert.equal(input.events.at(-1), "change");

  await typeText(documentObject, store, {
    testId: "name",
    text: " Lovelace",
    mode: "append",
  });
  assert.equal(input.value, "Ada🙂 Lovelace");

  input.setSelectionRange(3, 5);
  await typeText(documentObject, store, {
    testId: "name",
    text: " Grace ",
    mode: "insert",
  });
  assert.equal(input.value, "Ada Grace  Lovelace");

  await typeText(documentObject, store, {
    testId: "notes",
    text: "line one\nline two",
    mode: "replace",
  });
  assert.equal(textarea.value, "line one\nline two");

  await typeText(documentObject, store, {
    testId: "editable",
    text: "Editable updated",
    mode: "replace",
  });
  assert.equal(editable.textContent, "Editable updated");

  await typeText(documentObject, store, {
    testId: "name",
    text: "",
    mode: "clear",
  });
  assert.equal(input.value, "");
});

test("native text preparation permits an overlapped editor textarea", () => {
  const { documentObject, textarea } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "native-editor");
  documentObject.hitElement = new FakeElement("div");

  const prepared = prepareTextInput(documentObject, store, {
    testId: "notes",
  });
  const observed = readTextInput(documentObject, store, {
    ref: prepared.element.ref,
  });

  assert.equal(prepared.kind, "textarea");
  assert.equal(prepared.element.ref, observed.element.ref);
  assert.equal(documentObject.activeElement, textarea);
});

test("native option selection updates values, dispatches events, and reports typed failures", () => {
  const select = new FakeElement(
    "select",
    { "data-testid": "environment" },
  );
  select.multiple = false;
  select.options = [
    { value: "alpha", label: "Alpha", selected: true },
    { value: "beta", label: "Beta", selected: false },
    { value: "gamma", label: "Gamma", selected: false },
  ];
  const documentObject = new FakeDocument(
    "https://fixture.test/",
    "Fixture",
    [select],
  );
  documentObject.hitElement = select;
  const store = new ElementReferenceStore(documentObject, "select-a");

  const selected = selectOption(documentObject, store, {
    testId: "environment",
    values: ["beta"],
  });
  assert.deepEqual(selected.values, ["beta"]);
  assert.deepEqual(selected.labels, ["Beta"]);
  assert.deepEqual(select.events, ["input", "change"]);
  assert.equal(select.options[1].selected, true);
  assert.equal(select.options[0].selected, false);

  assert.throws(
    () =>
      selectOption(documentObject, store, {
        testId: "environment",
        values: ["missing"],
      }),
    (error) =>
      error.code === "ELEMENT_NOT_FOUND" &&
      error.details.reason === "option-not-found" &&
      error.details.missingValues[0] === "missing",
  );
  assert.throws(
    () =>
      selectOption(documentObject, store, {
        testId: "environment",
        values: ["alpha", "beta"],
      }),
    (error) =>
      error.code === "UNSUPPORTED_OPERATION" &&
      error.details.reason === "single-select",
  );
});

test("keyboard supports selection, Enter submission, modifiers, and typed shortcut rejection", async () => {
  const { documentObject, input } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "keyboard-a");
  input.value = "select me";
  input.selectionStart = input.value.length;
  input.selectionEnd = input.value.length;
  let submissions = 0;
  input.form = {
    requestSubmit() {
      submissions += 1;
    },
  };

  const selected = await pressKey(documentObject, store, {
    testId: "name",
    key: "a",
    modifiers: { ctrl: true },
  });
  assert.equal(selected.defaultAction, "select-all");
  assert.deepEqual(selected.selection, { start: 0, end: 9 });
  assert.equal(input.events.includes("keydown"), true);
  assert.equal(input.events.includes("keyup"), true);

  const submitted = await pressKey(documentObject, store, {
    testId: "name",
    key: "Enter",
    modifiers: { shift: true },
  });
  assert.equal(submitted.defaultAction, "submit-form");
  assert.equal(submissions, 1);
  assert.deepEqual(submitted.modifiers, {
    ctrl: false,
    alt: false,
    shift: true,
    meta: false,
  });

  await assert.rejects(
    pressKey(documentObject, store, {
      testId: "name",
      key: "l",
      modifiers: { ctrl: true },
    }),
    (error) =>
      error.code === "UNSUPPORTED_OPERATION" &&
      error.details.reason === "browser-shortcut",
  );
});

test("typing delay is applied between characters and cannot exceed the operation timeout", async () => {
  const { documentObject } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "input-delay");
  const startedAt = Date.now();
  const result = await typeText(documentObject, store, {
    testId: "name",
    text: "abc",
    mode: "replace",
    delay: 5,
    operationTimeoutMs: 2_000,
  });
  assert.equal(result.delay, 5);
  assert.ok(Date.now() - startedAt >= 8);

  await assert.rejects(
    typeText(documentObject, store, {
      testId: "name",
      text: "too slow",
      delay: 1_000,
      operationTimeoutMs: 2_000,
    }),
    (error) =>
      error.code === "INVALID_REQUEST" &&
      error.details.reason === "delay-exceeds-timeout",
  );
});

test("window, container, and into-view scrolling report exact before and after positions", () => {
  const { documentObject, save, nestedScroll } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "scroll-a");

  const windowScroll = scroll(documentObject, store, {
    direction: "down",
    distance: 300,
  });
  assert.deepEqual(windowScroll.before, {
    x: 0,
    y: 0,
    maxX: 800,
    maxY: 1_800,
  });
  assert.equal(windowScroll.after.y, 300);
  assert.deepEqual(windowScroll.actual, { x: 0, y: 300 });

  const containerScroll = scroll(documentObject, store, {
    testId: "nested-scroll",
    direction: "bottom",
    distance: 300,
  });
  assert.equal(containerScroll.before.y, 0);
  assert.equal(containerScroll.after.y, 800);
  assert.deepEqual(containerScroll.actual, { x: 0, y: 800 });

  const intoView = scroll(documentObject, store, {
    testId: "save",
    direction: "into-view",
  });
  assert.equal(intoView.direction, "into-view");
  assert.equal(save.scrolled, true);
  assert.ok(intoView.before.window);
  assert.ok(intoView.after.window);

  assert.throws(
    () =>
      scroll(documentObject, store, {
        direction: "down",
        distance: -1,
      }),
    (error) => error.code === "INVALID_REQUEST",
  );
});

test("wait handles time, dynamic element states, navigation, timeout, and cancellation", async () => {
  const { documentObject, hidden } = createFixtureDocument();
  const store = new ElementReferenceStore(documentObject, "wait-a");

  const timeWait = await waitFor(
    documentObject,
    store,
    { type: "time", durationMs: 10, operationTimeoutMs: 100 },
  );
  assert.equal(timeWait.type, "time");
  assert.ok(timeWait.elapsedMs >= 8);

  setTimeout(() => {
    hidden.hidden = false;
  }, 15);
  const visible = await waitFor(
    documentObject,
    store,
    {
      type: "element",
      testId: "hidden",
      state: "visible",
      pollIntervalMs: 10,
      operationTimeoutMs: 100,
    },
  );
  assert.equal(visible.state, "visible");
  assert.equal(visible.element.testId, "hidden");

  setTimeout(() => {
    documentObject.location.href = "https://fixture.test/next";
  }, 15);
  const navigation = await waitFor(
    documentObject,
    store,
    {
      type: "navigation",
      fromUrl: "https://fixture.test/",
      url: "/next",
      pollIntervalMs: 10,
      operationTimeoutMs: 100,
    },
  );
  assert.equal(navigation.url, "https://fixture.test/next");

  const timeoutStartedAt = Date.now();
  await assert.rejects(
    waitFor(documentObject, store, {
      type: "element",
      testId: "never-created",
      state: "attached",
      pollIntervalMs: 10,
      operationTimeoutMs: 30,
    }),
    (error) => error.code === "TIMEOUT",
  );
  assert.ok(Date.now() - timeoutStartedAt < 80);

  const controller = new AbortController();
  const cancelled = waitFor(
    documentObject,
    store,
    { type: "time", durationMs: 1_000, operationTimeoutMs: 2_000 },
    controller.signal,
  );
  controller.abort();
  await assert.rejects(cancelled, (error) => error.code === "CANCELLED");
});

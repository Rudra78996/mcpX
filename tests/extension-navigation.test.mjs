import assert from "node:assert/strict";
import test from "node:test";

import { NavigationHandler } from "../extension/src/handlers/navigation.js";

globalThis.WebSocket = { OPEN: 1 };

function tab(overrides) {
  return {
    id: 1,
    windowId: 1,
    index: 0,
    active: true,
    pinned: false,
    incognito: false,
    url: "https://example.test/one",
    title: "One",
    status: "complete",
    audible: false,
    discarded: false,
    ...overrides,
  };
}

class FakeChrome {
  constructor() {
    this.runtime = { lastError: null };
    this.lastFocusedWindowId = 2;
    this.currentWindowId = 1;
    this.nextTabId = 10;
    this.focusedWindows = [];
    this.histories = new Map([
      [1, { entries: ["https://example.test/one"], index: 0 }],
      [2, { entries: ["https://example.test/two"], index: 0 }],
      [
        3,
        {
          entries: [
            "https://example.test/previous",
            "https://example.test/current",
          ],
          index: 1,
        },
      ],
    ]);
    this.tabRecords = [
      tab({ id: 1, windowId: 1, index: 0, active: true }),
      tab({
        id: 2,
        windowId: 1,
        index: 1,
        active: false,
        url: "https://example.test/two",
        title: "Two",
      }),
      tab({
        id: 3,
        windowId: 2,
        index: 0,
        active: true,
        url: "https://example.test/current",
        title: "Current",
      }),
    ];

    this.tabs = {
      query: (query, callback) => {
        let records = [...this.tabRecords];
        if (Number.isInteger(query.windowId)) {
          records = records.filter((record) => record.windowId === query.windowId);
        }
        if (query.currentWindow) {
          records = records.filter(
            (record) => record.windowId === this.currentWindowId,
          );
        }
        if (query.lastFocusedWindow) {
          records = records.filter(
            (record) => record.windowId === this.lastFocusedWindowId,
          );
        }
        if (query.active) {
          records = records.filter((record) => record.active);
        }
        callback(records.map((record) => ({ ...record })));
      },
      get: (tabId, callback) => {
        const record = this.tabRecords.find((candidate) => candidate.id === tabId);
        if (!record) {
          this.withError(`No tab with id: ${tabId}`, () => callback(undefined));
          return;
        }
        callback({ ...record });
      },
      create: (properties, callback) => {
        const windowId = properties.windowId ?? this.lastFocusedWindowId;
        if (properties.active) {
          for (const record of this.tabRecords) {
            if (record.windowId === windowId) record.active = false;
          }
        }
        const record = tab({
          id: this.nextTabId++,
          windowId,
          index: this.tabRecords.filter((candidate) => candidate.windowId === windowId)
            .length,
          active: properties.active,
          url: properties.url,
          title: "",
          status: "loading",
        });
        this.tabRecords.push(record);
        this.histories.set(record.id, { entries: [record.url], index: 0 });
        callback({ ...record });
      },
      update: (tabId, properties, callback) => {
        const record = this.tabRecords.find((candidate) => candidate.id === tabId);
        if (!record) {
          this.withError(`No tab with id: ${tabId}`, () => callback(undefined));
          return;
        }
        if (properties.active) {
          for (const candidate of this.tabRecords) {
            if (candidate.windowId === record.windowId) candidate.active = false;
          }
        }
        if (typeof properties.url === "string") {
          const history = this.histories.get(tabId);
          history.entries = history.entries.slice(0, history.index + 1);
          history.entries.push(properties.url);
          history.index += 1;
        }
        Object.assign(record, properties);
        callback({ ...record });
      },
      remove: (tabId, callback) => {
        const index = this.tabRecords.findIndex((candidate) => candidate.id === tabId);
        if (index === -1) {
          this.withError(`No tab with id: ${tabId}`, callback);
          return;
        }
        this.tabRecords.splice(index, 1);
        this.histories.delete(tabId);
        callback();
      },
      goBack: (tabId) => this.moveHistory(tabId, -1),
      goForward: (tabId) => this.moveHistory(tabId, 1),
    };
    this.windows = {
      update: (windowId, properties, callback) => {
        if (properties.focused) {
          this.lastFocusedWindowId = windowId;
          this.focusedWindows.push(windowId);
        }
        callback({ id: windowId, focused: Boolean(properties.focused) });
      },
    };
  }

  withError(message, callback) {
    this.runtime.lastError = { message };
    callback();
    this.runtime.lastError = null;
  }

  moveHistory(tabId, offset) {
    const history = this.histories.get(tabId);
    const nextIndex = history ? history.index + offset : -1;
    if (!history || nextIndex < 0 || nextIndex >= history.entries.length) {
      return Promise.reject(new Error("Cannot find a history entry"));
    }
    history.index = nextIndex;
    const record = this.tabRecords.find((candidate) => candidate.id === tabId);
    record.url = history.entries[nextIndex];
    return Promise.resolve();
  }
}

function createHarness() {
  const chromeApi = new FakeChrome();
  const responses = [];
  const socket = {
    readyState: WebSocket.OPEN,
    send(message) {
      responses.push(JSON.parse(message));
    },
  };
  const handler = new NavigationHandler({ socket }, chromeApi);
  const takeResponse = () => {
    assert.equal(responses.length, 1);
    return responses.shift();
  };
  return { chromeApi, handler, takeResponse };
}

test("tab discovery is explicit across multiple windows", async () => {
  const { handler, takeResponse } = createHarness();

  await handler.handleTabsList({ requestId: "req_list" });
  const allTabs = takeResponse();
  assert.equal(allTabs.ok, true);
  assert.equal(allTabs.result.count, 3);
  assert.deepEqual(
    allTabs.result.tabs.map((current) => current.id),
    [1, 2, 3],
  );
  assert.deepEqual(Object.keys(allTabs.result.tabs[0]), [
    "id",
    "windowId",
    "index",
    "active",
    "pinned",
    "incognito",
    "url",
    "title",
    "status",
    "audible",
    "discarded",
    "openerTabId",
  ]);

  await handler.handleTabsList({ requestId: "req_window", windowId: 1 });
  assert.deepEqual(
    takeResponse().result.tabs.map((current) => current.id),
    [1, 2],
  );

  await handler.handleTabCurrent({ requestId: "req_current" });
  assert.equal(takeResponse().result.tab.id, 3);

  await handler.handleTabCurrent({ requestId: "req_current_window", windowId: 1 });
  assert.equal(takeResponse().result.tab.id, 1);

  await handler.handleTabsList({
    requestId: "req_conflict",
    windowId: 1,
    currentWindow: true,
  });
  const conflict = takeResponse();
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "INVALID_REQUEST");
});

test("opening, activating, and closing tabs returns normalized tab objects", async () => {
  const { chromeApi, handler, takeResponse } = createHarness();

  await handler.handleOpenTab({
    requestId: "req_background",
    url: "https://fixture.test/background",
    active: false,
    windowId: 1,
  });
  const opened = takeResponse();
  assert.equal(opened.ok, true);
  assert.equal(opened.result.tab.active, false);
  assert.equal(opened.result.tab.windowId, 1);
  assert.equal(opened.result.tabId, opened.result.tab.id);

  await handler.handleTabActivate({
    requestId: "req_activate",
    tabId: opened.result.tab.id,
    focusWindow: true,
  });
  const activated = takeResponse();
  assert.equal(activated.result.tab.active, true);
  assert.deepEqual(chromeApi.focusedWindows, [1]);
  assert.equal(
    chromeApi.tabRecords.find((current) => current.id === 1).active,
    false,
  );

  await handler.handleTabNavigate({
    requestId: "req_navigate",
    tabId: opened.result.tab.id,
    url: "https://fixture.test/next",
  });
  const navigated = takeResponse();
  assert.equal(navigated.ok, true);
  assert.equal(navigated.result.previousUrl, "https://fixture.test/background");
  assert.equal(navigated.result.tab.url, "https://fixture.test/next");

  await handler.handleTabBack({
    requestId: "req_opened_back",
    tabId: opened.result.tab.id,
  });
  assert.equal(
    takeResponse().result.tab.url,
    "https://fixture.test/background",
  );

  await handler.handleCloseTab({
    requestId: "req_close",
    tabId: opened.result.tab.id,
  });
  const closed = takeResponse();
  assert.equal(closed.result.closed, true);
  assert.equal(closed.result.tab.id, opened.result.tab.id);
  assert.equal(
    chromeApi.tabRecords.some((current) => current.id === opened.result.tab.id),
    false,
  );
});

test("restricted URLs and invalid tabs return typed errors", async () => {
  const { handler, takeResponse } = createHarness();

  for (const url of [
    "chrome://settings/",
    "file:///tmp/example.html",
    "javascript:alert(1)",
  ]) {
    await handler.handleOpenTab({
      requestId: `req_${url.split(":")[0]}`,
      url,
      active: true,
    });
    const response = takeResponse();
    assert.equal(response.ok, false);
    assert.equal(response.error.code, "RESTRICTED_PAGE");
  }

  await handler.handleTabNavigate({
    requestId: "req_restricted_navigate",
    tabId: 1,
    url: "chrome://settings/",
  });
  assert.equal(takeResponse().error.code, "RESTRICTED_PAGE");

  await handler.handleTabActivate({
    requestId: "req_missing",
    tabId: 999,
  });
  const missing = takeResponse();
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "TAB_NOT_FOUND");
});

test("history defaults safely, supports explicit tabs, and reports empty history", async () => {
  const { handler, takeResponse } = createHarness();

  await handler.handleTabBack({ requestId: "req_back" });
  const back = takeResponse();
  assert.equal(back.ok, true);
  assert.equal(back.result.tab.id, 3);
  assert.equal(back.result.tab.url, "https://example.test/previous");

  await handler.handleTabForward({ requestId: "req_forward", tabId: 3 });
  const forward = takeResponse();
  assert.equal(forward.ok, true);
  assert.equal(forward.result.tab.url, "https://example.test/current");

  await handler.handleTabBack({ requestId: "req_empty", tabId: 1 });
  const empty = takeResponse();
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, "NAVIGATION_FAILED");
  assert.match(empty.error.message, /Cannot go back/);
});

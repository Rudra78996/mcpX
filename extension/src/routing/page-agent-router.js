import { resolveTargetTabId } from "../sessions/page-access.js";

export class PageAgentRouter {
  constructor(chromeApi, tabSessionManager) {
    this.chrome = chromeApi;
    this.sessions = tabSessionManager;
  }

  async route(method, request = {}) {
    const tabId = await resolveTargetTabId(this.chrome, request.tabId);
    const {
      requestId,
      tabId: _tabId,
      timeoutMs,
      ...params
    } = request;
    return this.sessions.request(
      tabId,
      method,
      timeoutMs === undefined
        ? params
        : { ...params, operationTimeoutMs: timeoutMs },
      timeoutMs,
      requestId,
    );
  }
}

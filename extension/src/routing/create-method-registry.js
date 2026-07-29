import { MethodRegistry } from "./method-registry.js";

export function createExtensionMethodRegistry({
  navigationHandler,
  consoleMonitor,
  screenshotHandler,
  pageAgentRouter,
  nativeInputHandler,
}) {
  const registry = new MethodRegistry();

  const registerLegacy = (method, group, target, handler, receiver) => {
    registry.register(method, {
      group,
      target,
      handler: handler.bind(receiver),
    });
  };

  registerLegacy(
    "tabs-list",
    "tabs",
    "service-worker",
    navigationHandler.handleTabsList,
    navigationHandler,
  );
  registerLegacy(
    "tab-current",
    "tabs",
    "service-worker",
    navigationHandler.handleTabCurrent,
    navigationHandler,
  );
  registerLegacy(
    "tab-activate",
    "tabs",
    "service-worker",
    navigationHandler.handleTabActivate,
    navigationHandler,
  );
  registerLegacy(
    "tab-navigate",
    "tabs",
    "service-worker",
    navigationHandler.handleTabNavigate,
    navigationHandler,
  );
  registerLegacy(
    "open-tab",
    "tabs",
    "service-worker",
    navigationHandler.handleOpenTab,
    navigationHandler,
  );
  registerLegacy(
    "close-tab",
    "tabs",
    "service-worker",
    navigationHandler.handleCloseTab,
    navigationHandler,
  );
  registerLegacy(
    "tab-back",
    "tabs",
    "service-worker",
    navigationHandler.handleTabBack,
    navigationHandler,
  );
  registerLegacy(
    "tab-forward",
    "tabs",
    "service-worker",
    navigationHandler.handleTabForward,
    navigationHandler,
  );

  if (screenshotHandler) {
    registry.register("screenshot", {
      group: "screenshots",
      target: "service-worker-debugger",
      handler: (request) => screenshotHandler.capture(request),
    });
  }
  if (consoleMonitor) {
    for (const [method, handler] of [
      ["console-start", consoleMonitor.start],
      ["console-logs", consoleMonitor.read],
      ["console-clear", consoleMonitor.clear],
      ["console-stop", consoleMonitor.stop],
    ]) {
      registry.register(method, {
        group: "console",
        target: "service-worker-debugger",
        handler: handler.bind(consoleMonitor),
      });
    }
  }
  if (pageAgentRouter) {
    for (const [method, agentMethod] of [
      ["page.ping", "page.ping"],
      ["snapshot", "dom.snapshot"],
      ["resolve-element", "dom.resolve"],
      ["tab-click", "dom.click"],
      ["double-click", "dom.doubleClick"],
      ["hover", "dom.hover"],
      ["select-option", "dom.selectOption"],
      ["scroll", "dom.scroll"],
      ["wait", "dom.wait"],
    ]) {
      registry.register(method, {
        group: method.split(".")[0],
        target: "page-agent",
        handler: (request) => pageAgentRouter.route(agentMethod, request),
      });
    }
  }
  if (nativeInputHandler) {
    registry.register("type-text", {
      group: "input",
      target: "service-worker-debugger",
      handler: (request) => nativeInputHandler.typeText(request),
    });
    registry.register("press-key", {
      group: "input",
      target: "service-worker-debugger",
      handler: (request) => nativeInputHandler.pressKey(request),
    });
  }

  return registry;
}

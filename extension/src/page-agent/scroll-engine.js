import {
  describeElement,
  isElementHidden,
  LocatorError,
  resolveLocator,
} from "./locator-engine.js";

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

function hasLocator(locator) {
  return ["ref", "selector", "testId", "role", "name", "text"].some(
    (key) => locator[key] !== undefined,
  );
}

function windowPosition(documentObject) {
  const view = documentObject.defaultView;
  const root = documentObject.scrollingElement || documentObject.documentElement;
  return {
    x: Number(view?.scrollX ?? root?.scrollLeft ?? 0),
    y: Number(view?.scrollY ?? root?.scrollTop ?? 0),
    maxX: Math.max(
      0,
      Number(root?.scrollWidth || 0) -
        Number(view?.innerWidth || root?.clientWidth || 0),
    ),
    maxY: Math.max(
      0,
      Number(root?.scrollHeight || 0) -
        Number(view?.innerHeight || root?.clientHeight || 0),
    ),
  };
}

function elementPosition(element) {
  return {
    x: Number(element.scrollLeft || 0),
    y: Number(element.scrollTop || 0),
    maxX: Math.max(
      0,
      Number(element.scrollWidth || 0) - Number(element.clientWidth || 0),
    ),
    maxY: Math.max(
      0,
      Number(element.scrollHeight || 0) - Number(element.clientHeight || 0),
    ),
  };
}

function moveWindow(documentObject, x, y) {
  const view = documentObject.defaultView;
  if (typeof view?.scrollTo === "function") {
    view.scrollTo({ left: x, top: y, behavior: "instant" });
    return;
  }
  const root = documentObject.scrollingElement || documentObject.documentElement;
  if (root) {
    root.scrollLeft = x;
    root.scrollTop = y;
  }
}

function moveElement(element, x, y) {
  if (typeof element.scrollTo === "function") {
    element.scrollTo({ left: x, top: y, behavior: "instant" });
    return;
  }
  element.scrollLeft = x;
  element.scrollTop = y;
}

function targetPosition(direction, distance, before) {
  switch (direction) {
    case "up":
      return { x: before.x, y: Math.max(0, before.y - distance) };
    case "down":
      return { x: before.x, y: Math.min(before.maxY, before.y + distance) };
    case "left":
      return { x: Math.max(0, before.x - distance), y: before.y };
    case "right":
      return { x: Math.min(before.maxX, before.x + distance), y: before.y };
    case "top":
      return { x: before.x, y: 0 };
    case "bottom":
      return { x: before.x, y: before.maxY };
    default:
      throw new LocatorError(
        "INVALID_REQUEST",
        `Unsupported scroll direction: ${direction}`,
      );
  }
}

function boundsFor(element) {
  const rect = element.getBoundingClientRect?.();
  return rect
    ? {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }
    : null;
}

export function scroll(documentObject, store, params = {}) {
  const locator = locatorFrom(params);
  const direction = params.direction;
  const distance = params.distance ?? 300;
  if (!Number.isFinite(distance) || distance < 0) {
    throw new LocatorError(
      "INVALID_REQUEST",
      "Scroll distance must be a non-negative number",
    );
  }

  if (direction === "into-view") {
    if (!hasLocator(locator)) {
      throw new LocatorError(
        "INVALID_REQUEST",
        "Scroll into view requires an element locator",
      );
    }
    const descriptor = resolveLocator(documentObject, store, locator, {
      includeHidden: true,
    });
    const element = store.get(descriptor.ref);
    if (isElementHidden(element)) {
      throw new LocatorError(
        "ELEMENT_NOT_INTERACTABLE",
        "The scroll target is hidden",
        { reason: "hidden" },
      );
    }
    const before = {
      window: windowPosition(documentObject),
      bounds: boundsFor(element),
    };
    element.scrollIntoView?.({
      block: "center",
      inline: "center",
      behavior: "instant",
    });
    const after = {
      window: windowPosition(documentObject),
      bounds: boundsFor(element),
    };
    return {
      action: "scroll",
      direction,
      distance: 0,
      before,
      after,
      actual: {
        x: after.window.x - before.window.x,
        y: after.window.y - before.window.y,
      },
      element: describeElement(element, store, descriptor.context),
    };
  }

  if (hasLocator(locator)) {
    const descriptor = resolveLocator(documentObject, store, locator);
    const element = store.get(descriptor.ref);
    const before = elementPosition(element);
    const target = targetPosition(direction, distance, before);
    moveElement(element, target.x, target.y);
    const after = elementPosition(element);
    return {
      action: "scroll",
      target: "element",
      direction,
      distance,
      before,
      after,
      actual: { x: after.x - before.x, y: after.y - before.y },
      element: describeElement(element, store, descriptor.context),
    };
  }

  const before = windowPosition(documentObject);
  const target = targetPosition(direction, distance, before);
  moveWindow(documentObject, target.x, target.y);
  const after = windowPosition(documentObject);
  return {
    action: "scroll",
    target: "window",
    direction,
    distance,
    before,
    after,
    actual: { x: after.x - before.x, y: after.y - before.y },
  };
}

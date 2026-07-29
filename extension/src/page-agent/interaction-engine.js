import {
  describeElement,
  isElementHidden,
  LocatorError,
  resolveLocator,
} from "./locator-engine.js";

const hoveredElements = new WeakMap();

function interactionError(message, reason, element = undefined) {
  return new LocatorError("ELEMENT_NOT_INTERACTABLE", message, {
    reason,
    ...(element ? { tag: element.tagName?.toLowerCase() || null } : {}),
  });
}

function pointFor(element) {
  const rect = element.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    throw interactionError(
      "The target has no rendered size",
      "zero-size",
      element,
    );
  }
  return {
    rect,
    x: Math.round(rect.left + rect.width / 2),
    y: Math.round(rect.top + rect.height / 2),
  };
}

function shadowHostFor(element) {
  try {
    return element.getRootNode?.().host || null;
  } catch {
    return null;
  }
}

function isRelatedHit(hit, element) {
  return Boolean(
    !hit ||
      hit === element ||
      element.contains?.(hit) ||
      hit.contains?.(element) ||
      shadowHostFor(element) === hit,
  );
}

export function prepareInteraction(documentObject, store, locator) {
  const descriptor = resolveLocator(documentObject, store, locator, {
    includeHidden: true,
  });
  const element = store.get(descriptor.ref);

  if (element.isConnected === false) {
    throw new LocatorError("ELEMENT_NOT_FOUND", "The target element is detached");
  }
  if (isElementHidden(element)) {
    throw interactionError("The target element is hidden", "hidden", element);
  }
  if (element.disabled || element.getAttribute?.("aria-disabled") === "true") {
    throw interactionError("The target element is disabled", "disabled", element);
  }

  element.scrollIntoView?.({
    block: "center",
    inline: "center",
    behavior: "instant",
  });
  const point = pointFor(element);
  const hit = element.ownerDocument?.elementFromPoint?.(point.x, point.y);
  if (!isRelatedHit(hit, element)) {
    throw interactionError(
      `The target is obstructed by ${hit.tagName?.toLowerCase() || "another element"}`,
      "obstructed",
      element,
    );
  }
  return { element, descriptor, point };
}

function mouseEvent(element, type, point, detail = 0, relatedTarget = null) {
  const ViewMouseEvent =
    element.ownerDocument?.defaultView?.MouseEvent || globalThis.MouseEvent;
  if (!ViewMouseEvent) {
    return { type, detail, ...point };
  }
  return new ViewMouseEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: point.x,
    clientY: point.y,
    button: 0,
    buttons: type === "mousedown" ? 1 : 0,
    detail,
    relatedTarget,
  });
}

function dispatchClickSequence(element, point, detail) {
  element.dispatchEvent(mouseEvent(element, "mouseover", point, detail));
  element.dispatchEvent(mouseEvent(element, "mouseenter", point, detail));
  element.dispatchEvent(mouseEvent(element, "mousedown", point, detail));
  element.focus?.({ preventScroll: true });
  element.dispatchEvent(mouseEvent(element, "mouseup", point, detail));
  if (typeof element.click === "function") {
    element.click();
  } else {
    element.dispatchEvent(mouseEvent(element, "click", point, detail));
  }
}

export function clickElement(documentObject, store, locator, clickCount = 1) {
  const beforeUrl = documentObject.location?.href || null;
  const { element, descriptor, point } = prepareInteraction(
    documentObject,
    store,
    locator,
  );

  dispatchClickSequence(element, point, 1);
  if (clickCount === 2) {
    dispatchClickSequence(element, point, 2);
    element.dispatchEvent(mouseEvent(element, "dblclick", point, 2));
  }

  return {
    action: clickCount === 2 ? "double-click" : "click",
    clickCount,
    element: describeElement(element, store, descriptor.context),
    point: { x: point.x, y: point.y },
    beforeUrl,
    afterUrl: documentObject.location?.href || null,
    navigated: beforeUrl !== (documentObject.location?.href || null),
  };
}

export function focusElement(documentObject, store, locator) {
  const { element, descriptor } = prepareInteraction(
    documentObject,
    store,
    locator,
  );
  element.focus?.({ preventScroll: true });
  const tag = element.tagName?.toLowerCase() || null;
  const editableKind =
    tag === "input" || tag === "textarea"
      ? tag
      : element.isContentEditable ||
          (element.hasAttribute?.("contenteditable") &&
            element.getAttribute?.("contenteditable") !== "false")
        ? "contenteditable"
        : null;
  return {
    action: "focus",
    editableKind,
    hasForm: Boolean(element.form || element.closest?.("form")),
    element: describeElement(element, store, descriptor.context),
  };
}

export function hoverElement(documentObject, store, locator) {
  const { element, descriptor, point } = prepareInteraction(
    documentObject,
    store,
    locator,
  );
  const previous = hoveredElements.get(documentObject);
  if (previous && previous !== element && previous.isConnected !== false) {
    const previousPoint = pointFor(previous);
    for (const type of ["mouseout", "mouseleave"]) {
      previous.dispatchEvent(
        mouseEvent(previous, type, previousPoint, 0, element),
      );
    }
  }
  for (const type of ["mouseover", "mouseenter", "mousemove"]) {
    element.dispatchEvent(mouseEvent(element, type, point, 0, previous || null));
  }
  hoveredElements.set(documentObject, element);
  return {
    action: "hover",
    element: describeElement(element, store, descriptor.context),
    point: { x: point.x, y: point.y },
  };
}

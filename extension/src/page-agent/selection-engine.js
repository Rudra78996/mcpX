import { describeElement, LocatorError } from "./locator-engine.js";
import { prepareInteraction } from "./interaction-engine.js";

function selectionError(code, message, reason, element, details = {}) {
  return new LocatorError(code, message, {
    reason,
    tag: element?.tagName?.toLowerCase() || null,
    ...details,
  });
}

function createEvent(element, type) {
  const EventConstructor =
    element.ownerDocument?.defaultView?.Event || globalThis.Event;
  return EventConstructor
    ? new EventConstructor(type, { bubbles: true, composed: true })
    : { type, bubbles: true, composed: true };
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

export function selectOption(documentObject, store, params = {}) {
  const { element, descriptor } = prepareInteraction(
    documentObject,
    store,
    params,
  );
  if (element.tagName?.toLowerCase() !== "select") {
    throw selectionError(
      "UNSUPPORTED_OPERATION",
      "The target is not a select element",
      "not-select",
      element,
    );
  }

  const requested = [...new Set(params.values || [])];
  if (requested.length === 0) {
    throw selectionError(
      "INVALID_REQUEST",
      "At least one option value is required",
      "missing-values",
      element,
    );
  }
  if (!element.multiple && requested.length > 1) {
    throw selectionError(
      "UNSUPPORTED_OPERATION",
      "The target only supports one selected option",
      "single-select",
      element,
      { requestedValues: requested },
    );
  }

  const options = Array.from(element.options || []);
  const available = new Set(options.map((option) => String(option.value)));
  const missing = requested.filter((value) => !available.has(value));
  if (missing.length) {
    throw selectionError(
      "ELEMENT_NOT_FOUND",
      `Select option not found: ${missing.join(", ")}`,
      "option-not-found",
      element,
      {
        missingValues: missing,
        availableValues: [...available].slice(0, 100),
      },
    );
  }

  for (const option of options) {
    option.selected = requested.includes(String(option.value));
  }
  if (!element.multiple) {
    const setter = nativeValueSetter(element);
    if (setter) setter.call(element, requested[0]);
    else element.value = requested[0];
  }
  element.dispatchEvent(createEvent(element, "input"));
  element.dispatchEvent(createEvent(element, "change"));

  const selectedOptions = options.filter((option) => option.selected);
  return {
    action: "select-option",
    values: selectedOptions.map((option) => String(option.value)),
    labels: selectedOptions.map((option) =>
      String(option.label || option.textContent || option.value),
    ),
    multiple: Boolean(element.multiple),
    eventsDispatched: 2,
    element: describeElement(element, store, descriptor.context),
  };
}

export class LocatorError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "LocatorError";
    this.code = code;
    this.details = details;
  }
}

const ROLE_BY_TAG = {
  a: "link",
  button: "button",
  details: "group",
  dialog: "dialog",
  form: "form",
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  img: "img",
  li: "listitem",
  main: "main",
  nav: "navigation",
  option: "option",
  progress: "progressbar",
  select: "combobox",
  summary: "button",
  table: "table",
  textarea: "textbox",
};

function normalize(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function clipped(value, limit) {
  const text = normalize(value);
  return text.length > limit ? `${text.slice(0, Math.max(0, limit - 1))}…` : text;
}

function cssEscape(value) {
  if (globalThis.CSS?.escape) return globalThis.CSS.escape(value);
  return String(value).replace(/([^\w-])/g, "\\$1");
}

export function inferRole(element) {
  const explicit = normalize(element.getAttribute?.("role")).split(" ")[0];
  if (explicit) return explicit;
  const tag = element.tagName?.toLowerCase();
  if (tag === "input") {
    const type = (element.type || "text").toLowerCase();
    if (["button", "submit", "reset", "image"].includes(type)) return "button";
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "range") return "slider";
    if (type === "search") return "searchbox";
    if (type === "number") return "spinbutton";
    if (type === "hidden") return null;
    return "textbox";
  }
  if (tag === "a" && !element.hasAttribute?.("href")) return null;
  if (element.hasAttribute?.("contenteditable")) return "textbox";
  return ROLE_BY_TAG[tag] || null;
}

export function accessibleName(element) {
  const labelledBy = normalize(element.getAttribute?.("aria-labelledby"));
  if (labelledBy) {
    const ownerDocument = element.ownerDocument;
    const label = labelledBy
      .split(/\s+/)
      .map((id) => ownerDocument?.getElementById?.(id)?.textContent || "")
      .join(" ");
    if (normalize(label)) return normalize(label);
  }

  for (const value of [
    element.getAttribute?.("aria-label"),
    element.labels?.length
      ? Array.from(element.labels).map((label) => label.textContent).join(" ")
      : "",
    element.getAttribute?.("alt"),
    element.getAttribute?.("title"),
    ["button", "submit", "reset"].includes((element.type || "").toLowerCase())
      ? element.value
      : "",
    element.textContent,
    element.getAttribute?.("placeholder"),
  ]) {
    if (normalize(value)) return normalize(value);
  }
  return "";
}

export function isElementHidden(element) {
  if (
    element.hidden ||
    element.getAttribute?.("aria-hidden") === "true" ||
    element.closest?.("[hidden], [aria-hidden='true']")
  ) {
    return true;
  }
  try {
    const style = element.ownerDocument?.defaultView?.getComputedStyle?.(element);
    return (
      style?.display === "none" ||
      style?.visibility === "hidden" ||
      style?.visibility === "collapse"
    );
  } catch {
    return false;
  }
}

function elementKey(element) {
  return (
    element.getAttribute?.("data-testid") ||
    element.id ||
    element.tagName?.toLowerCase() ||
    "element"
  );
}

export function collectDomContexts(documentObject) {
  const contexts = [];
  const queue = [{ root: documentObject, path: [] }];
  const seenRoots = new Set();

  while (queue.length) {
    const context = queue.shift();
    if (!context.root || seenRoots.has(context.root)) continue;
    seenRoots.add(context.root);
    contexts.push(context);

    let elements = [];
    try {
      elements = Array.from(context.root.querySelectorAll("*"));
    } catch {
      continue;
    }
    for (const element of elements) {
      if (element.shadowRoot) {
        queue.push({
          root: element.shadowRoot,
          path: [...context.path, `shadow:${elementKey(element)}`],
        });
      }
      if (element.tagName?.toLowerCase() === "iframe") {
        try {
          if (element.contentDocument) {
            queue.push({
              root: element.contentDocument,
              path: [...context.path, `frame:${elementKey(element)}`],
            });
          }
        } catch {
          // Cross-origin frames remain represented by their iframe element.
        }
      }
    }
  }
  return contexts;
}

function allElements(documentObject) {
  return collectDomContexts(documentObject).flatMap(({ root, path }) => {
    try {
      return Array.from(root.querySelectorAll("*")).map((element) => ({
        element,
        path,
        root,
      }));
    } catch {
      return [];
    }
  });
}

function selectorFor(element) {
  const testId = element.getAttribute?.("data-testid");
  if (testId) return `[data-testid="${String(testId).replace(/"/g, '\\"')}"]`;
  if (element.id) return `#${cssEscape(element.id)}`;
  const name = element.getAttribute?.("name");
  if (name) {
    return `${element.tagName.toLowerCase()}[name="${String(name).replace(/"/g, '\\"')}"]`;
  }
  return element.tagName?.toLowerCase() || "*";
}

export function describeElement(element, store, path = [], maxTextLength = 300) {
  const tag = element.tagName?.toLowerCase() || null;
  const role = inferRole(element);
  const name = clipped(accessibleName(element), maxTextLength);
  const text = clipped(element.innerText || element.textContent, maxTextLength);
  const hidden = isElementHidden(element);
  let bounds = null;
  try {
    const rect = element.getBoundingClientRect?.();
    if (rect) {
      bounds = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }
  } catch {
    bounds = null;
  }

  return {
    ref: store.remember(element),
    tag,
    role,
    name: name || null,
    text: text && text !== name ? text : null,
    testId: element.getAttribute?.("data-testid") || null,
    selector: selectorFor(element),
    context: path,
    hidden,
    disabled: Boolean(element.disabled || element.getAttribute?.("aria-disabled") === "true"),
    checked:
      typeof element.checked === "boolean" ? element.checked : null,
    value:
      tag === "input" && (element.type || "").toLowerCase() === "password"
        ? null
        : typeof element.value === "string"
          ? clipped(element.value, maxTextLength)
          : null,
    bounds,
  };
}

function isSnapshotCandidate(element) {
  const tag = element.tagName?.toLowerCase();
  return Boolean(
    inferRole(element) ||
      /^h[1-6]$/.test(tag) ||
      ["iframe", "label", "summary"].includes(tag) ||
      element.getAttribute?.("data-testid"),
  );
}

export function createSemanticSnapshot(documentObject, store, options = {}) {
  const maxElements = Math.min(Math.max(options.maxElements || 200, 1), 500);
  const maxTextLength = Math.min(
    Math.max(options.maxTextLength || 300, 20),
    2_000,
  );
  const includeHidden = Boolean(options.includeHidden);
  const candidates = allElements(documentObject).filter(
    ({ element }) =>
      isSnapshotCandidate(element) &&
      (includeHidden || !isElementHidden(element)),
  );
  const elements = candidates
    .slice(0, maxElements)
    .map(({ element, path }) =>
      describeElement(element, store, path, maxTextLength),
    );

  return {
    url: documentObject.location?.href || globalThis.location?.href || null,
    title: documentObject.title || "",
    generation: store.generation,
    elements,
    totalElements: candidates.length,
    truncated: candidates.length > elements.length,
  };
}

function matchesText(actual, expected, exact) {
  const normalizedActual = normalize(actual);
  const normalizedExpected = normalize(expected);
  return exact
    ? normalizedActual === normalizedExpected
    : normalizedActual.toLowerCase().includes(normalizedExpected.toLowerCase());
}

export function resolveLocator(
  documentObject,
  store,
  locator = {},
  { includeHidden = false } = {},
) {
  if (locator.ref) {
    const element = store.get(locator.ref);
    return describeElement(element, store);
  }

  const entries = allElements(documentObject);
  let matches;
  if (locator.testId) {
    matches = entries.filter(
      ({ element }) =>
        element.getAttribute?.("data-testid") === locator.testId,
    );
  } else if (locator.selector) {
    matches = [];
    try {
      for (const { root, path } of collectDomContexts(documentObject)) {
        for (const element of root.querySelectorAll(locator.selector)) {
          matches.push({ element, path, root });
        }
      }
    } catch (error) {
      throw new LocatorError(
        "INVALID_REQUEST",
        `Invalid CSS selector "${locator.selector}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  } else if (locator.role) {
    matches = entries.filter(
      ({ element }) =>
        inferRole(element) === locator.role &&
        (!locator.name ||
          matchesText(accessibleName(element), locator.name, locator.exact ?? true)),
    );
  } else if (locator.text) {
    matches = entries.filter(({ element }) =>
      matchesText(
        element.innerText || element.textContent,
        locator.text,
        locator.exact ?? true,
      ),
    );
  } else {
    throw new LocatorError(
      "INVALID_REQUEST",
      "Provide one locator: ref, testId, selector, role/name, or text",
    );
  }

  if (!includeHidden) {
    matches = matches.filter(({ element }) => !isElementHidden(element));
  }
  if (!matches.length) {
    throw new LocatorError("ELEMENT_NOT_FOUND", "No element matched the locator", {
      locator,
    });
  }
  const index = locator.nth;
  if (index !== undefined) {
    if (!matches[index]) {
      throw new LocatorError(
        "ELEMENT_NOT_FOUND",
        `Locator matched ${matches.length} elements; nth=${index} is out of range`,
        { locator, matchCount: matches.length },
      );
    }
    const match = matches[index];
    return describeElement(match.element, store, match.path);
  }
  if (matches.length > 1) {
    throw new LocatorError(
      "AMBIGUOUS_ELEMENT",
      `Locator matched ${matches.length} elements; provide nth or a more specific locator`,
      { locator, matchCount: matches.length },
    );
  }
  return describeElement(matches[0].element, store, matches[0].path);
}

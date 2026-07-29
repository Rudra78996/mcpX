export class ElementReferenceError extends Error {
  constructor(message, details = undefined) {
    super(message);
    this.name = "ElementReferenceError";
    this.code = "ELEMENT_NOT_FOUND";
    this.details = details;
  }
}

export class ElementReferenceStore {
  constructor(documentObject = globalThis.document, generation = undefined) {
    this.document = documentObject;
    this.generationBase =
      generation ||
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    this.generationVersion = 1;
    this.generation = `${this.generationBase}.${this.generationVersion}`;
    this.counter = 0;
    this.elements = new Map();
    this.references = new WeakMap();
  }

  resolve(selector) {
    if (typeof selector !== "string" || selector.trim().length === 0) {
      throw new ElementReferenceError("A non-empty CSS selector is required");
    }

    const element = this.document?.querySelector(selector);
    if (!element) {
      throw new ElementReferenceError(`No element matched "${selector}"`, { selector });
    }

    return { ref: this.remember(element), element };
  }

  remember(element) {
    const existing = this.references.get(element);
    if (existing && this.elements.get(existing) === element) {
      return existing;
    }

    const ref = `e_${this.generation}_${++this.counter}`;
    this.elements.set(ref, element);
    this.references.set(element, ref);
    return ref;
  }

  get(ref) {
    const element = this.elements.get(ref);
    if (!element || element.isConnected === false) {
      this.elements.delete(ref);
      throw new ElementReferenceError(`Element reference "${ref}" is stale`, { ref });
    }

    return element;
  }

  invalidate() {
    this.elements.clear();
    this.references = new WeakMap();
    this.counter = 0;
    this.generationVersion += 1;
    this.generation = `${this.generationBase}.${this.generationVersion}`;
    return this.generation;
  }

  get size() {
    return this.elements.size;
  }
}

export class ExtensionRoutingError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "ExtensionRoutingError";
    this.code = code;
    this.details = details;
  }
}

export class MethodRegistry {
  constructor() {
    this.routes = new Map();
  }

  register(method, { group, target, handler }) {
    if (typeof method !== "string" || method.length === 0) {
      throw new TypeError("A route method name is required");
    }

    if (typeof handler !== "function") {
      throw new TypeError(`Route "${method}" requires a handler`);
    }

    if (this.routes.has(method)) {
      throw new ExtensionRoutingError(
        "DUPLICATE_ROUTE",
        `A route is already registered for "${method}"`,
      );
    }

    this.routes.set(method, {
      method,
      group,
      target,
      handler,
    });

    return this;
  }

  has(method) {
    return this.routes.has(method);
  }

  describe() {
    return [...this.routes.values()].map(({ handler: _handler, ...route }) => route);
  }

  async dispatch(method, request, context = undefined) {
    const route = this.routes.get(method);
    if (!route) {
      throw new ExtensionRoutingError(
        "METHOD_NOT_FOUND",
        `No extension route is registered for "${method}"`,
      );
    }

    return route.handler(request, context);
  }
}

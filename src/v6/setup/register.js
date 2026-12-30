import { HTTP_METHODS, allowedMethodsFor, executeOperation } from "../runtime/execute.js";
import { resolveResponse } from "../runtime/response.js";
import { methodHeaders, sendJson } from "../runtime/send.js";

const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PARAM_SEGMENT_PATTERN = /^\{([a-zA-Z0-9_]+)\}$/;

function resourceNameFor(operation) {
  const tag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const staticSegments = String(operation?.path || "")
    .split("/")
    .filter((segment) => segment && !PARAM_SEGMENT_PATTERN.test(segment));
  const name = tag || staticSegments.at(-1) || "";
  if (!name || !SAFE_RESOURCE_PATTERN.test(name)) {
    throw new Error(`Invalid resource name "${name}" for OpenAPI path ${operation?.path}`);
  }
  return name;
}

export function registerStoreHandlers({ api, store, apiRoot = "" }) {
  const operations = api.getOperations();
  const resources = new Map();
  const routes = [];

  const getResource = (name) => {
    if (!resources.has(name)) resources.set(name, store.resource(name));
    return resources.get(name);
  };

  // Handler attached to each endpoint: run CRUD -> shape response -> send HTTP.
  const dispatch = async (c, _req, res) => {
    const resource = getResource(resourceNameFor(c.operation));
    const result = await executeOperation({ operation: c.operation, resource, request: c.request });
    const response = resolveResponse({ operation: c.operation, operations, result, apiRoot });
    return sendJson(res, response.status, response.data, response.headers);
  };

  const handlers = {
    validationFail: (c, _req, res) => sendJson(res, 400, { error: "Validation failed", details: c.validation.errors }),
    methodNotAllowed: (_c, req, res) => {
      const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const allow = allowedMethodsFor(api, parsed.pathname);
      return sendJson(res, 405, { error: "Method not allowed" }, allow ? methodHeaders(allow) : {});
    },
    notFound: (_c, _req, res) => sendJson(res, 404, { error: "Not found" }),
    notImplemented: (c, req, res) =>
      c.operation && HTTP_METHODS.includes(c.operation.method.toUpperCase())
        ? dispatch(c, req, res)
        : sendJson(res, 501, { error: "Not implemented" })
  };

  for (const op of operations) {
    const resourceName = resourceNameFor(op);
    getResource(resourceName);
    if (op.operationId) handlers[op.operationId] = dispatch;
    routes.push({ method: op.method.toUpperCase(), path: op.path, operationId: op.operationId, resourceName });
  }

  api.register(handlers);
  return routes;
}

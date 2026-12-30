import { resourceNameFor } from "./blueprint.js";
import { resolveResponse } from "./response.js";
import { methodHeaders, sendJson } from "./send.js";

const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9]\d*)$/;
const PARAM_SEGMENT_PATTERN = /^\{([a-zA-Z0-9_]+)\}$/;
export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function getQueryId(query) {
  const rawId = Array.isArray(query?.id) ? query.id[0] : query?.id;
  return typeof rawId === "string" ? rawId.trim() : "";
}

function findId(operation, request) {
  const params = request.params ?? {};
  if (params.id !== undefined) return String(params.id);

  const normalized = String(operation.path || "").replace(/\/+$/, "");
  const lastSegment = normalized.split("/").at(-1) ?? "";
  const trailingMatch = lastSegment.match(PARAM_SEGMENT_PATTERN);
  if (trailingMatch && params[trailingMatch[1]] !== undefined) {
    return String(params[trailingMatch[1]]);
  }

  return getQueryId(request.query) || undefined;
}

async function runWithId(rawId, action) {
  let result = await action(rawId);
  if (result == null && CANONICAL_INTEGER_PATTERN.test(rawId)) {
    result = await action(Number(rawId));
  }
  return result;
}

async function executeMethod(method, resource, id, body) {
  if (method === "GET") {
    if (!id) return { status: 200, data: await resource.readAll() };
    const row = await runWithId(id, (candidate) => resource.readById(candidate));
    return row == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: row };
  }

  if (method === "POST") {
    return { status: 201, data: await resource.append(body) };
  }

  if (method === "PUT") {
    if (!id) return { status: 400, data: { error: "PUT requires an id (path parameter or ?id= query)" } };
    const replaced = await runWithId(id, (candidate) => resource.replaceById(candidate, body));
    return replaced == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: replaced };
  }

  if (method === "PATCH") {
    if (!id) return { status: 400, data: { error: "PATCH requires an id (path parameter or ?id= query)" } };
    const updated = await runWithId(id, (candidate) => resource.updateById(candidate, body));
    return updated == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: updated };
  }

  if (method === "DELETE") {
    if (!id) return { status: 400, data: { error: "DELETE requires an id (path parameter or ?id= query)" } };
    const deleted = await runWithId(id, (candidate) => resource.deleteById(candidate));
    return deleted == null ? { status: 404, data: { error: "Not found" } } : { status: 204 };
  }

  return { status: 405, data: { error: "Method not allowed" } };
}

export function allowedMethodsFor(api, pathname) {
  const allowed = HTTP_METHODS.filter((method) =>
    Boolean(api.router.matchOperation({ method, path: pathname, headers: {} }))
  );
  return allowed.length > 0 ? [...allowed, "OPTIONS"].join(", ") : null;
}

export function registerStoreHandlers({ api, store, apiRoot = "" }) {
  const operations = api.getOperations();
  const boundResources = new Map();

  const getResource = (operation) => {
    const resourceName = resourceNameFor(operation);
    if (!boundResources.has(resourceName)) {
      boundResources.set(resourceName, store.resource(resourceName));
    }
    return boundResources.get(resourceName);
  };

  const dispatchOperation = async (c, _req, res) => {
    const operation = c.operation;
    const method = operation.method.toUpperCase();
    const resource = getResource(operation);
    const id = findId(operation, c.request);
    const body = c.request.requestBody;

    const rawResult = await executeMethod(method, resource, id, body);
    const response = resolveResponse({ operation, operations, result: rawResult, apiRoot });
    return sendJson(res, response.status, response.data, response.headers);
  };

  const handlers = {
    validationFail: (c, _req, res) => sendJson(res, 400, {
      error: "Validation failed",
      details: c.validation.errors
    }),

    methodNotAllowed: (_c, req, res) => {
      const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const allow = allowedMethodsFor(api, parsed.pathname);
      return sendJson(res, 405, { error: "Method not allowed" }, allow ? methodHeaders(allow) : {});
    },

    notFound: (_c, _req, res) => sendJson(res, 404, { error: "Not found" }),

    notImplemented: (c, req, res) => {
      if (c.operation && HTTP_METHODS.includes(c.operation.method.toUpperCase())) {
        return dispatchOperation(c, req, res);
      }
      return sendJson(res, 501, { error: "Not implemented" });
    }
  };

  for (const operation of operations) {
    // Validate resource names up front at startup so unsafe tags fail fast.
    getResource(operation);
    if (operation.operationId) {
      handlers[operation.operationId] = dispatchOperation;
    }
  }

  api.register(handlers);
}

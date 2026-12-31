const PARAM_SEGMENT_PATTERN = /^\{([a-zA-Z0-9_]+)\}$/;
const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9]\d*)$/;

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function findId(operation, request) {
  const params = request.params ?? {};
  if (params.id !== undefined) return String(params.id);
  const lastSegment = String(operation.path || "").replace(/\/+$/, "").split("/").at(-1) ?? "";
  const trailing = lastSegment.match(PARAM_SEGMENT_PATTERN);
  if (trailing && params[trailing[1]] !== undefined) return String(params[trailing[1]]);
  const raw = Array.isArray(request.query?.id) ? request.query.id[0] : request.query?.id;
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

async function runWithId(id, action) {
  let result = await action(id);
  if (result == null && CANONICAL_INTEGER_PATTERN.test(id)) result = await action(Number(id));
  return result;
}

async function execute(method, resource, id, body) {
  if (method === "GET") {
    if (!id) return { status: 200, data: await resource.readAll() };
    const row = await runWithId(id, (candidate) => resource.readById(candidate));
    return row == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: row };
  }
  if (method === "POST") return { status: 201, data: await resource.append(body) };
  if (!id) return { status: 400, data: { error: `${method} requires an id (path parameter or ?id= query)` } };
  if (method === "PUT") {
    const replaced = await runWithId(id, (candidate) => resource.replaceById(candidate, body));
    return replaced == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: replaced };
  }
  if (method === "PATCH") {
    const updated = await runWithId(id, (candidate) => resource.updateById(candidate, body));
    return updated == null ? { status: 404, data: { error: "Not found" } } : { status: 200, data: updated };
  }
  if (method === "DELETE") {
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

export function executeOperation({ operation, resource, request }) {
  const method = operation.method.toUpperCase();
  const id = findId(operation, request);
  return execute(method, resource, id, request.requestBody);
}

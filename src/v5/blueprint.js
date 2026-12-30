const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PARAM_SEGMENT_PATTERN = /^\{([a-zA-Z0-9_]+)\}$/;
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

export function resourceNameFor(operation) {
  const fromTag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const staticSegments = String(operation?.path || "")
    .split("/")
    .filter((segment) => segment && !PARAM_SEGMENT_PATTERN.test(segment));
  const resource = fromTag || staticSegments.at(-1) || "";

  if (!resource || !SAFE_RESOURCE_PATTERN.test(resource)) {
    throw new Error(`Invalid resource name "${resource}" for OpenAPI path ${operation?.path}`);
  }
  return resource;
}

function parameterNames(operation, location) {
  return (operation?.parameters ?? [])
    .filter((param) => param?.in === location && typeof param.name === "string")
    .map((param) => param.name);
}

function schemaRefFor(rawOperation) {
  const content = rawOperation?.requestBody?.content;
  const schema = content?.["application/json"]?.schema
    ?? content?.["application/x-www-form-urlencoded"]?.schema;
  return typeof schema?.$ref === "string" ? schema.$ref : undefined;
}

// Build a clean, JSON-safe blueprint directly from openapi-backend's parsed operations.
export function buildBlueprint(api, rawSpec = null) {
  return api.getOperations().map((operation) => {
    const method = operation.method.toUpperCase();
    const rawOperation = rawSpec?.paths?.[operation.path]?.[operation.method.toLowerCase()];
    const item = {
      path: operation.path,
      method,
      ...(operation.operationId ? { operationId: operation.operationId } : {}),
      resource: resourceNameFor(operation),
      hasBody: BODY_METHODS.has(method),
      handler: method.toLowerCase()
    };

    const queryParams = parameterNames(operation, "query");
    if (queryParams.length > 0) item.queryParams = queryParams;

    const pathParams = parameterNames(operation, "path");
    if (pathParams.length > 0) item.pathParams = pathParams;

    const schemaRef = schemaRefFor(rawOperation);
    if (item.hasBody && schemaRef) item.schemaRef = schemaRef;

    return item;
  });
}

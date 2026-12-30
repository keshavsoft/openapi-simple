const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;
const METHOD_HANDLERS = {
  GET: { handler: "get", hasBody: false },
  POST: { handler: "post", hasBody: true }
};

function normalizePath(routePath) {
  return routePath.length > 1 ? routePath.replace(/\/+$/, "") || "/" : routePath;
}

function resourceNameFor(routePath, operation) {
  const fromTag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const segments = routePath.split("/").filter(Boolean);
  const resource = fromTag || (segments.length >= 2 ? segments.at(-2) : segments.at(-1)) || "";

  if (!resource || !SAFE_RESOURCE_PATTERN.test(resource)) {
    throw new Error(`Invalid resource name "${resource}" for OpenAPI path ${routePath}`);
  }
  return resource;
}

function queryParamsFor(operation) {
  return (operation?.parameters ?? [])
    .filter((param) => param?.in === "query" && typeof param.name === "string")
    .map((param) => param.name);
}

// Pure step: openapi3.json object -> JSON-safe in-memory blueprint (no JS functions).
export function createBlueprint(openapi) {
  if (!openapi?.openapi?.startsWith("3.")) {
    throw new Error("Expected an OpenAPI 3.x document");
  }

  const blueprint = [];

  for (const [rawPath, pathItem] of Object.entries(openapi.paths ?? {})) {
    if (rawPath.includes("{") || rawPath.includes("}")) {
      throw new Error(`Path params in ${rawPath} are not enabled in v4 step 1 (exact paths only)`);
    }

    const routePath = normalizePath(rawPath);
    for (const [rawMethod, operation] of Object.entries(pathItem ?? {})) {
      const method = rawMethod.toUpperCase();
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;

      const entry = METHOD_HANDLERS[method];
      if (!entry) {
        throw new Error(`HTTP method ${method} for ${routePath} is not enabled in v4 step 1 (GET and POST only)`);
      }

      const item = {
        path: routePath,
        method,
        ...(operation?.operationId ? { operationId: operation.operationId } : {}),
        resource: resourceNameFor(routePath, operation),
        hasBody: entry.hasBody,
        handler: entry.handler
      };

      const queryParams = queryParamsFor(operation);
      if (queryParams.length > 0) item.queryParams = queryParams;

      const rawSchema = operation?.requestBody?.content?.["application/json"]?.schema;
      if (entry.hasBody && rawSchema) {
        if (typeof rawSchema.$ref === "string") item.schemaRef = rawSchema.$ref;
        else item.schema = rawSchema;
      }

      blueprint.push(item);
    }
  }

  return blueprint;
}

const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PARAM_SEGMENT_PATTERN = /^\{([a-zA-Z0-9_]+)\}$/;
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

export function resourceNameFor(routePath, operation) {
  const fromTag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const staticSegments = routePath
    .split("/")
    .filter((segment) => segment && !PARAM_SEGMENT_PATTERN.test(segment));
  const resourceName = fromTag || staticSegments.at(-1) || "";

  if (!resourceName || !SAFE_RESOURCE_PATTERN.test(resourceName)) {
    throw new Error(`Invalid resource name "${resourceName}" for OpenAPI path ${routePath}`);
  }
  return resourceName;
}

export function compilePath(template) {
  const normalized = template.length > 1 ? template.replace(/\/+$/, "") : template;
  const segments = normalized.split("/");
  const trailingParam = PARAM_SEGMENT_PATTERN.test(segments.at(-1) ?? "");
  const paramNames = [];
  const escaped = segments
    .map((segment) => {
      const match = segment.match(PARAM_SEGMENT_PATTERN);
      if (match) {
        paramNames.push(match[1]);
        return "([^/]+)";
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");

  return {
    paramNames,
    paramCount: paramNames.length,
    trailingParam,
    regex: new RegExp(`^${escaped}/?$`)
  };
}

export function buildRoutes(openapi, store) {
  if (!openapi?.openapi?.startsWith("3.")) {
    throw new Error("Expected an OpenAPI 3.x document");
  }

  const routes = [];
  const boundResources = new Map();

  for (const [routePath, pathItem] of Object.entries(openapi.paths ?? {})) {
    const compiled = compilePath(routePath);
    for (const [rawMethod, operation] of Object.entries(pathItem ?? {})) {
      const method = rawMethod.toUpperCase();
      if (!METHODS.has(method)) continue;

      const resourceName = resourceNameFor(routePath, operation);
      if (!boundResources.has(resourceName)) {
        boundResources.set(resourceName, store.resource(resourceName));
      }

      routes.push({
        method,
        path: routePath,
        ...compiled,
        operationId: operation?.operationId,
        resourceName,
        resource: boundResources.get(resourceName),
        operation
      });
    }
  }

  // Match static paths ahead of parameterized templates (e.g. /patients/search before /patients/{id}).
  return routes.sort((a, b) => a.paramCount - b.paramCount);
}

export function findPathMatches(routes, pathname) {
  const firstMatch = routes.find((route) => route.regex.test(pathname));
  if (!firstMatch) return [];
  return routes.filter((route) => route.path === firstMatch.path);
}

export function extractParams(route, pathname) {
  const match = pathname.match(route.regex);
  if (!match) return {};

  const params = {};
  for (let i = 0; i < route.paramNames.length; i += 1) {
    let decoded;
    try {
      decoded = decodeURIComponent(match[i + 1]);
    } catch {
      throw Object.assign(new Error("Invalid URL encoding in path parameter"), { status: 400 });
    }
    if (decoded.includes("\0")) {
      throw Object.assign(new Error("Invalid path parameter"), { status: 400 });
    }
    params[route.paramNames[i]] = decoded;
  }
  return params;
}

export function findId(route, params, query) {
  if (params.id !== undefined) return params.id;
  if (route.trailingParam && route.paramNames.length > 0) {
    return params[route.paramNames.at(-1)];
  }
  const queryId = query?.get("id")?.trim();
  return queryId || undefined;
}

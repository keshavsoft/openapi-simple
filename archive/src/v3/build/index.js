import { resourceNameFor } from "./resourceName.js";
import { ALLOWED_METHODS, createEndpoint } from "./createEndpoint.js";

function normalizePath(routePath) {
  return routePath.length > 1 ? routePath.replace(/\/+$/, "") || "/" : routePath;
}

// Phase 1: Turn openapi3.json + store into a flat in-memory array of allowed endpoints:
//   [{ path, method, operationId, resourceName, handle }, ...]
export function buildEndpoints(openapi, store) {
  if (!openapi?.openapi?.startsWith("3.")) {
    throw new Error("Expected an OpenAPI 3.x document");
  }

  const endpoints = [];
  const boundResources = new Map();

  for (const [rawPath, pathItem] of Object.entries(openapi.paths ?? {})) {
    if (rawPath.includes("{") || rawPath.includes("}")) {
      throw new Error(`Path params in ${rawPath} are not enabled in v3 step 1 (exact paths only)`);
    }

    const routePath = normalizePath(rawPath);
    for (const [rawMethod, operation] of Object.entries(pathItem ?? {})) {
      const method = rawMethod.toUpperCase();
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
      if (!ALLOWED_METHODS.has(method)) {
        throw new Error(`HTTP method ${method} for ${routePath} is not enabled in v3 step 1 (GET and POST only)`);
      }

      const resourceName = resourceNameFor(routePath, operation);
      if (!boundResources.has(resourceName)) {
        boundResources.set(resourceName, store.resource(resourceName));
      }

      endpoints.push(createEndpoint({
        path: routePath,
        method,
        operation,
        resourceName,
        resource: boundResources.get(resourceName),
        openapi
      }));
    }
  }

  return endpoints;
}

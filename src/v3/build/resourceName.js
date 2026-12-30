const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function resourceNameFor(routePath, operation) {
  const fromTag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const segments = routePath.split("/").filter(Boolean);
  const resourceName = fromTag || (segments.length >= 2 ? segments.at(-2) : segments.at(-1)) || "";

  if (!resourceName || !SAFE_RESOURCE_PATTERN.test(resourceName)) {
    throw new Error(`Invalid resource name "${resourceName}" for OpenAPI path ${routePath}`);
  }
  return resourceName;
}

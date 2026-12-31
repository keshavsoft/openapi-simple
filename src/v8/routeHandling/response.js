const BODY_POINTER_PREFIX = "$response.body#/";
const PARAM_TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

function readPointer(expression, data) {
  if (typeof expression !== "string" || !expression.startsWith(BODY_POINTER_PREFIX)) return expression;
  let current = data;
  for (const segment of expression.slice(BODY_POINTER_PREFIX.length).split("/")) {
    if (current == null || typeof current !== "object" || !(segment in current)) return undefined;
    current = current[segment];
  }
  return current;
}

function locationFromLinks(responseSpec, operations, data, apiRoot) {
  for (const link of Object.values(responseSpec?.links ?? {})) {
    const target = typeof link?.operationId === "string"
      ? operations.find((op) => op.operationId === link.operationId)
      : null;
    if (!target) continue;

    const params = link.parameters ?? {};
    const used = new Set();
    let missing = false;
    const pathname = target.path.replace(PARAM_TOKEN_PATTERN, (_, name) => {
      used.add(name);
      const value = readPointer(params[name], data);
      if (value == null) { missing = true; return ""; }
      return encodeURIComponent(String(value));
    });
    if (missing) continue;

    const query = new URLSearchParams();
    for (const [name, expr] of Object.entries(params)) {
      if (used.has(name)) continue;
      const value = readPointer(expr, data);
      if (value != null) query.append(name, String(value));
    }
    const search = query.toString();
    return `${apiRoot}${pathname}${search ? `?${search}` : ""}`;
  }
  return null;
}

function locationFromDefault(responseSpec) {
  const value = responseSpec?.headers?.Location?.schema?.default;
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

function locationHeaders(location) {
  return { Location: location, "Access-Control-Expose-Headers": "Location" };
}

export function resolveResponse({ operation, operations, result, apiRoot = "" }) {
  if (result.status >= 400) return result;
  const responses = operation?.responses ?? {};
  const declared = responses[String(result.status)];
  const find = (spec) => locationFromLinks(spec, operations, result.data, apiRoot) ?? locationFromDefault(spec);

  if (!declared && responses["303"]) {
    const location = find(responses["303"]);
    if (location) return { status: 303, headers: locationHeaders(location) };
  }
  const location = find(declared);
  return location ? { ...result, headers: { ...result.headers, ...locationHeaders(location) } } : result;
}

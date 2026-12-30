const BODY_POINTER_PREFIX = "$response.body#/";
const PARAM_TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

function readPointer(data, pointer) {
  if (!data || typeof data !== "object") return undefined;
  let current = data;
  for (const segment of pointer.split("/")) {
    if (current == null || typeof current !== "object" || !(segment in current)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function evaluateParameter(expression, data) {
  if (typeof expression !== "string") return expression;
  if (expression.startsWith(BODY_POINTER_PREFIX)) {
    return readPointer(data, expression.slice(BODY_POINTER_PREFIX.length));
  }
  return expression;
}

function buildLocation(link, routes, data) {
  if (!link || typeof link.operationId !== "string") return null;

  const target = routes.find((route) => route.operationId === link.operationId);
  if (!target) return null;

  const rawParams = link.parameters ?? {};
  const remaining = new URLSearchParams();
  const used = new Set();

  let missingParam = false;
  const pathname = target.path.replace(PARAM_TOKEN_PATTERN, (_, name) => {
    used.add(name);
    const value = evaluateParameter(rawParams[name], data);
    if (value === undefined || value === null) {
      missingParam = true;
      return "";
    }
    return encodeURIComponent(String(value));
  });
  if (missingParam) return null;

  for (const [name, expression] of Object.entries(rawParams)) {
    if (used.has(name)) continue;
    const value = evaluateParameter(expression, data);
    if (value !== undefined && value !== null) {
      remaining.append(name, String(value));
    }
  }

  const search = remaining.toString();
  return search ? `${pathname}?${search}` : pathname;
}

function readDefaultLocation(responseSpec) {
  const value = responseSpec?.headers?.Location?.schema?.default;
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

function findLocation(responseSpec, routes, data) {
  const links = responseSpec?.links;
  if (links && typeof links === "object") {
    for (const link of Object.values(links)) {
      const location = buildLocation(link, routes, data);
      if (location) return location;
    }
  }
  return readDefaultLocation(responseSpec);
}

function locationHeaders(location) {
  return {
    Location: location,
    "Access-Control-Expose-Headers": "Location"
  };
}

export function resolveResponse({ route, routes, result }) {
  if (result.status >= 400) return result;

  const responses = route.operation?.responses ?? {};
  const declared = responses[String(result.status)];

  // If the spec declares 303 without the default success status, redirect after success.
  if (!declared && responses["303"]) {
    const location = findLocation(responses["303"], routes, result.data);
    if (location) {
      return { status: 303, headers: locationHeaders(location) };
    }
  }

  const location = findLocation(declared, routes, result.data);
  if (location) {
    return {
      ...result,
      headers: { ...result.headers, ...locationHeaders(location) }
    };
  }

  return result;
}

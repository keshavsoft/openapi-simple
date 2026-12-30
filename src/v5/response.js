const BODY_POINTER_PREFIX = "$response.body#/";
const PARAM_TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

function readBodyPointer(expression, data) {
  if (typeof expression !== "string") return expression;
  if (!expression.startsWith(BODY_POINTER_PREFIX)) return expression;
  if (!data || typeof data !== "object") return undefined;

  let current = data;
  for (const segment of expression.slice(BODY_POINTER_PREFIX.length).split("/")) {
    if (current == null || typeof current !== "object" || !(segment in current)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function buildLinkUrl(link, operations, data, apiRoot) {
  if (!link || typeof link.operationId !== "string") return null;

  const target = operations.find((op) => op.operationId === link.operationId);
  if (!target) return null;

  const params = link.parameters ?? {};
  const used = new Set();
  let missing = false;

  const pathname = target.path.replace(PARAM_TOKEN_PATTERN, (_, name) => {
    used.add(name);
    const value = readBodyPointer(params[name], data);
    if (value === undefined || value === null) {
      missing = true;
      return "";
    }
    return encodeURIComponent(String(value));
  });
  if (missing) return null;

  const query = new URLSearchParams();
  for (const [name, expression] of Object.entries(params)) {
    if (used.has(name)) continue;
    const value = readBodyPointer(expression, data);
    if (value !== undefined && value !== null) query.append(name, String(value));
  }

  const search = query.toString();
  return `${apiRoot}${pathname}${search ? `?${search}` : ""}`;
}

function locationFromLinks(responseSpec, operations, data, apiRoot) {
  const links = responseSpec?.links;
  if (!links || typeof links !== "object") return null;

  for (const link of Object.values(links)) {
    const location = buildLinkUrl(link, operations, data, apiRoot);
    if (location) return location;
  }
  return null;
}

function locationFromDefault(responseSpec) {
  const value = responseSpec?.headers?.Location?.schema?.default;
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

function findLocation(responseSpec, operations, data, apiRoot) {
  return locationFromLinks(responseSpec, operations, data, apiRoot)
    ?? locationFromDefault(responseSpec);
}

function locationHeaders(location) {
  return {
    Location: location,
    "Access-Control-Expose-Headers": "Location"
  };
}

export function resolveResponse({ operation, operations, result, apiRoot = "" }) {
  if (result.status >= 400) return result;

  const responses = operation?.responses ?? {};
  const declared = responses[String(result.status)];

  // Spec declares 303 without the default success status -> redirect after success.
  if (!declared && responses["303"]) {
    const location = findLocation(responses["303"], operations, result.data, apiRoot);
    if (location) return { status: 303, headers: locationHeaders(location) };
  }

  const location = findLocation(declared, operations, result.data, apiRoot);
  if (location) {
    return { ...result, headers: { ...result.headers, ...locationHeaders(location) } };
  }

  return result;
}

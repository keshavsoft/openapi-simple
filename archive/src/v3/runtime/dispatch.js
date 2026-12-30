import { methodHeaders, sendError, sendJson } from "./send.js";

function parseUrl(req) {
  try {
    return new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  } catch {
    return null;
  }
}

function normalizePath(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
}

function sendSpec(req, res, openapi) {
  const headers = methodHeaders("GET, OPTIONS");
  if (req.method === "OPTIONS") return sendJson(res, 204, undefined, headers);
  if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed" }, headers);
  return sendJson(res, 200, openapi, headers);
}

// Phase 2: filter endpoints by path -> find by method -> run endpoint.handle().
export function createDispatcher({ endpoints, openapi }) {
  return async (req, res) => {
    try {
      const url = parseUrl(req);
      if (!url) return sendJson(res, 400, { error: "Invalid request URL" });

      const pathname = normalizePath(url.pathname);
      if (pathname === "/openapi3.json") return sendSpec(req, res, openapi);

      // Step 1: filter by path (same path can have both GET and POST).
      const matches = endpoints.filter((endpoint) => endpoint.path === pathname);
      if (matches.length === 0) return sendJson(res, 404, { error: "Not found" });

      const allowed = [...new Set([...matches.map((item) => item.method), "OPTIONS"])].join(", ");
      const headers = methodHeaders(allowed);
      if (req.method === "OPTIONS") return sendJson(res, 204, undefined, headers);

      // Step 2: filter by HTTP method to get the single endpoint entry.
      const endpoint = matches.find((item) => item.method === req.method);
      if (!endpoint) return sendJson(res, 405, { error: "Method not allowed" }, headers);

      // Step 3: run that endpoint's pre-wired function.
      return await endpoint.handle(req, res, { query: url.searchParams });
    } catch (error) {
      return sendError(res, error);
    }
  };
}

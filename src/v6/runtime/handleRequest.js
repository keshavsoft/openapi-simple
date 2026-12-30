import { allowedMethodsFor } from "./execute.js";
import { readBody } from "./readBody.js";
import { methodHeaders, sendError, sendJson, sendNoContent } from "./send.js";

function hasValidEncoding(pathname) {
  try {
    return !decodeURIComponent(pathname).includes("\0");
  } catch {
    return false;
  }
}

export function createRequestHandler({ api, openapi, apiRoot = "" }) {
  const specPath = `${apiRoot}/openapi3.json`;

  return async (req, res, preParsedUrl) => {
    try {
      let url = preParsedUrl;
      if (!url) {
        try {
          url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
        } catch {
          return sendJson(res, 400, { error: "Invalid request URL" });
        }
      }

      if (!hasValidEncoding(url.pathname)) {
        return sendJson(res, 400, { error: "Invalid URL encoding" });
      }

      if (url.pathname === specPath || url.pathname === "/openapi3.json") {
        const headers = methodHeaders("GET, OPTIONS");
        if (req.method === "OPTIONS") return sendNoContent(res, 204, headers);
        if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed" }, headers);
        return sendJson(res, 200, openapi, headers);
      }

      if (req.method === "OPTIONS") {
        const allow = allowedMethodsFor(api, url.pathname);
        if (!allow) return sendJson(res, 404, { error: "Not found" });
        return sendNoContent(res, 204, methodHeaders(allow));
      }

      const hasBody = ["POST", "PUT", "PATCH"].includes(req.method);
      const operation = hasBody
        ? api.router.matchOperation({ method: req.method, path: url.pathname, headers: req.headers })
        : undefined;
      const body = hasBody ? await readBody(req, operation) : undefined;

      await api.handleRequest({
        method: req.method,
        path: url.pathname,
        query: url.search,
        body,
        headers: req.headers
      }, req, res);
    } catch (error) {
      if (!res.headersSent) return sendError(res, error);
      console.error(error);
      res.destroy();
    }
  };
}

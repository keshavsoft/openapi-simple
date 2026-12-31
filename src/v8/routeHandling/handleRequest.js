import { allowedMethodsFor } from "./execute.js";
import { readRawBody, processBody } from "../dataProcessing/index.js";
import { resolveMethod } from "../dataProcessing/method.js";
import { methodHeaders, sendError, sendJson, sendNoContent } from "./send.js";

function hasValidEncoding(pathname) {
  try {
    return !decodeURIComponent(pathname).includes("\0");
  } catch {
    return false;
  }
}

function matchOperation(api, method, pathname, headers) {
  return api.router.matchOperation({ method, path: pathname, headers });
}

export function createRequestHandler({ api, openapi, apiRoot = "", fileStorage, pendingUploads, maxBodyBytes }) {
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
      if (!hasValidEncoding(url.pathname)) return sendJson(res, 400, { error: "Invalid URL encoding" });

      if (url.pathname === specPath || url.pathname === "/openapi3.json") {
        const headers = methodHeaders("GET, OPTIONS");
        if (req.method === "OPTIONS") return sendNoContent(res, 204, headers);
        if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed" }, headers);
        return sendJson(res, 200, openapi, headers);
      }

      if (await fileStorage.serveIfUpload(req, res, url.pathname)) return;

      if (req.method === "OPTIONS") {
        const allow = allowedMethodsFor(api, url.pathname);
        if (!allow) return sendJson(res, 404, { error: "Not found" });
        return sendNoContent(res, 204, methodHeaders(allow));
      }

      const originalMethod = String(req.method || "GET").toUpperCase();
      const mayHaveBody = ["POST", "PUT", "PATCH"].includes(originalMethod);
      let effectiveMethod = originalMethod;
      let body;

      if (mayHaveBody) {
        const rawBody = await readRawBody(req, maxBodyBytes);
        // Chapter 2 (Pass 1): parse without an operation so a form _method override can be found.
        const initialParsed = processBody({ rawBody, headers: req.headers });
        const resolved = resolveMethod(originalMethod, initialParsed.body, req.headers["content-type"]);
        effectiveMethod = resolved.method;

        // Chapter 2 (Pass 2): re-parse with the effective OpenAPI operation so schema required fields apply.
        const operation = matchOperation(api, effectiveMethod, url.pathname, req.headers);
        const parsed = processBody({ rawBody, headers: req.headers, operation });
        body = parsed.body;
        if (body && typeof body === "object" && !Array.isArray(body)) delete body._method;

        // Chapter 3: stage uploaded files according to the chosen fileStorage mode ("disk" or "base64").
        // Actual disk writes wait until Chapter 4 dispatch() runs after AJV validation passes.
        if (parsed.files.length > 0) {
          const prepared = fileStorage.prepareFiles(parsed.files);
          body = { ...(body && typeof body === "object" && !Array.isArray(body) ? body : {}), ...prepared.fieldsWithFiles };
          if (prepared.persist || prepared.cleanup) pendingUploads.set(req, prepared);
        }
      }

      try {
        await api.handleRequest({
          method: effectiveMethod,
          path: url.pathname,
          query: url.search,
          body,
          headers: req.headers
        }, req, res);
      } finally {
        pendingUploads.delete(req);
      }
    } catch (error) {
      if (!res.headersSent) return sendError(res, error);
      console.error(error);
      res.destroy();
    }
  };
}

import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { OpenAPIBackend } from "openapi-backend";
import JsonFileStore from "json-file-operations-store";

import { buildBlueprint } from "./blueprint.js";
import { allowedMethodsFor, registerStoreHandlers } from "./methods.js";
import { readBody } from "./readBody.js";
import { methodHeaders, sendError, sendJson, sendNoContent } from "./send.js";

function parsePort(rawPort) {
  const value = rawPort === undefined || rawPort === "" ? 3005 : Number(rawPort);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new RangeError(`Invalid PORT "${rawPort}". Expected an integer between 0 and 65535.`);
  }
  return value;
}

function normalizeApiRoot(rawRoot = "") {
  if (!rawRoot || rawRoot === "/") return "";
  const withLead = rawRoot.startsWith("/") ? rawRoot : `/${rawRoot}`;
  return withLead.replace(/\/+$/, "");
}

function hasValidEncoding(pathname) {
  try {
    return !decodeURIComponent(pathname).includes("\0");
  } catch {
    return false;
  }
}

function createRequestHandler({ api, openapi, apiRoot }) {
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
      const matchedOperation = hasBody
        ? api.router.matchOperation({ method: req.method, path: url.pathname, headers: req.headers })
        : undefined;
      const body = hasBody ? await readBody(req, matchedOperation) : undefined;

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

export async function createApp({
  port = parsePort(process.env.PORT),
  host = process.env.HOST || undefined,
  dataRoot = path.resolve(process.cwd(), "data"),
  openapi,
  openapiPath = path.resolve(process.cwd(), "openapi3.json"),
  apiRoot = "",
  strict = true
} = {}) {
  const resolvedPort = parsePort(port);
  const resolvedDataRoot = path.resolve(process.cwd(), dataRoot);
  const resolvedApiRoot = normalizeApiRoot(apiRoot);
  await mkdir(resolvedDataRoot, { recursive: true });

  const rawOpenApi = openapi !== undefined
    ? openapi
    : JSON.parse(await readFile(path.resolve(process.cwd(), openapiPath), "utf8"));

  const api = new OpenAPIBackend({
    definition: structuredClone(rawOpenApi),
    apiRoot: resolvedApiRoot || undefined,
    strict
  });
  await api.init();

  const store = new JsonFileStore({ dataRoot: resolvedDataRoot });
  registerStoreHandlers({ api, store, apiRoot: resolvedApiRoot });

  const blueprint = buildBlueprint(api, rawOpenApi);
  const routes = blueprint.map((item) => ({ ...item, resourceName: item.resource }));
  const handleRequest = createRequestHandler({ api, openapi: rawOpenApi, apiRoot: resolvedApiRoot });
  const server = createServer((req, res) => handleRequest(req, res));

  return {
    server,
    handleRequest,
    api,
    blueprint,
    routes,
    store,
    openapi: rawOpenApi,
    port: resolvedPort,
    host,
    dataRoot: resolvedDataRoot
  };
}

export async function startServer(options = {}) {
  const app = await createApp(options);
  return new Promise((resolveStart, rejectStart) => {
    app.server.once("error", rejectStart);
    const onListening = () => {
      app.server.off("error", rejectStart);
      const address = app.server.address();
      const boundPort = typeof address === "object" && address ? address.port : app.port;
      const url = `http://${app.host || "localhost"}:${boundPort}`;
      console.log(`OpenAPI Simple V5 listening at ${url}`);
      console.log(`OpenAPI 3 spec at ${url}/openapi3.json`);
      resolveStart({ ...app, port: boundPort, url });
    };
    if (app.host) app.server.listen(app.port, app.host, onListening);
    else app.server.listen(app.port, onListening);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await startServer();
}

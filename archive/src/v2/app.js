import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import JsonFileStore from "json-file-operations-store";

import { buildRoutes, extractParams, findId, findPathMatches } from "./router.js";
import { resolveSchema, validateAgainstSchema } from "./validate.js";
import { resolveResponse } from "./response.js";
import get from "./methods/get.js";
import post from "./methods/post.js";
import put from "./methods/put.js";
import patch from "./methods/patch.js";
import deleteMethod from "./methods/delete.js";

const METHOD_HANDLERS = {
  GET: { handler: get, hasBody: false },
  POST: { handler: post, hasBody: true },
  PUT: { handler: put, hasBody: true },
  PATCH: { handler: patch, hasBody: true },
  DELETE: { handler: deleteMethod, hasBody: false }
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function parsePort(rawPort) {
  const value = rawPort === undefined || rawPort === "" ? 3005 : Number(rawPort);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new RangeError(`Invalid PORT "${rawPort}". Expected an integer between 0 and 65535.`);
  }
  return value;
}

async function readRequestBody(req, schema, resolveSchemaFn, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};

  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const resolved = resolveSchemaFn(schema);
    const required = new Set(resolved?.required ?? []);
    const body = {};
    for (const [key, value] of new URLSearchParams(raw)) {
      if (value === "" && !required.has(key)) continue;
      body[key] = value;
    }
    return body;
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON"), { status: 400 });
  }
}

function sendJson(res, status, data, extraHeaders = {}) {
  const headers = { ...CORS_HEADERS, ...extraHeaders };
  if (status === 204 || status === 304 || data === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data));
}

function methodHeaders(allowedMethods) {
  return {
    Allow: allowedMethods,
    "Access-Control-Allow-Methods": allowedMethods
  };
}

export async function createApp({
  port = parsePort(process.env.PORT),
  host = process.env.HOST || undefined,
  dataRoot = path.resolve(process.cwd(), "data"),
  openapi,
  openapiPath = path.resolve(process.cwd(), "openapi3.json")
} = {}) {
  const resolvedPort = parsePort(port);
  const resolvedDataRoot = path.resolve(process.cwd(), dataRoot);
  await mkdir(resolvedDataRoot, { recursive: true });

  const resolvedOpenApi = openapi !== undefined
    ? openapi
    : JSON.parse(await readFile(path.resolve(process.cwd(), openapiPath), "utf8"));
  const store = new JsonFileStore({ dataRoot: resolvedDataRoot });
  const routes = buildRoutes(resolvedOpenApi, store);

  const server = createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      } catch {
        return sendJson(res, 400, { error: "Invalid request URL" });
      }

      if (url.pathname === "/openapi3.json") {
        const headers = methodHeaders("GET, OPTIONS");
        if (req.method === "OPTIONS") return sendJson(res, 204, undefined, headers);
        if (req.method !== "GET") {
          return sendJson(res, 405, { error: "Method not allowed" }, headers);
        }
        return sendJson(res, 200, resolvedOpenApi, headers);
      }

      const pathMatches = findPathMatches(routes, url.pathname);
      if (pathMatches.length === 0) return sendJson(res, 404, { error: "Not found" });

      const allowedMethods = [...new Set([...pathMatches.map((item) => item.method), "OPTIONS"])].join(", ");
      const headers = methodHeaders(allowedMethods);
      if (req.method === "OPTIONS") return sendJson(res, 204, undefined, headers);

      const route = pathMatches.find((item) => item.method === req.method);
      if (!route) return sendJson(res, 405, { error: "Method not allowed" }, headers);

      const params = extractParams(route, url.pathname);
      const id = findId(route, params, url.searchParams);
      const entry = METHOD_HANDLERS[route.method];
      const content = route.operation?.requestBody?.content;
      const requestSchema = content?.["application/json"]?.schema
        ?? content?.["application/x-www-form-urlencoded"]?.schema;
      const body = entry.hasBody
        ? await readRequestBody(req, requestSchema, (schema) => resolveSchema(resolvedOpenApi, schema))
        : undefined;

      if (entry.hasBody && requestSchema) {
        const error = validateAgainstSchema(resolvedOpenApi, requestSchema, body);
        if (error) return sendJson(res, 400, { error });
      }

      const result = await entry.handler(route.resource, {
        req,
        body,
        params,
        id,
        query: url.searchParams
      });
      const response = resolveResponse({ route, routes, result });
      return sendJson(res, response.status, response.data, response.headers);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) {
        console.error(error);
        return sendJson(res, status, { error: "Internal server error" });
      }
      return sendJson(res, status, { error: error.message || "Bad request" });
    }
  });

  return { server, store, routes, openapi: resolvedOpenApi, port: resolvedPort, host, dataRoot: resolvedDataRoot };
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
      console.log(`OpenAPI Simple V2 listening at ${url}`);
      console.log(`OpenAPI 3 spec at ${url}/openapi3.json`);
      resolveStart({ ...app, port: boundPort, url });
    };
    if (app.host) {
      app.server.listen(app.port, app.host, onListening);
    } else {
      app.server.listen(app.port, onListening);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await startServer();
}

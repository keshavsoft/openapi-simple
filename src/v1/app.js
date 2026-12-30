import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import JsonFileStore from "json-file-operations-store";

import createOp from "./crud/create.js";
import readOp from "./crud/read.js";

const SAFE_RESOURCE_PATTERN = /^[a-zA-Z0-9_-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const METHOD_HANDLERS = {
  get: { handler: readOp, readBody: false, validateBody: false },
  post: { handler: createOp, readBody: true, validateBody: true }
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

function resolveSchemaRef(openapi, schema) {
  if (!schema || typeof schema !== "object") return undefined;
  if (typeof schema.$ref !== "string") return schema;
  const prefix = "#/components/schemas/";
  if (!schema.$ref.startsWith(prefix)) return undefined;
  return openapi.components?.schemas?.[schema.$ref.slice(prefix.length)];
}

function deriveResourceName(routePath, operation) {
  const fromTag = Array.isArray(operation?.tags) && typeof operation.tags[0] === "string"
    ? operation.tags[0].trim()
    : "";
  const segments = routePath.split("/").filter(Boolean);
  const resourceName = fromTag || (segments.length >= 2 ? segments.at(-2) : "");
  if (!resourceName || !SAFE_RESOURCE_PATTERN.test(resourceName)) {
    throw new Error(`Invalid resource name "${resourceName}" for OpenAPI path ${routePath}`);
  }
  return resourceName;
}

function buildRoutesFromOpenApi(openapi, store) {
  if (!openapi?.openapi?.startsWith("3.")) {
    throw new Error("Expected an OpenAPI 3.x document");
  }

  const routes = [];
  const boundResources = new Map();

  for (const [routePath, pathItem] of Object.entries(openapi.paths ?? {})) {
    for (const [rawMethod, operation] of Object.entries(pathItem ?? {})) {
      const method = rawMethod.toLowerCase();
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;

      const entry = METHOD_HANDLERS[method];
      if (!entry) {
        throw new Error(`HTTP method ${method.toUpperCase()} for ${routePath} is not enabled (only GET and POST)`);
      }

      const resourceName = deriveResourceName(routePath, operation);
      if (!boundResources.has(resourceName)) boundResources.set(resourceName, store.resource(resourceName));

      const rawRequestSchema = operation?.requestBody?.content?.["application/json"]?.schema;
      const requestSchema = entry.validateBody ? resolveSchemaRef(openapi, rawRequestSchema) : undefined;

      routes.push({
        method: method.toUpperCase(),
        path: routePath,
        operationId: operation?.operationId,
        resourceName,
        resource: boundResources.get(resourceName),
        readBody: entry.readBody,
        requestSchema,
        handler: entry.handler
      });
    }
  }

  return routes;
}

async function readJsonBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); }
  catch { throw Object.assign(new Error("Request body must be valid JSON"), { status: 400 }); }
}

function matchesPropertySchema(openapi, rawSchema, value, key) {
  const propSchema = resolveSchemaRef(openapi, rawSchema);
  if (!propSchema || typeof propSchema !== "object") return null;

  if (Array.isArray(propSchema.oneOf)) {
    const valid = propSchema.oneOf.some(branch => matchesPropertySchema(openapi, branch, value, key) === null);
    return valid ? null : `${key} does not match any allowed schema`;
  }
  if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(value)) {
    return `${key} must be one of: ${propSchema.enum.join(", ")}`;
  }
  if (propSchema.type === "string") {
    if (typeof value !== "string") return `${key} must be a string`;
    if (typeof propSchema.minLength === "number" && value.trim().length < propSchema.minLength) {
      return `${key} must be at least ${propSchema.minLength} characters`;
    }
    if (typeof propSchema.maxLength === "number" && value.length > propSchema.maxLength) {
      return `${key} must be at most ${propSchema.maxLength} characters`;
    }
    if (typeof propSchema.pattern === "string" && !new RegExp(propSchema.pattern).test(value)) {
      return `${key} format is invalid`;
    }
    if (propSchema.format === "email" && !EMAIL_PATTERN.test(value)) {
      return `${key} must be a valid email address`;
    }
  } else if (propSchema.type === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) return `${key} must be an integer`;
  } else if (propSchema.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return `${key} must be a number`;
  } else if (propSchema.type === "boolean") {
    if (typeof value !== "boolean") return `${key} must be a boolean`;
  } else if (propSchema.type === "array") {
    if (!Array.isArray(value)) return `${key} must be an array`;
  } else if (propSchema.type === "object") {
    return validateAgainstSchema(openapi, propSchema, value);
  }
  return null;
}

function validateAgainstSchema(openapi, schema, body) {
  const resolved = resolveSchemaRef(openapi, schema);
  if (!resolved || typeof resolved !== "object" || resolved.type !== "object") return null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Request body must be a JSON object";
  }

  const properties = resolved.properties ?? {};
  for (const key of resolved.required ?? []) {
    if (body[key] === undefined || body[key] === null) return `${key} is required`;
  }
  for (const [key, propSchema] of Object.entries(properties)) {
    if (!(key in body) || body[key] === undefined) continue;
    const error = matchesPropertySchema(openapi, propSchema, body[key], key);
    if (error) return error;
  }
  if (resolved.additionalProperties === false) {
    const unknownKey = Object.keys(body).find(key => !(key in properties));
    if (unknownKey) return `Unexpected property "${unknownKey}"`;
  }
  return null;
}

function sendJson(res, status, data, extraHeaders = {}) {
  if (status === 204 || data === undefined) {
    res.writeHead(status === 204 ? 204 : status, { ...CORS_HEADERS, ...extraHeaders });
    res.end();
    return;
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...CORS_HEADERS,
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function findPathMatches(routes, pathname) {
  const exact = routes.filter(item => item.path === pathname);
  if (exact.length > 0) return exact;
  if (pathname.length > 1 && pathname.endsWith("/")) {
    const trimmed = pathname.replace(/\/+$/, "") || "/";
    return routes.filter(item => item.path === trimmed);
  }
  return [];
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
  const routes = buildRoutesFromOpenApi(resolvedOpenApi, store);

  const server = createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      } catch {
        return sendJson(res, 400, { error: "Invalid request URL" });
      }

      if (url.pathname === "/openapi3.json") {
        if (req.method === "OPTIONS") {
          return sendJson(res, 204, undefined, {
            Allow: "GET, OPTIONS",
            "Access-Control-Allow-Methods": "GET, OPTIONS"
          });
        }
        if (req.method !== "GET") {
          return sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, OPTIONS" });
        }
        return sendJson(res, 200, resolvedOpenApi);
      }

      const pathMatches = findPathMatches(routes, url.pathname);
      if (pathMatches.length === 0) return sendJson(res, 404, { error: "Not found" });

      const allowedMethods = [...new Set([...pathMatches.map(item => item.method), "OPTIONS"])].join(", ");
      if (req.method === "OPTIONS") {
        return sendJson(res, 204, undefined, {
          Allow: allowedMethods,
          "Access-Control-Allow-Methods": allowedMethods
        });
      }

      const route = pathMatches.find(item => item.method === req.method);
      if (!route) {
        return sendJson(res, 405, { error: "Method not allowed" }, { Allow: allowedMethods });
      }

      const body = route.readBody ? await readJsonBody(req) : undefined;
      if (route.requestSchema) {
        const error = validateAgainstSchema(resolvedOpenApi, route.requestSchema, body);
        if (error) return sendJson(res, 400, { error });
      }

      const result = await route.handler(route.resource, { req, body, query: url.searchParams });
      return sendJson(res, result.status, result.data);
    } catch (error) {
      const status = typeof error.status === "number" ? error.status : 500;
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
      console.log(`OpenAPI 3 API listening at ${url}`);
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

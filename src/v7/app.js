import { readFile } from "node:fs/promises";
import path from "node:path";
import { OpenAPIBackend } from "openapi-backend";
import JsonFileStore from "json-file-operations-store";

import { registerStoreHandlers } from "./setup/register.js";
import { createFileStorage } from "./fileStorage/index.js";
import { createRequestHandler } from "./routeHandling/handleRequest.js";

function normalizeRoot(raw = "") {
  if (!raw || raw === "/") return "";
  return `/${raw.replace(/^\/+|\/+$/g, "")}`;
}

export async function createApp({
  dataRoot = path.resolve(process.cwd(), "data"),
  openapi,
  openapiPath = path.resolve(process.cwd(), "openapi3.json"),
  apiRoot = "",
  strict = true,
  fileStorage = "disk",
  maxBodyBytes
} = {}) {
  const resolvedDataRoot = path.resolve(process.cwd(), dataRoot);
  const resolvedApiRoot = normalizeRoot(apiRoot);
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
  const storage = createFileStorage({ mode: fileStorage, dataRoot: resolvedDataRoot, apiRoot: resolvedApiRoot });
  const pendingUploads = new WeakMap();

  // Chapter 1: startup — attach CRUD + staged upload persistence to every OpenAPI operation.
  const routes = registerStoreHandlers({ api, store, apiRoot: resolvedApiRoot, pendingUploads });

  // Chapters 2–4: per request — parse data & _method, stage files, route & respond.
  const handleRequest = createRequestHandler({
    api,
    openapi: rawOpenApi,
    apiRoot: resolvedApiRoot,
    fileStorage: storage,
    pendingUploads,
    maxBodyBytes
  });

  return { handleRequest, routes };
}

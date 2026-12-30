import { readFile } from "node:fs/promises";
import path from "node:path";
import { OpenAPIBackend } from "openapi-backend";
import JsonFileStore from "json-file-operations-store";

import { registerStoreHandlers } from "./setup/register.js";
import { createRequestHandler } from "./runtime/handleRequest.js";

function normalizeRoot(raw = "") {
  if (!raw || raw === "/") return "";
  return `/${raw.replace(/^\/+|\/+$/g, "")}`;
}

export async function createApp({
  dataRoot = path.resolve(process.cwd(), "data"),
  openapi,
  openapiPath = path.resolve(process.cwd(), "openapi3.json"),
  apiRoot = "",
  strict = true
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
  const routes = registerStoreHandlers({ api, store, apiRoot: resolvedApiRoot });
  const handleRequest = createRequestHandler({ api, openapi: rawOpenApi, apiRoot: resolvedApiRoot });

  return { handleRequest, routes };
}

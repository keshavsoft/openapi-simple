import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import JsonFileStore from "json-file-operations-store";

import { loadSpec } from "./build/loadSpec.js";
import { buildEndpoints } from "./build/index.js";
import { createDispatcher } from "./runtime/dispatch.js";

function parsePort(rawPort) {
  const value = rawPort === undefined || rawPort === "" ? 3005 : Number(rawPort);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new RangeError(`Invalid PORT "${rawPort}". Expected an integer between 0 and 65535.`);
  }
  return value;
}

// Phase 1 (build):   openapi3.json + store  ->  flat array `endpoints` [{ path, method, handle, ... }]
// Phase 2 (runtime): incoming HTTP request  ->  filter by path -> find by method -> call handle()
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

  const resolvedOpenApi = await loadSpec({ openapi, openapiPath });
  const store = new JsonFileStore({ dataRoot: resolvedDataRoot });
  const endpoints = buildEndpoints(resolvedOpenApi, store);
  const server = createServer(createDispatcher({ endpoints, openapi: resolvedOpenApi }));

  return {
    server,
    endpoints,
    routes: endpoints,
    store,
    openapi: resolvedOpenApi,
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
      console.log(`OpenAPI Simple V3 listening at ${url}`);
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

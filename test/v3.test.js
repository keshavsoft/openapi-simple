import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createAppV3Default, { createApp as createAppV3, startServer as startServerV3 } from "../src/v3/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const v1SpecPath = path.join(projectRoot, "openapi3.json");

async function startV3TestServer(options = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v3-test-"));
  const { server, endpoints, routes, store, openapi } = await createAppV3({
    port: 0,
    host: "127.0.0.1",
    dataRoot,
    openapiPath: v1SpecPath,
    ...options
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await rm(dataRoot, { recursive: true, force: true });
  };
  return { baseUrl, dataRoot, endpoints, routes, store, openapi, close };
}

test("v3 step 1 exposes a flat endpoints array for GET and POST only", async () => {
  assert.equal(createAppV3Default, createAppV3);
  assert.equal(typeof startServerV3, "function");

  const { baseUrl, dataRoot, endpoints, routes, close } = await startV3TestServer();
  try {
    assert.equal(endpoints, routes);
    assert.equal(Array.isArray(endpoints), true);
    assert.equal(endpoints.length, 2);
    assert.ok(endpoints.every((e) => typeof e.path === "string" && typeof e.method === "string" && typeof e.handle === "function"));

    assert.deepEqual(await (await fetch(`${baseUrl}/api/v1/patients/show`)).json(), []);

    const createRes = await fetch(`${baseUrl}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar", mobileNumber: "9876543210" })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const byId = await fetch(`${baseUrl}/api/v1/patients/show?id=${created.id}`);
    assert.equal(byId.status, 200);
    assert.equal((await byId.json()).patientName, "Ravi Kumar");

    if (created.id === 1) {
      assert.equal((await fetch(`${baseUrl}/api/v1/patients/show?id=01`)).status, 404);
    }

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/show?id=999999`)).status, 404);

    const stored = JSON.parse(await readFile(path.join(dataRoot, "patients.json"), "utf8"));
    assert.equal(stored.length, 1);
  } finally {
    await close();
  }
});

test("v3 filters same path by HTTP method, returns Allow on 405, and validates body", async () => {
  const sharedPathSpec = {
    openapi: "3.0.3",
    info: { title: "Shared Path API", version: "3.0.0" },
    paths: {
      "/api/v1/items": {
        get: { tags: ["items"], responses: { "200": { description: "ok" } } },
        post: {
          tags: ["items"],
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name"],
                  properties: { name: { type: "string", minLength: 1 } },
                  additionalProperties: false
                }
              }
            }
          },
          responses: { "201": { description: "created" } }
        }
      }
    }
  };

  const { baseUrl, endpoints, close } = await startV3TestServer({ openapi: sharedPathSpec });
  try {
    assert.equal(endpoints.length, 2);

    const options = await fetch(`${baseUrl}/api/v1/items`, { method: "OPTIONS" });
    assert.equal(options.status, 204);
    assert.equal(options.headers.get("allow"), "GET, POST, OPTIONS");

    const del = await fetch(`${baseUrl}/api/v1/items`, { method: "DELETE" });
    assert.equal(del.status, 405);
    assert.equal(del.headers.get("allow"), "GET, POST, OPTIONS");

    assert.equal((await fetch(`${baseUrl}/api/v1/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "  " })
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Item 1" })
    })).status, 201);

    assert.equal((await (await fetch(`${baseUrl}/api/v1/items`)).json()).length, 1);
    assert.equal((await fetch(`${baseUrl}/api/v1/unknown`)).status, 404);
  } finally {
    await close();
  }
});

test("v3 step 1 rejects path params and methods other than GET or POST", async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v3-reject-"));
  try {
    await assert.rejects(
      () => createAppV3({
        port: 0,
        dataRoot,
        openapi: {
          openapi: "3.0.3",
          info: { title: "Param Spec", version: "1.0.0" },
          paths: { "/api/v1/patients/{id}": { get: { tags: ["patients"] } } }
        }
      }),
      /Path params .* not enabled/
    );

    await assert.rejects(
      () => createAppV3({
        port: 0,
        dataRoot,
        openapi: {
          openapi: "3.0.3",
          info: { title: "Delete Spec", version: "1.0.0" },
          paths: { "/api/v1/patients/delete": { delete: { tags: ["patients"] } } }
        }
      }),
      /HTTP method DELETE .* not enabled/
    );
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
});

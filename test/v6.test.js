import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createAppV6Default, { createApp as createAppV6 } from "../src/v6/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const v4SpecPath = path.join(projectRoot, "examples", "openapi3.v4.json");
const v2SpecPath = path.join(projectRoot, "examples", "openapi3.v2.json");

async function startV6TestServer(options = {}) {
  const tempParent = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v6-"));
  const dataRoot = path.join(tempParent, "nested-data");
  const app = await createAppV6({
    dataRoot,
    openapiPath: v4SpecPath,
    ...options
  });
  const server = createServer((req, res) => app.handleRequest(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await rm(tempParent, { recursive: true, force: true });
  };
  return { ...app, server, baseUrl, dataRoot, close };
}

test("v6 skips eager mkdir, omits blueprint wrapper, and runs full action CRUD (?id=)", async () => {
  assert.equal(createAppV6Default, createAppV6);

  const { baseUrl, dataRoot, routes, blueprint, close } = await startV6TestServer();
  try {
    assert.equal(blueprint, undefined);
    assert.equal(routes.length, 4);
    assert.equal(existsSync(dataRoot), false);

    // Reading before any write returns [] without creating dataRoot.
    assert.deepEqual(await (await fetch(`${baseUrl}/api/v1/appointments/show`)).json(), []);
    assert.equal(existsSync(dataRoot), false);

    // First write creates dataRoot automatically via json-file-operations-store.
    const createRes = await fetch(`${baseUrl}/api/v1/appointments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-31", patientName: "Ravi", mobile: "9876543210" })
    });
    assert.equal(createRes.status, 201);
    assert.equal(existsSync(dataRoot), true);
    const created = await createRes.json();

    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/show?id=${created.id}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/show?id=01`)).status, 404);

    const patchRes = await fetch(`${baseUrl}/api/v1/appointments/update?id=${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Updated" })
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).mobile, "9876543210");

    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/delete?id=${created.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/delete?id=${created.id}`, { method: "DELETE" })).status, 404);
    assert.deepEqual(JSON.parse(await readFile(path.join(dataRoot, "appointments.json"), "utf8")), []);
  } finally {
    await close();
  }
});

test("v6 supports REST /{id}, AJV validation, form-urlencoded, 303 redirect, Allow, 413, and bad encoding", async () => {
  const { baseUrl, close } = await startV6TestServer({ openapiPath: v2SpecPath });
  try {
    const created = await (await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera", mobileNumber: "9876543210" })
    })).json();

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Missing Mobile" })
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera Devi", mobileNumber: "9988776655" })
    })).status, 200);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera D." })
    })).status, 200);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "A".repeat(1024 * 1024 + 10), mobileNumber: "9876543210" })
    })).status, 413);

    const opts = await fetch(`${baseUrl}/api/v1/patients`, { method: "OPTIONS" });
    assert.equal(opts.status, 204);
    assert.equal(opts.headers.get("allow"), "GET, POST, OPTIONS");

    const badEncoding = await new Promise((resolve, reject) => {
      const req = httpRequest(`${baseUrl}/`, { path: "/api/v1/patients/%E0%A4%A" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(badEncoding, 400);
  } finally {
    await close();
  }
});

test("v6 supports form-urlencoded, 201 + Location links, and safe 303 redirect", async () => {
  const schema = {
    type: "object",
    required: ["patientName"],
    properties: {
      patientName: { type: "string", minLength: 1 },
      mobile: { type: "string", minLength: 7 }
    },
    additionalProperties: false
  };
  const spec = {
    openapi: "3.0.3",
    info: { title: "V6 Form & Links", version: "6.0.0" },
    paths: {
      "/api/v1/patients": {
        post: {
          operationId: "createPatient",
          tags: ["patients"],
          requestBody: {
            content: {
              "application/json": { schema },
              "application/x-www-form-urlencoded": { schema }
            }
          },
          responses: {
            "201": {
              description: "created",
              links: { Show: { operationId: "getPatient", parameters: { id: "$response.body#/id" } } }
            }
          }
        }
      },
      "/api/v1/patients/form": {
        post: {
          operationId: "createFromForm",
          tags: ["patients"],
          requestBody: { content: { "application/x-www-form-urlencoded": { schema } } },
          responses: {
            "303": {
              description: "redirect",
              headers: { Location: { schema: { type: "string", default: "/bookings/v7/show/index.html" } } }
            }
          }
        }
      },
      "/api/v1/patients/{id}": {
        get: {
          operationId: "getPatient",
          tags: ["patients"],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "ok" } }
        }
      }
    }
  };

  const { baseUrl, close } = await startV6TestServer({ openapi: spec });
  try {
    const jsonRes = await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi" })
    });
    assert.equal(jsonRes.status, 201);
    const created = await jsonRes.json();
    assert.equal(jsonRes.headers.get("location"), `/api/v1/patients/${created.id}`);

    const formRes = await fetch(`${baseUrl}/api/v1/patients/form`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ patientName: "Form Ravi", mobile: "" }),
      redirect: "manual"
    });
    assert.equal(formRes.status, 303);
    assert.equal(formRes.headers.get("location"), "/bookings/v7/show/index.html");
  } finally {
    await close();
  }
});

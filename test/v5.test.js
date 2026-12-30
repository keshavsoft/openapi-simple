import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createAppV5Default, { createApp as createAppV5, exportBlueprint as exportBlueprintV5, startServer as startServerV5 } from "../src/v5/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const v4SpecPath = path.join(projectRoot, "examples", "openapi3.v4.json");
const v2SpecPath = path.join(projectRoot, "examples", "openapi3.v2.json");

async function startV5TestServer(options = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v5-test-"));
  const app = await createAppV5({
    port: 0,
    host: "127.0.0.1",
    dataRoot,
    openapiPath: v4SpecPath,
    ...options
  });
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const close = async () => {
    app.server.closeAllConnections?.();
    await new Promise((resolve) => app.server.close(resolve));
    await rm(dataRoot, { recursive: true, force: true });
  };
  return { ...app, baseUrl, close };
}

test("v5 exposes a JSON-safe blueprint and handles full CRUD via action paths (?id=)", async () => {
  assert.equal(createAppV5Default, createAppV5);
  assert.equal(typeof startServerV5, "function");
  assert.equal(typeof exportBlueprintV5, "function");

  const { baseUrl, blueprint, routes, dataRoot, close } = await startV5TestServer();
  try {
    assert.deepEqual(blueprint, JSON.parse(JSON.stringify(blueprint)));
    assert.equal(blueprint.length, 4);
    assert.equal(routes.length, 4);
    assert.ok(routes.every((r) => r.resourceName === "appointments"));

    assert.equal((await fetch(`${baseUrl}/openapi3.json`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/show`, { method: "DELETE" })).status, 405);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/appointments/show`, { method: "OPTIONS" })).headers.get("allow"),
      "GET, OPTIONS"
    );

    const createdRes = await fetch(`${baseUrl}/api/v1/appointments/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-31", patientName: "Ravi", mobile: "9876543210" })
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();

    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/show?id=${created.id}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/show?id=01`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/update`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "No ID" })
    })).status, 400);

    const patchedRes = await fetch(`${baseUrl}/api/v1/appointments/update?id=${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Updated" })
    });
    assert.equal(patchedRes.status, 200);
    const patched = await patchedRes.json();
    assert.equal(patched.patientName, "Ravi Updated");
    assert.equal(patched.mobile, "9876543210");

    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/delete`, { method: "DELETE" })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/delete?id=${created.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(`${baseUrl}/api/v1/appointments/delete?id=${created.id}`, { method: "DELETE" })).status, 404);
    assert.deepEqual(JSON.parse(await readFile(path.join(dataRoot, "appointments.json"), "utf8")), []);
  } finally {
    await close();
  }
});

test("v5 supports REST /{id} CRUD, AJV validation, bad encoding, 413, and concurrent POST writes", async () => {
  const { baseUrl, close } = await startV5TestServer({ openapiPath: v2SpecPath });
  try {
    const created = await (await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera", mobileNumber: "9876543210" })
    })).json();

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`)).status, 200);

    const badPut = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Missing Mobile" })
    });
    assert.equal(badPut.status, 400);
    assert.ok(Array.isArray((await badPut.json()).details));

    const putRes = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera Devi", mobileNumber: "9988776655" })
    });
    assert.equal(putRes.status, 200);
    assert.equal((await putRes.json()).patientName, "Meera Devi");

    const patchRes = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera D." })
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).mobileNumber, "9988776655");

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, { method: "DELETE" })).status, 404);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad"
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "A".repeat(1024 * 1024 + 10), mobileNumber: "9876543210" })
    })).status, 413);

    const badEncoding = await new Promise((resolve, reject) => {
      const req = httpRequest(`${baseUrl}/`, { path: "/api/v1/patients/%E0%A4%A" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(badEncoding, 400);

    const parallel = await Promise.all(
      Array.from({ length: 10 }, (_, i) => fetch(`${baseUrl}/api/v1/patients`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientName: `P${i}`, mobileNumber: `987654321${i}` })
      }))
    );
    assert.ok(parallel.every((res) => res.status === 201));
    assert.equal((await (await fetch(`${baseUrl}/api/v1/patients`)).json()).length, 10);
  } finally {
    await close();
  }
});

test("v5 handles form-urlencoded, 201 + Location links, 303 redirect, apiRoot, and unsafe tag rejection", async () => {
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
    info: { title: "V5 Links & Form API", version: "5.0.0" },
    paths: {
      "/api/v1/patients": {
        get: { operationId: "listPatients", tags: ["patients"], responses: { "200": { description: "ok" } } },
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
      "/api/v1/patients/create-and-redirect": {
        post: {
          operationId: "createAndRedirect",
          tags: ["patients"],
          requestBody: {
            content: { "application/x-www-form-urlencoded": { schema } }
          },
          responses: {
            "303": {
              description: "redirect to show page",
              headers: { Location: { schema: { type: "string", default: "/bookings/v7/show/index.html" } } }
            }
          }
        }
      },
      "/api/v1/patients/unsafe-redirect": {
        post: {
          operationId: "unsafeRedirect",
          tags: ["patients"],
          responses: {
            "303": {
              description: "unsafe target",
              headers: { Location: { schema: { type: "string", default: "//evil.example/x" } } }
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

  const { baseUrl, close } = await startV5TestServer({ openapi: spec, apiRoot: "/nested" });
  try {
    const jsonCreate = await fetch(`${baseUrl}/nested/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi" })
    });
    assert.equal(jsonCreate.status, 201);
    const created = await jsonCreate.json();
    assert.equal(jsonCreate.headers.get("location"), `/nested/api/v1/patients/${created.id}`);
    assert.equal(jsonCreate.headers.get("access-control-expose-headers"), "Location");

    const formCreate = await fetch(`${baseUrl}/nested/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ patientName: "Form Ravi", mobile: "" })
    });
    assert.equal(formCreate.status, 201);
    assert.equal("mobile" in (await formCreate.json()), false);

    const formRedirect = await fetch(`${baseUrl}/nested/api/v1/patients/create-and-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ patientName: "Redirected", mobile: "" }),
      redirect: "manual"
    });
    assert.equal(formRedirect.status, 303);
    assert.equal(formRedirect.headers.get("location"), "/bookings/v7/show/index.html");

    const unsafe = await fetch(`${baseUrl}/nested/api/v1/patients/unsafe-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
      redirect: "manual"
    });
    assert.equal(unsafe.status, 201);
    assert.equal(unsafe.headers.get("location"), null);

    const dataRoot = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v5-unsafe-"));
    try {
      await assert.rejects(
        () => createAppV5({
          port: 0,
          dataRoot,
          openapi: {
            openapi: "3.0.3",
            info: { title: "Bad Tag", version: "1.0.0" },
            paths: {
              "/api/v1/bad": {
                get: { operationId: "bad", tags: ["../secrets"], responses: { "200": { description: "ok" } } }
              }
            }
          }
        }),
        /Invalid resource name/
      );
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  } finally {
    await close();
  }
});

test("v5 exportBlueprint pulls JSON-safe blueprint without starting a server", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v5-blueprint-"));
  try {
    const outputPath = path.join(tempDir, "blueprint.json");
    const result = await exportBlueprintV5({ openapiPath: v4SpecPath, outputPath });

    assert.equal(result.outputPath, outputPath);
    assert.equal(result.blueprint.length, 4);
    assert.deepEqual(
      result.blueprint.map((item) => [item.method, item.path, item.handler]),
      [
        ["GET", "/api/v1/appointments/show", "get"],
        ["POST", "/api/v1/appointments/create", "post"],
        ["PATCH", "/api/v1/appointments/update", "patch"],
        ["DELETE", "/api/v1/appointments/delete", "delete"]
      ]
    );
    const written = JSON.parse(await readFile(outputPath, "utf8"));
    assert.deepEqual(written, result.blueprint);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

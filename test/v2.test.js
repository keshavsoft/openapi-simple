import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createAppV2Default, { createApp as createAppV2, startServer as startServerV2 } from "../src/v2/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exampleSpecPath = path.join(projectRoot, "examples", "openapi3.v2.json");

async function startV2TestServer(options = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v2-test-"));
  const { server, routes, store, openapi } = await createAppV2({
    port: 0,
    host: "127.0.0.1",
    dataRoot,
    openapiPath: exampleSpecPath,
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
  return { baseUrl, dataRoot, routes, store, openapi, close };
}

test("v2 supports full CRUD through json-file-operations-store", async () => {
  assert.equal(createAppV2Default, createAppV2);
  assert.equal(typeof startServerV2, "function");

  const { baseUrl, dataRoot, close } = await startV2TestServer();
  try {
    const empty = await fetch(`${baseUrl}/api/v1/patients`);
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), []);

    const createRes = await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar", mobileNumber: "9876543210" })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.patientName, "Ravi Kumar");
    assert.ok(created.id !== undefined);

    const getById = await fetch(`${baseUrl}/api/v1/patients/${created.id}`);
    assert.equal(getById.status, 200);
    assert.equal((await getById.json()).mobileNumber, "9876543210");

    // Leading zeros must not alias numeric ID 1.
    if (created.id === 1) {
      assert.equal((await fetch(`${baseUrl}/api/v1/patients/01`)).status, 404);
    }

    const patchRes = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi K." })
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.id, created.id);
    assert.equal(patched.patientName, "Ravi K.");
    assert.equal(patched.mobileNumber, "9876543210");

    const putRes = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera", mobileNumber: "9988776655" })
    });
    assert.equal(putRes.status, 200);
    const replaced = await putRes.json();
    assert.equal(replaced.id, created.id);
    assert.equal(replaced.patientName, "Meera");
    assert.equal(replaced.mobileNumber, "9988776655");

    const deleteRes = await fetch(`${baseUrl}/api/v1/patients/${created.id}`, { method: "DELETE" });
    assert.equal(deleteRes.status, 204);
    assert.equal(await deleteRes.text(), "");

    const stored = JSON.parse(await readFile(path.join(dataRoot, "patients.json"), "utf8"));
    assert.deepEqual(stored, []);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, { method: "DELETE" })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ghost" })
    })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ghost", mobileNumber: "9988776655" })
    })).status, 404);
  } finally {
    await close();
  }
});

test("v2 handles route-scoped OPTIONS, Allow on 405, invalid URL/encoding, and spec endpoint", async () => {
  const { baseUrl, close } = await startV2TestServer();
  try {
    const specOptions = await fetch(`${baseUrl}/openapi3.json`, { method: "OPTIONS" });
    assert.equal(specOptions.status, 204);
    assert.equal(specOptions.headers.get("allow"), "GET, OPTIONS");
    assert.equal(specOptions.headers.get("access-control-allow-methods"), "GET, OPTIONS");

    const specPost = await fetch(`${baseUrl}/openapi3.json`, { method: "POST" });
    assert.equal(specPost.status, 405);
    assert.equal(specPost.headers.get("allow"), "GET, OPTIONS");

    const unknownOptions = await fetch(`${baseUrl}/api/v1/unknown`, { method: "OPTIONS" });
    assert.equal(unknownOptions.status, 404);

    const collectionOptions = await fetch(`${baseUrl}/api/v1/patients`, { method: "OPTIONS" });
    assert.equal(collectionOptions.status, 204);
    assert.equal(collectionOptions.headers.get("allow"), "GET, POST, OPTIONS");

    const deleteCollection = await fetch(`${baseUrl}/api/v1/patients`, { method: "DELETE" });
    assert.equal(deleteCollection.status, 405);
    assert.equal(deleteCollection.headers.get("allow"), "GET, POST, OPTIONS");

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

test("v2 validates arrays, trimmed strings, email, oneOf, nested objects, and rejects null objects", async () => {
  const richSpec = {
    openapi: "3.0.3",
    info: { title: "Rich API", version: "2.0.0" },
    paths: {
      "/api/v1/clinics/{clinicId}/records": {
        post: {
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "tags"],
                  properties: {
                    name: { type: "string", minLength: 2 },
                    email: { type: "string", format: "email" },
                    tags: { type: "array" },
                    score: { oneOf: [{ type: "integer" }, { type: "string", enum: ["na"] }] },
                    meta: { type: "object", properties: { active: { type: "boolean" } } }
                  }
                }
              }
            }
          },
          responses: { "201": { description: "ok" } }
        },
        get: {
          responses: { "200": { description: "ok" } }
        }
      },
      "/api/v1/clinics/{clinicId}/records/{id}": {
        get: { responses: { "200": { description: "ok" } } },
        delete: { responses: { "204": { description: "deleted" } } }
      },
      "/api/v1/clinics/{clinicId}/records/summary": {
        get: { tags: ["records"], responses: { "200": { description: "summary" } } }
      }
    }
  };

  const { baseUrl, dataRoot, routes, close } = await startV2TestServer({ openapi: richSpec });
  try {
    // Untagged path must resolve to "records", not "api".
    assert.ok(routes.every((route) => route.resourceName === "records"));

    // Static segment /summary must beat /{id} (Allow must be GET, OPTIONS, not GET, DELETE, OPTIONS).
    const summaryRes = await fetch(`${baseUrl}/api/v1/clinics/c1/records/summary`);
    assert.equal(summaryRes.status, 200);
    assert.deepEqual(await summaryRes.json(), []);

    const summaryOptions = await fetch(`${baseUrl}/api/v1/clinics/c1/records/summary`, { method: "OPTIONS" });
    assert.equal(summaryOptions.status, 204);
    assert.equal(summaryOptions.headers.get("allow"), "GET, OPTIONS");

    // Whitespace-only string fails trimmed minLength.
    assert.equal((await fetch(`${baseUrl}/api/v1/clinics/c1/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "   ", tags: ["a"] })
    })).status, 400);

    // Invalid email fails.
    assert.equal((await fetch(`${baseUrl}/api/v1/clinics/c1/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alpha", email: "not-an-email", tags: ["a"] })
    })).status, 400);

    // Null nested object fails.
    assert.equal((await fetch(`${baseUrl}/api/v1/clinics/c1/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alpha", tags: ["a"], meta: null })
    })).status, 400);

    // Valid array + email + oneOf + nested object succeeds.
    const createdRes = await fetch(`${baseUrl}/api/v1/clinics/c1/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alpha", email: "a@b.com", tags: ["vip"], score: "na", meta: { active: true } })
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();

    // Nested route uses {id}, not {clinicId}.
    const getById = await fetch(`${baseUrl}/api/v1/clinics/c1/records/${created.id}`);
    assert.equal(getById.status, 200);
    assert.equal((await getById.json()).id, created.id);

    const delRes = await fetch(`${baseUrl}/api/v1/clinics/c1/records/${created.id}`, { method: "DELETE" });
    assert.equal(delRes.status, 204);

    const stored = JSON.parse(await readFile(path.join(dataRoot, "records.json"), "utf8"));
    assert.deepEqual(stored, []);
  } finally {
    await close();
  }
});

test("v2 safely serializes concurrent writes via store queue", async () => {
  const { baseUrl, close } = await startV2TestServer();
  try {
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => fetch(`${baseUrl}/api/v1/patients`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientName: `Patient ${i}`, mobileNumber: `987654321${i}` })
      }))
    );
    assert.ok(responses.every((res) => res.status === 201));

    const all = await (await fetch(`${baseUrl}/api/v1/patients`)).json();
    assert.equal(all.length, 10);
  } finally {
    await close();
  }
});

test("v2 response step supports 201 + Location and 303 redirect via OpenAPI links", async () => {
  const patientSchema = {
    type: "object",
    required: ["patientName"],
    properties: {
      patientName: { type: "string", minLength: 1 }
    },
    additionalProperties: false
  };

  const spec = {
    openapi: "3.0.3",
    info: { title: "Patients Links API", version: "2.0.0" },
    paths: {
      "/api/v1/patients": {
        get: {
          operationId: "listPatients",
          tags: ["patients"],
          responses: { "200": { description: "ok" } }
        },
        post: {
          operationId: "createPatient",
          tags: ["patients"],
          requestBody: { content: { "application/json": { schema: patientSchema } } },
          responses: {
            "201": {
              description: "created",
              links: {
                ShowPatient: {
                  operationId: "getPatient",
                  parameters: { id: "$response.body#/id" }
                }
              }
            }
          }
        }
      },
      "/api/v1/patients/create-and-redirect": {
        post: {
          operationId: "createAndRedirect",
          tags: ["patients"],
          requestBody: { content: { "application/json": { schema: patientSchema } } },
          responses: {
            "303": {
              description: "redirect to created patient",
              links: {
                ShowPatient: {
                  operationId: "getPatient",
                  parameters: { id: "$response.body#/id" }
                }
              }
            }
          }
        }
      },
      "/api/v1/patients/create-to-query": {
        post: {
          operationId: "createToQuery",
          tags: ["patients"],
          requestBody: { content: { "application/json": { schema: patientSchema } } },
          responses: {
            "303": {
              description: "redirect to query show endpoint",
              links: {
                ShowByQuery: {
                  operationId: "listPatients",
                  parameters: { id: "$response.body#/id" }
                }
              }
            }
          }
        }
      },
      "/api/v1/patients/{id}": {
        get: {
          operationId: "getPatient",
          tags: ["patients"],
          responses: { "200": { description: "ok" }, "404": { description: "missing" } }
        },
        patch: {
          operationId: "patchPatient",
          tags: ["patients"],
          requestBody: { content: { "application/json": { schema: patientSchema } } },
          responses: {
            "303": {
              description: "redirect to updated patient",
              links: {
                ShowPatient: {
                  operationId: "getPatient",
                  parameters: { id: "$response.body#/id" }
                }
              }
            },
            "404": { description: "missing" }
          }
        },
        delete: {
          operationId: "deletePatient",
          tags: ["patients"],
          responses: {
            "303": {
              description: "redirect to list",
              links: {
                ListPatients: { operationId: "listPatients" }
              }
            },
            "404": { description: "missing" }
          }
        }
      }
    }
  };

  const { baseUrl, close } = await startV2TestServer({ openapi: spec });
  try {
    // 1. JSON create (201) includes Location header from OpenAPI link.
    const jsonCreate = await fetch(`${baseUrl}/api/v1/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi" })
    });
    assert.equal(jsonCreate.status, 201);
    const created = await jsonCreate.json();
    assert.equal(jsonCreate.headers.get("location"), `/api/v1/patients/${created.id}`);
    assert.equal(jsonCreate.headers.get("access-control-expose-headers"), "Location");

    // 2. Create-and-redirect (303) redirects to the newly created resource.
    const redirectCreate = await fetch(`${baseUrl}/api/v1/patients/create-and-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera" }),
      redirect: "manual"
    });
    assert.equal(redirectCreate.status, 303);
    const createdLocation = redirectCreate.headers.get("location");
    assert.match(createdLocation, /^\/api\/v1\/patients\/.+$/);
    assert.equal(await redirectCreate.text(), "");

    const followed = await fetch(`${baseUrl}${createdLocation}`);
    assert.equal(followed.status, 200);
    const meera = await followed.json();
    assert.equal(meera.patientName, "Meera");

    // 3. Automatic redirect following returns the GET response body directly.
    const autoFollowed = await fetch(`${baseUrl}/api/v1/patients/create-to-query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Sita" })
    });
    assert.equal(autoFollowed.status, 200);
    assert.equal((await autoFollowed.json()).patientName, "Sita");

    // 4. Validation error on a 303 endpoint stays 400 (never redirects).
    const invalid = await fetch(`${baseUrl}/api/v1/patients/create-and-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
      redirect: "manual"
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get("location"), null);

    // 5. PATCH with 303 redirects to the updated record; missing record stays 404.
    const patchRedirect = await fetch(`${baseUrl}/api/v1/patients/${meera.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera Devi" }),
      redirect: "manual"
    });
    assert.equal(patchRedirect.status, 303);
    assert.equal(patchRedirect.headers.get("location"), `/api/v1/patients/${meera.id}`);
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/99999`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ghost" }),
      redirect: "manual"
    })).status, 404);

    // 6. DELETE with 303 redirects to the list endpoint.
    const deleteRedirect = await fetch(`${baseUrl}/api/v1/patients/${meera.id}`, {
      method: "DELETE",
      redirect: "manual"
    });
    assert.equal(deleteRedirect.status, 303);
    assert.equal(deleteRedirect.headers.get("location"), "/api/v1/patients");
  } finally {
    await close();
  }
});

test("v2 accepts form-urlencoded bodies and redirects to headers.Location.schema.default", async () => {
  const spec = {
    openapi: "3.0.3",
    info: { title: "Form Redirect API", version: "2.0.0" },
    paths: {
      "/api/v1/appointments/create-and-redirect": {
        post: {
          tags: ["appointments"],
          requestBody: {
            content: {
              "application/x-www-form-urlencoded": {
                schema: {
                  type: "object",
                  required: ["date", "patientName"],
                  properties: {
                    date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
                    patientName: { type: "string", minLength: 1 },
                    mobile: { type: "string", minLength: 7 }
                  },
                  additionalProperties: false
                }
              }
            }
          },
          responses: {
            "303": {
              description: "redirect to show page",
              headers: {
                Location: {
                  schema: { type: "string", default: "/bookings/v7/show/index.html" }
                }
              }
            }
          }
        }
      },
      "/api/v1/appointments/unsafe-redirect": {
        post: {
          tags: ["appointments"],
          responses: {
            "303": {
              description: "must ignore external protocol-relative target",
              headers: {
                Location: {
                  schema: { type: "string", default: "//evil.example/phish" }
                }
              }
            }
          }
        }
      }
    }
  };

  const { baseUrl, dataRoot, close } = await startV2TestServer({ openapi: spec });
  try {
    const formBody = new URLSearchParams({
      date: "2026-12-31",
      patientName: "Form Patient",
      mobile: ""
    });
    const res = await fetch(`${baseUrl}/api/v1/appointments/create-and-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody,
      redirect: "manual"
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/bookings/v7/show/index.html");

    const stored = JSON.parse(await readFile(path.join(dataRoot, "appointments.json"), "utf8"));
    assert.equal(stored.length, 1);
    assert.equal(stored[0].patientName, "Form Patient");
    assert.equal("mobile" in stored[0], false);

    // Unsafe //evil.example redirect must not emit 303 Location.
    const unsafe = await fetch(`${baseUrl}/api/v1/appointments/unsafe-redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
      redirect: "manual"
    });
    assert.equal(unsafe.status, 201);
    assert.equal(unsafe.headers.get("location"), null);
  } finally {
    await close();
  }
});

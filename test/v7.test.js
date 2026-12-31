import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/v7/index.js";
import { parseContentType } from "../src/v7/dataProcessing/contentType/index.js";
import { resolveMethod } from "../src/v7/dataProcessing/method.js";

function multipartPayload(boundary, parts) {
  const chunks = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"));
    chunks.push(Buffer.from(part.headers.join("\r\n") + "\r\n\r\n", "utf8"));
    chunks.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, "utf8"));
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks)
  };
}

async function startServer(openapi, options = {}) {
  const parent = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v7-"));
  const dataRoot = path.join(parent, "data");
  const app = await createApp({ openapi, dataRoot, ...options });
  const server = createServer((req, res) => app.handleRequest(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    dataRoot,
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      await rm(parent, { recursive: true, force: true });
    }
  };
}

const schema = {
  type: "object", required: ["name"], additionalProperties: false,
  properties: { name: { type: "string" }, note: { type: "string" } }
};
const spec = {
  openapi: "3.0.3", info: { title: "V7", version: "7.0.0" },
  paths: {
    "/api/v1/items": {
      post: { operationId: "createItem", tags: ["items"], requestBody: { required: true, content: { "application/json": { schema }, "application/x-www-form-urlencoded": { schema }, "multipart/form-data": { schema } } }, responses: { "201": { description: "created" } } }
    },
    "/api/v1/items/{id}": {
      get: { operationId: "getItem", tags: ["items"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "ok" } } },
      put: { operationId: "replaceItem", tags: ["items"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/x-www-form-urlencoded": { schema }, "application/json": { schema } } }, responses: { "200": { description: "updated" } } },
      patch: { operationId: "patchItem", tags: ["items"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/x-www-form-urlencoded": { schema }, "application/json": { schema } } }, responses: { "200": { description: "updated" } } },
      delete: { operationId: "deleteItem", tags: ["items"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "204": { description: "deleted" } } }
    }
  }
};

const diskFileMetaSchema = {
  type: "object",
  required: ["filename", "contentType", "size", "storedAs", "url"],
  additionalProperties: false,
  properties: {
    filename: { type: "string" },
    contentType: { type: "string" },
    size: { type: "integer" },
    storedAs: { type: "string" },
    url: { type: "string" }
  }
};

const base64FileMetaSchema = {
  type: "object",
  required: ["filename", "contentType", "size", "data"],
  additionalProperties: false,
  properties: {
    filename: { type: "string" },
    contentType: { type: "string" },
    size: { type: "integer" },
    data: { type: "string" }
  }
};

function makeUploadSpec(fileMetaSchema) {
  const createSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 1 },
      tags: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
      attachment: fileMetaSchema,
      front: fileMetaSchema,
      back: fileMetaSchema,
      attachments: { oneOf: [fileMetaSchema, { type: "array", items: fileMetaSchema }] }
    }
  };
  return {
    openapi: "3.0.3",
    info: { title: "V7 Uploads", version: "7.0.0" },
    paths: {
      "/api/v1/records": {
        post: {
          operationId: "createRecord",
          tags: ["records"],
          requestBody: {
            required: true,
            content: {
              "application/x-www-form-urlencoded": { schema: createSchema },
              "multipart/form-data": { schema: createSchema }
            }
          },
          responses: { "201": { description: "created" } }
        }
      },
      "/api/v1/records/{id}": {
        get: {
          operationId: "getRecord",
          tags: ["records"],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "ok" } }
        },
        patch: {
          operationId: "patchRecord",
          tags: ["records"],
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": { schema: createSchema }
            }
          },
          responses: { "200": { description: "updated" }, "404": { description: "not found" } }
        }
      }
    }
  };
}

test("v7 pure content-type parsers handle JSON, URL-encoded, text and multipart fields", () => {
  assert.deepEqual(parseContentType({ rawBody: '{"name":"A"}', headers: { "content-type": "application/json" } }), { name: "A" });
  assert.deepEqual(parseContentType({ rawBody: "name=A&note=", headers: { "content-type": "application/x-www-form-urlencoded" } }), { name: "A" });
  assert.equal(parseContentType({ rawBody: "hello", headers: { "content-type": "text/plain" } }), "hello");
  const boundary = "----test-boundary";
  const multipart = `--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nA\r\n--${boundary}--\r\n`;
  assert.deepEqual(parseContentType({ rawBody: Buffer.from(multipart), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } }), { body: { name: "A" }, files: [] });
});

test("v7 method override is restricted to POST form submissions and removes _method", () => {
  assert.deepEqual(resolveMethod("POST", { _method: " patch ", name: "A" }, "application/x-www-form-urlencoded"), { method: "PATCH", body: { name: "A" } });
  assert.deepEqual(resolveMethod("POST", { _method: "DELETE", name: "A" }, "application/json"), { method: "POST", body: { _method: "DELETE", name: "A" } });
  assert.throws(() => resolveMethod("POST", { _method: "TRACE" }, "application/x-www-form-urlencoded"), { status: 400 });
});

test("v7 integrates form method override with OpenAPI matching, CRUD and redirect-ready response flow", async () => {
  const { base, close } = await startServer(spec);
  try {
    const createdRes = await fetch(`${base}/api/v1/items`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "First" }) });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();

    const updateRes = await fetch(`${base}/api/v1/items/${created.id}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "PUT", name: "Updated" })
    });
    assert.equal(updateRes.status, 200);
    assert.equal((await updateRes.json()).name, "Updated");

    const patchRes = await fetch(`${base}/api/v1/items/${created.id}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "PATCH", name: "Patched" })
    });
    assert.equal(patchRes.status, 200);

    const deleteRes = await fetch(`${base}/api/v1/items/${created.id}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "DELETE" })
    });
    assert.equal(deleteRes.status, 204);
  } finally { await close(); }
});

test("v7 supports action-path (?id=) form _method override and safe 303 redirects", async () => {
  const createSchema = {
    type: "object", required: ["date", "patientName"], additionalProperties: false,
    properties: {
      date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      patientName: { type: "string", minLength: 1 },
      mobile: { type: "string", minLength: 7 }
    }
  };
  const patchSchema = {
    type: "object", additionalProperties: false,
    properties: createSchema.properties
  };
  const actionSpec = {
    openapi: "3.0.3", info: { title: "Action Redirects", version: "7.0.0" },
    paths: {
      "/api/v1/appointments/show": {
        get: {
          operationId: "showAppointments", tags: ["appointments"],
          parameters: [{ name: "id", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "ok" }, "404": { description: "not found" } }
        }
      },
      "/api/v1/appointments/create": {
        post: {
          operationId: "createAppointment", tags: ["appointments"],
          requestBody: { required: true, content: { "application/json": { schema: createSchema }, "application/x-www-form-urlencoded": { schema: createSchema } } },
          responses: {
            "303": {
              description: "redirect to created appointment",
              links: { ShowAppointment: { operationId: "showAppointments", parameters: { id: "$response.body#/id" } } }
            },
            "400": { description: "validation error" }
          }
        }
      },
      "/api/v1/appointments/update": {
        patch: {
          operationId: "updateAppointment", tags: ["appointments"],
          parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
          requestBody: { required: true, content: { "application/json": { schema: patchSchema }, "application/x-www-form-urlencoded": { schema: patchSchema } } },
          responses: {
            "303": {
              description: "redirect to list",
              headers: { Location: { schema: { type: "string", default: "/bookings/v7/show/index.html" } } }
            },
            "400": { description: "validation error" },
            "404": { description: "not found" }
          }
        }
      },
      "/api/v1/appointments/delete": {
        delete: {
          operationId: "deleteAppointment", tags: ["appointments"],
          parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
          responses: {
            "303": {
              description: "redirect to list",
              headers: { Location: { schema: { type: "string", default: "/bookings/v7/show/index.html" } } }
            },
            "400": { description: "missing id" },
            "404": { description: "not found" }
          }
        }
      },
      "/api/v1/appointments/unsafe": {
        post: {
          operationId: "unsafeRedirect", tags: ["appointments"],
          requestBody: { required: true, content: { "application/x-www-form-urlencoded": { schema: createSchema } } },
          responses: {
            "303": {
              description: "blocked open redirect",
              headers: { Location: { schema: { type: "string", default: "//evil.example/steal" } } }
            }
          }
        }
      }
    }
  };

  const { base, close } = await startServer(actionSpec);
  try {
    const createRes = await fetch(`${base}/api/v1/appointments/create`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ date: "2026-12-31", patientName: "Ravi", mobile: "" }),
      redirect: "manual"
    });
    assert.equal(createRes.status, 303);
    const location = createRes.headers.get("location");
    assert.match(location, /^\/api\/v1\/appointments\/show\?id=.+/);
    const id = new URL(location, base).searchParams.get("id");

    const hiddenIdRes = await fetch(`${base}/api/v1/appointments/update`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "PATCH", id, patientName: "Bad" }),
      redirect: "manual"
    });
    assert.equal(hiddenIdRes.status, 400);

    const patchRes = await fetch(`${base}/api/v1/appointments/update?id=${id}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "PATCH", patientName: "Ravi Updated", date: "", mobile: "" }),
      redirect: "manual"
    });
    assert.equal(patchRes.status, 303);
    assert.equal(patchRes.headers.get("location"), "/bookings/v7/show/index.html");

    const row = await (await fetch(`${base}/api/v1/appointments/show?id=${id}`)).json();
    assert.equal(row.patientName, "Ravi Updated");
    assert.equal(row.date, "2026-12-31");

    const deleteRes = await fetch(`${base}/api/v1/appointments/delete?id=${id}`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _method: "DELETE" }),
      redirect: "manual"
    });
    assert.equal(deleteRes.status, 303);
    assert.equal(deleteRes.headers.get("location"), "/bookings/v7/show/index.html");
    assert.equal((await fetch(`${base}/api/v1/appointments/show?id=${id}`)).status, 404);

    const unsafeRes = await fetch(`${base}/api/v1/appointments/unsafe`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ date: "2026-12-31", patientName: "Safe" }),
      redirect: "manual"
    });
    assert.equal(unsafeRes.status, 201);
    assert.equal(unsafeRes.headers.get("location"), null);
  } finally { await close(); }
});

test("v7 diskWithMetadata handles all multipart combinations, serving, security, and no orphan files", async () => {
  const { base, dataRoot, close } = await startServer(makeUploadSpec(diskFileMetaSchema), { fileStorage: "disk" });
  const uploadsDir = path.join(dataRoot, "uploads");
  try {
    // 1. Validation failure (400) does NOT create uploads/ or leave orphan files.
    const badMp = multipartPayload("b-bad", [
      { headers: ['Content-Disposition: form-data; name="name"'], data: "" },
      { headers: ['Content-Disposition: form-data; name="unknown"'], data: "oops" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="orphan.txt"', "Content-Type: text/plain"], data: "nope" }
    ]);
    assert.equal((await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": badMp.contentType }, body: badMp.body
    })).status, 400);
    assert.equal(existsSync(uploadsDir), false);

    // 2. Text-only multipart + repeated keys + empty file input -> no uploads/ dir created.
    const textOnlyMp = multipartPayload("b-text", [
      { headers: ['Content-Disposition: form-data; name="name"'], data: "TextOnly" },
      { headers: ['Content-Disposition: form-data; name="tags"'], data: "urgent" },
      { headers: ['Content-Disposition: form-data; name="tags"'], data: "vip" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename=""', "Content-Type: application/octet-stream"], data: Buffer.alloc(0) }
    ]);
    const textOnlyRes = await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": textOnlyMp.contentType }, body: textOnlyMp.body
    });
    assert.equal(textOnlyRes.status, 201);
    const textOnlyRow = await textOnlyRes.json();
    assert.deepEqual(textOnlyRow.tags, ["urgent", "vip"]);
    assert.equal(textOnlyRow.attachment, undefined);
    assert.equal(existsSync(uploadsDir), false);

    // 3. Single file only (no text fields) -> raw bytes saved to disk & served inline.
    const fileBytes = Buffer.from("Prescription notes\nLine 2");
    const fileOnlyMp = multipartPayload("b-file", [
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="rx.txt"', "Content-Type: text/plain"], data: fileBytes }
    ]);
    const fileOnlyRes = await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": fileOnlyMp.contentType }, body: fileOnlyMp.body
    });
    assert.equal(fileOnlyRes.status, 201);
    const fileOnlyRow = await fileOnlyRes.json();
    assert.equal(fileOnlyRow.attachment.filename, "rx.txt");
    assert.equal(fileOnlyRow.attachment.size, fileBytes.length);
    assert.equal(fileOnlyRow.attachment.data, undefined);

    const served = await fetch(`${base}${fileOnlyRow.attachment.url}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("x-content-type-options"), "nosniff");
    assert.match(served.headers.get("content-disposition"), /^inline;/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), fileBytes);

    // 4. Dangerous HTML file is served as attachment + octet-stream (XSS safe).
    const htmlMp = multipartPayload("b-html", [
      { headers: ['Content-Disposition: form-data; name="name"'], data: "HtmlTest" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="evil.html"', "Content-Type: text/html"], data: "<script>alert(1)</script>" }
    ]);
    const htmlRow = await (await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": htmlMp.contentType }, body: htmlMp.body
    })).json();
    const htmlServed = await fetch(`${base}${htmlRow.attachment.url}`);
    assert.equal(htmlServed.headers.get("content-type"), "application/octet-stream");
    assert.match(htmlServed.headers.get("content-disposition"), /^attachment;/);

    // 5. Path traversal on /uploads/ is blocked.
    const traversalStatus = await new Promise((resolve, reject) => {
      const req = httpRequest(`${base}/`, { path: "/uploads/..%2Frecords.json" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(traversalStatus, 400);

    // 6. Multiple files on different fields + same field name.
    const multiMp = multipartPayload("b-multi", [
      { headers: ['Content-Disposition: form-data; name="name"'], data: "MultiFiles" },
      { headers: ['Content-Disposition: form-data; name="front"; filename="front.png"', "Content-Type: image/png"], data: Buffer.from([1, 2, 3]) },
      { headers: ['Content-Disposition: form-data; name="back"; filename="back.png"', "Content-Type: image/png"], data: Buffer.from([4, 5]) },
      { headers: ['Content-Disposition: form-data; name="attachments"; filename="a.txt"', "Content-Type: text/plain"], data: "one" },
      { headers: ['Content-Disposition: form-data; name="attachments"; filename="b.txt"', "Content-Type: text/plain"], data: "two" }
    ]);
    const multiRow = await (await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": multiMp.contentType }, body: multiMp.body
    })).json();
    assert.equal(multiRow.front.filename, "front.png");
    assert.equal(multiRow.back.filename, "back.png");
    assert.equal(multiRow.attachments.length, 2);
    assert.deepEqual(multiRow.attachments.map((f) => f.filename), ["a.txt", "b.txt"]);

    // 7. POST multipart with _method=PATCH + file updates existing record.
    const patchMp = multipartPayload("b-patch", [
      { headers: ['Content-Disposition: form-data; name="_method"'], data: "PATCH" },
      { headers: ['Content-Disposition: form-data; name="name"'], data: "PatchedWithFile" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="updated.txt"', "Content-Type: text/plain"], data: "v2" }
    ]);
    const patchRes = await fetch(`${base}/api/v1/records/${textOnlyRow.id}`, {
      method: "POST", headers: { "Content-Type": patchMp.contentType }, body: patchMp.body
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.name, "PatchedWithFile");
    assert.equal(patched.attachment.filename, "updated.txt");
    assert.equal(await (await fetch(`${base}${patched.attachment.url}`)).text(), "v2");

    // 8. 404 on PATCH with file cleans up staged file (no orphan left on disk).
    const beforeCount = (await readdir(uploadsDir)).length;
    const missingMp = multipartPayload("b-404", [
      { headers: ['Content-Disposition: form-data; name="_method"'], data: "PATCH" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="ghost.txt"', "Content-Type: text/plain"], data: "ghost" }
    ]);
    const missingRes = await fetch(`${base}/api/v1/records/999999`, {
      method: "POST", headers: { "Content-Type": missingMp.contentType }, body: missingMp.body
    });
    assert.equal(missingRes.status, 404);
    assert.equal((await readdir(uploadsDir)).length, beforeCount);
  } finally {
    await close();
  }
});

test("v7 base64InJson stores file metadata + base64 inline without creating uploads/", async () => {
  const { base, dataRoot, close } = await startServer(makeUploadSpec(base64FileMetaSchema), { fileStorage: "base64" });
  try {
    const raw = Buffer.from([0x25, 0x50, 0x44, 0x46]);
    const mp = multipartPayload("b-b64", [
      { headers: ['Content-Disposition: form-data; name="name"'], data: "Base64Patient" },
      { headers: ['Content-Disposition: form-data; name="attachment"; filename="lab.pdf"', "Content-Type: application/pdf"], data: raw }
    ]);
    const res = await fetch(`${base}/api/v1/records`, {
      method: "POST", headers: { "Content-Type": mp.contentType }, body: mp.body
    });
    assert.equal(res.status, 201);
    const row = await res.json();
    assert.deepEqual(row.attachment, {
      filename: "lab.pdf",
      contentType: "application/pdf",
      size: 4,
      data: raw.toString("base64")
    });
    assert.equal(existsSync(path.join(dataRoot, "uploads")), false);

    const saved = JSON.parse(await readFile(path.join(dataRoot, "records.json"), "utf8"));
    assert.equal(saved[0].attachment.data, raw.toString("base64"));
  } finally {
    await close();
  }
});

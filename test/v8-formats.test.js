import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/index.js";
import { createApp as createV8App } from "../src/v8/index.js";

const SPEC_WITH_FORMATS = {
  openapi: "3.0.3",
  info: { title: "Formats Test API", version: "1.0.0" },
  paths: {
    "/api/v1/items": {
      post: {
        operationId: "createItem",
        tags: ["items"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["itemDate"],
                properties: {
                  itemDate: { type: "string", format: "date" },
                  email: { type: "string", format: "email" },
                  refId: { type: "string", format: "uuid" }
                },
                additionalProperties: false
              }
            }
          }
        },
        responses: {
          "201": { description: "Created" },
          "400": { description: "Invalid" }
        }
      }
    }
  }
};

async function withServer(appOptions, fn) {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v8-"));
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  let server;
  try {
    const app = await createV8App({ dataRoot: tmpDir, ...appOptions });
    server = http.createServer(app.handleRequest);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const post = async (urlPath, body) => {
      const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const text = await res.text();
      return { status: res.status, data: text ? JSON.parse(text) : undefined };
    };
    await fn({ post, warnings });
  } finally {
    console.warn = origWarn;
    if (server) await new Promise((resolve) => server.close(resolve));
    await rm(tmpDir, { recursive: true, force: true });
  }
}

test("v8 enables ajv-formats by default with zero unknown format warnings", async () => {
  assert.equal(createApp, createV8App);

  await withServer({ openapi: SPEC_WITH_FORMATS }, async ({ post, warnings }) => {
    const formatWarnings = warnings.filter((w) => w.includes("unknown format"));
    assert.deepEqual(formatWarnings, []);

    const ok1 = await post("/api/v1/items", {
      itemDate: "2026-12-31",
      email: "user@example.com",
      refId: "550e8400-e29b-41d4-a716-446655440000"
    });
    assert.equal(ok1.status, 201);

    const okLeap = await post("/api/v1/items", { itemDate: "2024-02-29" });
    assert.equal(okLeap.status, 201);

    const badShape = await post("/api/v1/items", { itemDate: "31-12-2026" });
    assert.equal(badShape.status, 400);

    const badCalendar = await post("/api/v1/items", { itemDate: "2026-02-31" });
    assert.equal(badCalendar.status, 400);

    const badNonLeap = await post("/api/v1/items", { itemDate: "2026-02-29" });
    assert.equal(badNonLeap.status, 400);

    const badEmail = await post("/api/v1/items", { itemDate: "2026-12-31", email: "not-an-email" });
    assert.equal(badEmail.status, 400);

    const badUuid = await post("/api/v1/items", { itemDate: "2026-12-31", refId: "not-a-uuid" });
    assert.equal(badUuid.status, 400);
  });
});

test("v8 allows disabling formats plugin cleanly via formats: false", async () => {
  await withServer({ openapi: SPEC_WITH_FORMATS, formats: false }, async ({ post }) => {
    const res = await post("/api/v1/items", { itemDate: "2026-02-31" });
    assert.equal(res.status, 201);
  });
});

test("v8 allows limiting formats via formats array", async () => {
  await withServer({ openapi: SPEC_WITH_FORMATS, formats: ["date"] }, async ({ post }) => {
    const badDate = await post("/api/v1/items", { itemDate: "2026-02-31" });
    assert.equal(badDate.status, 400);

    const uncheckedEmail = await post("/api/v1/items", {
      itemDate: "2026-12-31",
      email: "not-an-email"
    });
    assert.equal(uncheckedEmail.status, 201);
  });
});

test("v8 supports custom format plugins via customizeAjv", async () => {
  const customSpec = {
    openapi: "3.0.3",
    info: { title: "Custom Format API", version: "1.0.0" },
    paths: {
      "/api/v1/vouchers": {
        post: {
          operationId: "createVoucher",
          tags: ["vouchers"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["voucherNumber", "voucherDate"],
                  properties: {
                    voucherNumber: { type: "string", format: "voucher-code" },
                    voucherDate: { type: "string", format: "date" }
                  },
                  additionalProperties: false
                }
              }
            }
          },
          responses: { "201": { description: "Created" }, "400": { description: "Invalid" } }
        }
      }
    }
  };

  await withServer(
    {
      openapi: customSpec,
      customizeAjv: (ajv) => {
        ajv.addFormat("voucher-code", /^VCH-\d+$/);
      }
    },
    async ({ post, warnings }) => {
      assert.deepEqual(warnings.filter((w) => w.includes("unknown format")), []);
      assert.equal((await post("/api/v1/vouchers", { voucherNumber: "VCH-001", voucherDate: "2026-12-31" })).status, 201);
      assert.equal((await post("/api/v1/vouchers", { voucherNumber: "BAD", voucherDate: "2026-12-31" })).status, 400);
    }
  );
});

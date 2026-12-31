import test from "node:test";
import assert from "node:assert/strict";
import { parseContentType } from "../src/v7/dataProcessing/contentType/index.js";
import { resolveMethod } from "../src/v7/dataProcessing/method.js";

function multipartBody(boundary, parts) {
  const chunks = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"));
    chunks.push(Buffer.from(part.headers.join("\r\n") + "\r\n\r\n", "utf8"));
    chunks.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, "utf8"));
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return Buffer.concat(chunks);
}

test("content-type dispatcher parses JSON, plain text, and URL-encoded (with repeated keys)", () => {
  assert.deepEqual(
    parseContentType({ rawBody: '{"name":"Keshav"}', headers: { "content-type": "application/json; charset=utf-8" } }),
    { name: "Keshav" }
  );
  assert.deepEqual(
    parseContentType({ rawBody: "name=Keshav&optional=", headers: { "content-type": "application/x-www-form-urlencoded" } }),
    { name: "Keshav" }
  );
  assert.deepEqual(
    parseContentType({ rawBody: "tags=urgent&tags=vip&name=Ravi", headers: { "content-type": "application/x-www-form-urlencoded" } }),
    { tags: ["urgent", "vip"], name: "Ravi" }
  );
  assert.equal(
    parseContentType({ rawBody: "plain text", headers: { "content-type": "text/plain" } }),
    "plain text"
  );
});

test("multipart parser returns text fields and raw file Buffers separately", () => {
  const boundary = "v7-boundary";
  const binaryBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
  const rawBody = multipartBody(boundary, [
    { headers: ['Content-Disposition: form-data; name="name"'], data: "Keshav" },
    { headers: ['Content-Disposition: form-data; name="optional"'], data: "" },
    { headers: ['Content-Disposition: form-data; name="tags"'], data: "morning" },
    { headers: ['Content-Disposition: form-data; name="tags"'], data: "vip" },
    { headers: ['Content-Disposition: form-data; name="empty"; filename=""', "Content-Type: application/octet-stream"], data: Buffer.alloc(0) },
    {
      headers: [
        'Content-Disposition: form-data; name="attachment"; filename="fallback.png"; filename*=UTF-8\'\'report%20%E2%9C%93.png',
        "Content-Type: image/png"
      ],
      data: binaryBytes
    }
  ]);

  const parsed = parseContentType({
    rawBody,
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` }
  });

  assert.deepEqual(parsed.body, { name: "Keshav", tags: ["morning", "vip"] });
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].fieldName, "attachment");
  assert.equal(parsed.files[0].filename, "report ✓.png");
  assert.equal(parsed.files[0].contentType, "image/png");
  assert.equal(parsed.files[0].size, binaryBytes.length);
  assert.deepEqual(parsed.files[0].buffer, binaryBytes);
});

test("method override accepts only PUT, PATCH and DELETE on POST form submissions", () => {
  assert.deepEqual(resolveMethod("POST", { _method: "put", name: "Keshav" }, "application/x-www-form-urlencoded"), {
    method: "PUT",
    body: { name: "Keshav" }
  });
  assert.deepEqual(resolveMethod("POST", { _method: "DELETE" }, "multipart/form-data; boundary=x"), {
    method: "DELETE",
    body: {}
  });
  assert.deepEqual(resolveMethod("POST", { _method: "DELETE" }, "application/json"), {
    method: "POST",
    body: { _method: "DELETE" }
  });
  assert.throws(() => resolveMethod("POST", { _method: "TRACE" }, "application/x-www-form-urlencoded"), { status: 400 });
});

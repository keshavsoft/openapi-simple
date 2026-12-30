import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import createBlueprintDefault, { createBlueprint, exportBlueprint } from "../src/v4/index.js";

const sampleSpec = {
  openapi: "3.0.3",
  info: { title: "Appointments API", version: "1.0.0" },
  paths: {
    "/api/v1/appointments/show": {
      get: {
        operationId: "showAppointments",
        tags: ["appointments"],
        parameters: [{ name: "id", in: "query", schema: { type: "string" } }],
        responses: { "200": { description: "ok" } }
      }
    },
    "/api/v1/appointments/create": {
      post: {
        operationId: "createAppointment",
        tags: ["appointments"],
        requestBody: {
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/AppointmentInput" }
            }
          }
        },
        responses: { "201": { description: "created" } }
      }
    }
  }
};

test("v4 createBlueprint returns a pure JSON-safe array for GET and POST", () => {
  assert.equal(createBlueprintDefault, createBlueprint);

  const blueprint = createBlueprint(sampleSpec);
  assert.deepEqual(blueprint, JSON.parse(JSON.stringify(blueprint)));
  assert.deepEqual(blueprint, [
    {
      path: "/api/v1/appointments/show",
      method: "GET",
      operationId: "showAppointments",
      resource: "appointments",
      hasBody: false,
      handler: "get",
      queryParams: ["id"]
    },
    {
      path: "/api/v1/appointments/create",
      method: "POST",
      operationId: "createAppointment",
      resource: "appointments",
      hasBody: true,
      handler: "post",
      schemaRef: "#/components/schemas/AppointmentInput"
    }
  ]);
});

test("v4 exportBlueprint writes blueprint.json to disk", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "openapi-simple-v4-test-"));
  try {
    const openapiPath = path.join(tempDir, "openapi3.json");
    const outputPath = path.join(tempDir, "blueprint.json");
    await writeFile(openapiPath, JSON.stringify(sampleSpec, null, 2));

    const result = await exportBlueprint({ openapiPath, outputPath });
    assert.equal(result.outputPath, outputPath);

    const written = JSON.parse(await readFile(outputPath, "utf8"));
    assert.deepEqual(written, result.blueprint);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("v4 step 1 rejects path params and methods other than GET or POST", () => {
  assert.throws(
    () => createBlueprint({
      openapi: "3.0.3",
      info: { title: "Bad", version: "1.0.0" },
      paths: { "/api/v1/items/{id}": { get: { tags: ["items"] } } }
    }),
    /Path params .* not enabled/
  );

  assert.throws(
    () => createBlueprint({
      openapi: "3.0.3",
      info: { title: "Bad", version: "1.0.0" },
      paths: { "/api/v1/items/delete": { delete: { tags: ["items"] } } }
    }),
    /HTTP method DELETE .* not enabled/
  );
});

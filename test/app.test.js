import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createAppDefault, { createApp, startServer } from "../src/index.js";
import { createApp as createAppV1, startServer as startServerV1 } from "../src/v1/index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function startTestServer(options = {}) {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "patients-openapi3-test-"));
  const { server, routes, openapi } = await createApp({ port: 0, host: "127.0.0.1", dataRoot, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataRoot, { recursive: true, force: true });
  };
  return { baseUrl, dataRoot, routes, openapi, close };
}

test("uses pure OpenAPI 3.0.3 with patients create and read only", async () => {
  assert.equal(createAppDefault, createApp);
  assert.equal(createAppV1, createApp);
  const raw = await readFile(path.join(projectRoot, "openapi3.json"), "utf8");
  assert.equal(raw.includes('"x-'), false);

  const { baseUrl, dataRoot, routes, close } = await startTestServer();
  try {
    assert.equal(routes.length, 2);

    const specRes = await fetch(`${baseUrl}/openapi3.json`);
    assert.equal(specRes.status, 200);
    const spec = await specRes.json();
    assert.equal(spec.openapi, "3.0.3");
    assert.deepEqual(Object.keys(spec.paths).sort(), [
      "/api/v1/patients/create",
      "/api/v1/patients/show"
    ]);

    const empty = await fetch(`${baseUrl}/api/v1/patients/show`);
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), []);

    const createRes = await fetch(`${baseUrl}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar", mobileNumber: "9876543210" })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.patientName, "Ravi Kumar");
    assert.equal(created.mobileNumber, "9876543210");
    assert.ok(created.id !== undefined);

    const stored = JSON.parse(await readFile(path.join(dataRoot, "patients.json"), "utf8"));
    assert.equal(stored.length, 1);

    const allRes = await fetch(`${baseUrl}/api/v1/patients/show`);
    assert.equal(allRes.status, 200);
    assert.equal((await allRes.json()).length, 1);

    const byIdRes = await fetch(`${baseUrl}/api/v1/patients/show?id=${created.id}`);
    assert.equal(byIdRes.status, 200);
    assert.equal((await byIdRes.json()).patientName, "Ravi Kumar");

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/show?id=999999`)).status, 404);
  } finally {
    await close();
  }
});

test("validates OpenAPI columns and rejects unsupported methods or unsafe tags", async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    assert.equal((await fetch(`${baseUrl}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar" })
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar", mobileNumber: "abc" })
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Ravi Kumar", mobileNumber: "9876543210", extra: true })
    })).status, 400);

    assert.equal((await fetch(`${baseUrl}/api/v1/patients/show`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${baseUrl}/api/v1/unknown`)).status, 404);
  } finally {
    await close();
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "patients-bad-spec-"));
  try {
    const badSpec = path.join(tempDir, "bad.json");
    await writeFile(badSpec, JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Bad", version: "1.0.0" },
      paths: {
        "/api/v1/escape/show": {
          get: { tags: ["../secrets"], responses: { "200": { description: "ok" } } }
        }
      }
    }));
    await assert.rejects(
      () => createApp({ port: 0, dataRoot: path.join(tempDir, "data"), openapiPath: badSpec }),
      /Invalid resource name/
    );

    const putSpec = path.join(tempDir, "put.json");
    await writeFile(putSpec, JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Put", version: "1.0.0" },
      paths: {
        "/api/v1/patients/update": {
          put: { tags: ["patients"], responses: { "200": { description: "ok" } } }
        }
      }
    }));
    await assert.rejects(
      () => createApp({ port: 0, dataRoot: path.join(tempDir, "data"), openapiPath: putSpec }),
      /HTTP method PUT .* is not enabled/
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("startServer runs from an in-memory OpenAPI object (npm consumer flow)", async () => {
  assert.equal(startServerV1, startServer);
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "patients-npm-consumer-"));
  const inlineSpec = {
    openapi: "3.0.3",
    info: { title: "Inline Patients API", version: "1.0.0" },
    paths: {
      "/api/v1/patients/show": {
        get: { tags: ["patients"], responses: { "200": { description: "ok" } } }
      },
      "/api/v1/patients/create": {
        post: {
          tags: ["patients"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["patientName", "mobileNumber"],
                  properties: {
                    patientName: { type: "string", minLength: 1 },
                    mobileNumber: { type: "string", minLength: 7 }
                  }
                }
              }
            }
          },
          responses: { "201": { description: "created" } }
        }
      }
    }
  };

  const started = await startServer({ openapi: inlineSpec, port: 0, host: "127.0.0.1", dataRoot });
  try {
    assert.ok(started.url.startsWith("http://127.0.0.1:"));
    assert.equal(started.dataRoot, path.resolve(dataRoot));

    const specRes = await fetch(`${started.url}/openapi3.json`);
    assert.equal(specRes.status, 200);
    assert.equal((await specRes.json()).info.title, "Inline Patients API");

    const createRes = await fetch(`${started.url}/api/v1/patients/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: "Meera", mobileNumber: "9876543210" })
    });
    assert.equal(createRes.status, 201);

    const showRes = await fetch(`${started.url}/api/v1/patients/show`);
    assert.equal(showRes.status, 200);
    assert.equal((await showRes.json())[0].patientName, "Meera");
  } finally {
    await new Promise(resolve => started.server.close(resolve));
    await rm(dataRoot, { recursive: true, force: true });
  }
});

test("starts cleanly via node src/v1/app.js", async () => {
  const child = spawn(process.execPath, ["src/v1/app.js"], {
    cwd: projectRoot,
    env: { ...process.env, PORT: "0", HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", chunk => { stdout += chunk.toString(); });
  child.stderr.on("data", chunk => { stderr += chunk.toString(); });
  try {
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server did not start. stdout=${stdout} stderr=${stderr}`)), 5000);
      child.stdout.on("data", () => {
        if (stdout.includes("listening at http://")) {
          clearTimeout(timer);
          resolve(stdout.trim());
        }
      });
      child.once("exit", code => {
        clearTimeout(timer);
        reject(new Error(`Server exited early with code ${code}. stderr=${stderr}`));
      });
    });
    const url = line.match(/http:\/\/[^\s]+/)[0];
    assert.equal((await fetch(`${url}/openapi3.json`)).status, 200);
    assert.equal((await fetch(`${url}/api/v1/patients/show`)).status, 200);
  } finally {
    child.kill();
    await once(child, "exit");
  }
});

# openapi-simple

Minimal **OpenAPI 3.0.3** HTTP API bridge backed by [`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store) — and as of **`v5`**, powered internally by [`openapi-backend`](https://github.com/openapistack/openapi-backend) for spec parsing, routing, and AJV validation.

Pass a standard `openapi3.json` and a port — get validated JSON file-backed CRUD endpoints, native HTML form support (`application/x-www-form-urlencoded`), `201 + Location` / `303` redirects, `/openapi3.json`, and a **JSON-safe in-memory blueprint**.

[![npm version](https://img.shields.io/npm/v/openapi-simple)](https://www.npmjs.com/package/openapi-simple) [![Node >=20](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org) [![GitHub Pages Docs](https://img.shields.io/badge/docs-GitHub%20Pages-0969da)](https://keshavsoft.github.io/openapi-simple/) [![Powered by openapi-backend](https://img.shields.io/badge/powered%20by-openapi--backend-6f42c1)](https://github.com/openapistack/openapi-backend) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/keshavsoft/openapi-simple)

**[Docs (GitHub Pages)](https://keshavsoft.github.io/openapi-simple/)** · **[The Full Story (docs/STORY.md)](./docs/STORY.md)** · **[npm](https://www.npmjs.com/package/openapi-simple)** · **[GitHub](https://github.com/keshavsoft/openapi-simple)** · **[openapi-backend](https://github.com/openapistack/openapi-backend)** · **[json-file-operations-store](https://www.npmjs.com/package/json-file-operations-store)**

---

## The Story in 30 Seconds (`v1` → `v6`)

This package evolved one real step at a time while building [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2):

| Version | What changed | What we learned |
| :--- | :--- | :--- |
| **`v1`** *(default root export)* | Hand-rolled `node:http` bridge for `GET` + `POST` only. | Super lean (~4.7 kB), great starting point. |
| **`v2`** | Added `PUT`/`PATCH`/`DELETE`, `{id}` path params, `methods/` naming, `application/x-www-form-urlencoded`, and `response.js` (`201 + Location`, `303` redirect). | Hand-rolling OpenAPI parsing, `$ref` resolution, and validation started growing subtle edge cases. |
| **`v3`** | Simplified to a flat endpoints array for `GET` + `POST`. | Two-phase mental model clicked: *build endpoints once → filter by path → find by method → run*. |
| **`v4`** | Pure JSON blueprint exporter (`createBlueprint` / `exportBlueprint`). | Separating **data** (`blueprint.json`) from **JS functions** made the whole engine readable at a glance. |
| **`v5`** *(npm `5.1.1`)* | Adopted [`openapi-backend`](https://github.com/openapistack/openapi-backend) inside `openapi-simple` + auto-wired [`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store) + `api.getOperations()` blueprint. | Stop reinventing OpenAPI routing and AJV validation — keep `openapi-simple` focused on being the thin JSON-file bridge. |
| **`v6`** *(unreleased on main)* | Dropped eager `mkdir`, `blueprint` wrappers, and `startServer`. Returns only `{ handleRequest, routes }` and splits files into **`setup/`** vs **`runtime/`**. | Tell the real two-chapter story directly in the folder layout and export only what callers actually use. |

Read the complete narrative, Mermaid diagram, and ecosystem comparison in **[docs/STORY.md](./docs/STORY.md)**.

---

## Key Upstream Repos (Don't Lose These!)

`openapi-simple/v5` stands on the shoulders of these great open-source packages:

| Repo / Package | Links | Why it matters |
| :--- | :--- | :--- |
| **`openapi-backend`** | [GitHub](https://github.com/openapistack/openapi-backend) · [npm](https://www.npmjs.com/package/openapi-backend) · [openapistack.co](https://openapistack.co) | Framework-agnostic OpenAPI 3.0/3.1 router, parameter parser, AJV validator, and `api.getOperations()` flattener. Powering `src/v5`. |
| **`json-file-operations-store`** | [GitHub](https://github.com/keshavsoft/json-file-operations-store) · [npm](https://www.npmjs.com/package/json-file-operations-store) | Queued JSON-file CRUD store (`readAll`, `readById`, `append`, `replaceById`, `updateById`, `deleteById`). |
| **`ajv`** | [npm](https://www.npmjs.com/package/ajv) | The fast JSON Schema validator running inside `openapi-backend`. |
| **`@readme/openapi-parser`** | [npm](https://www.npmjs.com/package/@readme/openapi-parser) | OpenAPI 3.0/3.1 validation & `$ref` dereferencing (modern fork of [`@apidevtools/swagger-parser`](https://www.npmjs.com/package/@apidevtools/swagger-parser)). |
| **`appointment-notifier-v2`** | [GitHub](https://github.com/keshavsoft/appointment-notifier-v2) | Real-world CareCall clinic app using `openapi-simple/v5` + `static-simple` + Socket.IO. |

Other useful tools we evaluated during research: [`json-server`](https://www.npmjs.com/package/json-server) (instant `db.json` CRUD without OpenAPI), [Stoplight Prism](https://github.com/stoplightio/prism) (stateless OpenAPI mock server), [`fastify-openapi-glue`](https://www.npmjs.com/package/fastify-openapi-glue), and [`express-openapi-validator`](https://www.npmjs.com/package/express-openapi-validator).

---

## Install

Requires Node.js `>=20` and ESM (`"type": "module"`).

```bash
npm install openapi-simple
```

> **Note:** `src/v1/`–`src/v4/` were moved into `archive/src/`. npm `5.1.1` ships up to **`"openapi-simple/v5"`**; **`"openapi-simple/v6"`** is ready in `src/v6/` for the next publish.

---

## Quick Start (`v5`)

1. Create `openapi3.json` (pure standard OpenAPI 3.0.3 — zero `x-*` extensions):

```json
{
  "openapi": "3.0.3",
  "info": { "title": "Appointments API", "version": "1.0.0" },
  "tags": [{ "name": "appointments" }],
  "paths": {
    "/api/v1/appointments/show": {
      "get": {
        "operationId": "showAppointments",
        "tags": ["appointments"],
        "parameters": [{ "name": "id", "in": "query", "schema": { "type": "string" } }],
        "responses": { "200": { "description": "OK" }, "404": { "description": "Not found" } }
      }
    },
    "/api/v1/appointments/create": {
      "post": {
        "operationId": "createAppointment",
        "tags": ["appointments"],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": { "schema": { "$ref": "#/components/schemas/AppointmentInput" } },
            "application/x-www-form-urlencoded": { "schema": { "$ref": "#/components/schemas/AppointmentInput" } }
          }
        },
        "responses": {
          "201": {
            "description": "Created",
            "links": {
              "ShowAppointment": {
                "operationId": "showAppointments",
                "parameters": { "id": "$response.body#/id" }
              }
            }
          },
          "400": { "description": "Validation error" }
        }
      }
    },
    "/api/v1/appointments/update": {
      "patch": {
        "operationId": "updateAppointment",
        "tags": ["appointments"],
        "parameters": [{ "name": "id", "in": "query", "required": true, "schema": { "type": "string" } }],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": { "schema": { "$ref": "#/components/schemas/AppointmentPatch" } }
          }
        },
        "responses": { "200": { "description": "Updated" }, "404": { "description": "Not found" } }
      }
    },
    "/api/v1/appointments/delete": {
      "delete": {
        "operationId": "deleteAppointment",
        "tags": ["appointments"],
        "parameters": [{ "name": "id", "in": "query", "required": true, "schema": { "type": "string" } }],
        "responses": { "204": { "description": "Deleted" }, "404": { "description": "Not found" } }
      }
    }
  }
}
```

*(Full runnable specs are in [`examples/openapi3.v4.json`](./examples/openapi3.v4.json) for action paths and [`examples/openapi3.v2.json`](./examples/openapi3.v2.json) for REST `/{id}` paths.)*

2. Create `app.js`:

```js
import { startServer } from "openapi-simple/v5";

const app = await startServer({
  openapiPath: "./openapi3.json",
  dataRoot: "./data",
  port: 3005
});

// Inspect the JSON-safe blueprint built directly from openapi-backend's getOperations():
console.log(JSON.stringify(app.blueprint, null, 2));
```

3. Run it:

```bash
node app.js
```

> **Tip:** Pick **one** routing style per resource — either action paths (`/show`, `/create`, `/update?id=`, `/delete?id=`) **or** pure REST (`/appointments`, `/appointments/{id}`). Mixing both under the same prefix lets `PUT`/`PATCH`/`DELETE /show` match `/{id}` with `id = "show"`.

---

## Pulling the Blueprint Out as JSON

Because `v5` wraps [`openapi-backend`](https://github.com/openapistack/openapi-backend), you can extract the exact JSON-safe route plan without starting a server or touching `data/`:

### CLI

```bash
npm run blueprint:v5
# or specify custom input and output paths:
node src/v5/exportBlueprint.js ./openapi3.json ./blueprint.json
```

### Programmatic

```js
import { exportBlueprint } from "openapi-simple/v5";

const { blueprint } = await exportBlueprint({
  openapiPath: "./openapi3.json",
  outputPath: "./blueprint.json"
});
```

Example output (pure JSON — no JS functions, safe from circular `$ref` errors):

```json
[
  {
    "path": "/api/v1/appointments/show",
    "method": "GET",
    "operationId": "showAppointments",
    "resource": "appointments",
    "hasBody": false,
    "handler": "get",
    "queryParams": ["id"]
  },
  {
    "path": "/api/v1/appointments/create",
    "method": "POST",
    "operationId": "createAppointment",
    "resource": "appointments",
    "hasBody": true,
    "handler": "post",
    "schemaRef": "#/components/schemas/AppointmentInput"
  }
]
```

*(When you already have a running `app` from `createApp()` or `startServer()`, `app.blueprint` holds that exact same array.)*

---

## Composing Inside an Existing `node:http` Server

`createApp()` in `v5` exposes **`app.handleRequest(req, res, parsedUrl)`** so host apps (like [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2)) can mount it alongside static files and Socket.IO cleanly:

```js
import { createServer } from "node:http";
import { createApp } from "openapi-simple/v5";

const openApiApp = await createApp({ openapiPath: "./openapi3.json", dataRoot: "./data", port: 0 });
const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/openapi3.json" || url.pathname.startsWith("/api/")) {
    return openApiApp.handleRequest(req, res, url);
  }
  // Serve static files or WebSockets for everything else
});
server.listen(3001);
```

---

## API Reference (`openapi-simple/v5`)

| Option | Default | Description |
| :--- | :--- | :--- |
| `openapi` | `undefined` | In-memory OpenAPI 3.x object (takes priority over `openapiPath`). |
| `openapiPath` | `./openapi3.json` | Path to OpenAPI 3.x JSON file resolved from `process.cwd()`. |
| `port` | `PORT` env or `3005` | TCP port (`0..65535`). |
| `host` | `HOST` env or all interfaces | Optional bind hostname/IP. |
| `dataRoot` | `./data` | JSON data directory resolved from `process.cwd()`. |
| `apiRoot` | `""` | Optional URL prefix (e.g., `"/poc"` or `"/v1"`). |
| `strict` | `true` | Passed to `openapi-backend` — throws at startup on invalid specs. |

### Returned object

`createApp(options)` returns `{ server, handleRequest, api, blueprint, routes, store, openapi, port, host, dataRoot }`.  
`startServer(options)` returns the same object plus bound `url`.

### Supported operations (`v5`)

| Method | Store call | Success | Errors |
| :--- | :--- | :--- | :--- |
| `GET` | `readAll()` / `readById(id)` | `200` | `404` |
| `POST` | `append(body)` | `201` (+ `Location` link) or `303` redirect | `400`, `413` |
| `PUT` | `replaceById(id, body)` | `200` or `303` redirect | `400`, `404`, `413` |
| `PATCH` | `updateById(id, body)` | `200` or `303` redirect | `400`, `404`, `413` |
| `DELETE` | `deleteById(id)` | `204` or `303` redirect | `400`, `404` |
| `OPTIONS` | Route-scoped preflight | `204` + `Allow` | `404` |
| `GET /openapi3.json` | Active raw OpenAPI spec | `200` | `405` |

- Supports both **`application/json`** and **`application/x-www-form-urlencoded`** (native HTML `<form method="POST">`; blank optional fields are omitted).
- **`303 See Other` redirects**: declared purely in OpenAPI via `responses["303"]` (without the default `201`/`200`/`204`) using either `links.<name>.operationId` (`$response.body#/...`) or a safe relative `headers.Location.schema.default` (blocks `//...` and `/\...` open redirects).
- **Canonical integer ID matching**: `"1"` matches numeric `1`, while `"01"` will not alias `1`.
- **1 MB body limit** (`413`), malformed JSON (`400`), bad `%` encoding (`400`), and safe resource name validation (`/^[a-zA-Z0-9_-]+$/`).

---

## What Changed in `v6` (`setup/` vs `runtime/`)

`v6` trims `v5` down to the exact surface a host `node:http` server needs:

- **One export:** `createApp(options)` (removed `startServer`, `parsePort`, `port`, `host`, and CLI boot code).
- **Two returned values:** `{ handleRequest, routes }` (removed `server`, `api`, `store`, `openapi`, `dataRoot`, and `blueprint`).
- **No eager `mkdir`:** `json-file-operations-store` creates `data/` automatically on the first write; reads before any write return `[]`.
- **Two-chapter folder layout:** `setup/` runs once at startup, `runtime/` runs on every incoming HTTP request.

```text
src/v6/
├── index.js              # public entry: exports createApp
├── app.js                # wires spec + store, calls setup/, returns { handleRequest, routes }
├── setup/
│   └── register.js       # loops api.getOperations(), attaches dispatch(), builds routes array
└── runtime/
    ├── handleRequest.js  # URL check, /openapi3.json, OPTIONS, body read, api.handleRequest()
    ├── readBody.js       # parses JSON or form-urlencoded body
    ├── execute.js        # runs GET / POST / PUT / PATCH / DELETE on store (+ allowedMethodsFor)
    ├── response.js       # picks 201+Location / 303 redirect from OpenAPI spec
    └── send.js           # writes CORS/Allow headers and JSON/204/error response
```

```js
import { createServer } from "node:http";
import { createApp } from "openapi-simple/v6";

const { handleRequest, routes } = await createApp({
  openapiPath: "./openapi3.json",
  dataRoot: "./data"
});

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/openapi3.json" || url.pathname.startsWith("/api/")) {
    return handleRequest(req, res, url);
  }
  // Serve static files or WebSockets for everything else
});

console.log(routes);
server.listen(3001);
```

`createApp` options in `v6`: `openapi`, `openapiPath` (`./openapi3.json`), `dataRoot` (`./data`), `apiRoot` (`""`), `strict` (`true`).

---

## Repo Layout

```text
openapi3.json            # sample patients spec (v1)
examples/                # openapi3.v2.json (REST), openapi3.v4.json (action CRUD), blueprint.v4.json, blueprint.v5.json
docs/
  index.html             # GitHub Pages documentation site
  STORY.md               # full evolution story, architecture diagram & external references
archive/
  src/v1/ .. src/v4/     # earlier milestones moved out of src/
src/
  index.js               # root export (currently points to ./v1/index.js — update before publish)
  v5/                    # published in npm 5.1.1 (openapi-backend + startServer + exportBlueprint)
  v6/                    # leanest engine on main (createApp -> { handleRequest, routes }, setup/ + runtime/)
test/                    # app.test.js, v2.test.js, v3.test.js, v4.test.js, v5.test.js, v6.test.js
data/                    # JSON data directory
```

## Run Tests

```bash
npm test
```

Runs all `v1`–`v6` test suites via `node --test` (23 tests).

## License

MIT — [KeshavSoft](https://github.com/keshavsoft)

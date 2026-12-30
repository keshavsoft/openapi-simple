# openapi-simple

Minimal, zero-framework **OpenAPI 3.0.3** HTTP API bridge backed by [`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store). Pass an OpenAPI 3 JSON spec and a port — get validated JSON file-backed endpoints and `/openapi3.json` in 4 lines of code.

[![npm version](https://img.shields.io/npm/v/openapi-simple)](https://www.npmjs.com/package/openapi-simple) [![Node >=20](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org) [![GitHub Pages Docs](https://img.shields.io/badge/docs-GitHub%20Pages-0969da)](https://keshavsoft.github.io/openapi-simple/) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/keshavsoft/openapi-simple)

**[Docs (GitHub Pages)](https://keshavsoft.github.io/openapi-simple/)** · **[npm Package](https://www.npmjs.com/package/openapi-simple)** · **[GitHub Repo](https://github.com/keshavsoft/openapi-simple)** · **[Issues](https://github.com/keshavsoft/openapi-simple/issues)**

---

## Why `openapi-simple`?

- **No Express, no Hono, no heavy middleware** — built on plain `node:http`.
- **Single source of truth** — pure standard OpenAPI 3.0.3 (zero `x-*` vendor extensions, no extra config or schema folders).
- **Safe by default** — resource names come from `tags[0]` (or the parent path segment), validated against `/^[a-zA-Z0-9_-]+$/`, with JSON files isolated under `process.cwd()/data`.
- **Tiny footprint** — ~4.7 kB unpacked engine with a single runtime dependency (`json-file-operations-store`).

## Install

Requires Node.js `>=20`.

```bash
npm install openapi-simple
```

## Quick start

1. Create `openapi3.json` (pure OpenAPI 3.0.3):

```json
{
  "openapi": "3.0.3",
  "info": { "title": "Patients API", "version": "1.0.0" },
  "tags": [{ "name": "patients" }],
  "paths": {
    "/api/v1/patients/show": {
      "get": {
        "operationId": "showPatients",
        "tags": ["patients"],
        "parameters": [{ "name": "id", "in": "query", "schema": { "type": "string" } }],
        "responses": { "200": { "description": "Patients returned" } }
      }
    },
    "/api/v1/patients/create": {
      "post": {
        "operationId": "createPatient",
        "tags": ["patients"],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": { "$ref": "#/components/schemas/PatientInput" }
            }
          }
        },
        "responses": { "201": { "description": "Patient created" } }
      }
    }
  },
  "components": {
    "schemas": {
      "PatientInput": {
        "type": "object",
        "required": ["patientName", "mobileNumber"],
        "properties": {
          "patientName": { "type": "string", "minLength": 1 },
          "mobileNumber": { "type": "string", "minLength": 7, "maxLength": 15, "pattern": "^[0-9+\\-\\s]+$" }
        },
        "additionalProperties": false
      }
    }
  }
}
```

2. Create `app.js`:

```js
import { readFile } from "node:fs/promises";
import { startServer } from "openapi-simple";

const openapi = JSON.parse(await readFile("./openapi3.json", "utf8"));
await startServer({ openapi, port: 3005 });
```

3. Run it:

```bash
node app.js
```

Your API is live at `http://localhost:3005`, the spec is served at `http://localhost:3005/openapi3.json`, and records are persisted in `./data/patients.json`.

## API reference

Both `startServer(options)` and `createApp(options)` are exported from `"openapi-simple"` (and `"openapi-simple/v1"`).

| Option | Default | Description |
|---|---|---|
| `openapi` | `undefined` | In-memory OpenAPI 3.x object (takes priority over `openapiPath`). |
| `openapiPath` | `./openapi3.json` | Path to OpenAPI 3.x JSON file resolved from `process.cwd()`. |
| `port` | `PORT` env or `3005` | TCP port (`0..65535`). |
| `host` | `HOST` env or all interfaces | Optional bind hostname/IP. |
| `dataRoot` | `./data` | Data directory resolved from `process.cwd()`. |

### Returns

- `startServer(options)` → `{ server, port, host, url, store, routes, openapi, dataRoot }`
- `createApp(options)` → `{ server, port, host, store, routes, openapi, dataRoot }` (without calling `.listen()`)

## Supported operations (v1)

| HTTP method | Action | Response |
|---|---|---|
| `GET` | Read all records, or single record with `?id=<id>` | `200` / `404` |
| `POST` | Validate body against OpenAPI schema and append record | `201` / `400` |
| `OPTIONS` | CORS preflight | `204` |
| `GET /openapi3.json` | Serves the active OpenAPI 3.0.3 document | `200` |

Validation enforces `type` (`string`, `integer`, `number`, `boolean`, `array`, `object`), `required`, `minLength`, `maxLength`, `pattern`, `format: "email"`, `enum`, `oneOf`, and `additionalProperties: false`.

## Local repo layout

```text
openapi3.json         # sample patients spec (create + read)
docs/index.html       # GitHub Pages documentation site
src/index.js          # root export (re-exports ./v1/index.js)
src/v1/               # versioned engine (index.js, app.js, crud/)
test/                 # app.test.js, create.bat, read.bat
data/                 # JSON data directory
```

## Links

- Documentation: https://keshavsoft.github.io/openapi-simple/
- npm: https://www.npmjs.com/package/openapi-simple
- GitHub: https://github.com/keshavsoft/openapi-simple
- Storage library: https://www.npmjs.com/package/json-file-operations-store

## License

MIT — [KeshavSoft](https://github.com/keshavsoft)

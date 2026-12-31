# openapi-simple

Minimal **OpenAPI 3.0.3** HTTP API bridge backed by [`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store) and powered internally by [`openapi-backend`](https://github.com/openapistack/openapi-backend) for spec parsing, routing, and AJV validation.

Pass a standard `openapi3.json` — get validated JSON file-backed CRUD endpoints, **JSON + plain text + URL-encoded + `multipart/form-data`**, native HTML form **`_method` override** (`PUT` / `PATCH` / `DELETE`), **two explicit zero-dependency file-storage modes** (`diskWithMetadata` and `base64InJson`), **`201 + Location` / safe `303` redirects**, and `/openapi3.json`.

[![version](https://img.shields.io/badge/version-7.0.0-0969da)](./package.json) [![npm version](https://img.shields.io/npm/v/openapi-simple)](https://www.npmjs.com/package/openapi-simple) [![Node >=20](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org) [![GitHub Pages Docs](https://img.shields.io/badge/docs-GitHub%20Pages-0969da)](https://keshavsoft.github.io/openapi-simple/) [![Powered by openapi-backend](https://img.shields.io/badge/powered%20by-openapi--backend-6f42c1)](https://github.com/openapistack/openapi-backend) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/keshavsoft/openapi-simple)

**[Docs (GitHub Pages)](https://keshavsoft.github.io/openapi-simple/)** · **[The Full Story (docs/STORY.md)](./docs/STORY.md)** · **[npm](https://www.npmjs.com/package/openapi-simple)** · **[GitHub](https://github.com/keshavsoft/openapi-simple)** · **[openapi-backend](https://github.com/openapistack/openapi-backend)** · **[json-file-operations-store](https://www.npmjs.com/package/json-file-operations-store)** · **[appointment-notifier-v2](https://github.com/keshavsoft/appointment-notifier-v2)**

---

## The Story in 30 Seconds (`v1` → `v7`)

This package evolved one real step at a time while building [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2) — every folder represents a real chapter, not an abstract layer:

| Version | What changed | What we learned |
| :--- | :--- | :--- |
| **`v1`** *(archived)* | Hand-rolled `node:http` bridge for `GET` + `POST` only. | Super lean (~4.7 kB), great starting point. |
| **`v2`** *(archived)* | Added `PUT`/`PATCH`/`DELETE`, `{id}` path params, `methods/` naming, `application/x-www-form-urlencoded`, and `response.js` (`201 + Location`, `303` redirect). | Hand-rolling OpenAPI parsing, `$ref` resolution, and validation grows subtle edge cases. |
| **`v3`** *(archived)* | Simplified to a flat endpoints array for `GET` + `POST`. | Two-phase mental model clicked: *build endpoints once → filter by path → find by method → run*. |
| **`v4`** *(archived)* | Pure JSON blueprint exporter (`createBlueprint` / `exportBlueprint`). | Separating **data** (`blueprint.json`) from **JS functions** made the engine readable at a glance. |
| **`v5`** *(npm `5.1.1`)* | Adopted [`openapi-backend`](https://github.com/openapistack/openapi-backend) + auto-wired [`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store) + `api.getOperations()` blueprint export. | Stop reinventing OpenAPI routing and AJV validation — keep `openapi-simple` a thin JSON-file bridge. |
| **`v6`** | Dropped eager `mkdir`, `blueprint` wrapper, and `startServer`. Returns only `{ handleRequest, routes }` and splits files into **`setup/`** vs **`runtime/`**. | Tell the real two-chapter story directly in the folder tree and export only what callers use. |
| **`v7`** *(root default `.` and `./v7`)* | Unfolded `runtime/` into **`dataProcessing/`**, **`fileStorage/`**, and **`routeHandling/`**. Added native form **`_method` override**, repeated form keys, **all `multipart/form-data` combinations** (raw `Buffer` parsing), and **two explicit file-storage folders** (`diskWithMetadata/` and `base64InJson/`) in plain vanilla Node.js. | Zero extra dependencies needed for real HTML forms and small uploads — keep every story in its own readable folder instead of generalizing. |

Read the complete narrative, diagrams, design notes, and ecosystem comparison in **[docs/STORY.md](./docs/STORY.md)**.

---

## V7 Architecture — Four Readable Chapters

```mermaid
flowchart LR
    Spec["openapi3.json"] --> App["src/v7/app.js<br/>(createApp)"]
    App --> Ch1["1. setup/register.js<br/>(startup)"]
    Req["HTTP request"] --> Ch2["2. dataProcessing/<br/>(contentType/ + method.js)"]
    Ch2 --> Ch3["3. fileStorage/<br/>(diskWithMetadata/ or base64InJson/)"]
    Ch3 --> Ch4["4. routeHandling/<br/>(match, AJV, persist, CRUD, 201/303, send)"]
```

```text
src/v7/
├── index.js                              # Public entry: exports createApp (default + named)
├── app.js                                # Reads like the 4-chapter table of contents
├── setup/
│   └── register.js                       # Ch 1 (startup): bind OpenAPI ops + staged upload persist/cleanup
├── dataProcessing/                       # Ch 2 (per request): raw bytes -> parsed body + _method
│   ├── index.js                          # readRawBody (configurable limit) + processBody -> { body, files }
│   ├── method.js                         # POST form _method=PUT|PATCH|DELETE override
│   └── contentType/
│       ├── index.js                      # Explicit Content-Type dispatcher
│       ├── json.js                       # application/json & *+json
│       ├── text.js                       # text/plain
│       ├── urlencoded/
│       │   └── index.js                  # Text fields, repeated keys -> array, blank optional omitted
│       └── multipart/
│           ├── index.js                  # Text + raw Buffer files, skips empty unselected file inputs
│           ├── boundary.js               # Extracts boundary from Content-Type
│           ├── parseParts.js             # Splits raw Buffer cleanly (binary bytes untouched)
│           └── readDisposition.js        # name, filename, RFC 5987 filename* (UTF-8), part Content-Type
├── fileStorage/                          # Ch 3 (explicit switch: fileStorage: "disk" | "base64")
│   ├── index.js                          # 2-line explicit selector (defaults to "disk")
│   ├── diskWithMetadata/
│   │   ├── index.js                      # Wires <dataRoot>/uploads/ & ${apiRoot}/uploads/
│   │   ├── saveFiles.js                  # Stages metadata; writes raw bytes only after AJV passes
│   │   └── serveFile.js                  # Streams GET/HEAD /uploads/<storedAs> safely (nosniff + XSS guard)
│   └── base64InJson/
│       └── saveFiles.js                  # Stores { filename, contentType, size, data } inline in JSON
└── routeHandling/                        # Ch 4 (per request): route, CRUD, 201/303, HTTP response
    ├── handleRequest.js                  # Two-pass form parse, /openapi3.json, OPTIONS, /uploads/
    ├── execute.js                        # GET / POST / PUT / PATCH / DELETE (+ canonical int IDs)
    ├── response.js                       # 201 + Location links or safe relative 303 redirect
    └── send.js                           # CORS, Allow, JSON, 204, structured errors
```

---

## Install

Requires Node.js `>=20` and ESM (`"type": "module"`). **Zero extra upload dependencies** (`multer`, `busboy`, `formidable` are not needed).

```bash
npm install openapi-simple
```

> **Package exports (`package.json` `7.0.0`):**
> - `"openapi-simple"` and `"openapi-simple/v7"` → `src/v7/index.js` (`createApp`)
> - `"openapi-simple/v6"` → `src/v6/index.js` (`createApp`)
> - `"openapi-simple/v5"` → `src/v5/index.js` (`createApp`, `startServer`, `buildBlueprint`, `exportBlueprint`)
>
> **Local sibling development:** While iterating on both repos side-by-side before publishing `7.0.0`, a consumer app can depend on `"openapi-simple": "file:../openapi-simple"` (npm creates a symlink/junction so edits take effect immediately). Swap back to a published version or git URL before standalone CI/cloud deployment.

---

## Quick Start (`v7`)

`createApp()` returns **`{ handleRequest, routes }`** so you can mount it cleanly inside any `node:http` server alongside static files and WebSockets:

```js
import { createServer } from "node:http";
import { createApp } from "openapi-simple/v7"; // or just "openapi-simple"

const { handleRequest, routes } = await createApp({
  openapiPath: "./openapi3.json",
  dataRoot: "./data",
  fileStorage: "disk" // "disk" (default) or "base64"
});

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  // Include "/uploads/" when serving files saved by fileStorage: "disk".
  if (
    url.pathname === "/openapi3.json" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/uploads/")
  ) {
    return handleRequest(req, res, url);
  }

  // Serve static files or WebSockets for everything else.
});

for (const route of routes) {
  console.log(`${route.method} ${route.path} -> data/${route.resourceName}.json`);
}

server.listen(3001);
```

No eager `mkdir` is performed at startup:
- `data/` is created lazily on the first write by `json-file-operations-store`.
- `data/uploads/` is created lazily on the first actual file upload in `"disk"` mode.

---

## All Supported Form & Request-Body Combinations

V7 handles every standard HTML form and API payload shape cleanly:

| Format | Case | Parsed result passed to OpenAPI / AJV |
| :--- | :--- | :--- |
| **`application/json`** (`*+json`) | Standard JSON API body | Parsed JSON value (`_method` ignored) |
| **`text/plain`** | Raw plain text body | Raw string (or `undefined` when empty) |
| **`application/x-www-form-urlencoded`** | Text / date / tel fields | `{ date, patientName, mobile }` |
| **`application/x-www-form-urlencoded`** | Blank optional field (`mobile=`) | Omitted so optional `minLength`/`pattern` rules don't fail; blank **required** fields are kept so AJV rejects them |
| **`application/x-www-form-urlencoded`** | Repeated keys (`tags=urgent&tags=vip`) | `{ tags: ["urgent", "vip"] }` |
| **`application/x-www-form-urlencoded`** | Hidden `_method=PUT\|PATCH\|DELETE` on `POST` | Effective method switched, `_method` stripped before AJV validation |
| **`multipart/form-data`** | Text-only fields | `{ body, files: [] }` (does not create `uploads/`) |
| **`multipart/form-data`** | Empty unselected `<input type="file">` (`filename=""`, 0 bytes) | Skipped cleanly (does not create `uploads/` or wipe existing files on `PATCH`) |
| **`multipart/form-data`** | Single file only (no text fields) | `{ attachment: <fileMeta> }` |
| **`multipart/form-data`** | Text fields + single file | `{ date, patientName, attachment: <fileMeta> }` |
| **`multipart/form-data`** | Multiple files on different field names (`front`, `back`) | `{ front: <fileMeta>, back: <fileMeta> }` |
| **`multipart/form-data`** | Multiple files on the same field name (`attachments` with `multiple`) | `{ attachments: [<fileMeta>, <fileMeta>] }` |
| **`multipart/form-data`** | UTF-8 / non-ASCII filename (`filename*=UTF-8''...`) | Decoded safely (falls back to `filename="..."`) |
| **`multipart/form-data`** | Hidden `_method=PUT\|PATCH\|DELETE` + text + file on `POST` | Effective method switched, `_method` stripped, file staged & persisted only after AJV passes |

> **Why `handleRequest.js` parses form bodies twice:**
> 1. **Pass 1** parses without an operation so `_method` can be discovered on `POST`.
> 2. **Pass 2** matches the effective OpenAPI operation (`PUT`, `PATCH`, or `DELETE`) and re-parses with *that* operation's schema so its `required` fields control whether blank inputs are kept or omitted.

---

## HTML Form `_method` Override (`PUT`, `PATCH`, `DELETE`)

Standard HTML `<form>` tags only support `GET` and `POST`. V7 lets you send semantic `PUT`, `PATCH`, and `DELETE` operations from pure zero-JS HTML:

```html
<!-- Edit an appointment (PATCH via action-path ?id=) -->
<form action="/api/v1/appointments/form/update?id=1798684013302" method="POST" enctype="multipart/form-data">
  <input type="hidden" name="_method" value="PATCH">
  <input type="text" name="patientName" value="Ravi Updated" required>
  <input type="file" name="attachment">
  <button type="submit">Update (PATCH)</button>
</form>

<!-- Delete an appointment (DELETE as a sibling form — never nested) -->
<form action="/api/v1/appointments/form/delete?id=1798684013302" method="POST">
  <input type="hidden" name="_method" value="DELETE">
  <button type="submit">Delete (DELETE)</button>
</form>
```

**Important rules:**
- `_method` override is restricted to **`POST`** with **`application/x-www-form-urlencoded`** or **`multipart/form-data`**.
- Only **`PUT`**, **`PATCH`**, and **`DELETE`** are accepted (case-insensitive, trimmed). Any other value (e.g. `TRACE`) returns **`400`**.
- `_method` is **ignored** on `application/json` requests and **stripped** from form bodies before AJV runs (so `additionalProperties: false` passes).
- **Keep `?id=` in the `action` query string** for action-path specs (`"in": "query"`). Putting `<input type="hidden" name="id">` in the body fails AJV with `400` when `additionalProperties: false` is set.

---

## File Storage Modes (`fileStorage/`)

`dataProcessing/contentType/multipart/` stays completely pure — it returns real raw `Buffer` objects without writing to disk or encoding base64. Then `fileStorage/` explicitly handles storage using **two separate folders**:

| Mode | Folder | What goes in `data/<resource>.json` | Where bytes live | Serving endpoint |
| :--- | :--- | :--- | :--- | :--- |
| **`"disk"`** *(default)* | `src/v7/fileStorage/diskWithMetadata/` | `{ filename, contentType, size, storedAs, url }` | `<dataRoot>/uploads/<uuid>-<filename>` | `GET` / `HEAD ${apiRoot}/uploads/<storedAs>` |
| **`"base64"`** | `src/v7/fileStorage/base64InJson/` | `{ filename, contentType, size, data }` | Inline inside the JSON record (base64) | Returned inside JSON response (no `uploads/` dir created) |

### Built-in safety guarantees (`diskWithMetadata`)
- **Zero orphan files on `400`:** disk writes wait until after OpenAPI matching and AJV validation succeed inside `setup/register.js`.
- **Zero orphan files on `404`:** if CRUD returns `>= 400` (e.g. `PATCH` on a missing ID), staged files written for that request are immediately deleted.
- **Unique safe filenames:** `path.basename()` + control/reserved character scrubbing + `crypto.randomUUID()` prefix prevent overwrites and traversal.
- **Safe serving & XSS protection:**
  - `GET /uploads/<storedAs>` rejects `..`, `/`, `\`, `\0`, and bad `%` encoding (`400`).
  - Sets `X-Content-Type-Options: nosniff`.
  - Serves only `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.pdf`, and `.txt` as `inline`; **everything else** (including `.html` and `.svg`) is forced to `application/octet-stream` + `Content-Disposition: attachment`.

Matching OpenAPI 3 schema for `"disk"` mode:

```json
{
  "type": "object",
  "required": ["filename", "contentType", "size", "storedAs", "url"],
  "properties": {
    "filename": { "type": "string" },
    "contentType": { "type": "string" },
    "size": { "type": "integer" },
    "storedAs": { "type": "string" },
    "url": { "type": "string" }
  },
  "additionalProperties": false
}
```

For `"base64"` mode, swap `storedAs` + `url` for `"data": { "type": "string" }`.

---

## Responses & Redirects (`201 + Location` & `303 See Other`)

Redirects are declared **purely in `openapi3.json`** — zero `x-*` extensions:

1. **`201` + `Location` link** (JSON API default): declare `"201"` with `links.<Name>.operationId` (e.g. `"id": "$response.body#/id"`). V7 returns the created JSON plus `Location` and `Access-Control-Expose-Headers: Location`.
2. **`303 See Other` redirect** (native HTML forms): **omit** the default success code (`201`/`200`/`204`) and declare `"303"` using either:
   - `links.<Name>.operationId` (dynamic target like `/api/v1/appointments/show?id=<id>`), or
   - a safe relative `headers.Location.schema.default` (e.g. `"/bookings/v9/"`).
3. **Open-redirect protection:** `Location` defaults must start with a single `/`. Values starting with `//` or `/\` are rejected.

> **Tip when mixing JSON `fetch()` and HTML forms:** Keep separate routes pointing to the same resource tag — e.g. `/api/v1/appointments/{create,update,delete}` returning `201`/`200`/`204` JSON, and `/api/v1/appointments/form/{create,update,delete}` returning `303` to an HTML page. If a `fetch()` caller expects JSON `.id`, redirecting it to an HTML page will break `JSON.parse`.

---

## API Reference (`openapi-simple/v7`)

### `createApp(options)`

| Option | Default | Description |
| :--- | :--- | :--- |
| `openapi` | `undefined` | In-memory OpenAPI 3.x object (takes priority over `openapiPath`). |
| `openapiPath` | `./openapi3.json` | Path to OpenAPI 3.x JSON file resolved from `process.cwd()`. |
| `dataRoot` | `./data` | Directory for JSON data files (and `uploads/` in `"disk"` mode). |
| `apiRoot` | `""` | Optional URL prefix (e.g. `"/poc"` or `"/v1"`). Also prefixes `/uploads/`. |
| `strict` | `true` | Passed to `openapi-backend` — throws at startup on invalid specs. |
| `fileStorage` | `"disk"` | Explicit upload storage strategy: `"disk"` (`diskWithMetadata/`) or `"base64"` (`base64InJson/`). |
| `maxBodyBytes` | `1048576` (1 MB) | Maximum request body size before returning `413`. |

Returns **`{ handleRequest, routes }`** where each item in `routes` is `{ method, path, operationId, resourceName }`.

### Supported HTTP operations (`v7`)

| Method | Store call | Success | Errors |
| :--- | :--- | :--- | :--- |
| `GET` | `readAll()` / `readById(id)` | `200` | `404` |
| `POST` | `append(body)` | `201` (+ `Location` link) or `303` redirect | `400`, `413`, `415` |
| `PUT` | `replaceById(id, body)` | `200` or `303` redirect | `400`, `404`, `413`, `415` |
| `PATCH` | `updateById(id, body)` | `200` or `303` redirect | `400`, `404`, `413`, `415` |
| `DELETE` | `deleteById(id)` | `204` or `303` redirect | `400`, `404` |
| `OPTIONS` | Route-scoped preflight | `204` + `Allow` | `404` |
| `GET /openapi3.json` | Active raw OpenAPI spec | `200` | `405` |
| `GET` / `HEAD /uploads/<storedAs>` | Stream uploaded file (`fileStorage: "disk"`) | `200` | `400`, `403`, `404`, `405` |

- **Canonical integer ID matching:** `"1"` matches numeric `1`, while `"01"` will not alias `1`.
- **Action paths vs REST `/{id}`:** Pick one style per resource prefix so `PUT`/`PATCH`/`DELETE /show` never collides with `/{id}` (`id = "show"`).
- **Safe resource names:** Resource names (first tag or last static segment) are validated against `/^[a-zA-Z0-9_-]+$/`.
- **Bad URL encoding & oversized bodies:** Malformed `%` encoding and null bytes return `400`; bodies over `maxBodyBytes` return `413`; unsupported `Content-Type` returns `415`.

---

## Real-World Showcase (`appointment-notifier-v2`)

[`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2) exercises every layer of `openapi-simple/v7` side-by-side on the same `data/appointments.json` store:

- **Bookings V8 (`/bookings/v8/`):** auto-generated JSON CRUD UI calling `/api/v1/appointments/{show,create,update,delete}` via `fetch()`.
- **Bookings V9 (`/bookings/v9/`):** all-in-one native HTML forms with `enctype="multipart/form-data"`, `_method=PATCH`/`DELETE`, `303` redirects, and **Open file** links (`GET /uploads/...`).
- **Bookings V10 (`/bookings/v10/`):** zero-dependency gallery of **9 standalone story folders** — including zero-JS `urlencoded` create, zero-JS `multipart` upload, edit/replace/keep file, attachment gallery, JSON API explorer (plus `405` proof that `_method` is ignored on JSON), and live `/openapi3.json` contract inspector.

---

## Previous Versions Still Exported (`v5`, `v6`)

- **`openapi-simple/v6`**: leaner pre-upload engine (`setup/` + `runtime/`), `createApp()` → `{ handleRequest, routes }`, supports JSON and `application/x-www-form-urlencoded` without `_method` or `multipart`.
- **`openapi-simple/v5`**: published in npm `5.1.1`. Includes `startServer()`, `buildBlueprint()`, and `exportBlueprint()` for extracting a JSON-safe route plan without starting a server:
  ```bash
  npm run blueprint:v5
  # or custom input/output paths:
  node src/v5/exportBlueprint.js ./openapi3.json ./blueprint.json
  ```

---

## Key Upstream Repos

| Repo / Package | Links | Why it matters |
| :--- | :--- | :--- |
| **`openapi-backend`** | [GitHub](https://github.com/openapistack/openapi-backend) · [npm](https://www.npmjs.com/package/openapi-backend) · [Docs](https://openapistack.co) | Framework-agnostic OpenAPI 3.0/3.1 router, param parser, AJV validator, and `api.getOperations()`. |
| **`json-file-operations-store`** | [GitHub](https://github.com/keshavsoft/json-file-operations-store) · [npm](https://www.npmjs.com/package/json-file-operations-store) | Queued JSON-file CRUD store (`readAll`, `readById`, `append`, `replaceById`, `updateById`, `deleteById`). |
| **`ajv`** | [npm](https://www.npmjs.com/package/ajv) | JSON Schema validator running inside `openapi-backend`. |
| **`@readme/openapi-parser`** | [npm](https://www.npmjs.com/package/@readme/openapi-parser) | OpenAPI 3.0/3.1 validation & `$ref` dereferencing (fork of [`@apidevtools/swagger-parser`](https://www.npmjs.com/package/@apidevtools/swagger-parser)). |
| **`appointment-notifier-v2`** | [GitHub](https://github.com/keshavsoft/appointment-notifier-v2) | Real-world CareCall clinic app showcasing `openapi-simple/v7` + `socket.io`. |

---

## Repo Layout

```text
openapi3.json               # Sample patients spec (v1)
examples/                   # openapi3.v2.json (REST), openapi3.v4.json (action CRUD), blueprint.v4/v5.json
docs/
  index.html                # GitHub Pages documentation site
  STORY.md                  # Full v1 -> v7 evolution story, diagrams & design notes
archive/
  src/v1/ .. src/v4/        # Earlier milestones moved out of src/
src/
  index.js                  # Root export -> ./v7/index.js
  v5/                       # npm 5.1.1 (openapi-backend + startServer + exportBlueprint)
  v6/                       # Two-chapter engine (setup/ + runtime/)
  v7/                       # Four-chapter engine (setup/ + dataProcessing/ + fileStorage/ + routeHandling/)
test/                       # app, v2..v6, v7-dataProcessing.test.js, v7.test.js
data/                       # JSON data directory (created lazily on first write)
```

## Run Tests

```bash
npm test              # Runs test/v7.test.js
npm run test:v7:unit  # Runs test/v7-dataProcessing.test.js (pure parsers + _method)
npm run test:v6       # Runs test/v6.test.js
```

*(On PowerShell with script execution restricted, use `npm.cmd test` or `node --test test/v7.test.js test/v7-dataProcessing.test.js`.)*

## License

MIT — [KeshavSoft](https://github.com/keshavsoft)

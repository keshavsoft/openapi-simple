# The Story Behind `openapi-simple`

How a lean OpenAPI 3 → JSON-file bridge evolved from `v1` to `v7` — including the detours, the side-by-side proof in [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2), why we adopted [`openapi-backend`](https://github.com/openapistack/openapi-backend), how `v6` stripped everything down to `setup/` and `runtime/`, and how `v7` grew into four explicit storytelling chapters handling **all HTML form combinations, `_method` overrides, and zero-dependency file uploads**.

---

## Current Architecture (`v7` — Four Readable Chapters)

`v7` unfolds `v6`'s `runtime/` into three clear chapters so every form combination and file-storage choice has its own folder — nothing generalized, zero extra npm dependencies:

```mermaid
flowchart LR
    Spec["openapi3.json"] --> App["src/v7/app.js<br/>(createApp)"]
    App --> Ch1["1. setup/register.js<br/>(startup)"]
    Req["HTTP request"] --> Ch2["2. dataProcessing/<br/>(contentType/ + method.js)"]
    Ch2 --> Ch3["3. fileStorage/<br/>(diskWithMetadata/ or base64InJson/)"]
    Ch3 --> Ch4["4. routeHandling/<br/>(match, AJV, persist, CRUD, 201/303, send)"]
```

Every piece has one clear owner:

- **[`openapi-backend`](https://github.com/openapistack/openapi-backend)** owns **OpenAPI 3.0/3.1 parsing, `$ref` resolution, path/query/param routing, and AJV validation**.
- **[`json-file-operations-store`](https://github.com/keshavsoft/json-file-operations-store)** owns **queued JSON-file CRUD persistence** (`readAll`, `readById`, `append`, `replaceById`, `updateById`, `deleteById`) — and creates `data/` automatically on the first write.
- **`src/v7/setup/`** *(Chapter 1 — startup)* loops `api.getOperations()`, attaches one `dispatch` handler per `operationId`, persists staged uploads only after OpenAPI matching and AJV validation pass (cleaning them up on `4xx` like `404`), and returns the `routes` summary array.
- **`src/v7/dataProcessing/`** *(Chapter 2 — understand the request)* reads raw bytes (`maxBodyBytes`, default 1 MB), dispatches explicitly by `Content-Type`:
  - `contentType/json.js` & `text.js`: JSON and plain text bodies.
  - `contentType/urlencoded/`: HTML text forms, repeated keys (`tags=a&tags=b` → array), blank optional fields omitted.
  - `contentType/multipart/` (`boundary.js`, `parseParts.js`, `readDisposition.js`, `index.js`): splits raw `Buffer` bytes cleanly — text-only, single file, text + file, multiple fields, repeated field names (`multiple`), empty unselected file input skipped, RFC 5987 UTF-8 `filename*` decoded — keeping real binary `Buffer`s untouched.
  - `method.js`: restricts `_method` (`PUT` / `PATCH` / `DELETE`) override to `POST` form submissions (`urlencoded` or `multipart`) and strips `_method` before validation.
- **`src/v7/fileStorage/`** *(Chapter 3 — two explicit folders, pick with `fileStorage: "disk" | "base64"`)*:
  - `diskWithMetadata/` *(default)*: writes raw bytes lazily to `<dataRoot>/uploads/<uuid>-<filename>`, puts `{ filename, contentType, size, storedAs, url }` in JSON, and streams files safely back from `GET /uploads/<storedAs>` (`nosniff`, `inline` for safe images/PDF/text, `attachment` for HTML/other, path traversal blocked).
  - `base64InJson/`: keeps `{ filename, contentType, size, data: "<base64>" }` inline inside the resource JSON without creating `uploads/`.
- **`src/v7/routeHandling/`** *(Chapter 4 — execute & reply)* runs the two-pass form parse, serves `/openapi3.json`, `OPTIONS`, and `/uploads/`, runs CRUD on `json-file-operations-store`, shapes `201 + Location` / safe `303` redirects, and writes HTTP responses.

---

## Chapter by Chapter (`v1` → `v7`)

### Chapter 1 — `v1`: Keep it ultra-lean
Built while slimming down [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2) (which had just replaced Hono with plain `node:http` and a tiny extract-ready `server/static-simple/` helper). `v1` handled only `GET` and `POST` in ~290 lines with a single dependency ([`json-file-operations-store`](https://www.npmjs.com/package/json-file-operations-store)).

### Chapter 2 — `v2`: Full REST CRUD & OpenAPI responses
A first draft of `v2` tried to add `PUT`, `PATCH`, `DELETE`, and `{id}` path params by hand, but introduced real bugs:
- Bypassed `json-file-operations-store` and rewrote JSON files directly with raw `fs`.
- Fell back to `data/api.json` for untagged `/api/v1/patients` routes.
- Dropped `array`, `email`, `oneOf`, trimmed `minLength`, and `Allow` on `405`.
- Returned `500` on malformed `%` encoding and misread `{clinicId}` as record `id`.

We refactored `v2` to reuse `json-file-operations-store`, switched handler naming from CRUD verbs (`create`/`read`/`replace`/`update`/`remove`) to HTTP methods (`get`/`post`/`put`/`patch`/`delete`), and added `src/v2/response.js` to support pure OpenAPI 3.0.3 **`201 + Location`** links and **`303 See Other`** redirects (including native HTML `<form>` submissions via `application/x-www-form-urlencoded`).

### Chapter 3 — `v3`: Seeking a simpler mental model
While reviewing `v2`, we realized splitting routes into `{ static, dynamic }` added unnecessary conceptual weight for small apps (2–50 endpoints). `v3` stripped it back to the simplest possible two-phase mental model for `GET` and `POST`:
1. **Build once:** turn `openapi3.json` into a flat array `[{ path, method, operationId, resourceName, handle }]`.
2. **At runtime:** `filter` by path → `find` by method → call `endpoint.handle(...)`.

### Chapter 4 — `v4`: The JSON Blueprint insight
To visualize the engine without mentally tracing JS closures, `v4` extracted a pure, JSON-safe snapshot (`createBlueprint(openapi)` → [`examples/blueprint.v4.json`](../examples/blueprint.v4.json)) — data only, with `"handler": "get"` / `"post"` strings instead of functions.

### Chapter 5 — Research Pause: Don't reinvent OpenAPI & AJV
Before hand-rolling `PUT`/`PATCH`/`DELETE`, `{id}` params, and richer validation into `v4`, we paused and surveyed the Node.js ecosystem:

| Package | Links | Strength | Gap vs `openapi-simple` |
| :--- | :--- | :--- | :--- |
| **`openapi-backend`** | [GitHub](https://github.com/openapistack/openapi-backend) · [npm](https://www.npmjs.com/package/openapi-backend) · [Docs](https://openapistack.co) | Framework-agnostic OpenAPI 3.0/3.1 router, param parser, AJV validator, and `api.getOperations()` flattener. | No built-in storage — expects you to write handlers. |
| **`@readme/openapi-parser`** | [npm](https://www.npmjs.com/package/@readme/openapi-parser) | Spec validation & `$ref` dereferencing (fork of [`@apidevtools/swagger-parser`](https://www.npmjs.com/package/@apidevtools/swagger-parser)). | Parsing only. |
| **`fastify-openapi-glue`** | [npm](https://www.npmjs.com/package/fastify-openapi-glue) | Design-first OpenAPI routes for Fastify. | Fastify-only; no JSON store. |
| **`express-openapi-validator`** | [npm](https://www.npmjs.com/package/express-openapi-validator) | Drop-in Express validation middleware. | Express-only; you still write every route. |
| **`json-server`** | [npm](https://www.npmjs.com/package/json-server) | Instant `db.json` CRUD with zero code. | Ignores `openapi3.json`. |
| **Stoplight Prism** | [GitHub](https://github.com/stoplightio/prism) | OpenAPI mock server + contract proxy. | Stateless mock (`POST` doesn't persist). |

**The key realization:** `openapi-backend` *already* has the exact `blueprint` split we invented in `v4` — `api.getOperations()` returns the flat array of parsed operations (data only), and `api.register({ [operationId]: fn })` attaches functions separately!

### Chapter 6 — Side-by-side Proof in `appointment-notifier-v2`
We mounted `openapi-backend` temporarily inside [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2) at `/poc/api/v1/appointments/*`, sharing the exact same `data/appointments.json`:
- Verified **JSON create** (`201 + Location`), **native HTML form create** (`application/x-www-form-urlencoded` + `303` redirect), **AJV validation** (`400` with `details`), **Update** (`PATCH` via `?id=` and `/{id}`, `PUT` full replace), **Delete** (`204`, `404` on repeat), **oversized body** (`413`), **bad `%` encoding** (`400`), and **10 parallel `POST` writes**.
- Confirmed why **not** to mix action paths (`/show`, `/create`) with `/{id}` under the same prefix: `DELETE /appointments/show` matches `/{id}` with `id = "show"`.

### Chapter 7 — `v5`: Clean Home Inside `openapi-simple`
We moved the proven `openapi-backend` glue into `src/v5/`, uninstalled `openapi-backend` from `appointment-notifier-v2`, deleted every temporary `/poc/*` file, and switched `appointment-notifier-v2/app.js` to `import { createApp } from "openapi-simple/v5"`.

Result:
- **`appointment-notifier-v2/package.json`** dropped back to just **2 dependencies**: `openapi-simple` and `socket.io`.
- **`openapi-simple@5.1.1`** (published on npm) ships `v5` with `openapi-backend`, AJV, JSON/form CRUD, `303` redirects, and `blueprint` export.

### Chapter 8 — `v6`: Strip the Extras and Tell the Two-Chapter Story
Looking closely at `src/v5/` alongside `appointment-notifier-v2`, we noticed several leftovers that didn't earn their keep:
- **Redundant eager `mkdir`:** `json-file-operations-{create,update,delete}` already call `mkdir(..., { recursive: true })` on the first write, and `read` returns `[]` on `ENOENT`.
- **Unused `blueprint` wrapper:** `openapi-backend` already owns the parsed operations via `api.getOperations()`.
- **Unused `startServer` and extra return fields:** `appointment-notifier-v2` only imports `createApp` and only uses `{ handleRequest, routes }` (it creates its own `node:http` server alongside static files and Socket.IO).
- **Mixed startup + runtime file:** `methods.js` did both route registration at startup and CRUD execution per request.

`src/v6/` fixed all four without adding new abstractions:
- Exported only `createApp` and returned only `{ handleRequest, routes }`.
- Split files into **`setup/register.js`** (startup) and **`runtime/{handleRequest,readBody,execute,response,send}.js`** (per request).
- Moved earlier milestones `v1`–`v4` into `archive/src/`.

### Chapter 9 — `v7`: Form Combinations, `_method` Override & Vanilla Node.js File Storage
While building real native HTML forms in [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2), three concrete gaps surfaced:

1. **HTML forms only send `GET` and `POST`.** Without JavaScript, a form cannot emit `PUT`, `PATCH`, or `DELETE`.
   - `dataProcessing/method.js` introduces explicit `_method` override strictly on `POST` form submissions (`urlencoded` or `multipart`), accepting only `PUT`, `PATCH`, and `DELETE` (invalid values return `400`, JSON ignores `_method`).
   - `routeHandling/handleRequest.js` parses form bodies in **two passes**: Pass 1 finds `_method`, Pass 2 re-parses with the *effective* OpenAPI operation's schema so its `required` fields control blank inputs, and strips `_method` so `additionalProperties: false` passes.
2. **Real forms arrive in many shapes.**
   - `dataProcessing/contentType/urlencoded/` handles text fields, blank optional omission, and repeated keys (`tags=a&tags=b` → array).
   - `dataProcessing/contentType/multipart/` (`boundary.js`, `parseParts.js`, `readDisposition.js`, `index.js`) handles text-only, empty unselected file inputs (`filename=""`, 0 bytes), single file, text + file, multiple fields, repeated `multiple` file inputs, and RFC 5987 UTF-8 `filename*` headers — keeping raw binary `Buffer`s completely untouched.
3. **Turning uploads into bare base64 strings lost metadata and bloated JSON.**
   - Instead of generalizing storage behind a plugin interface, `src/v7/fileStorage/` puts **two explicit, readable strategies in separate folders**, chosen via `createApp({ fileStorage: "disk" | "base64" })`:
     - **`diskWithMetadata/`** *(default)*: writes raw bytes lazily to `<dataRoot>/uploads/<uuid>-<filename>` **only after** OpenAPI matching and AJV validation pass (cleaning up immediately on `4xx` like `404`), stores `{ filename, contentType, size, storedAs, url }` in JSON, and streams files safely back from `GET /uploads/<storedAs>` (`nosniff`, safe `inline` allowlist vs forced `attachment` for HTML/SVG/other, path traversal blocked).
     - **`base64InJson/`**: stores `{ filename, contentType, size, data }` inline in the resource JSON without creating `uploads/`.

### Chapter 10 — Live Proof in `appointment-notifier-v2` (`V8`, `V9`, `V10`)
We linked `appointment-notifier-v2` directly to its sibling `../openapi-simple` via `"openapi-simple": "file:../openapi-simple"` (npm creates a local directory junction), switched `app.js` to `openapi-simple/v7`, and verified every mode in a real browser:

- **V8 (`/bookings/v8/`):** existing auto-generated JSON `fetch()` CRUD continued working untouched against `/api/v1/appointments/{show,create,update,delete}` (`201`/`200`/`204`).
- **V9 (`/bookings/v9/`):** all-in-one native HTML forms hitting `/api/v1/appointments/form/{create,update,delete}` (`303` → `/bookings/v9/`), including uploading a **3000×2000 PNG (`Screenshot (1).png`, 558 KB)** to `data/uploads/<uuid>-Screenshot (1).png` and opening it directly via `GET /uploads/...`.
- **V10 (`/bookings/v10/`):** zero-dependency showcase of **9 standalone story folders** (no CDN, no shared CSS) — including zero-JS `urlencoded` create (`01`), zero-JS `multipart` upload (`05`), edit/delete `_method` overrides (`03`, `04`), replace-or-keep file (`06`), attachment gallery (`07`), JSON API explorer proving `_method` is ignored on JSON (`08`), and live `/openapi3.json` route inspector (`09`).

The validation-first upload guard also proved itself live during testing: before restarting the server with the updated `openapi3.json`, submitting a form with `attachment` returned `400 additionalProperties` and created **no `data/uploads/` folder and zero orphan files**.

---

## Form & File Combinations Matrix (`v7`)

| Format | Scenario | Behavior |
| :--- | :--- | :--- |
| `application/json` | JSON payload (with or without `_method`) | Parsed JSON; `_method` ignored |
| `text/plain` | Raw text | String (or `undefined` when empty) |
| `urlencoded` | Blank optional field | Omitted (blank required fields kept for AJV) |
| `urlencoded` | Repeated keys (`tags=a&tags=b`) | Array `["a", "b"]` |
| `urlencoded` | `POST` + `_method=PUT\|PATCH\|DELETE` | Switches method, strips `_method` |
| `multipart` | Text-only or empty `<input type="file">` | Skips empty file part; `uploads/` not created |
| `multipart` | Single file only | `{ fieldName: <fileMeta> }` |
| `multipart` | Text + single file | `{ ...fields, fieldName: <fileMeta> }` |
| `multipart` | Multiple distinct file fields | Separate metadata property per field |
| `multipart` | Multiple files on same field (`multiple`) | Array of metadata objects |
| `multipart` | UTF-8 `filename*=UTF-8''...` | Decoded safely (fallback to `filename="..."`) |
| `multipart` | `POST` + `_method=PATCH` + file | Updates record & persists file only after AJV passes |

---

## Key Design Notes & Gotchas

- **YAML vs JSON:** OpenAPI 3 accepts either `.yaml`/`.yml` or `.json`. `openapi-backend` reads `./openapi3.json` paths and JS objects natively.
- **Plain vanilla Node.js vs `busboy`:** `v7`'s `contentType/multipart/` parses small clinic uploads (default 1 MB `maxBodyBytes`, configurable) using only `Buffer`, `node:fs/promises`, and `node:crypto`. Reach for a streaming parser like `busboy` only when you need **50 MB+ streaming uploads** without buffering the body in RAM.
- **Keep `?id=` in the query string for action-path forms:** When an OpenAPI route declares `id` with `"in": "query"` and `additionalProperties: false`, put `?id=<id>` in the form `action` URL — never in `<input type="hidden" name="id">`.
- **Keep JSON routes and `303` HTML redirect routes separate:** Calling `fetch()` on an endpoint that returns `303` to an HTML page returns `200 text/html` after following the redirect, which breaks callers expecting a JSON object with `.id`.
- **Mount `/uploads/` in host servers:** When using `fileStorage: "disk"` inside a custom `node:http` server, forward `pathname.startsWith("/uploads/")` (or `${apiRoot}/uploads/`) to `handleRequest`.
- **Local `file:` sibling dependency vs publishing:** `"openapi-simple": "file:../openapi-simple"` is ideal for local side-by-side editing (npm creates a junction), but swap back to a published version or git URL before standalone CI or cloud deploys where the sibling folder doesn't exist.
- **Action paths vs REST `/{id}`:** Choose one style per resource so `Allow` headers on `405`/`OPTIONS` stay unambiguous and `DELETE /show` never matches `/{id}`.
- **Open-redirect safety:** `headers.Location.schema.default` only emits `303` redirects for relative paths starting with a single `/` (rejects `//...` and `/\...`).
- **Circular `$ref` safety:** Never call `JSON.stringify(api)` or `JSON.stringify(api.getOperations())` directly. Use `app.blueprint` or `exportBlueprint()` from `openapi-simple/v5`.
- **When to move past JSON files:** If an app needs auth/sessions, large media storage/CDNs, joins, transactions, or multi-process write locking, graduate to SQLite/Postgres + object storage + a full framework — and your `openapi3.json` contract comes right along with you.

---

## Bookmarked Links

- `openapi-simple`: [GitHub](https://github.com/keshavsoft/openapi-simple) · [npm](https://www.npmjs.com/package/openapi-simple) · [Docs](https://keshavsoft.github.io/openapi-simple/)
- `openapi-backend`: [GitHub](https://github.com/openapistack/openapi-backend) · [npm](https://www.npmjs.com/package/openapi-backend) · [openapistack.co](https://openapistack.co)
- `json-file-operations-store`: [GitHub](https://github.com/keshavsoft/json-file-operations-store) · [npm](https://www.npmjs.com/package/json-file-operations-store)
- `appointment-notifier-v2`: [GitHub](https://github.com/keshavsoft/appointment-notifier-v2)
- `ajv`: [npm](https://www.npmjs.com/package/ajv)
- `@readme/openapi-parser`: [npm](https://www.npmjs.com/package/@readme/openapi-parser)
- `@apidevtools/swagger-parser`: [npm](https://www.npmjs.com/package/@apidevtools/swagger-parser)
- `json-server`: [npm](https://www.npmjs.com/package/json-server)
- Stoplight Prism: [GitHub](https://github.com/stoplightio/prism)

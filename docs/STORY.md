# The Story Behind `openapi-simple`

How a lean OpenAPI 3 → JSON-file bridge evolved from `v1` to `v6` — including the detours, the side-by-side proof in [`appointment-notifier-v2`](https://github.com/keshavsoft/appointment-notifier-v2), why we adopted [`openapi-backend`](https://github.com/openapistack/openapi-backend), and how `v6` stripped everything down to `setup/` and `runtime/`.

---

## Architecture (`v6`)

```mermaid
flowchart LR
    Spec["openapi3.json"] --> App["src/v6/app.js<br/>(createApp)"]
    App --> Setup["setup/register.js<br/>(Chapter 1: startup)"]
    Setup --> Routes["routes array +<br/>dispatch() attached"]
    Req["HTTP request"] --> Handle["runtime/handleRequest.js<br/>(Chapter 2: per request)"]
    Handle --> Body["runtime/readBody.js<br/>(JSON or form)"]
    Handle --> Backend["openapi-backend<br/>(match + AJV)"]
    Backend --> Exec["runtime/execute.js<br/>(CRUD on store)"]
    Exec --> Resp["runtime/response.js<br/>(201 + Location / 303)"]
    Resp --> Send["runtime/send.js<br/>(CORS, headers, JSON)"]
```

Every piece has one clear owner:

- **[`openapi-backend`](https://github.com/openapistack/openapi-backend)** owns **OpenAPI 3.0/3.1 parsing, `$ref` resolution, path/query/param routing, and AJV validation**.
- **[`json-file-operations-store`](https://github.com/keshavsoft/json-file-operations-store)** owns **queued JSON-file CRUD persistence** (`readAll`, `readById`, `append`, `replaceById`, `updateById`, `deleteById`) — and creates `data/` automatically on the first write.
- **`src/v6/setup/`** runs **once at startup** — loops `api.getOperations()`, attaches one `dispatch` handler to each `operationId`, and returns the `routes` summary array.
- **`src/v6/runtime/`** runs **on every incoming request** — checks URL encoding, reads JSON or HTML form (`application/x-www-form-urlencoded`) bodies, runs CRUD on the store, shapes `Location` / `303` responses, and sends HTTP output.

---

## Chapter by Chapter (`v1` → `v6`)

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
- **`appointment-notifier-v2/package.json`** is back down to just **2 dependencies**: `openapi-simple` and `socket.io`.
- **`openapi-simple@5.1.1`** (currently published on npm) ships `v5` with `openapi-backend`, AJV, JSON/form CRUD, `303` redirects, and `blueprint` export.

### Chapter 8 — `v6`: Strip the Extras and Tell the Two-Chapter Story
Looking closely at `src/v5/` alongside `appointment-notifier-v2`, we noticed several leftovers that didn't earn their keep:
- **Redundant eager `mkdir`:** `json-file-operations-{create,update,delete}` already call `mkdir(..., { recursive: true })` on the first write, and `read` returns `[]` on `ENOENT`.
- **Unused `blueprint` wrapper:** `openapi-backend` already owns the parsed operations via `api.getOperations()`.
- **Unused `startServer` and extra return fields:** `appointment-notifier-v2` only imports `createApp` and only uses `{ handleRequest, routes }` (it creates its own `node:http` server alongside static files and Socket.IO).
- **Mixed startup + runtime file:** `methods.js` did both route registration at startup and CRUD execution per request.

`src/v6/` fixes all four without adding new abstractions:
- Exports only `createApp` and returns only `{ handleRequest, routes }`.
- Moves files into **`setup/register.js`** (Chapter 1: startup — builds `routes` array and attaches `dispatch`) and **`runtime/{handleRequest,readBody,execute,response,send}.js`** (Chapter 2: per request).
- Moves earlier milestones `v1`–`v4` into `archive/src/`, leaving only `v5` and `v6` in `src/`; ready to bump and publish after `5.1.1`.

---

## Key Design Notes & Gotchas

- **YAML vs JSON:** OpenAPI 3 accepts either `.yaml`/`.yml` or `.json`. `openapi-backend` reads `./openapi3.json` paths and JS objects natively — docs just happen to show `.yml` examples.
- **Plain HTML `<form method="POST">` vs `multipart/form-data`:** Normal HTML forms (text/date/tel inputs) send **`application/x-www-form-urlencoded`**, parsed natively with `new URLSearchParams(raw)`. `multipart/form-data` is only needed for `<input type="file">` uploads (when needed, use a dedicated parser like `busboy`).
- **Action paths vs REST `/{id}`:** Choose one style per resource so `Allow` headers on `405`/`OPTIONS` stay unambiguous.
- **Circular `$ref` safety:** Never call `JSON.stringify(api)` or `JSON.stringify(api.getOperations())` directly. Use `app.blueprint` or `exportBlueprint()` from `openapi-simple/v5` (which extracts a clean, JSON-safe summary with `schemaRef`).
- **Open-redirect safety:** `headers.Location.schema.default` only emits `303` redirects for relative paths starting with `/` (rejects `//...` and `/\...`).
- **Engine warning note:** `@apidevtools/json-schema-ref-parser@16.x` (transitive dep of `openapi-backend`) prints an engine notice below Node `22.19.0`; it runs cleanly on Node `22.18.0` and `>=20`.
- **When to move past JSON files:** If an app needs auth/sessions, file uploads, joins, transactions, or multi-process write locking, graduate to SQLite/Postgres and a full framework (e.g., Hono, Fastify, or Express) — and your `openapi3.json` and `blueprint.json` come right along with you.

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

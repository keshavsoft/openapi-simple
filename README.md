# @keshavsoft/openapi-ks

Minimal OpenAPI 3.0.3 HTTP API bridge backed by `json-file-operations-store`, with versioned engine code under `src/`.

## Install

```bash
npm install @keshavsoft/openapi-ks
```

## Quick start

```js
import { readFile } from "node:fs/promises";
import { startServer } from "@keshavsoft/openapi-ks";

const openapi = JSON.parse(await readFile("./openapi3.json", "utf8"));
await startServer({ openapi, port: 3005 }); // writes JSON files under ./data in process.cwd()
```

Options for `startServer` / `createApp`:
- `openapi` — in-memory OpenAPI 3.x object (takes priority over `openapiPath`).
- `openapiPath` — path to OpenAPI 3.x JSON file (defaults to `./openapi3.json` in `process.cwd()`).
- `port` — server port (defaults to `PORT` env or `3005`).
- `host` — optional bind host (defaults to `HOST` env or all interfaces).
- `dataRoot` — data folder (defaults to `./data` in `process.cwd()`).

## Repo layout

- `openapi3.json` — sample OpenAPI 3.0.3 spec (`patients`: `create` and `read`).
- `data/` — JSON data directory (`data/patients.json`).
- `src/index.js` — package root export (re-exports latest version `./v1/index.js`).
- `src/v1/` — versioned engine (`index.js`, `app.js`, `crud/create.js`, `crud/read.js`).
- `test/` — `app.test.js`, `create.bat`, `read.bat`.

## License

MIT — KeshavSoft.
# openapi-simple

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { OpenAPIBackend } from "openapi-backend";
import { buildBlueprint } from "./blueprint.js";

function normalizeApiRoot(rawRoot = "") {
  if (!rawRoot || rawRoot === "/") return "";
  const withLead = rawRoot.startsWith("/") ? rawRoot : `/${rawRoot}`;
  return withLead.replace(/\/+$/, "");
}

// Initialize openapi-backend without starting a server and pull out the JSON-safe blueprint.
export async function exportBlueprint({
  openapi,
  openapiPath = path.resolve(process.cwd(), "openapi3.json"),
  outputPath,
  apiRoot = "",
  strict = true
} = {}) {
  const rawOpenApi = openapi !== undefined
    ? openapi
    : JSON.parse(await readFile(path.resolve(process.cwd(), openapiPath), "utf8"));

  const api = new OpenAPIBackend({
    definition: structuredClone(rawOpenApi),
    apiRoot: normalizeApiRoot(apiRoot) || undefined,
    strict
  });
  await api.init();

  const blueprint = buildBlueprint(api, rawOpenApi);

  let writtenPath = null;
  if (outputPath) {
    writtenPath = path.resolve(process.cwd(), outputPath);
    await writeFile(writtenPath, `${JSON.stringify(blueprint, null, 2)}\n`, "utf8");
  }

  return { blueprint, outputPath: writtenPath };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , openapiPath, outputPath = "blueprint.json"] = process.argv;
  const result = await exportBlueprint({
    ...(openapiPath ? { openapiPath } : {}),
    outputPath
  });
  console.log(`Blueprint written to ${result.outputPath}`);
}

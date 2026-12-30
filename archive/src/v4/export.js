import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createBlueprint } from "./createBlueprint.js";

export async function exportBlueprint({
  openapiPath = path.resolve(process.cwd(), "openapi3.json"),
  outputPath = path.resolve(process.cwd(), "blueprint.json")
} = {}) {
  const fullInput = path.resolve(process.cwd(), openapiPath);
  const fullOutput = path.resolve(process.cwd(), outputPath);
  const openapi = JSON.parse(await readFile(fullInput, "utf8"));
  const blueprint = createBlueprint(openapi);

  await writeFile(fullOutput, `${JSON.stringify(blueprint, null, 2)}\n`, "utf8");
  return { blueprint, outputPath: fullOutput };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , openapiPath, outputPath] = process.argv;
  const result = await exportBlueprint({
    ...(openapiPath ? { openapiPath } : {}),
    ...(outputPath ? { outputPath } : {})
  });
  console.log(`Blueprint written to ${result.outputPath}`);
}

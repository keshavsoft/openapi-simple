import { readFile } from "node:fs/promises";
import path from "node:path";

export async function loadSpec({ openapi, openapiPath }) {
  if (openapi !== undefined) return openapi;
  return JSON.parse(await readFile(path.resolve(process.cwd(), openapiPath), "utf8"));
}

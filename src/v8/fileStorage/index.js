import { createFileStorage as createDiskWithMetadata } from "./diskWithMetadata/index.js";
import { createFileStorage as createBase64InJson } from "./base64InJson/saveFiles.js";

export function createFileStorage({ mode = "disk", dataRoot, apiRoot = "" } = {}) {
  if (mode === "disk") return createDiskWithMetadata({ dataRoot, apiRoot });
  if (mode === "base64") return createBase64InJson();
  throw new TypeError(`Unknown fileStorage mode "${mode}". Expected "disk" or "base64".`);
}

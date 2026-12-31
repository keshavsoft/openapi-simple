import path from "node:path";
import { createSaveFiles } from "./saveFiles.js";
import { createServeFile } from "./serveFile.js";

export function createFileStorage({ dataRoot, apiRoot = "" }) {
  const uploadsRoot = path.resolve(dataRoot, "uploads");
  const uploadPrefix = `${apiRoot}/uploads/`;
  return {
    mode: "disk",
    prepareFiles: createSaveFiles({ uploadsRoot, uploadPrefix }),
    serveIfUpload: createServeFile({ uploadsRoot, uploadPrefix })
  };
}

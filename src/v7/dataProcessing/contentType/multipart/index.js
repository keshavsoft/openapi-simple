import { extractBoundary } from "./boundary.js";
import { parseParts } from "./parseParts.js";
import { readDisposition } from "./readDisposition.js";

function appendField(target, key, value) {
  if (Object.hasOwn(target, key)) {
    target[key] = Array.isArray(target[key]) ? [...target[key], value] : [target[key], value];
  } else {
    target[key] = value;
  }
}

export function parseMultipart(rawBody, contentTypeHeader, operation) {
  const buffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || "", "utf8");
  if (buffer.length === 0) return { body: undefined, files: [] };

  const schema = operation?.requestBody?.content?.["multipart/form-data"]?.schema;
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const boundary = extractBoundary(contentTypeHeader);
  const parts = parseParts(buffer, boundary);

  const body = {};
  const files = [];

  for (const part of parts) {
    const info = readDisposition(part.headers);
    if (!info) continue;

    if (info.isFile) {
      // Browsers send an empty file part (filename="", 0 bytes) when no file is picked.
      if (info.filename === "" && part.data.length === 0) continue;
      files.push({
        fieldName: info.fieldName,
        filename: info.filename || "file",
        contentType: info.contentType.split(";", 1)[0].trim().toLowerCase() || "application/octet-stream",
        size: part.data.length,
        buffer: part.data
      });
      continue;
    }

    const value = part.data.toString("utf8");
    if (value === "" && !required.has(info.fieldName)) continue;
    appendField(body, info.fieldName, value);
  }

  return {
    body: Object.keys(body).length ? body : undefined,
    files
  };
}

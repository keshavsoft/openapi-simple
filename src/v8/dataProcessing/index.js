import { contentTypeOf, parseContentType } from "./contentType/index.js";

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export async function readRawBody(req, limit = DEFAULT_MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function processBody({ rawBody, headers, operation }) {
  const type = contentTypeOf(headers);
  const input = type === "multipart/form-data" ? rawBody : rawBody.toString("utf8");
  const parsed = parseContentType({ rawBody: input, headers, operation });
  if (type === "multipart/form-data") return parsed;
  return { body: parsed, files: [] };
}

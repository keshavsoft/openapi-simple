import { parseJson } from "./json.js";
import { parseUrlEncoded } from "./urlencoded/index.js";
import { parseMultipart } from "./multipart/index.js";
import { parseText } from "./text.js";

export function contentTypeOf(headers = {}) {
  return String(headers["content-type"] || "application/json").split(";", 1)[0].trim().toLowerCase();
}

export function parseContentType({ rawBody, headers, operation }) {
  const type = contentTypeOf(headers);
  if (type === "application/json" || type.endsWith("+json")) return parseJson(rawBody);
  if (type === "application/x-www-form-urlencoded") return parseUrlEncoded(rawBody, operation);
  if (type === "multipart/form-data") return parseMultipart(rawBody, String(headers["content-type"] || ""), operation);
  if (type === "text/plain") return parseText(rawBody);
  throw Object.assign(new Error(`Unsupported Content-Type: ${type}`), { status: 415 });
}

const MAX_BODY_BYTES = 1024 * 1024;

function requiredFieldsForForm(operation) {
  const schema = operation?.requestBody?.content?.["application/x-www-form-urlencoded"]?.schema;
  return new Set(Array.isArray(schema?.required) ? schema.required : []);
}

export async function readBody(req, operation, limit = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return undefined;

  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const required = requiredFieldsForForm(operation);
    const body = {};
    for (const [key, value] of new URLSearchParams(raw)) {
      if (value === "" && !required.has(key)) continue;
      body[key] = value;
    }
    return body;
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON"), { status: 400 });
  }
}

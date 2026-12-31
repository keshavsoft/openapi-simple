export function parseUrlEncoded(raw, operation) {
  if (!raw) return undefined;
  const schema = operation?.requestBody?.content?.["application/x-www-form-urlencoded"]?.schema;
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const body = {};

  for (const [key, value] of new URLSearchParams(raw)) {
    if (value === "" && !required.has(key)) continue;
    if (Object.hasOwn(body, key)) {
      body[key] = Array.isArray(body[key]) ? [...body[key], value] : [body[key], value];
    } else {
      body[key] = value;
    }
  }

  return Object.keys(body).length ? body : undefined;
}

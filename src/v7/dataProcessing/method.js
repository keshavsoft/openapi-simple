const OVERRIDABLE_METHODS = new Set(["PUT", "PATCH", "DELETE"]);

export function resolveMethod(method = "GET", body, contentType = "") {
  const originalMethod = String(method).toUpperCase();
  const type = String(contentType).split(";", 1)[0].trim().toLowerCase();
  const isForm = type === "application/x-www-form-urlencoded" || type === "multipart/form-data";
  if (originalMethod !== "POST" || !isForm || !body || typeof body !== "object" || Array.isArray(body)) {
    return { method: originalMethod, body };
  }

  const requested = body._method;
  if (requested === undefined) return { method: originalMethod, body };
  if (typeof requested !== "string" || !OVERRIDABLE_METHODS.has(requested.trim().toUpperCase())) {
    throw Object.assign(new Error("Invalid _method override"), { status: 400 });
  }

  const cleanBody = { ...body };
  delete cleanBody._method;
  return { method: requested.trim().toUpperCase(), body: cleanBody };
}

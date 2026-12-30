const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function resolveSchema(openapi, schema) {
  if (!schema || typeof schema !== "object") return undefined;
  if (typeof schema.$ref !== "string") return schema;
  const prefix = "#/components/schemas/";
  if (!schema.$ref.startsWith(prefix)) return undefined;
  return openapi.components?.schemas?.[schema.$ref.slice(prefix.length)];
}

function matchesPropertySchema(openapi, rawSchema, value, key) {
  const propSchema = resolveSchema(openapi, rawSchema);
  if (!propSchema || typeof propSchema !== "object") return null;

  if (Array.isArray(propSchema.oneOf)) {
    const valid = propSchema.oneOf.some(
      (branch) => matchesPropertySchema(openapi, branch, value, key) === null
    );
    return valid ? null : `${key} does not match any allowed schema`;
  }
  if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(value)) {
    return `${key} must be one of: ${propSchema.enum.join(", ")}`;
  }

  if (propSchema.type === "string") {
    if (typeof value !== "string") return `${key} must be a string`;
    if (typeof propSchema.minLength === "number" && value.trim().length < propSchema.minLength) {
      return `${key} must be at least ${propSchema.minLength} characters`;
    }
    if (typeof propSchema.maxLength === "number" && value.length > propSchema.maxLength) {
      return `${key} must be at most ${propSchema.maxLength} characters`;
    }
    if (typeof propSchema.pattern === "string" && !new RegExp(propSchema.pattern).test(value)) {
      return `${key} format is invalid`;
    }
    if (propSchema.format === "email" && !EMAIL_PATTERN.test(value)) {
      return `${key} must be a valid email address`;
    }
  } else if (propSchema.type === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) return `${key} must be an integer`;
  } else if (propSchema.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return `${key} must be a number`;
  } else if (propSchema.type === "boolean") {
    if (typeof value !== "boolean") return `${key} must be a boolean`;
  } else if (propSchema.type === "array") {
    if (!Array.isArray(value)) return `${key} must be an array`;
  } else if (propSchema.type === "object") {
    return validateAgainstSchema(openapi, propSchema, value);
  }

  return null;
}

export function validateAgainstSchema(openapi, schema, body) {
  const resolved = resolveSchema(openapi, schema);
  if (!resolved || typeof resolved !== "object" || resolved.type !== "object") return null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Request body must be a JSON object";
  }

  const properties = resolved.properties ?? {};
  for (const key of resolved.required ?? []) {
    if (body[key] === undefined || body[key] === null) return `${key} is required`;
  }
  for (const [key, propSchema] of Object.entries(properties)) {
    if (!(key in body) || body[key] === undefined) continue;
    const error = matchesPropertySchema(openapi, propSchema, body[key], key);
    if (error) return error;
  }
  if (resolved.additionalProperties === false) {
    const unknownKey = Object.keys(body).find((key) => !(key in properties));
    if (unknownKey) return `Unexpected property "${unknownKey}"`;
  }

  return null;
}

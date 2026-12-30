const SCHEMA_REF_PREFIX = "#/components/schemas/";

export function resolveSchema(openapi, schema) {
  if (!schema || typeof schema !== "object") return undefined;
  if (typeof schema.$ref !== "string") return schema;
  if (!schema.$ref.startsWith(SCHEMA_REF_PREFIX)) return undefined;
  return openapi.components?.schemas?.[schema.$ref.slice(SCHEMA_REF_PREFIX.length)];
}


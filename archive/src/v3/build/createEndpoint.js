import get from "./methods/get.js";
import post from "./methods/post.js";
import { resolveSchema } from "./resolveSchema.js";
import { validateBody } from "./validate.js";
import { readBody } from "../runtime/readBody.js";
import { sendJson } from "../runtime/send.js";

const METHODS = {
  GET: { handler: get, hasBody: false },
  POST: { handler: post, hasBody: true }
};

export const ALLOWED_METHODS = new Set(Object.keys(METHODS));

export function createEndpoint({ path, method, operation, resourceName, resource, openapi }) {
  const { handler, hasBody } = METHODS[method];
  const rawSchema = operation?.requestBody?.content?.["application/json"]?.schema;
  const resolvedSchema = resolveSchema(openapi, rawSchema);

  async function handle(req, res, { query } = {}) {
    const body = hasBody ? await readBody(req) : undefined;
    if (hasBody && resolvedSchema) {
      const error = validateBody(openapi, resolvedSchema, body);
      if (error) return sendJson(res, 400, { error });
    }

    const result = await handler(resource, { req, body, query });
    return sendJson(res, result.status, result.data);
  }

  return {
    path,
    method,
    operationId: operation?.operationId,
    resourceName,
    handle
  };
}

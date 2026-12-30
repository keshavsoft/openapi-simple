import { runWithId } from "./runWithId.js";

export default async function patch(resource, { id, body }) {
  if (id === undefined) {
    return { status: 400, data: { error: "PATCH requires an id (path parameter or ?id= query)" } };
  }

  const updated = await runWithId(id, (candidate) => resource.updateById(candidate, body));
  if (updated == null) return { status: 404, data: { error: "Not found" } };
  return { status: 200, data: updated };
}

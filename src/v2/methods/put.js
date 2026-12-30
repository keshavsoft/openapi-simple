import { runWithId } from "./runWithId.js";

export default async function put(resource, { id, body }) {
  if (id === undefined) {
    return { status: 400, data: { error: "PUT requires an id (path parameter or ?id= query)" } };
  }

  const replaced = await runWithId(id, (candidate) => resource.replaceById(candidate, body));
  if (replaced == null) return { status: 404, data: { error: "Not found" } };
  return { status: 200, data: replaced };
}

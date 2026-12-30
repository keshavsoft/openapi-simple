import { runWithId } from "./runWithId.js";

export default async function deleteMethod(resource, { id }) {
  if (id === undefined) {
    return { status: 400, data: { error: "DELETE requires an id (path parameter or ?id= query)" } };
  }

  const deleted = await runWithId(id, (candidate) => resource.deleteById(candidate));
  if (deleted == null) return { status: 404, data: { error: "Not found" } };
  return { status: 204 };
}

import { runWithId } from "./runWithId.js";

export default async function get(resource, { id }) {
  if (id === undefined) {
    return { status: 200, data: await resource.readAll() };
  }

  const row = await runWithId(id, (candidate) => resource.readById(candidate));
  if (row == null) return { status: 404, data: { error: "Not found" } };
  return { status: 200, data: row };
}

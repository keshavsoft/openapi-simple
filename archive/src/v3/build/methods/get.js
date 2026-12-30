const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9]\d*)$/;

export default async function get(resource, { query }) {
  const id = query?.get("id")?.trim();
  if (!id) {
    return { status: 200, data: await resource.readAll() };
  }

  let row = await resource.readById(id);
  if (row == null && CANONICAL_INTEGER_PATTERN.test(id)) {
    row = await resource.readById(Number(id));
  }
  if (row == null) return { status: 404, data: { error: "Not found" } };
  return { status: 200, data: row };
}

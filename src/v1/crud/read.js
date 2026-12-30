export default async function read(resource, { query }) {
  const rawId = query?.get("id")?.trim();
  if (!rawId) {
    return { status: 200, data: await resource.readAll() };
  }

  let row = await resource.readById(rawId);
  if (row == null && /^-?\d+$/.test(rawId)) {
    row = await resource.readById(Number(rawId));
  }
  if (row == null) {
    return { status: 404, data: { error: "Not found" } };
  }
  return { status: 200, data: row };
}

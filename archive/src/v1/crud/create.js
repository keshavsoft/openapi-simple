export default async function create(resource, { body }) {
  const created = await resource.append(body);
  return { status: 201, data: created };
}

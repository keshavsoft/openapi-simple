export default async function post(resource, { body }) {
  const created = await resource.append(body);
  return { status: 201, data: created };
}


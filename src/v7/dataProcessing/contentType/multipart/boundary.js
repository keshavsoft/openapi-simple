export function extractBoundary(contentType = "") {
  const match = String(contentType).match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = match?.[1] || match?.[2]?.trim();
  if (!boundary) {
    throw Object.assign(new Error("Multipart boundary is missing"), { status: 400 });
  }
  return boundary;
}

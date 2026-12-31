const CRLF = Buffer.from("\r\n");
const HEADER_SEPARATOR = Buffer.from("\r\n\r\n");
const CLOSING_MARK = Buffer.from("--");

export function parseParts(buffer, boundary) {
  if (!buffer || buffer.length === 0) return [];

  const delimiter = Buffer.from(`--${boundary}`);
  const nextBoundary = Buffer.concat([CRLF, delimiter]);
  const parts = [];
  let cursor = 0;

  while (true) {
    const start = buffer.indexOf(delimiter, cursor);
    if (start < 0) break;

    let partStart = start + delimiter.length;
    if (buffer.subarray(partStart, partStart + 2).equals(CLOSING_MARK)) break;
    if (buffer.subarray(partStart, partStart + 2).equals(CRLF)) partStart += 2;

    const headerEnd = buffer.indexOf(HEADER_SEPARATOR, partStart);
    if (headerEnd < 0) {
      throw Object.assign(new Error("Malformed multipart headers"), { status: 400 });
    }

    const headers = buffer.subarray(partStart, headerEnd).toString("utf8");
    const dataStart = headerEnd + 4;
    const dataEnd = buffer.indexOf(nextBoundary, dataStart);
    if (dataEnd < 0) {
      throw Object.assign(new Error("Malformed multipart body"), { status: 400 });
    }

    parts.push({ headers, data: buffer.subarray(dataStart, dataEnd) });
    cursor = dataEnd + 2;
  }

  return parts;
}

function headerValue(headers, targetName) {
  const prefix = `${targetName.toLowerCase()}:`;
  const line = headers.split("\r\n").find((item) => item.toLowerCase().startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : "";
}

function quotedOrTokenParam(disposition, paramName) {
  const pattern = new RegExp(`(?:^|;)\\s*${paramName}=(?:(?:"([^"]*)")|([^;\\s]+))`, "i");
  const match = disposition.match(pattern);
  return match?.[1] ?? match?.[2];
}

function decodeExtendedFilename(disposition) {
  const match = disposition.match(/(?:^|;)\s*filename\*=([^';\s]*)'[^']*'([^;\s]+)/i);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[2]);
  } catch {
    return match[2];
  }
}

export function readDisposition(headers) {
  const disposition = headerValue(headers, "content-disposition");
  const fieldName = quotedOrTokenParam(disposition, "name");
  if (!fieldName) return null;

  const extendedFilename = decodeExtendedFilename(disposition);
  const plainFilename = quotedOrTokenParam(disposition, "filename");
  const rawFilename = extendedFilename ?? plainFilename;
  const isFile = rawFilename !== undefined;
  const contentType = headerValue(headers, "content-type") || (isFile ? "application/octet-stream" : "text/plain");

  return { fieldName, isFile, filename: rawFilename, contentType };
}

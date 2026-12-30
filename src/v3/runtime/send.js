const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

export function methodHeaders(allowedMethods) {
  return {
    Allow: allowedMethods,
    "Access-Control-Allow-Methods": allowedMethods
  };
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const headers = { ...CORS_HEADERS, ...extraHeaders };
  if (status === 204 || data === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data));
}

export function sendError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) {
    console.error(error);
    return sendJson(res, status, { error: "Internal server error" });
  }
  return sendJson(res, status, { error: error.message || "Bad request" });
}

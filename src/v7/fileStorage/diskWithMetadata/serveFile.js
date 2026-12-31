import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { methodHeaders, sendJson } from "../../routeHandling/send.js";

const SAFE_INLINE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8"
};

function displayFilename(storedAs) {
  return storedAs.replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, "") || storedAs;
}

export function createServeFile({ uploadsRoot, uploadPrefix }) {
  return async function serveIfUpload(req, res, pathname) {
    if (!pathname.startsWith(uploadPrefix)) return false;

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "Method not allowed" }, methodHeaders("GET, HEAD"));
      return true;
    }

    const encodedName = pathname.slice(uploadPrefix.length);
    let decodedName;
    try {
      decodedName = decodeURIComponent(encodedName);
    } catch {
      sendJson(res, 400, { error: "Invalid upload filename" });
      return true;
    }

    if (
      !decodedName ||
      decodedName === "." ||
      decodedName === ".." ||
      decodedName.includes("/") ||
      decodedName.includes("\\") ||
      decodedName.includes("\0") ||
      path.basename(decodedName) !== decodedName
    ) {
      sendJson(res, 400, { error: "Invalid upload filename" });
      return true;
    }

    const filePath = path.resolve(uploadsRoot, decodedName);
    if (!filePath.startsWith(uploadsRoot + path.sep)) {
      sendJson(res, 403, { error: "Forbidden" });
      return true;
    }

    let info;
    try {
      info = await stat(filePath);
    } catch (error) {
      if (error.code === "ENOENT") {
        sendJson(res, 404, { error: "File not found" });
        return true;
      }
      throw error;
    }
    if (!info.isFile()) {
      sendJson(res, 404, { error: "File not found" });
      return true;
    }

    const ext = path.extname(decodedName).toLowerCase();
    const safeType = SAFE_INLINE_TYPES[ext];
    const disposition = safeType ? "inline" : "attachment";
    const originalName = displayFilename(decodedName).replace(/["\r\n]/g, "_");

    res.writeHead(200, {
      "Content-Type": safeType || "application/octet-stream",
      "Content-Length": info.size,
      "Content-Disposition": `${disposition}; filename="${originalName}"; filename*=UTF-8''${encodeURIComponent(originalName)}`,
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*"
    });

    if (req.method === "HEAD") {
      res.end();
      return true;
    }

    createReadStream(filePath).on("error", () => res.destroy()).pipe(res);
    return true;
  };
}

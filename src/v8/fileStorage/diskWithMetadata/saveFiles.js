import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

function sanitizeFilename(rawName = "file") {
  const base = path.basename(String(rawName));
  const cleaned = base.replace(/[\0/\\:*?"<>|\r\n]+/g, "_").trim();
  return cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : "file";
}

function attachFile(target, fieldName, value) {
  if (Object.hasOwn(target, fieldName)) {
    target[fieldName] = Array.isArray(target[fieldName])
      ? [...target[fieldName], value]
      : [target[fieldName], value];
  } else {
    target[fieldName] = value;
  }
}

export function createSaveFiles({ uploadsRoot, uploadPrefix }) {
  return function prepareFiles(files = []) {
    if (!files.length) return { fieldsWithFiles: {}, persist: null, cleanup: null };

    const fieldsWithFiles = {};
    const staged = [];

    for (const file of files) {
      const filename = sanitizeFilename(file.filename);
      const storedAs = `${randomUUID()}-${filename}`;
      const diskPath = path.join(uploadsRoot, storedAs);
      const metadata = {
        filename,
        contentType: file.contentType,
        size: file.size,
        storedAs,
        url: `${uploadPrefix}${encodeURIComponent(storedAs)}`
      };
      attachFile(fieldsWithFiles, file.fieldName, metadata);
      staged.push({ diskPath, buffer: file.buffer });
    }

    const writtenPaths = [];
    const persist = async () => {
      await mkdir(uploadsRoot, { recursive: true });
      for (const item of staged) {
        await writeFile(item.diskPath, item.buffer);
        writtenPaths.push(item.diskPath);
      }
    };

    const cleanup = async () => {
      for (const filePath of writtenPaths) {
        await unlink(filePath).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
      writtenPaths.length = 0;
    };

    return { fieldsWithFiles, persist, cleanup };
  };
}

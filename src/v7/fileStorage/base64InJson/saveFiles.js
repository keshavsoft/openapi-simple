function attachFile(target, fieldName, value) {
  if (Object.hasOwn(target, fieldName)) {
    target[fieldName] = Array.isArray(target[fieldName])
      ? [...target[fieldName], value]
      : [target[fieldName], value];
  } else {
    target[fieldName] = value;
  }
}

export function createFileStorage() {
  return {
    mode: "base64",
    prepareFiles(files = []) {
      const fieldsWithFiles = {};
      for (const file of files) {
        attachFile(fieldsWithFiles, file.fieldName, {
          filename: file.filename,
          contentType: file.contentType,
          size: file.size,
          data: file.buffer.toString("base64")
        });
      }
      return { fieldsWithFiles, persist: null, cleanup: null };
    },
    serveIfUpload: () => false
  };
}

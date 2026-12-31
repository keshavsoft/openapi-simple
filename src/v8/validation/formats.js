import addFormats from "ajv-formats";

/**
 * Plug-and-play AJV format validation plugin for OpenAPI 3 schemas.
 *
 * Registers standard string formats (`date`, `date-time`, `time`, `email`,
 * `uri`, `uuid`, etc.) via `ajv-formats`. To remove, restrict, or replace
 * format validation, edit or disable only this module.
 *
 * @param {boolean | string[] | object} [formats=true]
 * @returns {((ajv: import("ajv").default) => import("ajv").default) | undefined}
 */
export function createAjvFormatsPlugin(formats = true) {
  if (!formats) return undefined;
  const options = formats === true ? undefined : formats;
  return (ajv) => {
    addFormats(ajv, options);
    return ajv;
  };
}

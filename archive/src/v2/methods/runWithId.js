const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9]\d*)$/;

export async function runWithId(rawId, operation) {
  let result = await operation(rawId);
  if (result == null && typeof rawId === "string" && CANONICAL_INTEGER_PATTERN.test(rawId)) {
    result = await operation(Number(rawId));
  }
  return result;
}

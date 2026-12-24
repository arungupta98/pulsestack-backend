/**
 * Checks whether an error is a MongoDB duplicate-key error (code 11000).
 */
export function isMongoDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === 11000) {
    return true;
  }

  if (typeof record.cause === "object" && record.cause !== null) {
    return (record.cause as { code?: unknown }).code === 11000;
  }

  return false;
}

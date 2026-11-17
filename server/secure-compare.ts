import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time check of an `Authorization: Bearer <secret>` header.
 *
 * Both sides are hashed first so the comparison is over equal-length
 * buffers: comparing raw strings with `===` (or rejecting early on a
 * length mismatch) leaks timing information about the secret.
 */
export function bearerMatches(authorizationHeader: string | null, secret: string): boolean {
  if (!authorizationHeader || !secret) return false;
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  const actual = createHash("sha256").update(authorizationHeader).digest();
  return timingSafeEqual(expected, actual);
}

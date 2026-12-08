/** True when a Postgres unique constraint (optionally a specific one) was violated, at any depth of `cause`. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  const err = e as { code?: string; constraint_name?: string; cause?: unknown };
  if (err?.code === "23505") return !constraint || err.constraint_name === constraint;
  return err?.cause ? isUniqueViolation(err.cause, constraint) : false;
}

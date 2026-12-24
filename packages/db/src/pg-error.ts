/**
 * Whether the driver raised `error` from an answer of the server, by the name it gives such an
 * error: `code` is then the SQLSTATE. Not `instanceof postgres.PostgresError`, because check
 * `json-types` lets the driver stand only where a connection is opened.
 */
export function isPostgresError(error: unknown): error is Error & { code: string } {
  return error instanceof Error && error.name === 'PostgresError';
}

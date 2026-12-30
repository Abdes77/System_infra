// Why "Try it" shows no rows, in our words (`datasources:reason.<code>`), chosen by the code of
// the refusal and, for `VALIDATION`, its path; the server's message is never shown.

/**
 * The codes `dataSources.rows` can give at the path `dataSource`, each with a text: those of
 * `packages/server/src/datasources/` (with the outgoing gate's) and those of `callConnector`.
 */
export const UPSTREAM_CODES = [
  'connection_missing',
  'connection_disabled',
  'connector_off',
  'operation_not_allowed',
  'invalid_param',
  'upstream_status',
  'upstream_invalid',
  'too_large',
  'response_too_large',
  'response_unreadable',
  'scheme',
  'credentials_in_url',
  'ip_literal',
  'port',
  'host_not_allowed',
  'host_blocked',
  'self_host',
  'dns_failed',
  'address_not_public',
  'header_not_allowed',
  'secret_unknown',
  'body_too_large',
  'timeout',
  'connect_failed',
  'tls',
  'too_many_redirects',
  'secrets_unavailable',
  'invalid_input',
  'invalid_answer',
  'oauth_not_connected',
  'oauth_not_configured',
  'oauth_no_refresh_token',
  'oauth_refresh_failed',
  'oauth_refresh_busy',
  'oauth_refresh_held',
  'oauth_refresh_paused',
  'oauth_refresh_unavailable',
  'oauth_bad_answer',
] as const;

const UPSTREAM: ReadonlySet<string> = new Set(UPSTREAM_CODES);
const PARAM_CODES: ReadonlySet<string> = new Set(['param_missing', 'invalid_param']);

export const GENERAL = 'datasources:reason.other';
export const textOfCode = (code: string): string =>
  UPSTREAM.has(code) ? `datasources:reason.${code}` : GENERAL;

export interface Reason {
  /** The catalog key of the reason; null when it stands at the fields alone. */
  text: string | null;
  /** By the name of the parameter, the catalog key of what is wrong with its value. */
  params: Record<string, string>;
}

/** What a refused `dataSources.rows` means to the person who tried. */
export function reasonOf(error: unknown): Reason {
  const { code, data } = (error ?? {}) as { code?: unknown; data?: { issues?: unknown } };
  const only = (text: string): Reason => ({ text, params: {} });
  if (code === 'NOT_FOUND') return only('datasources:reason.NOT_FOUND');
  if (code === 'QUOTA_EXCEEDED') return only('limits:quota.datasources.calls_month');
  if (code === 'RATE_LIMITED') return only('datasources:reason.RATE_LIMITED');
  if (code !== 'VALIDATION' || !Array.isArray(data?.issues)) return only(GENERAL);
  const issues = data.issues as { path?: unknown; code?: unknown }[];
  const upstream = issues.find((i) => i.path === 'dataSource');
  if (upstream) return only(textOfCode(String(upstream.code)));
  const params: Record<string, string> = {};
  for (const issue of issues) {
    const path = String(issue.path);
    if (path.startsWith('params.') && PARAM_CODES.has(String(issue.code))) {
      params[path.slice('params.'.length)] = `datasources:reason.${String(issue.code)}`;
    }
  }
  return Object.keys(params).length > 0 ? { text: null, params } : only(GENERAL);
}

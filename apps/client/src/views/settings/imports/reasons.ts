// Why a scheduled import did not start, or did not work, in words and with what to do next
// (autobuild/SPEC.md QU06.15). A code of a data source has its text already
// (`datasources:reason.<code>`): only the next step is added here. Every code that the server can
// answer is listed, and `test/import-reasons.test.ts` reads the server's sources to keep it so.

/** Catalog keys, each with its namespace. */
export interface ReasonText {
  text: string;
  next: string;
}

/** The codes whose text is the data sources' own. */
const FROM_DATASOURCES = [
  'address_not_public',
  'body_too_large',
  'connect_failed',
  'connection_disabled',
  'connection_missing',
  'connector_off',
  'credentials_in_url',
  'dns_failed',
  'header_not_allowed',
  'host_blocked',
  'host_not_allowed',
  'invalid_answer',
  'invalid_input',
  'invalid_param',
  'ip_literal',
  'oauth_bad_answer',
  'oauth_no_refresh_token',
  'oauth_not_configured',
  'oauth_not_connected',
  'oauth_refresh_busy',
  'oauth_refresh_failed',
  'oauth_refresh_held',
  'oauth_refresh_paused',
  'oauth_refresh_unavailable',
  'operation_not_allowed',
  'port',
  'response_too_large',
  'response_unreadable',
  'scheme',
  'secret_unknown',
  'secrets_unavailable',
  'self_host',
  'timeout',
  'tls',
  'too_large',
  'too_many_redirects',
  'upstream_invalid',
  'upstream_status',
] as const;

/** The other codes, by the text they share (`imports:reason.<group>`). */
const GROUPS: Record<string, readonly string[]> = {
  workspace_read_only: ['workspace_read_only'],
  feature_off: ['feature_off'],
  owner_gone: ['owner_gone', 'no_access'],
  owner_no_grant: ['owner_no_grant'],
  connection_changed: ['connection_changed'],
  unknown_connection: ['unknown_connection'],
  unknown_type: ['unknown_type', 'not_found'],
  unknown_entity: ['unknown_entity'],
  archived_entity: ['archived_entity'],
  unknown_field: ['unknown_field', 'unknown_column'],
  field_unsupported: ['field_unsupported'],
  field_computed: ['field_computed', 'computed'],
  field_readonly: ['field_readonly'],
  duplicate_field: ['duplicate_field', 'duplicate_column'],
  part_mismatch: ['part_mismatch'],
  forbidden: ['forbidden'],
  pointer_invalid: ['pointer_invalid'],
  match_unusable: ['match_unusable'],
  match_not_indexed: ['match_not_indexed', 'match_unavailable'],
  match_missing: ['match_missing'],
  ambiguous_match: ['ambiguous_match'],
  too_many_rows: ['too_many_rows', 'use_import_start'],
  no_rows: ['no_rows'],
  quota_exceeded: ['quota_exceeded'],
  still_running: ['still_running'],
  failed: ['failed', 'rows_missing'],
  invalid_schedule: ['invalid_schedule'],
  row_data: [
    'conflict',
    'document_parent',
    'document_posted',
    'id_taken',
    'invalid_format',
    'invalid_id',
    'invalid_row',
    'invalid_type',
    'key_reused',
    'number_taken',
    'period_locked',
    'system_column',
    'too_many_cells',
  ],
};

const shared = (group: string): ReasonText => ({
  text: `imports:reason.${group}.text`,
  next: `imports:reason.${group}.next`,
});

/** Every known code and its two texts. */
export const REASONS: ReadonlyMap<string, ReasonText> = new Map<string, ReasonText>([
  ...FROM_DATASOURCES.map((code): [string, ReasonText] => [
    code,
    { text: `datasources:reason.${code}`, next: `imports:reason.${code}.next` },
  ]),
  ...Object.entries(GROUPS).flatMap(([group, codes]) =>
    codes.map((code): [string, ReasonText] => [code, shared(group)]),
  ),
]);

/** The status of a sign-in service that failed for a moment (`http_429`, `http_503`). */
const HTTP = /^http_\d{3}$/;

export const GENERAL_REASON: ReasonText = shared('unknown');

export function reasonOf(code: string): ReasonText {
  return REASONS.get(code) ?? (HTTP.test(code) ? shared('http') : GENERAL_REASON);
}

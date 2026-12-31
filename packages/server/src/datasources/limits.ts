// The limits of data sources (docs/design/part-09.md 4.6): how many rows one call gives, and the
// quota of calls to outside systems per calendar month. Every call counts that left the platform
// (`callLeft`), whatever it answered; rows from memory and what was refused before a call do not.
import type { EgressErrorCode } from '@erp/egress';
import { defineQuota } from '../limits/quota.ts';

/** The most rows one call of a data source gives. */
export const DATA_SOURCE_ROWS_MAX = 500;

/** The quota; its metric is counted by whoever makes the call (`ctx.usage`). */
export const DATA_SOURCE_CALLS = defineQuota({
  key: 'datasources.calls_month',
  metric: 'datasource_calls',
  period: 'month',
});

/** Whether the gate had begun to talk to the outside system when it gave up with a code. */
const GATE_LEFT: Record<EgressErrorCode, boolean> = {
  scheme: false,
  credentials_in_url: false,
  ip_literal: false,
  port: false,
  host_not_allowed: false,
  host_blocked: false,
  self_host: false,
  dns_failed: false,
  address_not_public: false,
  header_not_allowed: false,
  secret_unknown: false,
  body_too_large: false,
  response_too_large: true,
  timeout: true,
  connect_failed: true,
  tls: true,
  too_many_redirects: true,
};
/** What `connectorRows` makes of an answer it got. */
const ANSWERED: ReadonlySet<string> = new Set(['upstream_status', 'upstream_invalid', 'too_large']);

/**
 * Whether a call that failed with `code` had left the platform; every other code is a refusal
 * before it. A kind with codes of its own for calls it made adds them here.
 */
export function callLeft(code: string): boolean {
  if (ANSWERED.has(code)) return true;
  return Object.hasOwn(GATE_LEFT, code) && GATE_LEFT[code as EgressErrorCode];
}

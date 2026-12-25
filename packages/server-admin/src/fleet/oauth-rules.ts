// The staff alerts of the refresh of OAuth tokens (repairs 7 of chain F):
//
//   oauth_client_refused    critical, platform  300 s  a vendor refuses our client at a refresh
//   oauth_refusal_unlisted  warning, platform   300 s  a vendor refuses with a code nobody listed
//
// The second reads `platform.oauth_refresh_outcomes`, one alert per connector and code; whoever gets
// it decides what the code means (`DEAD_TOKEN_CODES`, `OUR_FAULTS` of connectors/oauth/refresh.ts).
//
// The first reads `platform.oauth_client_refusals`, written by `refreshConnection`: one row per connector
// type, so one alert per vendor's app however many customers it hits. A refused connection is asked
// again at least every 30 minutes, so a refusal of the last two hours keeps the alert open, and it
// resolves by itself two hours after the last one, or as soon as a refresh of the connector works.
import { authDb } from '@erp/db';
import { connectorTypes } from '@erp/server/connectors/registry';
import { type AlertCondition, type AlertRule, defineAlertRule } from './alerts.ts';

const CONNECTORS: readonly string[] = connectorTypes()
  .filter((def) => def.oauth !== undefined)
  .map((def) => def.key);

/** The codes `refreshConnection` notes (`OUR_FAULTS` there, and a 401 without a code). */
const CODES: readonly string[] = [
  'oauth_invalid_client',
  'oauth_unauthorized_client',
  'oauth_invalid_request',
  'oauth_invalid_scope',
  'oauth_unsupported_grant_type',
  'oauth_deleted_client',
  'http_401',
];

export const OAUTH_CLIENT_REFUSED_RULE: AlertRule = defineAlertRule({
  code: 'oauth_client_refused',
  severity: 'critical',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { connector: CONNECTORS, code: CODES },
  async evaluate(ctx) {
    const rows = await authDb('admin').query<{ connector: string; code: string }>(
      `select connector, code from platform.oauth_client_refusals r
        where connector = any($2::text[]) and code = any($3::text[])
          and refused_at > $1::timestamptz - interval '2 hours'
          and refused_at <= $1::timestamptz + interval '5 minutes'
          and not exists (select 1 from platform.oauth_refresh_outcomes o
                           where o.connector = r.connector and o.outcome = 'refreshed'
                             and o.seen_at > r.refused_at and o.seen_at <= $1::timestamptz)
        order by connector`,
      [ctx.now.toISOString(), CONNECTORS, CODES],
    );
    return rows.map(
      ({ connector, code }): AlertCondition => ({
        key: `oauth_client_refused:${connector}`,
        subjectId: null,
        params: { connector, code },
      }),
    );
  },
});

export const OAUTH_REFUSAL_UNLISTED_RULE: AlertRule = defineAlertRule({
  code: 'oauth_refusal_unlisted',
  severity: 'warning',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { connector: CONNECTORS, code: 'code' },
  async evaluate(ctx) {
    const rows = await authDb('admin').query<{ connector: string; code: string }>(
      `select connector, outcome as code from platform.oauth_refresh_outcomes
        where connector = any($2::text[]) and outcome <> 'refreshed'
          and seen_at > $1::timestamptz - interval '2 hours'
          and seen_at <= $1::timestamptz + interval '5 minutes'
        order by connector, outcome`,
      [ctx.now.toISOString(), CONNECTORS],
    );
    return rows.map(
      ({ connector, code }): AlertCondition => ({
        key: `oauth_refusal_unlisted:${connector}:${code}`,
        subjectId: null,
        params: { connector, code },
      }),
    );
  },
});

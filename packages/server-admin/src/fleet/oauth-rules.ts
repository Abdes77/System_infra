// The staff alert of the platform's own OAuth clients (repairs 7 of chain F):
//
//   oauth_client_refused  critical, platform  300 s  a vendor refuses our client at a refresh
//
// It reads `platform.oauth_client_refusals`, written by `refreshConnection`: one row per connector
// type, so one alert per vendor's app however many customers it hits. A refused connection is asked
// again at least every 30 minutes, so a refusal of the last two hours keeps the alert open, and it
// resolves by itself two hours after the last one.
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
      `select connector, code from platform.oauth_client_refusals
        where connector = any($2::text[]) and code = any($3::text[])
          and refused_at > $1::timestamptz - interval '2 hours'
          and refused_at <= $1::timestamptz + interval '5 minutes'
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

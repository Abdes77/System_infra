// The staff side's reports of what tenants have published (`platform.tenant_config_state`, track
// T12H): one statement for a page of tenants that were read, over a platform connection of a role
// whose report always replaces the row (`erp_admin`, or the migrator in an online step). A report
// of a tenant's own job goes through `platformApi().tenant_config_report` instead.
//
// Because such a report replaces a newer version too, a row reported after the tenants were read
// is left alone: `before` is the platform's time from before the first read. Versions only grow, so
// what was reported meanwhile is as new as what was read, or the next report puts it right.
import type { SqlRunner } from './contract.ts';

/** What one tenant had published when it was read; version 0 without pins: nothing yet. */
export interface ConfigStateReport {
  tenantId: string;
  version: number;
  pins: readonly { templateId: string; version: number }[];
  /** ISO time of the published version. */
  publishedAt: string | null;
}

/** The report of a tenant whose published configuration (`getPublished`) was read. */
export function configStateOf(
  tenantId: string,
  published: (Pick<ConfigStateReport, 'version' | 'pins'> & { createdAt: string }) | null,
): ConfigStateReport {
  return {
    tenantId,
    version: published?.version ?? 0,
    pins: (published?.pins ?? []).map((p) => ({ templateId: p.templateId, version: p.version })),
    publishedAt: published?.createdAt ?? null,
  };
}

/** The platform's time now, for `reportConfigStates`: asked before the tenants are read. */
export async function configStateMoment(sql: SqlRunner): Promise<string> {
  const [row] = await sql.query<{ at: string }>('select now()::text as at');
  return String(row?.at);
}

// A row that says the same already is not written again. Pins the function would refuse (more than
// a configuration can have) are left out: one tenant's must not fail the page. By tenant id, so two
// statements over the same tenants lock their rows in the same order.
const REPORT_SQL = `
select platform_api.tenant_config_report(p.tenant_id, p.version, p.pins, p.published_at)
  from (select r.*
          from jsonb_to_recordset($1::text::jsonb) as r(
                 tenant_id uuid, version int, pins jsonb, published_at timestamptz)
          left join platform.tenant_config_state s on s.tenant_id = r.tenant_id
         where jsonb_array_length(r.pins) <= 64 and octet_length(r.pins::text) <= 16384
           and (s.tenant_id is null
                or (s.reported_at <= $2::timestamptz
                    and (s.published_version, s.pins, s.published_at)
                        is distinct from (r.version, r.pins, r.published_at)))
         order by r.tenant_id) p`;

/** Reports `states` in one statement (see the top of this file); how many rows it gave to write. */
export async function reportConfigStates(
  sql: SqlRunner,
  states: readonly ConfigStateReport[],
  before: string,
): Promise<number> {
  if (states.length === 0) return 0;
  const rows = states.map((s) => ({
    tenant_id: s.tenantId,
    version: s.version,
    pins: s.pins,
    published_at: s.publishedAt,
  }));
  return (await sql.query(REPORT_SQL, [JSON.stringify(rows), before])).length;
}

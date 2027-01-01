// Helpers of the tests of the dated parts (T11AS02, T11AS02a): the parts the owner run makes at a
// time (24 months and 45 days ahead, docs/DECISIONS.md "T11A (orchestrator, rescue of T11AS02)"),
// the check that every part and default part of the dated tables is forced with its one policy, and
// ids of UUID version 7 made in SQL at a given time (`tenant_fn.uuid7_floor` and random bits).
import { expect } from 'vitest';

export interface ExpectedPart {
  parent: string;
  part: string;
  lowerAt: Date;
  upperAt: Date;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The months ahead of `tenant.audit_log_v2` and the days ahead of `tenant.outbox_v2`. */
export const AHEAD = { months: 24, days: 45 } as const;

/** The months from the month of `now` to 24 ahead and the days from its day to 45 ahead, in UTC. */
export function expectedParts(now: Date): ExpectedPart[] {
  const out: ExpectedPart[] = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let k = 0; k <= AHEAD.months; k++) {
    const lowerAt = new Date(Date.UTC(y, m + k, 1));
    const upperAt = new Date(Date.UTC(y, m + k + 1, 1));
    out.push({
      parent: 'tenant.audit_log_v2',
      part: `tenant_time.audit_log_v2_y${lowerAt.getUTCFullYear()}m${pad(lowerAt.getUTCMonth() + 1)}`,
      lowerAt,
      upperAt,
    });
  }
  for (let k = 0; k <= AHEAD.days; k++) {
    const lowerAt = new Date(Date.UTC(y, m, now.getUTCDate() + k));
    const upperAt = new Date(Date.UTC(y, m, now.getUTCDate() + k + 1));
    out.push({
      parent: 'tenant.outbox_v2',
      part: `tenant_time.outbox_v2_d${dayName(lowerAt)}`,
      lowerAt,
      upperAt,
    });
  }
  return out;
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** `Date.now()` just before the global setup migrated the test databases. */
    migrationsStartedAt: number;
  }
}

/**
 * The parts among `made` (by an owner run that ended at `now`) that the migrations at `migratedAt`
 * should have made already, and those no run makes at all. Empty is what "the owner run after
 * `db:migrate` has nothing left to do" means also for a test run that passes midnight UTC: the day
 * (or month) that became due since then is the only one left to it. Throws without a valid
 * `migratedAt` (a run without the global setup): every part due today would then pass.
 */
export function madeTooLate(made: (string | null)[], migratedAt: Date, now: Date): string[] {
  if (Number.isNaN(migratedAt.getTime())) throw new Error('madeTooLate: no time of the migrations');
  const names = (at: Date) => new Set<string | null>(expectedParts(at).map((p) => p.part));
  const then = names(migratedAt);
  const today = names(now);
  return made.filter((part) => then.has(part) || !today.has(part)).map(String);
}

/** `20261208` of a time, in UTC. */
export const dayName = (t: Date): string =>
  `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`;

const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|::pg_catalog\.|[\s()]/g, '');

/** Every part (default parts included) of both dated tables, with its security and policies. */
export const PROTECTION_OF_PARTS = `
  select c.oid::regclass::text as name,
         c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
         coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                     from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
    from pg_inherits i join pg_class c on c.oid = i.inhrelid
   where i.inhparent in ('tenant.audit_log_v2'::regclass, 'tenant.outbox_v2'::regclass)
   order by 1`;

/** Asserts that every part and default part is enabled, forced and has only `tenant_isolation`. */
export async function expectAllForced(
  query: (text: string) => Promise<unknown[]>,
): Promise<number> {
  const rows = (await query(PROTECTION_OF_PARTS)) as {
    name: string;
    enabled: boolean;
    forced: boolean;
    policies: string;
  }[];
  expect(rows.map((r) => r.name)).toEqual(
    expect.arrayContaining(['tenant_time.audit_log_v2_default', 'tenant_time.outbox_v2_default']),
  );
  for (const r of rows) {
    expect([r.name, r.enabled, r.forced]).toEqual([r.name, true, true]);
    const policies = JSON.parse(r.policies) as Record<string, unknown>[];
    expect(policies, r.name).toHaveLength(1);
    const [p] = policies;
    expect([p?.name, p?.cmd, p?.permissive, p?.roles], r.name).toEqual([
      'tenant_isolation',
      '*',
      true,
      '{0}',
    ]);
    expect(plain(p?.using), r.name).toBe(plain(POLICY));
    expect(plain(p?.check), r.name).toBe(plain(POLICY));
  }
  return rows.length;
}

/** SQL for an id of UUID version 7 made in the millisecond of `$n` (a timestamptz parameter). */
export const idAt = (param: string): string =>
  `(substr(tenant_fn.uuid7_floor(${param})::text, 1, 13) || substr(gen_random_uuid()::text, 14))::uuid`;

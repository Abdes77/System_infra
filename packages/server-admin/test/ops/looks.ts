// What the tests of the look share (T12HS04b): a "host" that looks at the two databases of a world, the
// evidence, the rows of the hosts and the open alerts.
import { forgetReach } from '../../../db/src/reach.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import type { World } from '../../../db/test/ops-role/world.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { REACH_RULES } from '../../src/ops/alert-rules.ts';
import { type DatabaseLook, forgetLooks, lookAtDatabases } from '../../src/ops/look.ts';

export const MINUTE = 60_000;

/** Forgets what the process knows, as another process that begins. */
export function newProcess(): void {
  forgetLooks();
  resetRegistryCaches();
  for (const id of ['main', 'b']) forgetReach(id);
}

export function looksOf(world: World) {
  const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);
  return {
    sql,
    /** One pass of a host that begins, by database. */
    async pass(
      reaches: Parameters<World['host']>[0],
      host: string,
      at = Date.now(),
    ): Promise<Record<string, DatabaseLook>> {
      world.host(reaches);
      newProcess();
      return Object.fromEntries(
        (await lookAtDatabases({ host, now: () => at })).map((look) => [look.databaseId, look]),
      );
    },
    evaluate: (at = Date.now()) =>
      evaluateRules({ rules: REACH_RULES, now: new Date(at), deps: { env: {} } }),
    /** The open alerts about `b`: rule, severity, params. */
    async open(): Promise<Record<string, { severity: string; params: Record<string, unknown> }>> {
      const rows = await sql(
        `select rule, severity, params from platform.alerts
          where subject_id = 'b' and resolved_at is null order by rule`,
      );
      return Object.fromEntries(
        rows.map((r) => [
          String(r.rule),
          { severity: String(r.severity), params: r.params as Record<string, unknown> },
        ]),
      );
    },
    /** How often an alert of `rule` about `b` was opened so far. */
    async opened(rule: string): Promise<number> {
      const [row] = await sql(
        `select count(*)::int as n from platform.alerts where subject_id = 'b' and rule = $1`,
        [rule],
      );
      return Number(row?.n);
    },
    /** The roles with evidence about `id`, those younger than ten minutes only. */
    async uses(id: string): Promise<string[]> {
      const rows = await sql(
        `select role from platform.staff_reach_use
          where database_id = $1 and last_at > now() - interval '10 minutes' order by role`,
        [id],
      );
      return rows.map((r) => String(r.role));
    },
    /** Makes the evidence of `role` about `b` older. */
    age: (role: string, firstMinutes: number, lastMinutes: number) =>
      sql(
        `update platform.staff_reach_use
            set first_at = now() - make_interval(mins => $2), last_at = now() - make_interval(mins => $3)
          where database_id = 'b' and role = $1`,
        [role, firstMinutes, lastMinutes],
      ),
    /** What the hosts keep, by the name of the host. */
    async hosts(): Promise<
      Record<string, { build: string | null; databases: Record<string, Record<string, unknown>> }>
    > {
      const rows = await sql(
        `select name, cursor from platform.job_cursors where name like 'reach.host.%'`,
      );
      return Object.fromEntries(
        rows.map((r) => [
          String(r.name).slice('reach.host.'.length),
          JSON.parse(String(r.cursor)) as never,
        ]),
      );
    },
    async clear(): Promise<void> {
      await sql(`delete from platform.staff_reach_use`);
      await sql(`delete from platform.alerts`);
      await sql(`delete from platform.job_cursors where name like 'reach.host.%'`);
      newProcess();
    },
  };
}
export type Looks = ReturnType<typeof looksOf>;

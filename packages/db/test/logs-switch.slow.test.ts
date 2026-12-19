// T11AS07: the switch of the audit log to the dated tables (docs/design/part-11.md 2.3, 2.4 and
// 3.1, online step `1150_logs_switch`, engine packages/db/src/logs-switch.ts). Every case runs on
// one scratch database of `./dated/scratch.ts` whose flag starts `legacy` (the shared test
// databases' flag is never changed), with tenants of its own in its `platform.tenants`. The wait
// and the clock are the engine's seams: no case sleeps through the 75 seconds.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Json, OnlineStep } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { AUDIT_LOG_SOURCE } from '../src/logs.ts';
import {
  LOGS_SWITCH_WAIT_MS,
  type LogsSwitchOptions,
  type LogsSwitchPlace,
  type LogsSwitchPoint,
  stepLogsSwitchOptions,
  switchLogs,
} from '../src/logs-switch.ts';
import { loadSteps, runOnline } from '../src/online.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const STEP = '1150_logs_switch';
const PLAN = 't11a_switch';
const dbs = scratchDatabases('erp_t11a_switch_');
let db: ScratchDb;

beforeAll(async () => {
  db = await dbs.createMigrated();
  db.psql(`update lifecycle.settings set value = 'legacy', updated_at = now() where key = 'logs'`);
  db.psql(`insert into platform.plans (key, name) values ('${PLAN}', 'Testing')
           on conflict (key) do nothing`);
}, SCRATCH_TIMEOUT_MS);

afterAll(() => {
  console.log = log;
});
const log = console.log;

// ---------- fixtures ----------

const flag = (): string => db.psql(`select value from lifecycle.settings where key = 'logs'`);
const legacy = (): void => {
  db.psql(`update lifecycle.settings set value = 'legacy', updated_at = now() where key = 'logs'`);
};

/** A tenant of the scratch database's platform. */
function tenant(status: 'active' | 'closed' = 'active'): string {
  const id = newId();
  db.psql(`insert into platform.tenants
             (id, name, subdomain, status, region, database_id, plan_key, closed_at)
           values ('${id}', 'Switch', 's${id.replaceAll('-', '').slice(-14)}', '${status}', 'eu',
                   'main', '${PLAN}', case when '${status}' = 'closed' then now() end)`);
  return id;
}

/** A UUID version 7 id of the time `ts` (an SQL expression), salted by `salt`. */
const v7 = (ts: string, salt: string): string =>
  `(lpad(to_hex((extract(epoch from ${ts}) * 1000)::bigint), 12, '0') || '7'
    || substr(md5(${salt}), 1, 3) || '8' || substr(md5(${salt}), 4, 15))::uuid`;

/**
 * `n` old audit rows of `t`, one every `minutes` from `start`, with ids of their time; some with
 * nulls in the nullable columns, so the equality of the delete meets them.
 */
function seed(t: string, n: number, start: string, minutes: number, table = 'tenant.audit_log') {
  db.psql(`insert into ${table}
      (tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, detail,
       request_id)
    select '${t}'::uuid, ${v7('x.ts', `'${t}' || g`)}, x.ts,
           case when g % 3 = 0 then md5('u' || g)::uuid end, null, 'test.seed', 'test', g::text,
           case when g % 7 = 0 then null
                else jsonb_build_object('n', g, 'note', 'row ' || g, 'list', jsonb_build_array(g)) end,
           case when g % 5 = 0 then null else 'req-' || g end
      from generate_series(1, ${n}) g,
           lateral (select timestamptz '${start}' + g * interval '${minutes} minutes' as ts) x`);
}

/** Count and digest of a tenant's rows of `source` (actions `test.*` unless `all`). */
function digest(t: string, source: string, all = false): string {
  return db.psql(`select count(*) || ':' || coalesce(md5(string_agg(a::text, '|' order by a.id)), '')
                    from ${source} a
                   where a.tenant_id = '${t}'::uuid ${all ? '' : `and a.action like 'test.%'`}`);
}
const count = (t: string, table: string, where = 'true'): number =>
  Number(db.psql(`select count(*) from ${table} a where a.tenant_id = '${t}'::uuid and ${where}`));
/** Every id of the tenant once in the union of the two tables. */
const onceEach = (t: string): boolean =>
  db.psql(`select count(*) = count(distinct a.id) from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = '${t}'::uuid`) === 't';

/** The step's row in the bookkeeping schema of a case. */
function stepRow(schema: string): { status: string; state: Record<string, Json> } {
  const [status, state] = db
    .psql(`select status || '|' || coalesce(state::text, 'null') from ${schema}.online_steps
            where id = '${STEP}'`)
    .split(/\|(.*)/s);
  return { status: String(status), state: JSON.parse(String(state)) };
}

const auditParts = (): string[] =>
  db
    .psql(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant_time' and c.relname like 'audit\\_log\\_v2\\_y%'
            order by c.relname`)
    .split('\n')
    .filter(Boolean);

class Stop extends Error {}

interface Seams {
  at?: (point: LogsSwitchPoint, place: LogsSwitchPlace) => void | Promise<void>;
  lines?: string[];
}
/** A fake clock that the fake wait moves; the waits it was asked for. */
function fakeTime() {
  let now = Date.now();
  const waits: number[] = [];
  return {
    waits,
    clock: () => now,
    wait: async (ms: number) => {
      waits.push(ms);
      now += ms;
    },
  };
}

/** The step through the runner, on the scratch database, its bookkeeping in `schema`. */
function run(schema: string, time: ReturnType<typeof fakeTime>, seams: Seams = {}) {
  const step: OnlineStep = {
    id: STEP,
    run: (ctx) =>
      switchLogs({
        ...stepLogsSwitchOptions(ctx),
        clock: time.clock,
        wait: time.wait,
        log: (line) => seams.lines?.push(line),
        ...(seams.at ? { at: seams.at } : {}),
      }).then(() => {}),
  };
  return runOnline({ env: db.env, steps: [step], schema, log: () => {} });
}

// ---------- cases ----------

describe('the online step 1150_logs_switch', () => {
  it(
    'stopped after the flip, during the wait, mid-copy and mid-delete, finishes with every row once, the old table empty and nothing mismatched; a late row, a new tenant and a closed one',
    async () => {
      expect(flag()).toBe('legacy');
      const a = tenant();
      const b = tenant();
      const closed = tenant('closed');
      seed(a, 2500, '2025-05-03 10:00:00+00', 50);
      seed(b, 1200, '2025-04-10 08:00:00+00', 60);
      seed(closed, 30, '2025-06-01 00:00:00+00', 30);
      const before = {
        a: digest(a, 'tenant.audit_log'),
        b: digest(b, 'tenant.audit_log'),
        closed: digest(closed, 'tenant.audit_log', true),
      };
      expect(before.a.startsWith('2500:')).toBe(true);
      const time = fakeTime();
      const lines: string[] = [];
      const schema = 'meta_t11a_s1';

      // 1. Stopped after the flip: the flag is v2 and the time is saved.
      await expect(
        run(schema, time, {
          lines,
          at: (p) => {
            if (p === 'flipped') throw new Stop('after the flip');
          },
        }),
      ).rejects.toThrow('after the flip');
      expect(flag()).toBe('v2');
      const flipped = stepRow(schema).state.flippedAt as Record<string, string>;
      expect(Date.parse(String(flipped.main))).toBe(time.clock());

      // 2. Stopped during the wait.
      await expect(
        run(schema, time, {
          lines,
          at: (p) => {
            if (p === 'waiting') throw new Stop('in the wait');
          },
        }),
      ).rejects.toThrow('in the wait');
      expect(time.waits).toEqual([]);

      // 3. Waits, then stopped mid-copy of the first tenant (its second batch committed, not
      // saved). After the first batch a late row is written to the old table below the cursor,
      // and a tenant is created that writes the new table.
      const late = newId();
      let lateId = '';
      let created = '';
      let copies = 0;
      await expect(
        run(schema, time, {
          lines,
          at: (p, place) => {
            if (p === 'flipped') {
              created = tenant();
              seed(created, 3, '2026-01-01 00:00:00+00', 1, 'tenant.audit_log_v2');
            }
            if (p === 'copied' && place.tenantId === a) {
              copies += 1;
              if (copies === 1) {
                lateId = db.psql(`insert into tenant.audit_log
                    (tenant_id, id, at, action, object_kind, object_id, detail)
                  values ('${a}', ${v7(`timestamptz '2025-05-01 00:00:00+00'`, `'${late}'`)},
                          '2025-05-01 00:00:00+00', 'test.late', 'test', 'late', '{"late": true}')
                  returning id`);
              }
              if (copies === 2) throw new Stop('mid-copy');
            }
          },
        }),
      ).rejects.toThrow('mid-copy');
      expect(time.waits).toEqual([LOGS_SWITCH_WAIT_MS]);
      expect(LOGS_SWITCH_WAIT_MS).toBeGreaterThanOrEqual(60_000);
      expect(stepRow(schema).state.tenant).toMatchObject({ tenantId: a, stage: 'copy' });
      expect(count(a, 'tenant.audit_log', `a.id = '${lateId}'`)).toBe(1);
      expect(count(a, 'tenant.audit_log_v2', `a.id = '${lateId}'`)).toBe(0);
      const createdDigest = digest(created, 'tenant.audit_log_v2', true);

      // 4. Stopped mid-delete (the first delete batch committed, not saved).
      await expect(
        run(schema, time, {
          lines,
          at: (p) => {
            if (p === 'deleted') throw new Stop('mid-delete');
          },
        }),
      ).rejects.toThrow('mid-delete');
      expect(stepRow(schema).state.tenant).toMatchObject({ tenantId: a, stage: 'delete' });

      // 5. To the end.
      const result = await run(schema, time, { lines });
      expect(result.ran).toEqual([STEP]);
      expect(time.waits).toEqual([LOGS_SWITCH_WAIT_MS]);

      const row = stepRow(schema);
      expect(row.status).toBe('done');
      expect(row.state).toMatchObject({ mismatched: 0, mismatches: [], tenant: null });
      for (const [t, seeded] of [
        [a, before.a],
        [b, before.b],
      ] as const) {
        expect(digest(t, AUDIT_LOG_SOURCE, false).replace(/:.*/, '')).toBe(
          String(Number(seeded.replace(/:.*/, '')) + (t === a ? 1 : 0)),
        );
        expect(onceEach(t)).toBe(true);
        expect(count(t, 'tenant.audit_log')).toBe(0);
        expect(count(t, 'tenant_time.audit_log_v2_default')).toBe(0);
      }
      // The seeded rows, same ids, values and times, now in the new table only.
      expect(
        digest(a, `(select * from ${AUDIT_LOG_SOURCE} s where s.action = 'test.seed')`, false),
      ).toBe(before.a);
      expect(digest(b, AUDIT_LOG_SOURCE)).toBe(before.b);
      expect(digest(b, 'tenant.audit_log_v2')).toBe(before.b);
      // The late row: once, in the new table, deleted from the old one.
      expect(count(a, 'tenant.audit_log_v2', `a.id = '${lateId}' and a.action = 'test.late'`)).toBe(
        1,
      );
      expect(count(a, AUDIT_LOG_SOURCE, `a.id = '${lateId}'`)).toBe(1);
      // The months back to each oldest row were made.
      expect(auditParts()).toEqual(
        expect.arrayContaining([
          'audit_log_v2_y2025m04',
          'audit_log_v2_y2025m05',
          'audit_log_v2_y2025m06',
          'audit_log_v2_y2025m07',
        ]),
      );
      // The closed tenant is not walked: its rows stay in the old table, read through the union.
      expect(digest(closed, 'tenant.audit_log', true)).toBe(before.closed);
      expect(count(closed, 'tenant.audit_log_v2')).toBe(0);
      expect(count(closed, AUDIT_LOG_SOURCE)).toBe(30);
      // The tenant created during the run needed nothing.
      expect(digest(created, 'tenant.audit_log_v2', true)).toBe(createdDigest);
      expect(count(created, 'tenant.audit_log')).toBe(0);
      // The switch's own batches are audit rows of the new table, never of the old one.
      expect(count(a, 'tenant.audit_log_v2', `a.action like 'logs.%'`)).toBeGreaterThan(0);
      expect(count(closed, AUDIT_LOG_SOURCE, `a.action like 'logs.%'`)).toBe(0);
      // One line per tenant switched.
      const last = lines.filter((l) => l.startsWith('logs.switch {'));
      const forA = last.filter((l) => l.includes(a)).map((l) => JSON.parse(l.slice(12)));
      expect(forA.at(-1)).toMatchObject({ tenantId: a, mismatched: 0, left: 0 });
      expect(lines.some((l) => l.includes(created))).toBe(false);

      // A second run of the runner reports the step as done.
      const again = await run(schema, time, { lines });
      expect(again).toEqual({ ran: [], skipped: [STEP] });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'leaves a row whose twin was changed and counts it mismatched; months come from the oldest version 7 id and a version 4 row goes to the default part',
    async () => {
      legacy();
      const changed = tenant();
      const old4 = tenant();
      seed(changed, 50, '2025-09-01 00:00:00+00', 60);
      seed(old4, 20, '2024-02-10 00:00:00+00', 24 * 60);
      const v4 = '01234567-89ab-4cde-8f01-23456789abcd';
      db.psql(`insert into tenant.audit_log (tenant_id, id, at, action, object_kind, object_id)
               values ('${old4}', '${v4}', '2024-01-01 00:00:00+00', 'test.v4', 'test', 'v4')`);
      expect(auditParts().some((p) => p < 'audit_log_v2_y2025m01')).toBe(false);
      const before = { old4: digest(old4, 'tenant.audit_log') };
      const first = db.psql(`select id from tenant.audit_log where tenant_id = '${changed}'
                              order by id limit 1`);
      const time = fakeTime();
      const lines: string[] = [];
      await run('meta_t11a_s2', time, {
        lines,
        at: (p, place) => {
          if (p === 'copied' && place.tenantId === changed) {
            db.psql(`update tenant.audit_log_v2 set detail = '{"changed": true}'
                      where tenant_id = '${changed}' and id = '${first}'`);
          }
        },
      });
      expect(flag()).toBe('v2');
      expect(time.waits).toEqual([LOGS_SWITCH_WAIT_MS]);
      const { state } = stepRow('meta_t11a_s2');
      expect(state).toMatchObject({
        mismatched: 1,
        mismatches: [{ tenantId: changed, mismatched: 1 }],
      });
      // The changed row stays in the old table; the union shows it once (the new table's copy).
      expect(count(changed, 'tenant.audit_log')).toBe(1);
      expect(count(changed, 'tenant.audit_log', `a.id = '${first}'`)).toBe(1);
      expect(count(changed, AUDIT_LOG_SOURCE, `a.id = '${first}'`)).toBe(1);
      expect(onceEach(changed)).toBe(true);
      const line = lines.find((l) => l.startsWith('logs.switch {') && l.includes(changed));
      expect(JSON.parse(String(line).slice(12))).toMatchObject({ deleted: 49, mismatched: 1 });

      // The months start at the oldest version 7 id (February 2024), not at the version 4 id.
      const parts = auditParts();
      expect(parts[0]).toBe('audit_log_v2_y2024m02');
      expect(parts).toContain('audit_log_v2_y2024m03');
      expect(
        db.psql(`select count(*) from tenant_time.audit_log_v2_default
                  where tenant_id = '${old4}' and id = '${v4}'`),
      ).toBe('1');
      expect(count(old4, 'tenant.audit_log')).toBe(0);
      expect(digest(old4, AUDIT_LOG_SOURCE)).toBe(before.old4);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'switching tenant A writes no row of tenant B and leaves its rows in all four tables unchanged',
    async () => {
      legacy();
      const a = tenant();
      const b = tenant();
      seed(a, 40, '2023-05-02 00:00:00+00', 120);
      seed(b, 25, '2023-05-03 00:00:00+00', 90);
      // B's rows of the new table from May 2023: no part yet, so in the default part.
      seed(b, 15, '2023-05-20 00:00:00+00', 30, 'tenant.audit_log_v2');
      for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
        db.psql(`insert into ${table} (tenant_id, id, topic, payload)
                 select '${b}', gen_random_uuid(), 'test.event', jsonb_build_object('n', g)
                   from generate_series(1, 5) g`);
      }
      const tables = [
        'tenant.audit_log',
        'tenant.audit_log_v2',
        'tenant.outbox',
        'tenant.outbox_v2',
      ];
      const snapshot = () => tables.map((t) => digest(b, t, true));
      const before = snapshot();
      expect(count(b, 'tenant_time.audit_log_v2_default')).toBe(15);

      const time = fakeTime();
      let saved: Json | null = null;
      const options: LogsSwitchOptions = {
        env: db.env,
        databases: ['main'],
        walk: (fn) => fn(a),
        databaseOf: async () => 'main',
        state: null,
        saveState: async (s) => {
          saved = s;
        },
        clock: time.clock,
        wait: time.wait,
        log: () => {},
      };
      const result = await switchLogs(options);
      expect(result.tenants.map((t) => t.tenantId)).toEqual([a]);
      expect(result).toMatchObject({ flipped: ['main'], copied: 40, deleted: 40, mismatched: 0 });
      expect(saved).toMatchObject({ tenants: 1, copied: 40, deleted: 40, mismatched: 0 });
      expect(count(a, 'tenant.audit_log')).toBe(0);
      expect(count(a, 'tenant.audit_log_v2', `a.action like 'test.%'`)).toBe(40);

      // B: the same rows in every table, no switch row; its overflow rows moved unchanged from the
      // default part into the month the owner run made for A.
      expect(snapshot()).toEqual(before);
      expect(count(b, AUDIT_LOG_SOURCE, `a.action like 'logs.%'`)).toBe(0);
      expect(count(b, 'tenant_time.audit_log_v2_default')).toBe(0);
      expect(count(b, 'tenant_time.audit_log_v2_y2023m05')).toBe(15);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'stopped after a tenant finished but before the walk saved its cursor, walks it again without counting it twice',
    async () => {
      const t = tenant();
      seed(t, 20, '2025-10-01 00:00:00+00', 60);
      // A twin that differs, planted before the switch: the tenant keeps one old row after it.
      db.psql(`insert into tenant.audit_log_v2
                 select o.tenant_id, o.id, o.at, o.actor_user_id, o.actor_staff_id, o.action,
                        o.object_kind, o.object_id, '{"changed": true}'::jsonb, o.request_id
                   from tenant.audit_log o where o.tenant_id = '${t}' order by o.id limit 1`);
      const time = fakeTime();
      let saved: Json | null = null;
      const options = (walk: LogsSwitchOptions['walk']): LogsSwitchOptions => ({
        env: db.env,
        databases: ['main'],
        walk,
        databaseOf: async () => 'main',
        state: saved,
        saveState: async (s) => {
          saved = s;
        },
        clock: time.clock,
        wait: time.wait,
        log: () => {},
      });
      // The runner stops after the tenant returned, before its walk cursor is saved.
      await expect(
        switchLogs(
          options(async (fn) => {
            await fn(t);
            throw new Stop('before the cursor');
          }),
        ),
      ).rejects.toThrow('before the cursor');
      expect(saved).toMatchObject({ tenants: 1, copied: 19, deleted: 19, mismatched: 1 });
      const audit = count(t, 'tenant.audit_log_v2', `a.action like 'logs.%'`);

      // The walk starts again at the same tenant: nothing is added, nothing written.
      const again = await switchLogs(options((fn) => fn(t)));
      expect(again.tenants).toEqual([]);
      expect(saved).toMatchObject({
        tenants: 1,
        copied: 19,
        deleted: 19,
        mismatched: 1,
        mismatches: [{ tenantId: t, mismatched: 1 }],
      });
      expect(count(t, 'tenant.audit_log_v2', `a.action like 'logs.%'`)).toBe(audit);
      expect(count(t, 'tenant.audit_log')).toBe(1);
      expect(onceEach(t)).toBe(true);
      expect(time.waits).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'is the file the runner loads; on a database that was v2 before it waits for nothing, and a second run reports it done',
    async () => {
      expect(flag()).toBe('v2');
      const step = (await loadSteps()).find((s) => s.id === STEP);
      if (!step) throw new Error(`${STEP} is not in packages/db/online`);
      console.log = () => {};
      const started = performance.now();
      const first = await runOnline({
        env: db.env,
        steps: [step],
        schema: 'meta_t11a_s4',
        log: () => {},
      });
      const ms = performance.now() - started;
      const second = await runOnline({
        env: db.env,
        steps: [step],
        schema: 'meta_t11a_s4',
        log: () => {},
      });
      console.log = log;
      expect(first).toEqual({ ran: [STEP], skipped: [] });
      expect(second).toEqual({ ran: [], skipped: [STEP] });
      expect(ms).toBeLessThan(LOGS_SWITCH_WAIT_MS);
      expect(stepRow('meta_t11a_s4').state).toMatchObject({ flippedAt: { main: null } });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

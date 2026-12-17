// T11AS02a: the owner run of the dated parts, `maintainDatedPartsOn` on a migrator connection, on
// one scratch database (docs/design/part-11.md 2.5, section 3.1, 4.1; Q11.4 to Q11.6; every case
// of T11AS02, now run as the owner). Attaching, dropping and moving run while another tenant
// saves into both dated tables, and no save waits 500 ms; `from` creates the months from it; an
// outbox day over 14 days old is dropped unless a row is still to deliver (kept and forced), at
// most two per run; rows of a default part whose ids belong to a part being created end in that
// part with the counts unchanged; after a run that kept a day, one that moved rows, one whose
// lock was refused and one that failed, every part and default part is forced with its one
// policy; two runs at the same time both end without an error; `migrate()` runs the same after
// the files, one log line per action, and fails with the reason. Every case runs on the one
// scratch database of `./dated/scratch.ts`, in order.
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type DatedPartAction,
  datedPartsStatus,
  maintainDatedParts,
  maintainDatedPartsOn,
} from '../src/dated-parts.ts';
import { newId } from '../src/id.ts';
import { migrate } from '../src/migrate.ts';
import { dayName, expectAllForced, idAt } from './dated/parts-support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const dbs = scratchDatabases('erp_t11a_parts_');
const DAY_MS = 86_400_000;
const TENANT_A = newId();
const TENANT_B = newId();

let db: ScratchDb;
let mig: postgres.Sql;
let client: postgres.Sql;
let now: Date;

type Action = DatedPartAction;

/** The owner run on the migrator connection (or another owner connection). */
const maintain = (from?: Date, conn?: postgres.Sql): Promise<Action[]> =>
  maintainDatedPartsOn(conn ?? mig, { from });

const names = (rows: Action[], action: string) =>
  rows.filter((r) => r.action === action).map((r) => r.part);

const monthStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
const monthName = (t: Date) =>
  `tenant_time.audit_log_v2_y${t.getUTCFullYear()}m${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
const dayStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + k));

/** Rows of tenant `tenantId` made at `at` (ids of that millisecond), inserted as the migrator. */
async function plantAudit(tenantId: string, at: Date, count = 1): Promise<void> {
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text
         from generate_series(1, $3::int) g`,
      [tenantId, at.toISOString(), count],
    );
  });
}

async function plantOutbox(
  tenantId: string,
  at: Date,
  state: { processed?: boolean; attempts?: number } = {},
): Promise<void> {
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, created_at, attempts, processed_at)
       values ($1::uuid, ${idAt('$2::timestamptz')}, 'test.plant', '{}'::jsonb, $2::timestamptz,
               $3::int, case when $4::bool then $2::timestamptz end)`,
      [tenantId, at.toISOString(), state.attempts ?? 0, state.processed ?? false],
    );
  });
}

/** Makes an outbox day part by hand as the migrator, as an older call would have made it. */
async function makeOldDay(k: number): Promise<string> {
  const name = `outbox_v2_d${dayName(dayStart(k))}`;
  await mig.unsafe(
    `create table tenant_time.${name} partition of tenant.outbox_v2
       for values from (tenant_fn.uuid7_floor('${dayStart(k).toISOString()}'))
                    to (tenant_fn.uuid7_floor('${dayStart(k + 1).toISOString()}'))`,
  );
  await mig.unsafe(`select tenant_fn.protect('tenant_time.${name}')`);
  return `tenant_time.${name}`;
}

/** Removes a part as the migrator (to make a later call create it again). */
const dropPart = (name: string) => mig.unsafe(`drop table ${name}`);

const count = (sql: string) => Number(db.psql(sql));

/**
 * Saves of tenant B into both dated tables, one transaction each, until `during` settles; answers
 * the longest save and how many saves overlapped the call.
 */
async function savesDuring<T>(
  during: () => Promise<T>,
): Promise<{ result: T; longestMs: number; overlapping: number }> {
  let running = true;
  let longestMs = 0;
  const spans: [number, number][] = [];
  const loop = (async () => {
    while (running) {
      const t0 = performance.now();
      await client.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [TENANT_B]);
        await tx.unsafe(
          `insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
           values ($1, $2, 'test.save', 'test', 'b')`,
          [TENANT_B, newId()],
        );
        await tx.unsafe(
          `insert into tenant.outbox_v2 (tenant_id, id, topic, payload) values ($1, $2, 'test.save', '{}'::jsonb)`,
          [TENANT_B, newId()],
        );
      });
      const t1 = performance.now();
      spans.push([t0, t1]);
      longestMs = Math.max(longestMs, t1 - t0);
    }
  })();
  await new Promise((r) => setTimeout(r, 50));
  const c0 = performance.now();
  try {
    const result = await during();
    const c1 = performance.now();
    await new Promise((r) => setTimeout(r, 50));
    running = false;
    await loop;
    const overlapping = spans.filter(([a, b]) => a < c1 && b > c0).length;
    return { result, longestMs, overlapping };
  } finally {
    running = false;
    await loop;
  }
}

/** `sql` with every statement, savepoint and transaction 15 ms later: a distant database. */
function distant(sql: postgres.Sql): postgres.Sql {
  const pause = () => new Promise((r) => setTimeout(r, 15));
  type Fn = (...args: unknown[]) => unknown;
  const wrap = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(t, key, receiver) {
        const value = Reflect.get(t, key, receiver) as unknown;
        if (key === 'unsafe') {
          return async (...args: unknown[]) => {
            await pause();
            return (value as Fn).apply(t, args);
          };
        }
        if (key === 'begin' || key === 'savepoint') {
          return (cb: (inner: object) => unknown) =>
            (value as Fn).call(t, async (inner: object) => {
              await pause();
              return cb(wrap(inner));
            });
        }
        return value;
      },
    });
  return wrap(sql);
}

/** Runs `during` while another migrator session holds the run's advisory lock for `ms`. */
async function holdRunLock<T>(ms: number, during: () => Promise<T>): Promise<T> {
  const other = db.connect('migrator');
  let locked: () => void = () => {};
  const ready = new Promise<void>((r) => {
    locked = r;
  });
  const holder = other.begin(async (tx) => {
    await tx.unsafe(
      `select pg_advisory_xact_lock(hashtextextended('lifecycle.dated_parts_maintain', 0))`,
    );
    locked();
    await new Promise((r) => setTimeout(r, ms));
  });
  await ready;
  try {
    return await during();
  } finally {
    await holder;
  }
}

const forced = () => expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);

beforeAll(async () => {
  db = await dbs.createMigrated();
  mig = db.connect('migrator');
  client = db.connect('client');
  const [row] = await mig.unsafe('select now() as now');
  now = new Date(row?.now as string | Date);
  // The migration's own run made the parts of the day it ran; a template made earlier is
  // brought up to today.
  await maintain();
}, SCRATCH_TIMEOUT_MS);

describe('the owner run of the dated parts on a scratch database', () => {
  it(
    'creates the months from p_from while tenant B saves; no save waits 500 ms (Q11.4)',
    async () => {
      const from = monthStart(-24);
      const { result, longestMs, overlapping } = await savesDuring(() => maintain(from));
      const created = names(result, 'created');
      for (let k = -24; k < 0; k++) expect(created).toContain(monthName(monthStart(k)));
      expect(created).not.toContain(monthName(monthStart(-25)));
      expect(overlapping).toBeGreaterThan(0);
      expect(longestMs).toBeLessThan(500);
      const status = await datedPartsStatus('main', { env: db.env });
      const first = status.find((s) => s.part === monthName(from));
      expect(first?.lowerAt?.toISOString()).toBe(from.toISOString());
      expect(first?.upperAt?.toISOString()).toBe(monthStart(-23).toISOString());
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'moves the rows of the default parts into the parts it creates, in the same call, counts unchanged, while tenant B saves (Q11.6, Q11.4)',
    async () => {
      const month = monthStart(-30);
      const day = dayStart(7);
      const dayPart = `tenant_time.outbox_v2_d${dayName(day)}`;
      await dropPart(dayPart);
      await plantAudit(TENANT_A, new Date(month.getTime() + 5 * DAY_MS), 40);
      await plantAudit(TENANT_B, new Date(month.getTime() + 9 * DAY_MS), 2);
      await plantOutbox(TENANT_A, new Date(day.getTime() + 3_600_000));
      await plantOutbox(TENANT_A, new Date(day.getTime() + 7_200_000), { processed: true });
      const before = {
        audit: count('select count(*) from tenant.audit_log_v2'),
        outbox: count('select count(*) from tenant.outbox_v2'),
        auditSaves: count(`select count(*) from tenant.audit_log_v2 where action = 'test.save'`),
        outboxSaves: count(`select count(*) from tenant.outbox_v2 where topic = 'test.save'`),
      };
      expect(count('select count(*) from tenant_time.audit_log_v2_default')).toBe(42);
      expect(count('select count(*) from tenant_time.outbox_v2_default')).toBe(2);

      const { result, longestMs, overlapping } = await savesDuring(() => maintain(month));
      expect(overlapping).toBeGreaterThan(0);
      expect(longestMs).toBeLessThan(500);
      expect(names(result, 'created')).toEqual(expect.arrayContaining([monthName(month), dayPart]));
      const moved = result.filter((r) => r.action === 'moved');
      expect(moved.map((r) => [r.part, r.detail?.split(' ')[0]])).toEqual(
        expect.arrayContaining([
          [monthName(month), '42'],
          [dayPart, '2'],
        ]),
      );
      expect(count('select count(*) from tenant_time.audit_log_v2_default')).toBe(0);
      expect(count('select count(*) from tenant_time.outbox_v2_default')).toBe(0);
      expect(count(`select count(*) from ${monthName(month)}`)).toBe(42);
      expect(count(`select count(*) from ${dayPart}`)).toBe(2);
      // Tenant B's saves during the call are the only new rows; no planted row is lost or doubled.
      const saves = {
        audit: count(`select count(*) from tenant.audit_log_v2 where action = 'test.save'`),
        outbox: count(`select count(*) from tenant.outbox_v2 where topic = 'test.save'`),
      };
      expect(count('select count(*) from tenant.audit_log_v2')).toBe(
        before.audit + saves.audit - before.auditSaves,
      );
      expect(count('select count(*) from tenant.outbox_v2')).toBe(
        before.outbox + saves.outbox - before.outboxSaves,
      );
      expect(count(`select count(*) from tenant.audit_log_v2 where action = 'test.plant'`)).toBe(
        42,
      );
      expect(count(`select count(*) from tenant.outbox_v2 where topic = 'test.plant'`)).toBe(2);
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'drops outbox days over 14 days old with nothing to deliver, at most two per call, keeps (and forces) one with a pending row, while tenant B saves (Q11.5, Q11.4)',
    async () => {
      const pending = await makeOldDay(-20);
      const delivered = await makeOldDay(-19);
      const failed = await makeOldDay(-18);
      const empty = await makeOldDay(-17);
      // The day 14 days back was made by the calls before (it is not over 14 days old yet).
      const young = `tenant_time.outbox_v2_d${dayName(dayStart(-14))}`;
      await plantOutbox(TENANT_A, new Date(dayStart(-20).getTime() + 1000));
      await plantOutbox(TENANT_A, new Date(dayStart(-19).getTime() + 1000), { processed: true });
      await plantOutbox(TENANT_A, new Date(dayStart(-18).getTime() + 1000), { attempts: 10 });
      // An almost failed row is still to deliver; it keeps nothing here (its day is young).
      await plantOutbox(TENANT_A, new Date(dayStart(-14).getTime() + 1000), { attempts: 9 });

      const { result, longestMs, overlapping } = await savesDuring(() => maintain());
      expect(overlapping).toBeGreaterThan(0);
      expect(longestMs).toBeLessThan(500);
      expect(names(result, 'kept')).toEqual([pending]);
      expect(names(result, 'dropped')).toEqual([delivered, failed]);
      await forced();
      const left = (await datedPartsStatus('main', { env: db.env })).map((s) => s.part);
      expect(left).toEqual(expect.arrayContaining([pending, empty, young]));
      expect(left).not.toContain(delivered);
      expect(left).not.toContain(failed);

      const second = await maintain();
      expect(names(second, 'kept')).toEqual([pending]);
      expect(names(second, 'dropped')).toEqual([empty]);
      expect(count(`select count(*) from ${pending} where processed_at is null`)).toBe(1);
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'skips a part whose lock another session holds, leaves it for the next call, and every part stays forced',
    async () => {
      const month = monthStart(-36);
      await plantAudit(TENANT_A, new Date(month.getTime() + DAY_MS), 3);
      let release: () => void = () => {};
      const held = new Promise<void>((r) => {
        release = r;
      });
      let locked: () => void = () => {};
      const ready = new Promise<void>((r) => {
        locked = r;
      });
      const other = db.connect('migrator');
      const holder = other.begin(async (tx) => {
        await tx.unsafe('lock table tenant_time.audit_log_v2_default in access exclusive mode');
        locked();
        await held;
      });
      await ready;
      let rows: Action[];
      try {
        rows = await maintain(month);
      } finally {
        release();
        await holder;
      }
      expect(names(rows, 'skipped')).toContain(monthName(month));
      expect(names(rows, 'created')).not.toContain(monthName(month));
      expect(count('select count(*) from tenant_time.audit_log_v2_default')).toBe(3);
      await forced();
      const next = await maintain(month);
      expect(names(next, 'created')).toContain(monthName(month));
      expect(names(next, 'moved')).toContain(monthName(month));
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'rolls a failed call back whole: the rows moved before the failure return, every part stays forced',
    async () => {
      const early = monthStart(-40);
      const taken = monthStart(-39);
      await plantAudit(TENANT_A, new Date(early.getTime() + DAY_MS), 4);
      const takenName = monthName(taken);
      await mig.unsafe(`create table ${takenName} (like tenant.audit_log_v2)`);
      const before = count('select count(*) from tenant.audit_log_v2');
      try {
        await expect(maintain(early)).rejects.toMatchObject({
          name: 'DatedPartsError',
          code: 'part_name_taken',
          detail: takenName,
        });
        await forced();
        expect(count('select count(*) from tenant_time.audit_log_v2_default')).toBe(4);
        expect(count('select count(*) from tenant.audit_log_v2')).toBe(before);
        expect(
          count(`select count(*) from pg_class where oid::regclass::text = '${monthName(early)}'`),
        ).toBe(0);
      } finally {
        await mig.unsafe(`drop table ${takenName}`);
      }
      const again = await maintain(early);
      expect(names(again, 'created')).toEqual(
        expect.arrayContaining([monthName(early), takenName]),
      );
      expect(count('select count(*) from tenant_time.audit_log_v2_default')).toBe(0);
      expect(count('select count(*) from tenant.audit_log_v2')).toBe(before);
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'lets two calls at the same time both end without an error; each part is created once',
    async () => {
      const from = monthStart(-120);
      const second = db.connect('migrator');
      const [a, b] = await Promise.all([
        maintainDatedParts('main', { from, env: db.env }),
        maintain(from, second),
      ]);
      const created = [...names(a, 'created'), ...names(b, 'created')];
      expect(new Set(created).size).toBe(created.length);
      const status = (await datedPartsStatus('main', { env: db.env })).map((s) => s.part);
      for (let k = -120; k < -40; k++) {
        const name = monthName(monthStart(k));
        // Made by one of the two, or (when the later one skipped) by the next call.
        if (!status.includes(name)) expect([...a, ...b].map((r) => r.action)).toContain('skipped');
      }
      const after = await maintain(from);
      expect(names(after, 'skipped')).toEqual([]);
      const all = (await datedPartsStatus('main', { env: db.env })).map((s) => s.part);
      for (let k = -120; k < -40; k++) expect(all).toContain(monthName(monthStart(k)));
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'reports waited only when another run held the lock (not on a distant database), and skipped with nothing done past 500 ms (T11AS02a review)',
    async () => {
      // Nothing to do, on a connection 15 ms away per statement: no `waited`.
      const far = await maintain(undefined, distant(mig));
      expect(far.filter((r) => r.part === null)).toEqual([]);

      // Another run holds the lock for 150 ms: this one waits, says so, and then runs.
      const near = await holdRunLock(150, () => maintain());
      expect(near[0]).toMatchObject({ action: 'waited', part: null });
      expect(near.filter((r) => r.part === null)).toHaveLength(1);

      // Held past the lock timeout: the run ends at once with one `skipped` and nothing else.
      const late = await holdRunLock(900, () => maintain());
      expect(late).toEqual([
        {
          action: 'skipped',
          part: null,
          detail: 'another run is going on; retried at the next run',
        },
      ]);
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'runs the owner run in migrate() after the files: one line per action, none when nothing is to do, the reason on an error',
    async () => {
      const lines: string[] = [];
      const run = () => migrate({ env: db.env, log: (line) => lines.push(line), retryPauseMs: 50 });
      const quiet = await run();
      expect(quiet.applied).toEqual([]);
      // Lines of what was made or dropped; the outbox day with a pending row (Q11.5 above) is
      // reported `kept` at every run.
      const made = () => lines.filter((l) => l.includes(': parts ') && !l.includes(': kept '));
      expect(made()).toEqual([]);

      const day = `tenant_time.outbox_v2_d${dayName(dayStart(30))}`;
      const month = monthName(monthStart(20));
      await dropPart(day);
      await dropPart(month);
      // A table of the month's name that is not a part: the run refuses and rolls back whole.
      await mig.unsafe(`create table ${month} (like tenant.audit_log_v2)`);
      lines.length = 0;
      await expect(run()).rejects.toThrow(`parts ${db.name}: part_name_taken (${month})`);
      await forced();

      await mig.unsafe(`drop table ${month}`);
      lines.length = 0;
      await run();
      const parts = made();
      expect(parts).toEqual(
        expect.arrayContaining([
          expect.stringMatching(new RegExp(`^migrate: parts ${db.name}: created ${month} \\(`)),
          expect.stringMatching(new RegExp(`^migrate: parts ${db.name}: created ${day} \\(`)),
        ]),
      );
      expect(parts).toHaveLength(2);
      await forced();
    },
    SCRATCH_TIMEOUT_MS,
  );
});

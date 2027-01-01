// T11FS09, slow (suite `lifecycle:slow`): old audit months from the database into retained files
// and out of the database (docs/design/part-11.md 2.16; docs/DECISIONS.md "T11F plan"), on one
// scratch database whose owner run made the months up to 17 back. The real parts of the lifecycle
// tick create the runs and copy them; `pnpm db:parts` (its `main`) drops them. The month of
//   -17  waits while a lock on its part is held, then: a run whose process ended between the drop
//        and its note ends `done`
//   -16  is dropped and its files hold exactly its rows of the two tenants
//   -15  has an orphan row (its tenant is not in platform.tenants): refused, every row there, the
//        part attached and forced; `--retry-archive` once the orphan is gone, and it is dropped
//   -14  has rows of a tenant deleted after the copy: it waits while the deletion is open, and is
//        dropped after it

import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/db/parts.mjs';
import { dropArchivedPartOn, maintainDatedPartsOn } from '../../../db/src/dated-parts.ts';
import { expectAllForced, idAt } from '../../../db/test/dated/parts-support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { archiveRuns, archiveSlice } from '../../src/lifecycle/archive.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { newTenant, registered, retainedLines, runToEnd, stubStores } from './delete-support.ts';

const dbs = scratchDatabases('erp_t11f_arch_');
const ORPHAN = newId();

let db: ScratchDb;
let mig: ReturnType<ScratchDb['connect']>;
let now: Date;
let a: string;
let b: string;
/** Closed; deleted between the copy and the drop of month -14. */
let d: string;

const monthStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
const partOf = (k: number) =>
  `tenant_time.audit_log_v2_y${monthStart(k).toISOString().slice(0, 7).replace('-', 'm')}`;
const keyOf = (tenantId: string, k: number) =>
  `retained/${tenantId}/audit/${monthStart(k).toISOString().slice(0, 7)}-archive.jsonl.gz`;

async function plant(tenantId: string, k: number, count: number): Promise<void> {
  const at = new Date(monthStart(k).getTime() + 9 * 86_400_000).toISOString();
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text,
              jsonb_build_object('n', g)
         from generate_series(1, $3::int) g`,
      [tenantId, at, count],
    );
  });
}

const attached = (k: number): boolean =>
  db.psql(
    `select exists (select 1 from pg_inherits
       where inhparent = 'tenant.audit_log_v2'::regclass
         and inhrelid = to_regclass('${partOf(k)}'))`,
  ) === 't';
const forced = (k: number): boolean =>
  db.psql(
    `select relrowsecurity and relforcerowsecurity from pg_class
      where oid = '${partOf(k)}'::regclass`,
  ) === 't';
/** The rows of the part as the superuser sees them, by tenant. */
function partRows(k: number, tenantId?: string): Record<string, unknown>[] {
  const where = tenantId ? `where tenant_id = '${tenantId}'` : '';
  return JSON.parse(
    db.psql(
      `set timezone = 'UTC'; select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from ${partOf(k)} p ${where}`,
    ),
  );
}
const runOf = (k: number) =>
  JSON.parse(
    db.psql(
      `select jsonb_build_object('state', state, 'code', error_code, 'expected', expected,
                                 'finished', finished_at is not null, 'free', lease_until is null)
         from platform.archive_runs where database_id = 'main' and part = '${partOf(k)}'`,
    ),
  );

let hour = 0;
/**
 * The ticks' clock: `hour` hours on from now, or from two days before the month ends when that is
 * earlier. It stays in the month of the database's clock, by which `pnpm db:parts` counts back; in
 * the next month one part more would be due to the tick and `too_recent` to the drop.
 */
const tickTime = () =>
  new Date(Math.min(now.getTime(), monthStart(1).getTime() - 48 * 3_600_000) + hour * 3_600_000);
/** Ticks with the real parts, each an hour after the one before, until no run is open. */
async function copyAll(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    hour += 1;
    const summary = await runLifecycleTick({
      budgetMs: 20_000,
      now: tickTime(),
      seams: { runners: {}, perTick: [archiveSlice], hourly: { archiveRuns } },
    });
    expect(summary.errors).toEqual({});
    if (i > 0 && summary.perTick.archiveSlice?.ran === false) return;
  }
  throw new Error('the copy did not end');
}

/** `pnpm db:parts` on the scratch database; its archive lines without the run's database. */
async function dbParts(argv: string[] = []): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
  const code = await main(argv, io, db.env);
  return { code, lines: lines.filter((l) => l.includes(': archive ')) };
}
const line = (k: number, text: string) => `database main: archive ${partOf(k)}: ${text}`;

beforeAll(async () => {
  db = await dbs.createMigrated();
  for (const [key, value] of Object.entries(db.env)) vi.stubEnv(key, value);
  stubStores();
  mig = db.connect('migrator');
  const [row] = await mig.unsafe('select now() as now');
  now = new Date(row?.now as string | Date);
  await maintainDatedPartsOn(mig, { from: monthStart(-17) });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  a = (await newTenant('asa', 'active')).tenantId;
  b = (await newTenant('asb', 'closed')).tenantId;
  d = (await newTenant('asd', 'closed')).tenantId;
  await plant(a, -17, 2);
  await plant(a, -16, 3);
  await plant(b, -16, 2);
  await plant(a, -15, 3);
  await plant(ORPHAN, -15, 1);
  await plant(a, -14, 1);
  await plant(d, -14, 4);
}, SCRATCH_TIMEOUT_MS);

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('old audit months leave the database into retained files (T11FS09)', () => {
  it('runs on the scratch database only', () => {
    expect(db.psql('select count(*) from platform.tenants')).toBe('3');
  });

  it('copies every month over 13 months old; the tick drops nothing', async () => {
    const before = new Map([a, b].map((t) => [t, partRows(-16, t)]));
    await copyAll();
    expect(db.psql('select count(*) from platform.archive_runs')).toBe('4');
    expect(runOf(-17)).toMatchObject({ state: 'copied', expected: { [a]: 2 } });
    expect(runOf(-16)).toMatchObject({ state: 'copied', expected: { [a]: 3, [b]: 2 } });
    // The orphan is no tenant: no file and no entry.
    expect(runOf(-15)).toMatchObject({ state: 'copied', expected: { [a]: 3 } });
    expect(runOf(-14)).toMatchObject({ state: 'copied', expected: { [a]: 1, [d]: 4 } });
    for (const k of [-17, -16, -15, -14]) expect(attached(k)).toBe(true);
    for (const t of [a, b]) expect(await retainedLines(keyOf(t, -16))).toEqual(before.get(t));
  }, 60_000);

  it('drops the exact month, refuses the one with an orphan row, and waits for a lock and a deletion', async () => {
    const files = new Map([a, b].map((t) => [t, partRows(-16, t)]));
    const orphaned = partRows(-15);
    expect(orphaned).toHaveLength(4);
    const op = await createOperation(d, 'delete');
    // A reader holds month -17 during the whole command.
    const other = db.connect('migrator');
    let release: () => void = () => {};
    const released = new Promise<void>((r) => {
      release = r;
    });
    let locked: () => void = () => {};
    const ready = new Promise<void>((r) => {
      locked = r;
    });
    const holder = other.begin(async (tx) => {
      await tx.unsafe(`lock table ${partOf(-17)} in access share mode`);
      locked();
      await released;
    });
    await ready;
    let result: Awaited<ReturnType<typeof dbParts>>;
    try {
      result = await dbParts();
    } finally {
      release();
      await holder;
    }
    expect(result).toEqual({
      code: 1,
      lines: [
        line(-17, 'waits for a lock'),
        line(-16, 'dropped 5 rows'),
        `db:parts: ${line(-15, `refused unexpected_rows (${ORPHAN} expected 0, found 1)`)}`,
        line(-14, 'waits for a deletion'),
      ],
    });
    expect(runOf(-17)).toMatchObject({ state: 'copied', finished: false, free: true });
    expect(attached(-17)).toBe(true);

    expect(runOf(-16)).toMatchObject({ state: 'done', code: null, finished: true, free: true });
    expect(db.psql(`select to_regclass('${partOf(-16)}') is null`)).toBe('t');
    for (const t of [a, b]) {
      expect(await retainedLines(keyOf(t, -16))).toEqual(files.get(t));
      const file = (await registered(t)).find((f) => f.object_key === keyOf(t, -16));
      expect(Number(file?.rows)).toBe(files.get(t)?.length);
    }

    expect(runOf(-15)).toMatchObject({ state: 'failed', code: 'unexpected_rows', finished: true });
    expect([attached(-15), forced(-15)]).toEqual([true, true]);
    expect(partRows(-15)).toEqual(orphaned);
    await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);

    expect(runOf(-14)).toMatchObject({ state: 'copied', finished: false, free: true });
    expect(partRows(-14)).toHaveLength(5);

    // A deletion that is running is waited for as a queued one.
    db.psql(`update platform.tenant_operations set state = 'running' where id = '${op.id}'`);
    expect(await dbParts(['--retry-archive', `main:${partOf(-14)}`])).toMatchObject({ code: 1 });
  }, 60_000);

  it('a deletion between the copy and the drop does not make it refuse', async () => {
    // Month -17 as a process leaves it that ended right after its drop: marked and gone.
    db.psql(
      `update platform.archive_runs set cursor = '{"dropping": true}' where part = '${partOf(-17)}'`,
    );
    await dropArchivedPartOn(mig, { part: partOf(-17), expected: { [a]: 2 } });
    const waiting = await dbParts();
    expect(waiting).toEqual({
      code: 0,
      lines: [line(-17, 'dropped 2 rows'), line(-14, 'waits for a deletion')],
    });
    expect(runOf(-17)).toMatchObject({ state: 'done', code: null });

    const id = db.psql(`select id from platform.tenant_operations where tenant_id = '${d}'`);
    const { state } = await runToEnd(id, { runner: createDeleteRunner() });
    expect(state).toBe('done');
    expect(partRows(-14)).toHaveLength(1);
    expect(await dbParts()).toEqual({ code: 0, lines: [line(-14, 'dropped 1 rows')] });
    // What the run counted stays on record; the deletion kept the rows as well.
    expect(runOf(-14)).toMatchObject({ state: 'done', expected: { [a]: 1, [d]: 4 } });
    expect(attached(-14)).toBe(false);
    const sources = (await registered(d)).map((f) => f.source).sort();
    expect(sources).toContain('deletion');
    expect(sources).toContain('archive');
    expect(await retainedLines(keyOf(d, -14))).toHaveLength(4);
  }, 120_000);

  it('--retry-archive after the orphan is gone copies the month again and drops it', async () => {
    db.psql(`delete from ${partOf(-15)} where tenant_id = '${ORPHAN}'`);
    // Not by itself: a failed run stays failed until staff retry it.
    expect(await dbParts()).toEqual({ code: 0, lines: [] });
    expect(attached(-15)).toBe(true);
    const rows = partRows(-15, a);
    expect(await dbParts(['--retry-archive', `main:${partOf(-15)}`])).toEqual({
      code: 0,
      lines: [line(-15, 'queued again')],
    });
    expect(runOf(-15)).toMatchObject({ state: 'queued', code: null, expected: {} });
    await copyAll();
    expect(runOf(-15)).toMatchObject({ state: 'copied', expected: { [a]: 3 } });
    expect(await dbParts()).toEqual({ code: 0, lines: [line(-15, 'dropped 3 rows')] });
    expect(runOf(-15)).toMatchObject({ state: 'done', code: null, finished: true });
    expect(attached(-15)).toBe(false);
    // The second copy has a name of its own, and the first one is gone.
    const second = keyOf(a, -15).replace('-archive', '-archive-2');
    expect(await retainedLines(second)).toEqual(rows);
    await expect(retainedLines(keyOf(a, -15))).rejects.toThrow('no retained file');
    const files = (await registered(a)).filter((f) => f.object_key === second);
    expect(files.map((f) => Number(f.rows))).toEqual([3]);
    await expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);
  }, 60_000);
});

// TS10BS21: every record of both tables is compared before a type is `ready`, and a `ready` copy is
// kept right (docs/design/part-33.md 2.10). On the target `moved` (support.ts); the cases about the
// vacuum in a scratch database, where no other file's open transaction keeps a row from being marked.
import type { SqlRunner, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureMoved,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
} from '../../../db/test/generated/support.ts';
import {
  catchUpSlice,
  checkSlice,
  copySlice,
  countSlice,
  countsAreFresh,
  finishCheck,
  keepReady,
  type MoveContext,
  type MoveSlice,
  type RecordTypeDef,
  startCheck,
  startCopy,
  type Values,
} from '../../src/index.ts';
import { countRange } from '../../src/move/check.ts';
import {
  TYPE_MOVE_CHECK_RANGE,
  TYPE_MOVE_COUNT_RANGE,
  TYPE_MOVE_WINDOW_ROWS,
} from '../../src/move/constants.ts';
import { hasWork } from '../../src/move/decide.ts';
import { batchFor } from '../../src/move/engine.ts';
import { progressOf } from '../../src/move/progress.ts';
import { differingIds, digestRange, movePair } from '../../src/move/sql.ts';
import { orderedIds, setData, write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  col,
  contextOf,
  copyWhole,
  dying,
  expectSame,
  fid,
  flushCommits,
  jsonType,
  Killed,
  named,
  newTenant,
  notesOf,
  placementOf,
  planTable,
  rawRows,
  runPhase,
  runStage,
  SHARED,
  sampleWith,
  seed,
  setState,
  storeOf,
  targetOf,
  tracesOf,
  untilReady,
  vals,
  wideType,
} from './support.ts';

cleanUpAfterAll();
afterEach(() => {
  vi.unstubAllEnvs();
});

// ---------- helpers ----------

/** Records of one range at 200 columns. */
const RANGE = batchFor(200, TYPE_MOVE_CHECK_RANGE);

interface Copied {
  db: TenantDb;
  type: RecordTypeDef;
  table: string;
  ctx: MoveContext;
  ids: string[];
}
/** A type whose records are all copied, `n` of them unless `rows` are given. */
async function copied(type: RecordTypeDef, n: number, rows?: Values[]): Promise<Copied> {
  const db = await newTenant();
  const key = type.fields[0]?.key as string;
  const ids = (await seed(db, type, rows ?? named(type, n, key))).map((r) => r.id).sort();
  const table = await planTable(db, type);
  const ctx = contextOf(db, type);
  await copyWhole(ctx);
  return { db, type, table, ctx, ids };
}
async function checkWhole(ctx: MoveContext): Promise<void> {
  for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
}
async function ready(type: RecordTypeDef, n: number): Promise<Copied> {
  const made = await copied(type, n);
  await checkWhole(made.ctx);
  await untilReady(made.ctx);
  return made;
}

/** Changes the generated table behind the back of the move: nothing notes it. */
const spoil = (at: Copied, text: string, params: unknown[] = []) =>
  asMigrator(at.db, (c) => c.query(text.replaceAll('$table', `tenant."${at.table}"`), params));
const idAt = (at: Copied, i: number) => at.ids[i] as string;
const auditOf = async (at: Copied, name: string) =>
  (await tracesOf(at.db, at.type)).audit
    .filter((a) => a.action === `recordTypeMoves.${name}`)
    .map((a) => a.detail);
const total = (details: Record<string, unknown>[], member: string): number =>
  details.reduce((n, d) => n + Number(d[member] ?? 0), 0);

/** Every record of the shared table changes in one statement, and is noted. */
const touchAll = (at: Copied, limit = 1_000_000) =>
  write(at.db, (tx) =>
    tx.query(
      `update tenant.records_v2 r set version = r.version + 1
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid
          and r.id = any(array(select s.id from tenant.records_v2 s
                                where s.tenant_id = $1::uuid and s.type_id = $2::uuid
                                order by s.id limit $3::int))`,
      [tx.tenantId, at.type.id, limit],
    ),
  );
/** Makes the catch-up believe it copied every note there is. */
const skipCatchUp = (at: Copied) =>
  asMigrator(at.db, (c) =>
    c.query(
      `update tenant.record_type_placements p
          set progress = p.progress || jsonb_build_object('copiedSeq',
                (select max(d.seq)::text from tenant.record_type_move_dirty d where d.type_id = p.type_id))
        where p.type_id = $1::uuid`,
      [at.type.id],
    ),
  );

/** People saving without a pause while `run` runs; how many saves there were. */
async function withWriters(at: Copied, run: () => Promise<unknown>): Promise<number> {
  const store = storeOf(at.db, [at.type]);
  const key = at.type.fields[0]?.key as string;
  let running = true;
  let saves = 0;
  const writer = async (n: number) => {
    for (let i = n; running && i < at.ids.length; i += 4) {
      const id = idAt(at, i);
      await store.update(at.type.id, id, {
        expectedVersion: 1,
        values: vals(at.type, { [key]: `changed ${i}` }),
      });
      if (i % 3 === 0) await store.remove(at.type.id, id, { expectedVersion: 2 });
      await store.create(at.type.id, { values: vals(at.type, { [key]: `made ${i}` }) });
      saves += 1;
    }
  };
  const work = run().finally(() => {
    running = false;
  });
  await Promise.all([work, ...[0, 1, 2, 3].map(writer)]);
  return saves;
}

// ---------- the full check ----------

describe('the full check', () => {
  it('a changed value, a missing row, an extra row and a changed owner are found and repaired, then it is ready', async () => {
    const at = await copied(wideType(200), 300);
    const { db, type, table, ctx } = at;
    const value = col(type, 'f0');
    await spoil(at, `update $table set "${value}" = 'other' where id = $1::uuid`, [idAt(at, 3)]);
    await spoil(at, 'delete from $table where id = $1::uuid', [idAt(at, 80)]);
    await spoil(
      at,
      `insert into $table
       select (jsonb_populate_record(r, jsonb_build_object('id', $2::text))).* from $table r
        where r.id = $1::uuid`,
      [idAt(at, 150), newId()],
    );
    await spoil(at, 'update $table set owner_id = $2::uuid where id = $1::uuid', [
      idAt(at, 200),
      newId(),
    ]);
    await spoil(at, 'update $table set deleted_at = now() where id = $1::uuid', [idAt(at, 299)]);

    expect(await startCheck(ctx)).toEqual({ more: false });
    expect((await placementOf(db, type)).progress).toMatchObject({ stage: 'checking', rounds: 0 });
    expect(await checkSlice(ctx)).toEqual({ more: false });
    await expectSame(db, type, table, 300);
    const checks = await auditOf(at, 'check');
    expect(total(checks, 'copied')).toBe(4);
    expect(total(checks, 'deleted')).toBe(1);
    expect(total(checks, 'compared')).toBe(300);

    await untilReady(ctx);
    const done = await placementOf(db, type);
    expect(done).toMatchObject({ state: 'ready', last_error: null });
    expect(done.ready_at).not.toBeNull();
    expect(done.progress).toMatchObject({ total: 300, copied: 300, stage: 'checked' });
    for (const member of ['checkCursor', 'rounds', 'vacuumAskedAt', 'checkedSource']) {
      expect(done.progress).not.toHaveProperty(member);
    }
    // Called again, no stage begins anything anew.
    for (const stage of [startCopy, copySlice, startCheck, checkSlice, finishCheck]) {
      expect(await stage(ctx)).toEqual({ more: false });
    }
    expect((await placementOf(db, type)).rev).toBe(done.rev);
  }, 120_000);

  it('a value that the copy turned into another one fails the move with its record and field', async () => {
    const db = await newTenant();
    const type = sampleWith();
    const [row] = await seed(db, type, [vals(type, { text: 'a' })]);
    const id = row?.id as string;
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    // What a cast takes without a word: true, the day of the copy, no amount and no currency.
    const values: [string, unknown][] = [
      ['boolean', 'yes'],
      ['date', 'today'],
      ['money', 'plain text'],
    ];
    for (const [key, value] of values) {
      const data = { [fid(type, key)]: value };
      await setData(db, id, JSON.stringify(data));
      await copyWhole(ctx);
      expect((await placementOf(db, type)).state, key).toBe('copying');
      expect(await rawRows(db, type, table), key).toHaveLength(1);
      await checkWhole(ctx);
      const failed = await placementOf(db, type);
      expect(failed.state, key).toBe('failed');
      expect(failed.last_error, key).toEqual({
        code: 'value_not_castable',
        recordId: id,
        fieldId: fid(type, key),
      });
      expect((await rawRows(db, type, SHARED))[0]?.data, key).toEqual(data);
      await setState(db, type, 'created');
    }
    const traces = JSON.stringify(await tracesOf(db, type));
    for (const [, value] of values) expect(traces).not.toContain(value);
  }, 120_000);

  it('a value the database refuses while it is repaired fails the move the same way', async () => {
    const type = jsonType('item', [
      ['name', 'text'],
      ['size', 'number'],
    ]);
    const at = await copied(type, 3);
    await setData(at.db, idAt(at, 1), JSON.stringify({ [fid(type, 'size')]: 'secret' }));
    await skipCatchUp(at);
    await checkWhole(at.ctx);
    expect(await placementOf(at.db, type)).toMatchObject({
      state: 'failed',
      last_error: {
        code: 'value_not_castable',
        recordId: idAt(at, 1),
        fieldId: fid(type, 'size'),
      },
    });
    expect(JSON.stringify(await tracesOf(at.db, type))).not.toContain('secret');
  }, 60_000);

  it('a changed version is found and repaired', async () => {
    const at = await copied(jsonType('item', [['name', 'text']]), 5);
    await spoil(at, 'update $table set version = 9 where id = $1::uuid', [idAt(at, 2)]);
    await checkWhole(at.ctx);
    expect(total(await auditOf(at, 'check'), 'copied')).toBe(1);
    await expectSame(at.db, at.type, at.table, 5);
  }, 60_000);

  it('a difference that cannot be repaired fails with the record', async () => {
    const at = await copied(jsonType('item', [['name', 'text']]), 5);
    const id = idAt(at, 3);
    const fn = `tenant."spoil_${at.table.slice(5, 25)}"`;
    await asMigrator(at.db, async (c) => {
      await c.query(`create function ${fn}() returns trigger language plpgsql as
        $f$ begin new.version := 77; return new; end $f$`);
      await c.query(`create trigger spoil before insert or update on tenant."${at.table}"
        for each row when (new.id = '${id}') execute function ${fn}()`);
    });
    try {
      await spoil(at, 'update $table set version = 2 where id = $1::uuid', [id]);
      await checkWhole(at.ctx);
      const failed = await placementOf(at.db, at.type);
      expect(failed).toMatchObject({
        state: 'failed',
        last_error: { code: 'check_failed', recordId: id },
      });
      // Copied again three times, looked at a fourth time.
      expect((await auditOf(at, 'check')).map((d) => [d.state, d.differing, d.copied])).toEqual([
        ['copying', 1, 1],
        ['copying', 1, 1],
        ['copying', 1, 1],
        ['failed', 1, undefined],
      ]);
      expect((await rawRows(at.db, at.type, SHARED))[3]).toMatchObject({ id, version: 1 });
    } finally {
      await asMigrator(at.db, (c) => c.query(`drop function ${fn}() cascade`));
    }
  }, 60_000);

  it('writers during the check never fail it', async () => {
    const at = await copied(wideType(200), 2_500);
    // A fault among them is repaired all the same.
    await spoil(at, 'delete from $table where id = $1::uuid', [idAt(at, 2_499)]);
    const saves = await withWriters(at, () => checkWhole(at.ctx));
    expect(saves).toBeGreaterThan(0);
    expect(await placementOf(at.db, at.type)).toMatchObject({
      state: 'copying',
      last_error: null,
      progress: { stage: 'checked' },
    });
    expect(total(await auditOf(at, 'check'), 'copied')).toBeGreaterThan(0);
    await runStage(at.ctx, catchUpSlice);
    await expectSame(at.db, at.type, at.table, 2_500 + saves);
  }, 180_000);

  it('the line waits for a write that took its number earlier', async () => {
    const at = await copied(jsonType('item', [['name', 'text']]), 3);
    const [late, early] = at.ids as [string, string];
    let drawn = false;
    let running: Promise<number> | undefined;
    await asMigrator(at.db, async (c) => {
      await c.query('begin');
      await c.query('update tenant.records_v2 set version = version + 1 where id = $1::uuid', [
        late,
      ]);
      // The larger number commits first, and the catch-up goes past the smaller one.
      await storeOf(at.db, [at.type]).update(at.type.id, early, {
        expectedVersion: 1,
        values: vals(at.type, { name: 'early' }),
      });
      await runStage(at.ctx, catchUpSlice);
      running = runStage(at.ctx, startCheck).finally(() => {
        drawn = true;
      });
      await new Promise((r) => setTimeout(r, 1_000));
      expect(drawn).toBe(false);
      expect((await placementOf(at.db, at.type)).progress.stage).toBe('copied');
      await c.query('commit');
    });
    await running;
    const notes = await notesOf(at.db, at.type);
    expect(notes.map((n) => n.id)).toEqual([late, early]);
    expect((await placementOf(at.db, at.type)).progress.verifiedSeq).toBe(notes[1]?.seq);
    // Noted before the line, so the check does not leave it aside.
    await runStage(at.ctx, checkSlice);
    expect(total(await auditOf(at, 'check'), 'copied')).toBe(1);
    await expectSame(at.db, at.type, at.table, 3);
  }, 60_000);

  it('no record is left unread', async () => {
    const at = await copied(wideType(200), RANGE * 5);
    // The records at both edges of three ranges are missing.
    const edges = [1, 2, 5].flatMap((n) => [idAt(at, (n - 1) * RANGE), idAt(at, n * RANGE - 1)]);
    await spoil(at, 'delete from $table where id = any($1::uuid[])', [edges]);
    // A whole range and more has rows in the generated table alone, one of them behind all others.
    const gone = at.ids.slice(RANGE * 2 + 1, RANGE * 4 - 1).concat(idAt(at, RANGE * 5 - 2));
    await write(at.db, (tx) =>
      tx.query(
        `delete from tenant.records_v2 r
          where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.id = any($3::uuid[])`,
        [tx.tenantId, at.type.id, gone],
      ),
    );
    await checkWhole(at.ctx);
    await expectSame(at.db, at.type, at.table, RANGE * 5 - gone.length);
    const checks = await auditOf(at, 'check');
    expect(total(checks, 'copied')).toBe(edges.length);
    expect(total(checks, 'deleted')).toBe(gone.length);
  }, 120_000);

  it('no record is left unread when one is made inside a range between two looks at it', async () => {
    const at = await copied(jsonType('item', [['name', 'text']]), 0, []);
    const ids = orderedIds(5);
    const [a, made, b, c, d] = ids as [string, string, string, string, string];
    await seed(at.db, at.type, named(at.type, 4, 'name'), [a, b, c, d]);
    await runStage(at.ctx, catchUpSlice);
    await spoil(at, 'delete from $table where id = $1::uuid', [c]);
    const look = <T>(fn: (tx: never, pair: never) => Promise<T>): Promise<T> =>
      at.db.read(async (tx) =>
        fn(tx as never, (await movePair(tx, at.type, targetOf(at.type, at.table))) as never),
      );
    const { last } = await look((tx, pair) => digestRange(tx, pair, null, 3));
    expect(last).toBe(c);
    await seed(at.db, at.type, named(at.type, 1, 'name'), [made]);
    // Counted anew the range ends before the record that is missing.
    expect(await look((tx, pair) => differingIds(tx, pair, null, 3))).toEqual([made]);
    expect(await look((tx, pair) => differingIds(tx, pair, null, 3, last))).toEqual([made, c]);
  }, 60_000);

  it('stopped in any range it resumes', async () => {
    const at = await copied(wideType(200), RANGE * 3);
    await spoil(at, 'delete from $table where id = $1::uuid', [idAt(at, RANGE + 1)]);
    const { commit, changes } = dying(at.db);
    const ctx = contextOf(at.db, at.type, { commit });
    const untilDone = async (stage: (c: MoveContext) => Promise<MoveSlice>) => {
      for (let kills = 0; kills < 100; kills += 1) {
        try {
          await runStage(ctx, stage);
          return;
        } catch (error) {
          if (!(error instanceof Killed)) throw error;
        }
      }
      throw new Error('it does not end');
    };
    await untilDone(startCheck);
    await untilDone(checkSlice);
    // The line, three ranges, one repair and the end.
    expect(changes()).toBe(6);
    await expectSame(at.db, at.type, at.table, RANGE * 3);
    const checks = await auditOf(at, 'check');
    expect(checks.map((c) => c.compared ?? 0)).toEqual([RANGE, 0, RANGE, RANGE, 0]);
    await untilReady(at.ctx);
    expect((await placementOf(at.db, at.type)).progress).toMatchObject({
      total: RANGE * 3,
      copied: RANGE * 3,
    });
  }, 120_000);

  it('a slice of the check ends between two ranges when its budget is spent', async () => {
    const at = await copied(wideType(200), RANGE * 2);
    await runStage(at.ctx, startCheck);
    let looks = 0;
    const budget = { remainingMs: () => 1_000, expired: () => looks++ % 2 === 1 };
    expect(await checkSlice({ ...at.ctx, budget })).toEqual({ more: true });
    expect((await placementOf(at.db, at.type)).progress).toMatchObject({
      checkCursor: idAt(at, RANGE - 1),
      checkedSource: RANGE,
    });
  }, 60_000);

  it('two checks at once end the same', async () => {
    const at = await copied(wideType(200), RANGE * 8);
    await spoil(at, 'update $table set version = 5 where id = $1::uuid', [idAt(at, RANGE * 3)]);
    const twice = (stage: (c: MoveContext) => Promise<MoveSlice>) =>
      Promise.all([runStage(at.ctx, stage), runStage(at.ctx, stage)]);
    await twice(startCheck);
    await twice(checkSlice);
    expect(await auditOf(at, 'startCheck')).toHaveLength(1);
    expect(total(await auditOf(at, 'check'), 'compared')).toBe(RANGE * 8);
    expect(total(await auditOf(at, 'check'), 'copied')).toBe(1);
    await untilReady(at.ctx);
    await touchAll(at);
    await twice(keepReady);
    await twice(countSlice);
    expect((await placementOf(at.db, at.type)).state).toBe('ready');
    await expectSame(at.db, at.type, at.table, RANGE * 8);
  }, 120_000);

  it('a type with 400 filled columns is checked within the statement limit', async () => {
    const type = wideType(400);
    const filled = Object.fromEntries(type.fields.map((f, i) => [f.id, `value ${i}`])) as Values;
    const at = await copied(
      type,
      0,
      Array.from({ length: 1_000 }, () => filled),
    );
    await spoil(at, 'delete from $table');
    // The limits of an API process: 10 s for a statement, 5 s for a transaction.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '10000');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    await checkWhole(at.ctx);
    vi.unstubAllEnvs();
    const checks = await auditOf(at, 'check');
    expect(total(checks, 'copied')).toBe(1_000);
    expect(total(checks, 'compared')).toBe(1_000);
    await expectSame(at.db, type, at.table, 1_000);
  }, 180_000);
});

// ---------- keeping ready ----------

describe('a ready type', () => {
  it('past 5,000 noted ids the notes are checked, repaired and deleted', async () => {
    const at = await ready(jsonType('item', [['name', 'text']]), 5_001);
    const before = await placementOf(at.db, at.type);
    await touchAll(at);
    // Nothing of it was copied, as if every note had been drawn before one that was read.
    await skipCatchUp(at);
    const last = (await notesOf(at.db, at.type)).at(-1)?.seq as string;
    expect(await keepReady(at.ctx)).toEqual({ more: false });
    const after = await placementOf(at.db, at.type);
    expect(after).toMatchObject({ state: 'ready', last_error: null, ready_at: before.ready_at });
    expect(after.progress.verifiedSeq).toBe(last);
    for (const member of ['lineSeq', 'lineCursor', 'clearing']) {
      expect(after.progress).not.toHaveProperty(member);
    }
    expect(await notesOf(at.db, at.type)).toEqual([]);
    const kept = await auditOf(at, 'keepReady');
    expect(total(kept, 'copied')).toBe(5_001);
    expect(total(kept, 'compared')).toBe(5_001);
    expect(total(await auditOf(at, 'clearNotes'), 'notes')).toBe(5_001);
    await expectSame(at.db, at.type, at.table, 5_001);

    // The line holds although no note is left to read it from.
    await touchAll(at, 1);
    expect(await keepReady(at.ctx)).toEqual({ more: false });
    expect(await notesOf(at.db, at.type)).toHaveLength(1);
    await expectSame(at.db, at.type, at.table, 5_001);
  }, 180_000);

  it('below that nothing is deleted', async () => {
    const at = await ready(jsonType('item', [['name', 'text']]), 5_001);
    const { verifiedSeq } = (await placementOf(at.db, at.type)).progress;
    await touchAll(at, TYPE_MOVE_WINDOW_ROWS);
    expect(await keepReady(at.ctx)).toEqual({ more: false });
    expect(await notesOf(at.db, at.type)).toHaveLength(TYPE_MOVE_WINDOW_ROWS);
    expect((await placementOf(at.db, at.type)).progress.verifiedSeq).toBe(verifiedSeq);
    // Caught up all the same.
    await expectSame(at.db, at.type, at.table, 5_001);
  }, 120_000);

  it('very many notes of a few records are worked off too, stopped or not', async () => {
    const at = await ready(wideType(200), 3);
    const most = batchFor(200, TYPE_MOVE_WINDOW_ROWS);
    const note = (n: number) =>
      asMigrator(at.db, (c) =>
        c.query(
          `insert into tenant.record_type_move_dirty (tenant_id, type_id, id)
           select $1::uuid, $2::uuid, $3::uuid from generate_series(1, $4::int)`,
          [at.db.tenantId, at.type.id, idAt(at, 0), n],
        ),
      );
    await note(most * 10);
    await runStage(at.ctx, keepReady);
    expect(await notesOf(at.db, at.type)).toHaveLength(most * 10);
    await note(1);
    // A run for every change: each goes on where the last one was cut.
    let looks = 0;
    const budget = { remainingMs: () => 1_000, expired: () => looks++ % 5 === 4 };
    expect(await runStage({ ...at.ctx, budget }, keepReady)).toBeGreaterThan(3);
    expect(await notesOf(at.db, at.type)).toEqual([]);
    expect((await placementOf(at.db, at.type)).state).toBe('ready');
  }, 120_000);

  it('a difference that cannot be repaired fails a ready type too, by its notes and by its counts', async () => {
    for (const stage of [keepReady, countSlice]) {
      const at = await ready(wideType(200), 400);
      const id = idAt(at, 399);
      const fn = `tenant."spoil_${at.table.slice(5, 25)}"`;
      await asMigrator(at.db, async (c) => {
        await c.query(`create function ${fn}() returns trigger language plpgsql as
          $f$ begin new.deleted_at := now(); return new; end $f$`);
        await c.query(`create trigger spoil before insert or update on tenant."${at.table}"
          for each row when (new.id = '${id}') execute function ${fn}()`);
      });
      try {
        // Every record noted for the one stage; for the other a change that nothing notes.
        if (stage === keepReady) await touchAll(at);
        else await spoil(at, 'update $table set version = version where id = $1::uuid', [id]);
        await runStage(at.ctx, stage);
        expect(await placementOf(at.db, at.type), stage.name).toMatchObject({
          state: 'failed',
          last_error: { code: 'check_failed', recordId: id },
        });
      } finally {
        await asMigrator(at.db, (c) => c.query(`drop function ${fn}() cascade`));
      }
    }
  }, 120_000);

  it('counts that differ are found before a window, with writers beside it', async () => {
    const at = await ready(wideType(200), 600);
    await spoil(at, 'delete from $table where id = $1::uuid', [idAt(at, 599)]);
    await spoil(at, 'update $table set deleted_at = now() where id = $1::uuid', [idAt(at, 598)]);
    const saves = await withWriters(at, async () => {
      await new Promise((r) => setTimeout(r, 50));
      await runStage(at.ctx, countSlice);
    });
    expect(saves).toBeGreaterThan(0);
    const counted = await placementOf(at.db, at.type);
    expect(counted).toMatchObject({ state: 'ready', last_error: null });
    expect(counted.progress).not.toHaveProperty('countCursor');
    expect(counted.progress).not.toHaveProperty('countUntil');
    expect(total(await auditOf(at, 'count'), 'copied')).toBe(2);
    await runStage(at.ctx, keepReady);
    await expectSame(at.db, at.type, at.table, 600 + saves);

    // Good for ten minutes; then they are counted again.
    const { rev } = counted;
    const time = Date.parse(counted.progress.countedAt as string);
    const later = (ms: number) => contextOf(at.db, at.type, { now: () => new Date(time + ms) });
    const asIt = async () => (await placementOf(at.db, at.type)).progress.countedAt;
    await countSlice(later(600_000));
    expect(await asIt()).toBe(counted.progress.countedAt);
    await countSlice(later(600_001));
    expect(await asIt()).toBe(new Date(time + 600_001).toISOString());
    expect(Number((await placementOf(at.db, at.type)).rev)).toBeGreaterThan(Number(rev));
  }, 120_000);

  it('the counts take every record once, over more than one range', async () => {
    const n = TYPE_MOVE_COUNT_RANGE + 100;
    const at = await ready(jsonType('item', [['name', 'text']]), n);
    const missing = [0, TYPE_MOVE_COUNT_RANGE - 1, TYPE_MOVE_COUNT_RANGE, n - 1];
    await spoil(at, 'delete from $table where id = any($1::uuid[])', [
      missing.map((i) => idAt(at, i)),
    ]);
    await runStage(at.ctx, countSlice);
    const counts = await auditOf(at, 'count');
    expect(total(counts, 'counted')).toBe(n);
    expect(total(counts, 'copied')).toBe(missing.length);
    await expectSame(at.db, at.type, at.table, n);
  }, 180_000);

  it('a range is counted in a moment beside as many notes as a window may look at', async () => {
    const n = TYPE_MOVE_COUNT_RANGE;
    const at = await ready(jsonType('item', [['name', 'text']]), n);
    // Statistics that know no note of the type, as they are right after many saves.
    await asMigrator(at.db, (c) => c.query('analyze tenant.record_type_move_dirty'));
    await touchAll(at, TYPE_MOVE_WINDOW_ROWS);
    const plan = await at.db.read(async (tx) => {
      let text = '';
      const query = (async (sql: string, params: unknown[]) => {
        const rows = await tx.query<{ 'QUERY PLAN': string }>(`explain analyze ${sql}`, params);
        text = rows.map((r) => r['QUERY PLAN']).join('\n');
        return [{}];
      }) as never;
      const pair = await movePair(tx, at.type, targetOf(at.type, at.table));
      await countRange({ tenantId: tx.tenantId, query } as never, pair, null, '0');
      return text;
    });
    // No loop over the notes for every row; the ids are asked in a hash.
    expect(plan).toContain('hashed SubPlan');
    expect(plan).not.toMatch(/Join Filter: \(n\.id = x\.id\)/);
    await runStage(at.ctx, countSlice);
    expect(total(await auditOf(at, 'count'), 'counted')).toBe(n - TYPE_MOVE_WINDOW_ROWS);
  }, 120_000);

  it('counts are fresh for ten minutes', () => {
    const at = new Date('2027-01-02T03:04:05.000Z');
    const fresh = (countedAt: string | undefined, ms: number) =>
      countsAreFresh(progressOf({ countedAt }), new Date(at.getTime() + ms));
    expect(fresh(undefined, 0)).toBe(false);
    expect(fresh(at.toISOString(), 600_000)).toBe(true);
    expect(fresh(at.toISOString(), 600_001)).toBe(false);
  });
});

// ---------- the vacuum ----------

describe('the vacuum before ready', () => {
  let scratch: ScratchTenantDatabase;
  beforeAll(async () => {
    await ensureMoved();
    scratch = await scratchTenantDatabase('erp_t10a_check_');
    // A copy of the template says it is `main`; a transaction routed to it is refused until it does not.
    await withConn(
      'migrator',
      scratch.target,
      (c) =>
        c.query(`update hosting.settings set value = $1 where key = 'database_id'`, [scratch.id]),
      scratch.env,
    );
  }, 120_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 60_000);

  /** A type in the scratch database, planned and filled; no autovacuum comes between. */
  async function planned(n: number): Promise<Copied> {
    const db = await newTenant(scratch);
    const type = jsonType('item', [
      ['name', 'text'],
      ['size', 'number', { indexed: true }],
    ]);
    const rows = Array.from({ length: n }, (_, i) => vals(type, { name: `name ${i}`, size: i }));
    const ids = (await seed(db, type, rows)).map((r) => r.id).sort();
    const table = await planTable(db, type);
    const at = { db, type, table, ids, ctx: contextOf(db, type) };
    await spoil(at, 'alter table $table set (autovacuum_enabled = false)');
    return at;
  }
  const work = async (at: Copied) => {
    const { progress } = await placementOf(at.db, at.type);
    const settings = { autoSwitch: false, quietFrom: 2, quietTo: 5 };
    return hasWork({ state: 'copying', progress }, [], {}, settings, new Date());
  };
  const phase = async (at: Copied, lockTimeoutMs = 5_000) => {
    const log: string[] = [];
    await flushCommits(at.db);
    const result = await runPhase(at.db, {
      log: (line) => log.push(line),
      lockTimeoutMs,
      retries: 0,
    });
    return { ...result, log: log.join('\n') };
  };
  /** The phase until it marked the table: a commit of another test file can keep it from that. */
  const vacuumed = async (at: Copied) => {
    for (let tries = 1; ; tries += 1) {
      const result = await phase(at);
      if (!result.log.includes('marked too little') || tries === 20) return result;
    }
  };
  const connected = <T>(
    role: 'migrator' | 'client',
    at: Copied,
    fn: (c: SqlRunner) => Promise<T>,
  ) =>
    withConn(
      role,
      scratch.target,
      async (c) => {
        await c.query(`select set_config('app.tenant_id', $1, false)`, [at.db.tenantId]);
        return fn(c);
      },
      scratch.env,
    );

  it('a type is ready only on a table that the phase has vacuumed and analyzed', async () => {
    const n = 4_000;
    const at = await planned(n);
    await copyWhole(at.ctx);
    // Before the check asks for it the phase leaves the table alone.
    expect(await phase(at)).toMatchObject({ applied: [], failed: [] });
    await checkWhole(at.ctx);
    const before = await placementOf(at.db, at.type);
    expect(before.progress).toMatchObject({ stage: 'checked', checkedSource: n, checkedTarget: n });
    expect(await finishCheck(at.ctx)).toEqual({ more: false });
    expect(await placementOf(at.db, at.type)).toEqual(before);
    expect(await work(at)).toEqual({ work: true, waitMs: 600_000 });

    const done = await vacuumed(at);
    expect(done).toMatchObject({ applied: [], failed: [] });
    expect(done.log).toContain(`generated vacuumed ${at.table}`);
    // It wrote nothing on the placement.
    expect(await placementOf(at.db, at.type)).toEqual(before);
    await finishCheck(at.ctx);
    expect(await placementOf(at.db, at.type)).toMatchObject({ state: 'ready', last_error: null });
    // A second run finds nothing to do.
    expect((await phase(at)).log).not.toContain('vacuum');

    interface Node {
      'Node Type': string;
      'Heap Fetches'?: number;
      'Actual Rows': number;
      Plans?: Node[];
    }
    const scan = await connected('client', at, async (c) => {
      await c.query('set enable_seqscan = off');
      await c.query('set enable_bitmapscan = off');
      const [row] = await c.query(
        `explain (analyze, format json)
         select i.id from tenant."${at.table}" i
          where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.deleted_at is null
            and i."${col(at.type, 'size')}" >= 0`,
        [at.db.tenantId, at.type.id],
      );
      const [{ Plan }] = Object.values(row as object)[0] as [{ Plan: Node }];
      // Row security that needs asking once stands above the scan.
      return Plan.Plans?.[0] ?? Plan;
    });
    expect(scan['Node Type']).toBe('Index Only Scan');
    expect(scan['Actual Rows']).toBe(n);
    expect(scan['Heap Fetches']).toBeLessThan(n / 100);
  }, 120_000);

  it('a vacuum that is held up, fails or marks too little leaves the type copying, and the next run ends it', async () => {
    const at = await planned(2_000);
    const state = async () => {
      await finishCheck(at.ctx);
      return placementOf(at.db, at.type);
    };
    await connected('migrator', at, async (old) => {
      // An old transaction: nothing that is written from now on is visible to all.
      await old.query('begin isolation level repeatable read');
      await old.query('select count(*) from tenant.record_type_placements');
      await copyWhole(at.ctx);
      await checkWhole(at.ctx);

      // Fails: the analyze of an index whose function raises an error.
      await asMigrator(at.db, async (c) => {
        await c.query('create table public.check_raises (yes int)');
        await c.query(`create function public.check_raise(n int) returns int language plpgsql immutable as
          $f$ begin if exists (select from public.check_raises) then raise exception 'no'; end if; return n; end $f$`);
        await c.query(
          `create index check_raise_idx on tenant."${at.table}" ((public.check_raise(version)))`,
        );
        await c.query('insert into public.check_raises values (1)');
      });
      const failed = await phase(at);
      expect(failed.failed).toEqual([{ name: `g_${at.table}_vacuum`, error: 'vacuum_failed' }]);
      expect(await state()).toMatchObject({ state: 'copying', last_error: null });
      await asMigrator(at.db, (c) => c.query('drop index tenant.check_raise_idx'));

      const little = await phase(at);
      expect(little.failed).toEqual([]);
      expect(little.log).toContain('marked too little');
      expect(await state()).toMatchObject({ state: 'copying', last_error: null });

      // After three hours the placement says so, once.
      const asked = Date.parse(
        (await placementOf(at.db, at.type)).progress.vacuumAskedAt as string,
      );
      const later = (ms: number) =>
        finishCheck(contextOf(at.db, at.type, { now: () => new Date(asked + ms) }));
      await later(3 * 3_600_000 - 1);
      expect((await placementOf(at.db, at.type)).last_error).toBeNull();
      await later(3 * 3_600_000);
      const waiting = await placementOf(at.db, at.type);
      expect(waiting).toMatchObject({
        state: 'copying',
        last_error: { code: 'vacuum_waiting' },
      });
      await later(4 * 3_600_000);
      expect((await placementOf(at.db, at.type)).rev).toBe(waiting.rev);
      expect(await work(at)).toEqual({ work: true, waitMs: 600_000 });
      await old.query('rollback');
    });

    await connected('migrator', at, async (holder) => {
      await holder.query('begin');
      await holder.query(`lock table tenant."${at.table}" in share update exclusive mode`);
      const held = await phase(at, 300);
      expect(held.failed).toEqual([]);
      expect(held.log).toContain('waits for the next run: held up');
      expect((await state()).state).toBe('copying');
      await holder.query('rollback');
    });
    // No time left for a vacuum in this run.
    const log: string[] = [];
    await runPhase(at.db, { vacuumLimitMs: 0, log: (line) => log.push(line) });
    expect(log.join('\n')).toContain('no time left');
    expect((await state()).state).toBe('copying');

    expect((await vacuumed(at)).log).toContain(`generated vacuumed ${at.table}`);
    expect(await state()).toMatchObject({ state: 'ready', last_error: null });
    await expectSame(at.db, at.type, at.table, 2_000);
  }, 180_000);
});

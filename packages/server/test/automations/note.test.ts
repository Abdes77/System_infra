// The row of a case unit (TSI1S06): the one upsert with and without an arm, the savepoint around
// it, the change that ends with it, and quiet endings.
import { commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  noted,
  noteQuiet,
  type PickedVersion,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  type UnitOutcome,
} from '../../src/automations/index.ts';
import { orLogged, type UnitTarget, writeUnit } from '../../src/automations/note.ts';
import {
  aChange,
  automation,
  goodRun,
  newKey,
  ownChanges,
  planted,
  runUnit,
  secretError,
  unitsOf,
  ZERO,
} from './support.ts';

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    const line = args.join(' ');
    if (line.startsWith('automations.')) logged.push(line);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
});

const tenant = async () => (await createTestTenant()).tenantId;
/** One committed transaction of the tenant. */
const write = <T>(tenantId: string, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(getTenantDb(tenantId), aChange(apply));
/** The transaction, with `from` replaced in the text of every statement. */
const changed = (tx: TenantWriteTx, from: string, to: string): TenantWriteTx => ({
  ...tx,
  query: (text, params) => tx.query(text.replaceAll(from, to), params),
});
const rowsOf = (tenantId: string, key: string) =>
  getTenantDb(tenantId).read((tx) =>
    tx.query(
      `select number, trial_id::text as trial, arm, stage, runs, failures, touches, mosts,
              tokens::int as tokens, last_run::text as "lastRun", quiet,
              updated_at > began_at as later
         from tenant.automation_units where tenant_id = $1::uuid and key = $2
        order by began_at, number`,
      [tx.tenantId, key],
    ),
  );
const COUNTS = { failures: 1, touches: 2, mosts: 3, tokens: 40 };

describe('the upsert', () => {
  const target = (key: string, over: Partial<UnitTarget> = {}): UnitTarget => ({
    key,
    unit: 'u1',
    number: 3,
    trialId: ZERO,
    arm: null,
    stage: 0,
    ...over,
  });

  it('writes the row, then adds to it, names the run and answers the day the unit began', async () => {
    const [tenantId, key] = [await tenant(), newKey()];
    const [first, second] = [newId(), newId()];
    const run = (id: string) => ({ id, counted: false });
    const day = await write(tenantId, (tx) => writeUnit(tx, target(key), run(first), COUNTS));
    const row = {
      number: 3,
      trial: ZERO,
      arm: null,
      stage: 0,
      runs: 1,
      ...COUNTS,
      lastRun: first,
      quiet: [],
      later: false,
    };
    expect(await rowsOf(tenantId, key)).toEqual([row]);
    // The unit began near the end of a day in UTC; a run days later belongs to that day.
    await write(tenantId, (tx) =>
      tx.query(
        `update tenant.automation_units set began_at = '2026-11-30T23:59:59.999Z'
          where tenant_id = $1::uuid and key = $2`,
        [tx.tenantId, key],
      ),
    );
    const again = await write(tenantId, (tx) => writeUnit(tx, target(key), run(second), COUNTS));
    expect(day).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(again).toBe('2026-11-30');
    expect(await rowsOf(tenantId, key)).toEqual([
      {
        ...row,
        runs: 2,
        failures: 2,
        touches: 4,
        mosts: 6,
        tokens: 80,
        lastRun: second,
        later: true,
      },
    ]);
  });

  it('adds the counts to a row with an arm only when the choice was counted', async () => {
    const [tenantId, key, trialId] = [await tenant(), newKey(), newId()];
    const drawn = target(key, { trialId, arm: 'new', stage: 2 });
    const none = { runs: 0, failures: 0, touches: 0, mosts: 0 };
    const last = newId();
    await write(tenantId, (tx) => writeUnit(tx, drawn, { id: newId(), counted: false }, COUNTS));
    expect(await rowsOf(tenantId, key)).toMatchObject([
      { trial: trialId, arm: 'new', stage: 2, ...none, tokens: 40 },
    ]);
    await write(tenantId, (tx) => writeUnit(tx, drawn, { id: newId(), counted: true }, COUNTS));
    expect(await rowsOf(tenantId, key)).toMatchObject([{ runs: 1, ...COUNTS, tokens: 80 }]);
    await write(tenantId, (tx) => writeUnit(tx, drawn, { id: last, counted: false }, COUNTS));
    expect(await rowsOf(tenantId, key)).toMatchObject([
      { runs: 1, ...COUNTS, tokens: 120, lastRun: last, later: true },
    ]);
  });
});

describe('the savepoint', () => {
  const limitOf = async (tx: TenantWriteTx) =>
    (await tx.query<{ limit: string }>(`select current_setting('statement_timeout') as limit`))[0]
      ?.limit;

  it('undoes a failed write, whatever fails, and the transaction goes on', async () => {
    const [tenantId, key] = [await tenant(), newKey()];
    const target = { key, unit: 'u1', number: 1, trialId: ZERO, arm: null, stage: 0 } as const;
    const run = { id: newId(), counted: false };
    const none = { failures: 0, touches: 0, mosts: 0, tokens: 0 };
    const limits = await write(tenantId, async (tx) => {
      const before = await limitOf(tx);
      const got = [];
      const attempts: [TenantWriteTx, Partial<UnitTarget>, string][] = [
        // A check of the table, a value no column takes, a text no database takes.
        [tx, { number: 0 }, run.id],
        [tx, {}, 'no uuid'],
        [tx, { unit: 'a\u0000b' }, run.id],
        // A table that is not there yet; and a second fault after the row was written.
        [changed(tx, 'into tenant.automation_units', 'into tenant.not_there_yet'), {}, run.id],
        [changed(tx, "'ok '", '(1 / 0)::text'), {}, run.id],
      ];
      for (const [on, over, id] of attempts) {
        const write = writeUnit(on, { ...target, ...over }, { ...run, id }, none);
        got.push(await orLogged(on, key, write));
      }
      expect(got).toEqual(attempts.map(() => null));
      const day = await writeUnit(tx, { ...target, unit: 'u2' }, run, none);
      expect(day).toMatch(/^20/);
      return [before, await limitOf(tx)];
    });
    expect(limits[1]).toBe(limits[0]);
    expect((await unitsOf(key, tenantId)).map((u) => u.unit)).toEqual(['u2']);
    expect(logged).toEqual(
      ['23514', '22P02', '22P05', '42P01', '22012'].map(
        (code) =>
          `automations.note_failed {"key":"${key}","tenantId":"${tenantId}","code":"${code}"}`,
      ),
    );
  });

  it('says so when the transaction itself is over: no commit that wrote nothing', async () => {
    const [tenantId, key] = [await tenant(), newKey()];
    const run = write(tenantId, async (tx) => {
      await tx.query('select 1 from tenant.not_there_yet').catch(() => {});
      const target = { key, unit: 'u1', number: 1, trialId: ZERO, arm: null, stage: 0 } as const;
      const run = { id: newId(), counted: false };
      await orLogged(tx, key, writeUnit(tx, target, run, COUNTS)).catch(() => {});
    });
    await expect(run).rejects.toMatchObject({ code: '42P01' });
    expect(await ownChanges(tenantId)).toBe(0);
  });

  it('gives up when another transaction holds the row, and the change is committed', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await goodRun(def.key, tenantId);
    await withConn('client', 'tenant', async (other) => {
      await other.query('begin');
      await other.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const held = await other.query(
        `select 1 from tenant.automation_units where tenant_id = $1::uuid and key = $2 for update`,
        [tenantId, def.key],
      );
      expect(held).toHaveLength(1);
      const started = performance.now();
      expect(await goodRun(def.key, tenantId)).toBe(2);
      expect(performance.now() - started).toBeLessThan(4_000);
      await other.query('rollback');
    });
    expect(logged).toEqual([expect.stringContaining('"code":"57014"')]);
    expect(await ownChanges(tenantId)).toBe(2);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1 }]);
  });
});

describe('noted', () => {
  it('is the change with noteRun at the end of apply, inside the same transaction', async () => {
    const order: string[] = [];
    const seen: UnitOutcome[] = [];
    const version = {
      noteRun: async (_tx: TenantWriteTx, outcome: UnitOutcome) => {
        order.push('note');
        seen.push(outcome);
      },
    } as unknown as PickedVersion;
    class Counting {
      actor = { userId: null, staffId: null, requestId: 'test' };
      action = 'test.automation';
      object = { kind: 'test', id: 'x' };
      stored = 0;
      async authorize() {
        order.push('authorize');
      }
      async validate() {
        order.push('validate');
      }
      async apply() {
        order.push('apply');
        this.stored = 3;
        return this.stored;
      }
      audit(result: number) {
        order.push(`audit ${result} ${this.stored}`);
        return {};
      }
      events() {
        order.push('events');
        return [{ topic: 'test.automation', payload: {} }];
      }
    }
    const change = Object.freeze(aChange(async () => 1));
    const tenantId = await tenant();
    const wrapped = noted(new Counting(), version, (stored) =>
      stored === 3 ? { ok: true, tokens: stored } : { quiet: true },
    );
    expect(await commitChange(getTenantDb(tenantId), wrapped)).toBe(3);
    expect(order).toEqual(['authorize', 'validate', 'apply', 'note', 'audit 3 3', 'events']);
    expect(await commitChange(getTenantDb(tenantId), noted(change, version, { quiet: true }))).toBe(
      1,
    );
    expect(seen).toEqual([{ ok: true, tokens: 3 }, { quiet: true }]);
  });

  it('notes nothing when the change fails', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = runUnit(def.key, tenantId, (v) =>
      commitChange(
        getTenantDb(tenantId),
        noted(
          aChange(() => Promise.reject(secretError())),
          v,
          { ok: true },
        ),
      ),
    );
    await expect(run).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toEqual([]);
  });
});

describe('noteQuiet', () => {
  /** A row of `unit` that began `hours` ago. */
  const began = (tenantId: string, key: string, number: number, hours: number, unit = 'u1') =>
    write(tenantId, (tx) =>
      tx.query(
        `insert into tenant.automation_units (tenant_id, key, unit, number, began_at, updated_at)
         select $1::uuid, $2, $3, $4::int, t, t
           from (select now() - $5::float8 * interval '1 hour' as t) x`,
        [tx.tenantId, key, unit, number, hours],
      ),
    );
  const quietOf = async (tenantId: string, key: string) =>
    (await rowsOf(tenantId, key)).map((r) => [r.number, r.quiet, r.later]);

  it('adds each reason once to the newest row of the unit', async () => {
    const { key } = automation();
    const tenantId = await tenant();
    await began(tenantId, key, 5, 3);
    await began(tenantId, key, 2, 1);
    await began(tenantId, key, 9, 0.5, 'another');
    const quiet = (reason: string) => write(tenantId, (tx) => noteQuiet(tx, key, 'u1', reason));
    await quiet('stop');
    await quiet('stop');
    await Promise.all([quiet('taken_over'), quiet('taken_over'), quiet('stop')]);
    const rows = await quietOf(tenantId, key);
    expect(rows).toEqual([
      [5, [], false],
      [2, ['stop', 'taken_over'], true],
      [9, [], false],
    ]);
    expect(logged).toEqual([]);
  });

  it('changes nothing without a row, or when the early figure is finished', async () => {
    const { key } = automation();
    const [tenantId, other] = [await tenant(), await tenant()];
    // `opened` is the early figure: 24 hours. `grade` (2) and `kept` (336) do not decide.
    await began(tenantId, key, 1, 24.01, 'over');
    await began(tenantId, key, 1, 23.9, 'open');
    await began(other, key, 1, 0, 'only the other tenant');
    for (const unit of ['over', 'open', 'only the other tenant', 'nobody']) {
      await write(tenantId, (tx) => noteQuiet(tx, key, unit, 'stop'));
    }
    expect((await unitsOf(key, tenantId)).map((u) => [u.unit, u.quiet])).toEqual([
      ['open', ['stop']],
      ['over', []],
    ]);
    expect(await unitsOf(key, other)).toMatchObject([{ quiet: [] }]);
  });

  it('refuses a reason the definition does not name, and an unknown automation', async () => {
    const { key } = automation();
    const tenantId = await tenant();
    for (const [k, reason] of [
      [key, 'bored'],
      [newKey(), 'stop'],
    ] as const) {
      const run = write(tenantId, (tx) => noteQuiet(tx, k, 'u1', reason));
      await expect(run).rejects.toThrow(TypeError);
    }
  });

  it('that fails does not stop the change it is written in', async () => {
    const { key } = automation();
    const tenantId = await tenant();
    await write(tenantId, (tx) =>
      noteQuiet(changed(tx, 'tenant.automation_units', 'tenant.not_there_yet'), key, 'u1', 'stop'),
    );
    expect(await ownChanges(tenantId)).toBe(1);
    expect(logged).toEqual([expect.stringContaining('"code":"42P01"')]);
  });
});

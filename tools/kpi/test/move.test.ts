// The verdicts of `pnpm kpi:move` (tools/kpi/move.mjs) for planted results: each target missed by one
// makes the reading a miss, and a run that compared nothing has no reading. Also what the load keeps of
// each answer (move-load.mjs), and what the comparison leaves out (move-run.ts); that it finds a row that
// differs is proven on the databases by move-compare.test.ts. The move itself is not run here.
import { describe, expect, it } from 'vitest';
import { parseConfigDoc } from '../../../packages/config/src/index.ts';
import { type CatalogTable, policyOf } from '../../../packages/db/src/copy/policies.ts';
import { newState } from '../../perf/seed.ts';
import { moveTargets } from '../lib.mjs';
import {
  eventOf,
  judgeAnswers,
  judgeLedger,
  kdb5Reading,
  kdb6Reading,
  kdb7Reading,
  MIN_REQUESTS,
  moveArgs,
  partsOf,
  SWEPT_TABLES,
  waitsOf,
  windowLimit,
} from '../move.mjs';
import { outcomeOf, witness } from '../move-load.mjs';
import { arrayText, differingKeys, perfObjects, writtenSinceSql } from '../move-run.ts';

const FULL = 1_000_000;
const measuredAt = '2026-12-30T12:00:00.000Z';
const START = `measured ${measuredAt}`;
const window = { from: 100_000, to: 130_000 };
const shown = { moving: 'big', window };

const table = (name: string, rows: number, differing = 0) => ({
  table: name,
  rows,
  leftOut: 2,
  replaced: 1,
  differing,
});
type Write = {
  tenant: string;
  id: string;
  op: string;
  version: number | null;
  values: Record<string, unknown>;
  outcome: 'stored' | 'refused' | 'unknown';
};
const write = (id: string, version: number | null, value: string, more = {}): Write => ({
  tenant: 'big',
  id,
  op: version === 1 ? 'records.create' : 'records.update',
  version,
  values: { name: value },
  outcome: version === null ? 'refused' : 'stored',
  ...more,
});
const read = (id: string, version: number | null, value = '') => ({
  tenant: 'big',
  id,
  status: 200,
  row: version === null ? null : { id, version, values: { name: value, other: 1 } },
});

describe('the command line', () => {
  it('takes the three options and nothing else', () => {
    expect(moveArgs([])).toEqual({ records: FULL, gate: false, log: false });
    expect(moveArgs(['--gate', '--records', '20000', '--log'])).toEqual({
      records: 20_000,
      gate: true,
      log: true,
    });
    for (const argv of [['--records'], ['--records', '999'], ['--records', '1e5'], ['--fast']]) {
      expect(() => moveArgs(argv)).toThrow('usage: pnpm kpi:move');
    }
  });

  it('has a target text for each reading', () => {
    expect(Object.keys(moveTargets)).toEqual(['KDB5', 'KDB6', 'KDB7']);
  });
});

describe('KDB5: rows and writes', () => {
  const ledger = (writes: Write[], found: ReturnType<typeof read>[]) => judgeLedger(writes, found);
  const good = () =>
    ledger([write('a', 1, 'one'), write('r', null, 'no')], [read('a', 1, 'one'), read('r', null)]);
  const reading = (over = {}) =>
    kdb5Reading({
      records: 1_000,
      measuredAt,
      moved: [table('tenant.x', 5_000), table('tenant.y', 10)],
      stayed: { near: [table('tenant.x', 40)], far: [table('tenant.x', 41)] },
      ledger: good(),
      ...over,
    });

  it('passes when every row and every write is there', () => {
    const r = reading();
    expect(r).toMatchObject({
      pass: true,
      value: { differing: 0, neighbours: 0, lost: 0, wrong: 0 },
    });
    expect(r.detail).toMatch(new RegExp(`^1000 records, ${START}; 0 differing of 5010 rows`));
  });

  it('misses for one differing row, and names its table', () => {
    const r = reading({ moved: [table('tenant.x', 5_000), table('tenant.y', 10, 1)] });
    expect(r).toMatchObject({ pass: false, value: { differing: 1 } });
    expect(r.detail).toContain('differing: tenant.y 1');
  });

  it('misses for a row of a tenant that stays', () => {
    const r = reading({
      stayed: { near: [table('tenant.x', 40)], far: [table('tenant.x', 41, 1)] },
    });
    expect(r).toMatchObject({ pass: false, value: { differing: 0, neighbours: 1 } });
    expect(r.detail).toContain('far: tenant.x 1');
  });

  it('misses for a lost write: the record is gone, older, or cannot be read', () => {
    const writes = [write('a', 1, 'one'), write('a', 2, 'two')];
    expect(ledger(writes, [read('a', null)])).toMatchObject({ stored: 2, lost: 2, wrong: 0 });
    expect(ledger(writes, [read('a', 1, 'one')])).toMatchObject({ lost: 1, wrong: 0 });
    const failed = { ...read('a', null), status: 503 };
    expect(ledger(writes, [failed])).toMatchObject({ lost: 2 });
    const r = reading({ ledger: ledger(writes, [read('a', 1, 'one')]) });
    expect(r).toMatchObject({ pass: false, value: { lost: 1 } });
  });

  it('misses for another value at the same version, not for a later version', () => {
    const writes = [write('a', 2, 'two'), write('a', 1, 'one')];
    expect(ledger(writes, [read('a', 2, 'other')])).toMatchObject({ lost: 0, wrong: 1 });
    expect(ledger(writes, [read('a', 2, 'two')])).toMatchObject({ lost: 0, wrong: 0 });
    expect(ledger(writes, [read('a', 3, 'other')])).toMatchObject({ lost: 0, wrong: 0 });
  });

  it('misses for a refused write that is there, a create or an update', () => {
    const create = write('r', null, 'no', { op: 'records.create' });
    expect(ledger([create], [read('r', 1, 'no')])).toMatchObject({ refused: 1, refusedThere: 1 });
    const writes = [write('a', 1, 'one'), write('a', null, 'no')];
    expect(ledger(writes, [read('a', 1, 'one')])).toMatchObject({ refusedThere: 0 });
    const there = ledger(writes, [read('a', 2, 'no')]);
    expect(there).toMatchObject({ lost: 0, refusedThere: 1 });
    expect(there.problems).toEqual([
      {
        kind: 'refusedThere',
        tenant: 'big',
        id: 'a',
        op: 'records.update',
        version: null,
        found: 2,
      },
    ]);
    expect(reading({ ledger: there })).toMatchObject({ pass: false, value: { wrong: 1 } });
  });

  it('has no reading when too little was compared or a record was not read back', () => {
    expect(() => reading({ moved: [table('tenant.x', 999)] })).toThrow('fewer than the 1000');
    expect(() => reading({ stayed: {} })).toThrow('no row of a tenant that stays');
    expect(() => reading({ stayed: { near: [table('tenant.x', 0)] } })).toThrow('that stays');
    expect(() => reading({ ledger: ledger([], []) })).toThrow('stored nothing');
    expect(() => ledger([write('a', 1, 'one')], [])).toThrow('was not read back');
  });
});

describe('KDB6: the window', () => {
  const reading = (records: number, seconds: number, copiedAgain: string[] = []) =>
    kdb6Reading({
      records,
      measuredAt,
      window: { from: 5_000, to: 5_000 + seconds * 1_000 },
      copiedAgain,
    });

  it('allows 300 s at full size, less for fewer records and never under 60 s', () => {
    expect([FULL, 2 * FULL, FULL / 2, 200_000, 20_000].map(windowLimit)).toEqual([
      300, 300, 150, 60, 60,
    ]);
  });

  it('misses with 301 s at full size and 61 s at a small one', () => {
    expect(reading(FULL, 300)).toMatchObject({ pass: true, value: 300 });
    expect(reading(FULL, 301)).toMatchObject({ pass: false, value: 301 });
    expect(reading(20_000, 60)).toMatchObject({ pass: true });
    expect(reading(20_000, 61)).toMatchObject({ pass: false, value: 61 });
    // Judged as measured, not as it is shown.
    expect(reading(20_000, 60.04)).toMatchObject({ pass: false, value: 60 });
    expect(reading(20_000, 61).detail).toMatch(
      new RegExp(`^20000 records, ${START}; read-only for 61`),
    );
  });

  it('misses when the window copied a swept table again, not another one', () => {
    for (const name of SWEPT_TABLES) {
      expect(reading(FULL, 10, [name])).toMatchObject({ pass: false });
    }
    const other = reading(FULL, 10, ['tenant.config_state']);
    expect(other.pass).toBe(true);
    expect(other.detail).toContain('copied again in the window: tenant.config_state');
  });

  it('has no reading without a window', () => {
    expect(() => reading(FULL, 0)).toThrow('no read-only window');
  });
});

describe('KDB7: the requests', () => {
  type Answer = {
    tenant: string;
    op: string;
    write: boolean;
    at: number;
    end: number;
    status: number;
    code: string | null;
  };
  const answer = (over: Partial<Answer> = {}): Answer => ({
    tenant: 'near',
    op: 'records.list',
    write: false,
    at: 1_000,
    end: 1_050,
    status: 200,
    code: null,
    ...over,
  });
  const own = { tenant: 'big' };
  const change = { ...own, op: 'records.update', write: true };
  const refused = { ...change, status: 503, code: 'TENANT_MOVING', at: 110_000, end: 110_020 };
  const others = (n: number) =>
    Array.from({ length: n }, (_, i) => answer({ tenant: i % 2 ? 'near' : 'far' }));
  const judged = (more: Partial<Answer>[], count = MIN_REQUESTS) =>
    judgeAnswers(
      [...others(count), answer(own), answer(change), answer(refused), ...more.map(answer)],
      { moving: 'big', window },
    );
  const reading = (more: Partial<Answer>[] = [], count?: number) =>
    kdb7Reading({
      records: FULL,
      measuredAt,
      during: 1_234,
      answers: judged(more, count),
      waits: { inside: { median: 9, slowest: 210, count: 40 }, outside: null },
      rate: 60,
    });

  it('passes with 5,000 requests of the others and a write refused in the window', () => {
    const r = reading();
    expect(r).toMatchObject({ pass: true, value: { others: 0, movingReads: 0, movingWrites: 0 } });
    expect(r.detail).toMatch(new RegExp(`^${FULL} records, ${START}; 0 failed of 5000`));
    expect(r.detail).toContain('1234 of them while the move ran');
    expect(r.detail).toContain('1 refused in the window');
  });

  it('misses with 4,999 requests', () => {
    expect(reading([], MIN_REQUESTS - 1)).toMatchObject({ pass: false, value: { others: 0 } });
  });

  it('misses for a write refused outside the window', () => {
    for (const [at, end] of [
      [99_000, 99_999],
      [130_001, 130_050],
    ]) {
      expect(reading([{ ...refused, at, end }])).toMatchObject({
        pass: false,
        value: { movingWrites: 1 },
      });
    }
    // Under way when the window began or ended: the server may have decided inside it.
    expect(reading([{ ...refused, at: 99_990, end: 100_010 }]).pass).toBe(true);
    expect(reading([{ ...refused, at: 129_990, end: 130_010 }]).pass).toBe(true);
  });

  it('misses for a failed read of a tenant that stays, or its refused write in the window', () => {
    expect(reading([{ status: 500, code: 'INTERNAL_SERVER_ERROR' }])).toMatchObject({
      pass: false,
      value: { others: 1 },
    });
    expect(reading([{ ...refused, tenant: 'far' }])).toMatchObject({
      pass: false,
      value: { others: 1 },
    });
    expect(reading([{ status: 0 }])).toMatchObject({ pass: false, value: { others: 1 } });
  });

  it('misses for a read of the moving tenant that is refused, also in the window', () => {
    const r = reading([{ ...refused, op: 'records.get', write: false }]);
    expect(r).toMatchObject({ pass: false, value: { movingReads: 1 } });
  });

  it('misses for another failure of a write in the window', () => {
    const r = reading([{ ...refused, status: 503, code: 'SERVICE_UNAVAILABLE' }]);
    expect(r).toMatchObject({ pass: false, value: { movingWrites: 1 } });
    expect(judged([{ ...refused, code: 'TENANT_BUSY' }]).failures).toHaveLength(1);
  });

  it('shows how long the others waited, and the rate, and judges neither', () => {
    const r = reading();
    expect(r.pass).toBe(true);
    expect(r.detail).toContain(
      '; other tenants inside the window: median 9 ms, slowest 210 ms of 40 answers; ' +
        'other tenants outside the window: no answer to time; 60 requests a second',
    );
  });

  it('has no reading when the moving tenant was not worked in', () => {
    const answers = judgeAnswers(others(MIN_REQUESTS), { moving: 'big', window });
    expect(() =>
      kdb7Reading({
        records: FULL,
        measuredAt,
        during: 0,
        answers,
        waits: waitsOf([], shown),
        rate: 60,
      }),
    ).toThrow('no reads or no writes');
  });
});

describe('how long the others waited', () => {
  const answer = (at: number, end: number, tenant = 'near') => ({ tenant, at, end });

  it('counts every answer under way at a moment of the window as inside', () => {
    const answers = [
      // Ended as it began, begun as it ended, over all of it, and made in it but answered long after.
      answer(99_000, window.from),
      answer(window.to, window.to + 2_000),
      answer(window.from - 10, window.to + 10),
      answer(window.to - 1, window.to + 60_000, 'far'),
      answer(110_000, 110_003.4),
      // Just before and just after.
      answer(99_000, window.from - 1),
      answer(window.to + 1, window.to + 8),
      // The tenant that moves is no neighbour.
      answer(110_000, 129_000, 'big'),
    ];
    expect(waitsOf(answers, shown)).toEqual({
      inside: { median: 2_000, slowest: 60_001, count: 5 },
      outside: { median: 7, slowest: 999, count: 2 },
    });
  });

  it('gives no number where there was no answer', () => {
    expect(waitsOf([answer(1, 2)], shown)).toEqual({
      inside: null,
      outside: { median: 1, slowest: 1, count: 1 },
    });
    expect(waitsOf([answer(110_000, 110_001, 'big')], shown)).toEqual({
      inside: null,
      outside: null,
    });
  });
});

describe('the lines of the engine', () => {
  it('reads an event and leaves every other line', () => {
    expect(eventOf('db.move_verified {"move":"m","repaired":["tenant.x"]}')).toEqual({
      event: 'db.move_verified',
      detail: { move: 'm', repaired: ['tenant.x'] },
    });
    for (const line of ['move m: switched', 'db.move_ready', 'db.move_ready {"a":']) {
      expect(eventOf(line)).toBeNull();
    }
  });

  it('takes the last window, and says when a part was not seen', () => {
    const event = (name: string, at: number, detail = {}) => ({
      event: `db.move_${name}`,
      at,
      detail,
    });
    const events = [
      event('copying', 1_000),
      event('table', 5_000),
      event('table', 11_000),
      event('round', 12_000, { final: false }),
      event('read_only', 20_000),
      event('round', 21_500, { final: true }),
      event('verified', 25_500, { repaired: ['tenant.x'] }),
    ];
    expect(partsOf(events)).toEqual({
      bulk: 10,
      finalRound: 1.5,
      verification: 4,
      copiedAgain: ['tenant.x'],
    });
    expect(partsOf([])).toEqual({
      bulk: null,
      finalRound: null,
      verification: null,
      copiedAgain: null,
    });
  });
});

describe('what the load keeps', () => {
  it('tells a refused write from one that may have been stored', () => {
    expect(outcomeOf({ status: 200, code: null })).toBe('stored');
    expect(outcomeOf({ status: 503, code: 'TENANT_MOVING' })).toBe('refused');
    expect(outcomeOf({ status: 409, code: 'CONFLICT' })).toBe('refused');
    expect(outcomeOf({ status: 503, code: 'SERVICE_UNAVAILABLE' })).toBe('unknown');
    expect(outcomeOf({ status: 500, code: 'INTERNAL_SERVER_ERROR' })).toBe('unknown');
    expect(outcomeOf({ status: 0, code: null })).toBe('unknown');
  });

  it('gives a create its id and keeps every answer and write', async () => {
    const answers: unknown[] = [];
    const ledger: unknown[] = [];
    let time = 0;
    const asked: unknown[] = [];
    const plan = [
      { status: 200, data: { id: 'made', version: 1 } },
      { status: 503, data: { code: 'TENANT_MOVING' } },
      { status: 200, data: { rows: [] } },
    ];
    const session = {
      email: 'x@move.test',
      host: 'h',
      call: async (_op: string, input: unknown) => {
        asked.push(input);
        const next = plan.shift();
        if (!next) throw new Error('no answer');
        return next;
      },
    };
    const seen = witness(session, 'big', {
      answers,
      ledger,
      makeId: () => 'made',
      now: () => ++time,
    });
    await seen.call('records.create', { typeId: 't', values: { n: 'a' } });
    await seen.call('records.update', { typeId: 't', id: 'made', values: { n: 'b' } });
    await seen.call('records.list', { typeId: 't' });
    await expect(
      seen.call('records.update', { typeId: 't', id: 'made', values: {} }),
    ).rejects.toThrow('no answer');
    expect(asked[0]).toMatchObject({ id: 'made' });
    expect(ledger).toMatchObject([
      {
        tenant: 'big',
        id: 'made',
        version: 1,
        outcome: 'stored',
        values: { n: 'a' },
        at: 1,
        end: 2,
      },
      { id: 'made', version: null, outcome: 'refused', values: { n: 'b' } },
      { id: 'made', version: null, outcome: 'unknown' },
    ]);
    expect(answers).toMatchObject([
      { op: 'records.create', write: true, status: 200, code: null },
      { op: 'records.update', write: true, status: 503, code: 'TENANT_MOVING' },
      { op: 'records.list', write: false, status: 200 },
      { op: 'records.update', status: 0, code: null, at: 7, end: 8 },
    ]);
  });
});

describe('what is compared', () => {
  const catalog = (name: CatalogTable['name'], columns: Record<string, string>): CatalogTable => ({
    name,
    columns: Object.entries(columns).map(([column, type]) => ({
      name: column,
      type,
      generated: false,
    })),
    primaryKey: ['tenant_id'],
    uniqueIndexes: [],
    sequences: [],
  });
  const TIME = 'timestamp with time zone';

  it('knows a row written since the switch by its times, its id and its record', () => {
    expect(policyOf('tenant.audit_log_v2')?.policy).toBe('append');
    const audit = writtenSinceSql(catalog('tenant.audit_log_v2', { id: 'uuid', at: TIME }));
    expect(audit).toContain('t."at" between $2::timestamptz and clock_timestamp()');
    expect(audit).toContain('t."id" >= tenant_fn.uuid7_floor($2::timestamptz)');
    const mine = '(t."record_id"::text = any($3::text[]))';
    const index = writtenSinceSql(catalog('tenant.record_index_v2', { record_id: 'uuid' }));
    expect(index).toContain(`and ${mine})`);
    const version = writtenSinceSql(catalog('tenant.record_versions', { at: TIME }));
    expect(version).toContain(`${mine} and (t."at" between $2::timestamptz`);
    expect(writtenSinceSql(catalog('tenant.org_unit_closure', { unit_id: 'uuid' }))).toBeNull();
  });

  it('names a key that is missing on a side or has another hash', () => {
    const here = new Map([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ]);
    const there = new Map([
      ['a', '1'],
      ['b', '9'],
      ['d', '4'],
    ]);
    expect(differingKeys(here, there)).toEqual(['b', 'c', 'd']);
    expect(differingKeys(here, new Map(here))).toEqual([]);
  });

  it('writes an array whose members hold quotes, commas and backslashes', () => {
    expect(arrayText([])).toBe('{}');
    expect(arrayText(['(a,"b c")', 'x\\y'])).toBe('{"(a,\\"b c\\")","x\\\\y"}');
    expect(arrayText([1, 2])).toBe('{"1","2"}');
  });

  it('makes a valid configuration of the type of the seeded records', () => {
    const { objects, roleId } = perfObjects(newState());
    const doc = parseConfigDoc({ schemaVersion: 1, objects });
    expect(doc.objects).toHaveLength(1 + 8 + 1);
    expect(doc.objects.some(({ id }) => id === roleId)).toBe(true);
  });
});

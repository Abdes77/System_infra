// Local answers (T21AS06b, docs/design/part-21.md 2.13, Q21.10): `answerList`, `answerRecord` and
// `answerLabels` from stored rows. The filter is `evaluate`; the order is the store's (no value
// last both ways, ties by id, a choice by option position, money by currency then amount), with
// one deliberate difference: text compares with base sensitivity, so case and accents tie.
import type { RecordsQuery } from '@erp/blocks';
import type { Expr, Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef, Values } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { answerLabels, answerList, answerRecord, compareRows } from '../../src/offline/index.ts';

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const SCOPE: Scope = {
  user: { id: USER },
  now: '2026-12-18T12:00:00.000Z',
  page: { region: 'north' },
};

const TYPE: RecordTypeDef = {
  id: 'deal',
  key: 'deal',
  storage: 'json',
  labelFieldId: 'title',
  fields: [
    { id: 'title', key: 'title', type: 'text' },
    {
      id: 'stage',
      key: 'stage',
      type: 'choice',
      options: [
        { id: 'won', label: { en: 'Won' } },
        { id: 'new', label: { en: 'New' } },
        { id: 'lost', label: { en: 'Lost' } },
      ],
    },
    { id: 'value', key: 'value', type: 'money' },
    { id: 'count', key: 'count', type: 'number' },
    { id: 'due', key: 'due', type: 'date' },
    { id: 'seen', key: 'seen', type: 'dateTime' },
    { id: 'open', key: 'open', type: 'boolean' },
    { id: 'region', key: 'region', type: 'text' },
    { id: 'notes', key: 'notes', type: 'longText' },
  ],
} as RecordTypeDef;

let n = 0;
/** Ids sort in creation order: `row(...)` number 1 is before number 2. */
function row(values: Values, over: Partial<RecordRow> = {}): RecordRow {
  n += 1;
  const k = String(n).padStart(12, '0');
  return {
    id: `00000000-0000-4000-8000-${k}`,
    typeId: 'deal',
    ownerId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values,
    ...over,
  };
}
const ids = (rows: RecordRow[]) => rows.map((r) => r.id);
const sortBy = (rows: RecordRow[], field: string, dir: 'asc' | 'desc') =>
  [...rows].sort(compareRows([{ field, dir }], TYPE));
const list = (rows: RecordRow[], query: Partial<RecordsQuery> = {}) =>
  answerList(rows, { typeId: 'deal', ...query }, SCOPE, TYPE);

describe('answerList: filters', () => {
  const a = row({ title: 'a', region: 'north' }, { ownerId: USER });
  const b = row({ title: 'b', region: 'south' }, { ownerId: OTHER });
  const c = row(
    { title: 'c', region: 'north' },
    { ownerId: OTHER, updatedAt: '2026-12-20T00:00:00.000Z' },
  );
  const rows = [a, b, c];

  it('answers every row of the type without a filter, as one page', () => {
    const other = row({ title: 'x' }, { typeId: 'contact' });
    const page = list([...rows, other]);
    expect(ids(page.rows)).toEqual(ids(rows));
    expect(page.nextCursor).toBeNull();
  });

  it('holds a field value against a literal', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'region' }, right: { value: 'north' } },
    };
    expect(ids(list(rows, { filter }).rows)).toEqual([a.id, c.id]);
  });

  it('reads user.id', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    };
    expect(ids(list(rows, { filter }).rows)).toEqual([a.id]);
  });

  it('reads now', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'lt', left: { field: 'updatedAt' }, right: { var: 'now' } },
    };
    expect(ids(list(rows, { filter }).rows)).toEqual([a.id, b.id]);
  });

  it('reads a page value', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'region' }, right: { var: 'page.region' } },
    };
    expect(ids(list(rows, { filter }).rows)).toEqual([a.id, c.id]);
  });

  it('counts an ExprError as not passing and does not throw', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'nope' }, right: { value: 'x' } },
    };
    expect(list(rows, { filter }).rows).toEqual([]);
  });
});

describe('compareRows: every sortable class', () => {
  it('text ascending and descending, no value last both ways', () => {
    const r1 = row({ title: 'pear' });
    const r2 = row({});
    const r3 = row({ title: 'apple' });
    const r4 = row({ title: 'mango' });
    const rows = [r1, r2, r3, r4];
    expect(ids(sortBy(rows, 'title', 'asc'))).toEqual([r3.id, r4.id, r1.id, r2.id]);
    expect(ids(sortBy(rows, 'title', 'desc'))).toEqual([r1.id, r4.id, r3.id, r2.id]);
  });

  it('choice by the position of the option; a value that is no option counts as no value', () => {
    const lost = row({ stage: 'lost' });
    const won = row({ stage: 'won' });
    const fresh = row({ stage: 'new' });
    const stray = row({ stage: 'gone' });
    const none = row({});
    const rows = [lost, stray, won, none, fresh];
    expect(ids(sortBy(rows, 'stage', 'asc'))).toEqual([
      won.id,
      fresh.id,
      lost.id,
      stray.id,
      none.id,
    ]);
    expect(ids(sortBy(rows, 'stage', 'desc'))).toEqual([
      lost.id,
      fresh.id,
      won.id,
      stray.id,
      none.id,
    ]);
  });

  it('money by currency code, then amount', () => {
    const eur5 = row({ value: { amount: 500, currency: 'EUR' } });
    const eur1 = row({ value: { amount: 100, currency: 'EUR' } });
    const usd2 = row({ value: { amount: 200, currency: 'USD' } });
    const sek9 = row({ value: { amount: 900, currency: 'SEK' } });
    const none = row({});
    const rows = [usd2, eur5, none, sek9, eur1];
    expect(ids(sortBy(rows, 'value', 'asc'))).toEqual([
      eur1.id,
      eur5.id,
      sek9.id,
      usd2.id,
      none.id,
    ]);
    expect(ids(sortBy(rows, 'value', 'desc'))).toEqual([
      usd2.id,
      sek9.id,
      eur5.id,
      eur1.id,
      none.id,
    ]);
  });

  it('numbers', () => {
    const r1 = row({ count: 10 });
    const r2 = row({ count: -3 });
    const r3 = row({});
    const r4 = row({ count: 2.5 });
    const rows = [r1, r2, r3, r4];
    expect(ids(sortBy(rows, 'count', 'asc'))).toEqual([r2.id, r4.id, r1.id, r3.id]);
    expect(ids(sortBy(rows, 'count', 'desc'))).toEqual([r1.id, r4.id, r2.id, r3.id]);
  });

  it('dates', () => {
    const r1 = row({ due: '2026-12-31' });
    const r2 = row({ due: '2026-01-05' });
    const r3 = row({});
    const rows = [r1, r3, r2];
    expect(ids(sortBy(rows, 'due', 'asc'))).toEqual([r2.id, r1.id, r3.id]);
    expect(ids(sortBy(rows, 'due', 'desc'))).toEqual([r1.id, r2.id, r3.id]);
  });

  it('date-times by instant, not by text', () => {
    const late = row({ seen: '2026-12-18T10:00:00+02:00' }); // 08:00Z
    const early = row({ seen: '2026-12-18T07:00:00.000Z' });
    const none = row({});
    const rows = [late, none, early];
    expect(ids(sortBy(rows, 'seen', 'asc'))).toEqual([early.id, late.id, none.id]);
    expect(ids(sortBy(rows, 'seen', 'desc'))).toEqual([late.id, early.id, none.id]);
  });

  it('booleans, false before true', () => {
    const yes = row({ open: true });
    const no = row({ open: false });
    const none = row({});
    const rows = [yes, none, no];
    expect(ids(sortBy(rows, 'open', 'asc'))).toEqual([no.id, yes.id, none.id]);
    expect(ids(sortBy(rows, 'open', 'desc'))).toEqual([yes.id, no.id, none.id]);
  });

  it('system fields id, createdAt and version', () => {
    const r1 = row({}, { createdAt: '2026-12-03T00:00:00.000Z', version: 5 });
    const r2 = row({}, { createdAt: '2026-12-01T00:00:00.000Z', version: 9 });
    const r3 = row({}, { createdAt: '2026-12-02T00:00:00.000Z', version: 1 });
    const rows = [r2, r3, r1];
    expect(ids(sortBy(rows, 'id', 'asc'))).toEqual([r1.id, r2.id, r3.id]);
    expect(ids(sortBy(rows, 'id', 'desc'))).toEqual([r3.id, r2.id, r1.id]);
    expect(ids(sortBy(rows, 'createdAt', 'asc'))).toEqual([r2.id, r3.id, r1.id]);
    expect(ids(sortBy(rows, 'createdAt', 'desc'))).toEqual([r1.id, r3.id, r2.id]);
    expect(ids(sortBy(rows, 'version', 'asc'))).toEqual([r3.id, r1.id, r2.id]);
    expect(ids(sortBy(rows, 'version', 'desc'))).toEqual([r2.id, r1.id, r3.id]);
  });

  it('a system field with no value (ownerId) is last both ways', () => {
    const owned = row({}, { ownerId: USER });
    const free = row({});
    expect(ids(sortBy([free, owned], 'ownerId', 'asc'))).toEqual([owned.id, free.id]);
    expect(ids(sortBy([free, owned], 'ownerId', 'desc'))).toEqual([owned.id, free.id]);
  });
});

describe('compareRows: ties, several keys, unknown keys', () => {
  it('ties fall to id ascending in both directions', () => {
    const r1 = row({ count: 1 });
    const r2 = row({ count: 1 });
    const r3 = row({ count: 1 });
    expect(ids(sortBy([r3, r1, r2], 'count', 'asc'))).toEqual([r1.id, r2.id, r3.id]);
    expect(ids(sortBy([r3, r1, r2], 'count', 'desc'))).toEqual([r1.id, r2.id, r3.id]);
  });

  it('a second key breaks a tie of the first', () => {
    const r1 = row({ region: 'north', count: 2 });
    const r2 = row({ region: 'north', count: 1 });
    const r3 = row({ region: 'east', count: 9 });
    const sorted = [r1, r2, r3].sort(
      compareRows(
        [
          { field: 'region', dir: 'asc' },
          { field: 'count', dir: 'desc' },
        ],
        TYPE,
      ),
    );
    expect(ids(sorted)).toEqual([r3.id, r1.id, r2.id]);
  });

  it('skips a key that names no field of the type, or a field that cannot be sorted', () => {
    const r1 = row({ count: 2, notes: 'z' });
    const r2 = row({ count: 1, notes: 'a' });
    const sorted = [r1, r2].sort(
      compareRows(
        [
          { field: 'ghost', dir: 'desc' },
          { field: 'notes', dir: 'asc' },
          { field: 'count', dir: 'asc' },
        ],
        TYPE,
      ),
    );
    expect(ids(sorted)).toEqual([r2.id, r1.id]);
    expect(ids([r2, r1].sort(compareRows([{ field: 'ghost', dir: 'asc' }], TYPE)))).toEqual([
      r1.id,
      r2.id,
    ]);
  });
});

describe('text order (Q21.10): the deliberate difference from the store', () => {
  it('texts that differ only in case or accents tie and fall to id order', () => {
    const upper = row({ title: 'Apple' });
    const plain = row({ title: 'apple' });
    const accent = row({ title: 'Äpple' });
    const banana = row({ title: 'banana' });
    // base letters a-p-p-l-e in all three: they tie, then ids decide
    const rows = [banana, accent, plain, upper];
    expect(ids(sortBy(rows, 'title', 'asc'))).toEqual([upper.id, plain.id, accent.id, banana.id]);
    // descending reverses the text order only; the tie stays in id order
    expect(ids(sortBy(rows, 'title', 'desc'))).toEqual([banana.id, upper.id, plain.id, accent.id]);
  });
});

describe('answerList: limit', () => {
  const many = Array.from({ length: 60 }, (_, i) => row({ count: i }));

  it('cuts to the default of 50', () => {
    const page = list(many, { sort: [{ field: 'count', dir: 'asc' }] });
    expect(page.rows).toHaveLength(50);
    expect(page.rows[0]?.values.count).toBe(0);
    expect(page.rows[49]?.values.count).toBe(49);
    expect(page.nextCursor).toBeNull();
  });

  it('cuts to the limit of the query', () => {
    const page = list(many, { sort: [{ field: 'count', dir: 'desc' }], limit: 3 });
    expect(page.rows.map((r) => r.values.count)).toEqual([59, 58, 57]);
  });

  it('answers all rows when there are fewer than the limit', () => {
    expect(list(many.slice(0, 4), { limit: 10 }).rows).toHaveLength(4);
  });
});

describe('answerList: inputs are not changed', () => {
  it('keeps the rows array, the rows and the query as they were', () => {
    const r1 = row({ count: 2 });
    const r2 = row({ count: 1 });
    const rows = [r1, r2];
    const query: RecordsQuery = {
      typeId: 'deal',
      sort: [{ field: 'count', dir: 'asc' }],
      limit: 5,
    };
    const before = JSON.stringify({ rows, query, TYPE, SCOPE });
    const page = answerList(rows, query, SCOPE, TYPE);
    expect(ids(page.rows)).toEqual([r2.id, r1.id]);
    expect(rows).toEqual([r1, r2]);
    expect(rows[0]).toBe(r1);
    expect(JSON.stringify({ rows, query, TYPE, SCOPE })).toBe(before);
    expect(page.rows).not.toBe(rows);
  });
});

describe('answerRecord', () => {
  const r1 = row({ title: 'one' });
  const r2 = row({ title: 'two' });
  it('answers the row of the id, the same object', () => {
    expect(answerRecord([r1, r2], r2.id)).toBe(r2);
  });
  it('answers null when there is no such row', () => {
    expect(answerRecord([r1, r2], 'missing')).toBeNull();
    expect(answerRecord([], r1.id)).toBeNull();
  });
});

describe('answerLabels', () => {
  const r1 = row({ title: 'one' });
  const r2 = row({ title: 'two' });
  const r3 = row({});
  const r4 = row({ title: 5 as unknown as string });
  const rows = [r1, r2, r3, r4];

  it('answers the label field text of the asked ids', () => {
    expect(answerLabels(rows, [r1.id, r2.id], 'title')).toEqual({ [r1.id]: 'one', [r2.id]: 'two' });
  });
  it('leaves out an id with no row, no text, or when no label field is named', () => {
    expect(answerLabels(rows, [r1.id, r3.id, r4.id, 'missing'], 'title')).toEqual({
      [r1.id]: 'one',
    });
    expect(answerLabels(rows, [r1.id])).toEqual({});
  });
  it('does not ask for what is not asked, and changes nothing', () => {
    const before = JSON.stringify(rows);
    const ask = [r2.id];
    expect(answerLabels(rows, ask, 'title')).toEqual({ [r2.id]: 'two' });
    expect(JSON.stringify(rows)).toBe(before);
    expect(ask).toEqual([r2.id]);
  });
});

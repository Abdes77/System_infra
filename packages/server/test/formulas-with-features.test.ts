// The features built before track T07D and computed fields (step T07DS14; autobuild/SPEC.md Q7.72;
// docs/design/part-07.md 2.23, 2.25, section 5 case 3). A workspace with `records.csv`,
// `records.search`, `records.history` and `records.formulas` has a type with a `save` text field,
// a `save` money field, a `read` field and a `job` field, published through the builder; values
// are computed by saves and, after a changed formula, by `formula.recalc`. Through the API:
// `records.exportCsv` holds the stored computed values (never a `read` field, never one hidden
// from the caller), `records.importCsv` drops every column of a computed field and names it in
// `notices` (dry run, real run, `id` upsert), `records.search` finds a word of a stored computed
// text after a save and after a recalculation, `records.history` shows a save's change of a
// computed field and no version for a recalculation, and the input a page action `createRecord`
// or `updateRecord` sends (`packages/runtime/src/actions.ts`) cannot set a computed value.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../src/index.ts';
import { FORMULA_RECALC_JOB } from '../src/jobs/formula-recalc.ts';
import { parseCsv } from '../src/procedures/csv.ts';
import { testApp } from '../src/testing.ts';
import { overrideFeatures } from './permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_IDS,
  type Workspace,
} from './procedures/support.ts';
import { withoutIds } from './without-ids.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const eur = (amount: number) => ({ amount, currency: 'EUR' });

interface Row {
  id: string;
  typeId: string;
  version: number;
  values: Record<string, unknown>;
}
interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
}
interface ImportAnswer {
  dryRun: boolean;
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  notices?: { field: string; code: string }[];
}
interface HistoryEntry {
  version: number;
  action: string;
  changes: Record<string, [unknown, unknown]>;
}

const ids = Object.fromEntries(
  [
    'ITEM',
    'name',
    'qty',
    'price',
    'label',
    'total',
    'age',
    'parts',
    'PART',
    'item',
    'count',
    'FULL',
    'NOPRICE',
  ].map((k) => [k, newId()]),
) as Record<string, string>;

const allow = { allow: true };
const field = (
  id: string,
  typeId: string,
  key: string,
  order: number,
  body: Record<string, unknown>,
): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order, ...body },
  }) as ConfigObject;
const typeObject = (id: string, key: string, labelFieldId?: string): ConfigObject =>
  ({
    id,
    kind: 'record_type',
    key,
    rev: 1,
    body: {
      name: { en: key },
      pluralName: { en: `${key}s` },
      storage: 'json',
      ...(labelFieldId === undefined ? {} : { labelFieldId }),
    },
  }) as ConfigObject;

/** The tenant's own types and roles before the draft: no formula yet. */
const provisioned: ConfigObject[] = [
  typeObject(ids.ITEM, 'x_item', ids.name),
  field(ids.name, ids.ITEM, 'x_name', 1, { type: 'text' }),
  field(ids.qty, ids.ITEM, 'x_qty', 2, { type: 'number' }),
  field(ids.price, ids.ITEM, 'x_price', 3, { type: 'money' }),
  typeObject(ids.PART, 'x_item_part'),
  field(ids.item, ids.PART, 'x_item', 1, {
    type: 'reference',
    targetTypeId: ids.ITEM,
    indexed: true,
  }),
  field(ids.count, ids.PART, 'x_count', 2, { type: 'number' }),
  {
    id: ids.FULL,
    kind: 'role',
    key: 'x_full',
    rev: 1,
    body: {
      name: { en: 'Full' },
      grants: {},
      rules: Object.fromEntries(
        [ids.ITEM, ids.PART].map((t) => [
          t,
          { read: allow, create: allow, update: allow, delete: allow },
        ]),
      ),
    },
  } as ConfigObject,
  // Reads and writes items but never sees their price, so never the total computed from it.
  {
    id: ids.NOPRICE,
    kind: 'role',
    key: 'x_noprice',
    rev: 1,
    body: {
      name: { en: 'No price' },
      grants: {},
      rules: {
        [ids.ITEM]: {
          read: allow,
          create: allow,
          update: allow,
          fields: { [ids.price]: 'hidden' },
        },
        [ids.PART]: { read: allow },
      },
    },
  } as ConfigObject,
];

const computedField = (
  id: string,
  key: string,
  order: number,
  type: string,
  computed: Record<string, unknown>,
) => ({ typeId: ids.ITEM, name: { en: key }, order, type, computed, _key: key, _id: id });

const LABEL = (formula: string) =>
  computedField(ids.label, 'x_label', 4, 'text', { formula: `"${formula} " & x_name` });
const FIELDS = [
  LABEL('quokka'),
  computedField(ids.total, 'x_total', 5, 'money', { formula: 'ROUND(x_qty * x_price, 2)' }),
  computedField(ids.age, 'x_age', 6, 'number', { formula: 'DAYS(TODAY() - DATE(created_at))' }),
  computedField(ids.parts, 'x_parts', 7, 'number', {
    formula: 'SUM(x_item_part.x_count)',
    stored: true,
  }),
];
const bodyOf = ({ _key, _id, ...body }: ReturnType<typeof computedField>) => body;

/** A table of an export: the header and one map of header to cell per row. */
function tableOf(csv: string): { header: string[]; rows: Map<string, Record<string, string>> } {
  const [header = [], ...body] = parseCsv(csv);
  const rows = new Map<string, Record<string, string>>();
  for (const cells of body) {
    rows.set(cells[0] as string, Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
  }
  return { header, rows };
}

const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let admin: Member;
let noPrice: Member;
const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const ok = async <T>(m: Member, path: string, input?: unknown): Promise<T> => {
  const res = await call<T>(m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const get = async (id: string) =>
  (await ok<Row | null>(admin, 'records.get', { typeId: ids.ITEM, id })) as Row;
const exportOf = async (m: Member) =>
  tableOf(
    (
      await ok<{ csv: string; rows: number; truncated: boolean }>(m, 'records.exportCsv', {
        typeId: ids.ITEM,
      })
    ).csv,
  );
const importOf = (m: Member, csv: string, dryRun: boolean, mode: 'create' | 'upsert' = 'create') =>
  ok<ImportAnswer>(m, 'records.importCsv', { typeId: ids.ITEM, mode, dryRun, csv });
const searchOf = async (query: string) =>
  (await ok<{ rows: Row[] }>(admin, 'records.search', { query, typeIds: [ids.ITEM] })).rows
    .map((r) => r.id)
    .sort();
const historyOf = async (id: string) =>
  (
    await ok<{ entries: HistoryEntry[] }>(admin, 'records.history', {
      typeId: ids.ITEM,
      id,
      limit: 100,
    })
  ).entries;
async function publish(ops: unknown[]): Promise<RanJob[]> {
  const { draft } = await ok<{ draft: View }>(admin, 'builder.draftGet');
  const view = await ok<View>(admin, 'builder.draftApply', { expectedRev: draft.rev, ops });
  await ok(admin, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
  return run();
}

/** Every computed column the import must drop, as the notices name them. */
const COMPUTED_NOTICES = ['x_label', 'x_total', 'x_age', 'x_parts']
  .map((f) => ({ field: f, code: 'computed' }))
  .sort((a, b) => a.field.localeCompare(b.field));
const noticesOf = (a: ImportAnswer) =>
  [...(a.notices ?? [])].sort((x, y) => x.field.localeCompare(y.field));

let A: Row;
let B: Row;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace('standard', provisioned);
  await overrideFeatures(ws.tenantId, {
    'records.csv': true,
    'records.search': true,
    'records.history': true,
    'records.formulas': true,
  });
  app = testApp();
  admin = ws.members.admin;
  noPrice = ws.mover;
  const actor = { userId: null, staffId: null, requestId: 'formulas-with-features' };
  await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin, ids.FULL]);
  await setUserRoles(ws.db, actor, noPrice.userId, [ids.NOPRICE]);
  await run();
  await publish(
    FIELDS.map((f) => ({
      op: 'add',
      object: { id: f._id, kind: 'field', key: f._key, body: bodyOf(f) },
    })),
  );
  A = await ok<Row>(admin, 'records.create', {
    typeId: ids.ITEM,
    values: { [ids.name]: 'Alpha', [ids.qty]: 2, [ids.price]: eur(1050) },
  });
  B = await ok<Row>(admin, 'records.create', {
    typeId: ids.ITEM,
    values: { [ids.name]: 'Beta', [ids.qty]: 1, [ids.price]: eur(300) },
  });
  await ok<Row>(admin, 'records.create', {
    typeId: ids.PART,
    values: { [ids.item]: A.id, [ids.count]: 3 },
  });
  await ok<Row>(admin, 'records.create', {
    typeId: ids.PART,
    values: { [ids.item]: A.id, [ids.count]: 4 },
  });
  await run();
  A = await get(A.id);
  B = await get(B.id);
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 120_000);

describe('computed fields with the features built before them', () => {
  it('saves and the job gave the stored values', () => {
    expect(A.values[ids.label]).toBe('quokka Alpha');
    expect(A.values[ids.total]).toEqual(eur(2100));
    expect(A.values[ids.parts]).toBe(7);
    expect(B.values[ids.label]).toBe('quokka Beta');
    expect(B.values[ids.total]).toEqual(eur(300));
    // A `read` value is never stored, so never part of a row.
    expect(A.values[ids.age]).toBeUndefined();
  });

  it('records.exportCsv: stored computed values have their columns, a read field none', async () => {
    const { header, rows } = await exportOf(admin);
    expect(header).toEqual([
      'id',
      'x_name',
      'x_qty',
      'x_price',
      'x_price_currency',
      'x_label',
      'x_total',
      'x_total_currency',
      'x_parts',
    ]);
    expect(rows.get(A.id)).toEqual({
      id: A.id,
      x_name: 'Alpha',
      x_qty: '2',
      x_price: '1050',
      x_price_currency: 'EUR',
      x_label: 'quokka Alpha',
      x_total: '2100',
      x_total_currency: 'EUR',
      x_parts: '7',
    });
    expect(rows.get(B.id)).toMatchObject({
      x_label: 'quokka Beta',
      x_total: '300',
      x_total_currency: 'EUR',
      // The sum over no part is 0.
      x_parts: '0',
    });
  });

  it('records.exportCsv: a computed field hidden from the caller has no column and no value', async () => {
    const res = await ok<{ csv: string }>(noPrice, 'records.exportCsv', { typeId: ids.ITEM });
    const { header, rows } = tableOf(res.csv);
    expect(header).toEqual(['id', 'x_name', 'x_qty', 'x_label', 'x_parts']);
    expect(rows.get(A.id)).toEqual({
      id: A.id,
      x_name: 'Alpha',
      x_qty: '2',
      x_label: 'quokka Alpha',
      x_parts: '7',
    });
    // Neither the amount of the total nor of the price is anywhere in the file; the record ids are
    // left out, whose random digits can hold either.
    const text = withoutIds(res.csv);
    expect(text).toContain('quokka Alpha');
    expect(text).not.toContain('2100');
    expect(text).not.toContain('1050');
  });

  it('records.importCsv: computed columns are dropped and named; the rows get their own computed values', async () => {
    const csv = [
      'x_name,x_qty,x_price,x_price_currency,x_label,x_total,x_total_currency,x_parts,x_age',
      'Gamma,4,250,EUR,forged label,999,USD,99,12',
      '',
    ].join('\r\n');
    const dry = await importOf(admin, csv, true);
    expect(dry).toMatchObject({ dryRun: true, rows: 1, created: 1, failed: 0, errors: [] });
    expect(noticesOf(dry)).toEqual(COMPUTED_NOTICES);
    const before = (await exportOf(admin)).rows.size;
    expect(before).toBe(2);

    const real = await importOf(admin, csv, false);
    expect(real).toMatchObject({ dryRun: false, rows: 1, created: 1, failed: 0, errors: [] });
    expect(noticesOf(real)).toEqual(COMPUTED_NOTICES);
    await run();
    const { rows } = await exportOf(admin);
    const gamma = [...rows.values()].find((r) => r.x_name === 'Gamma');
    expect(gamma).toMatchObject({
      x_qty: '4',
      x_price: '250',
      x_price_currency: 'EUR',
      x_label: 'quokka Gamma',
      x_total: '1000',
      x_total_currency: 'EUR',
      x_parts: '0',
    });
    const stored = await get(gamma?.id as string);
    expect(stored.values[ids.age]).toBeUndefined();
    expect(JSON.stringify(stored.values)).not.toContain('forged');
  });

  it('records.importCsv: an id upsert cannot set a computed value either', async () => {
    const fresh = newId();
    const csv = [
      'id,x_name,x_qty,x_label,x_total,x_total_currency',
      `${A.id},Alpha,2,forged,1,EUR`,
      `${fresh},Epsilon,5,forged,1,EUR`,
      '',
    ].join('\r\n');
    const dry = await importOf(admin, csv, true, 'upsert');
    expect(dry).toMatchObject({ rows: 2, created: 1, updated: 1, failed: 0, errors: [] });
    expect(noticesOf(dry)).toEqual([
      { field: 'x_label', code: 'computed' },
      { field: 'x_total', code: 'computed' },
    ]);
    const real = await importOf(admin, csv, false, 'upsert');
    expect(real).toMatchObject({ rows: 2, created: 1, updated: 1, failed: 0, errors: [] });
    expect(noticesOf(real)).toEqual(noticesOf(dry));
    const a = await get(A.id);
    expect(a.values[ids.label]).toBe('quokka Alpha');
    expect(a.values[ids.total]).toEqual(eur(2100));
    const e = await get(fresh);
    expect(e.values[ids.label]).toBe('quokka Epsilon');
    // No price: the total of a record without one is empty, not the file's.
    expect(e.values[ids.total] ?? null).toBeNull();
    A = a;
  });

  it('records.importCsv: a hidden computed field is an unknown column, without a notice', async () => {
    const res = await importOf(noPrice, 'x_name,x_total\r\nZeta,5\r\n', true);
    expect(res).toMatchObject({
      created: 0,
      failed: 1,
      errors: [{ row: 1, field: 'x_total', message: 'unknown_column' }],
    });
    expect(res.notices).toBeUndefined();
    // A file without computed columns has no notices at all.
    const plain = await importOf(admin, 'x_name\r\nEta\r\n', true);
    expect(plain).toMatchObject({ created: 1, failed: 0 });
    expect(plain.notices).toBeUndefined();
  });

  it('records.search finds a word of a stored computed text after a save', async () => {
    const found = await searchOf('quokka');
    expect(found).toEqual(expect.arrayContaining([A.id, B.id].sort()));
    expect(found.length).toBe(4);
    expect(await searchOf('quokka beta')).toEqual([B.id]);
  });

  it('records.history shows the change of a computed field by a save', async () => {
    const saved = await ok<Row>(admin, 'records.update', {
      typeId: ids.ITEM,
      id: A.id,
      expectedVersion: A.version,
      values: { [ids.qty]: 3 },
    });
    expect(saved.values[ids.total]).toEqual(eur(3150));
    A = saved;
    const entries = await historyOf(A.id);
    const last = entries[0] as HistoryEntry;
    expect(last.version).toBe(A.version);
    expect(last.action).toBe('update');
    expect(last.changes[ids.qty]).toEqual([2, 3]);
    expect(last.changes[ids.total]).toEqual([eur(2100), eur(3150)]);
    // The label did not change, so it is not in the entry.
    expect(last.changes[ids.label]).toBeUndefined();
    const created = entries.at(-1) as HistoryEntry;
    expect(created.action).toBe('create');
    expect(created.changes[ids.label]).toEqual([null, 'quokka Alpha']);
  });

  it('a recalculation keeps the search index, shows in the export and adds no version', async () => {
    const versions = (await historyOf(A.id)).map((e) => e.version);
    const ran = await publish([{ op: 'update', id: ids.label, body: bodyOf(LABEL('wombat')) }]);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toContain('done');
    expect(new Set(outcomes(ran, FORMULA_RECALC_JOB))).not.toContain('failed');

    const a = await get(A.id);
    expect(a.values[ids.label]).toBe('wombat Alpha');
    expect(a.version).toBe(A.version);
    expect((await historyOf(A.id)).map((e) => e.version)).toEqual(versions);

    expect(await searchOf('quokka')).toEqual([]);
    const found = await searchOf('wombat');
    expect(found).toEqual(expect.arrayContaining([A.id, B.id].sort()));
    expect(found.length).toBe(4);
    expect(await searchOf('wombat alpha')).toEqual([A.id]);
    expect((await exportOf(admin)).rows.get(B.id)?.x_label).toBe('wombat Beta');
  }, 180_000);

  it('the input of a page action createRecord or updateRecord cannot set a computed value', async () => {
    // What `runAction` sends for `createRecord`: `records.create { typeId, values }`.
    const made = await ok<Row>(admin, 'records.create', {
      typeId: ids.ITEM,
      values: {
        [ids.name]: 'Delta',
        [ids.qty]: 1,
        [ids.price]: eur(500),
        [ids.label]: 'forged',
        [ids.total]: eur(1),
        [ids.parts]: 42,
      },
    });
    expect(made.values[ids.label]).toBe('wombat Delta');
    expect(made.values[ids.total]).toEqual(eur(500));
    expect(made.values[ids.parts] ?? null).toBeNull();
    // What it sends for `updateRecord`: `records.update { typeId, id, expectedVersion, values }`.
    const changed = await ok<Row>(admin, 'records.update', {
      typeId: ids.ITEM,
      id: made.id,
      expectedVersion: made.version,
      values: { [ids.qty]: 2, [ids.label]: 'forged', [ids.total]: eur(7) },
    });
    expect(changed.values[ids.label]).toBe('wombat Delta');
    expect(changed.values[ids.total]).toEqual(eur(1000));
    // Only computed values sent: nothing changes.
    const same = await ok<Row>(admin, 'records.update', {
      typeId: ids.ITEM,
      id: made.id,
      expectedVersion: changed.version,
      values: { [ids.total]: eur(7), [ids.age]: 3 },
    });
    expect(same.values[ids.total]).toEqual(eur(1000));
    expect(same.values[ids.age]).toBeUndefined();
    expect((await get(made.id)).values[ids.total]).toEqual(eur(1000));
  });
});

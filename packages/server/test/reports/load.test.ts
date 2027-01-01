// `loadPrintCtx` for report blocks (step T10BS13; design part 10, 2.22, 2.25, section 5 T10B):
// `thenBy` reaches the store and counts as used; a need with `report: true` asks for the exact count,
// gives a measure over a hidden field as `null` in its position (that measure never reaches the
// store), is `null` when its `groupBy` or `thenBy` is hidden or unknown, and gets labels and names
// for the ids of its keys. Without the flag a template loads as before. `deadline` stops the load
// before the next store call, and `empty` counts needs the guard stopped, needs the store refused
// and totals that were cut. Every read is the person's store; nothing reads as the system.

import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { PrintNeed, PrintTotalsNeed, Scope } from '@erp/print/walk';
import { GUARD_SLOW_FROM, type RecordRow, resetGuardLimits, setGuardLimits } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPeople } from '../../src/notifications/people.ts';
import { loadPrintCtx, PrintDeadlineError } from '../../src/print/index.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
} from '../procedures/support.ts';
import {
  COMPANY_NAME,
  CONTACT,
  CONTACT_LAST,
  costly,
  DEAL_COMPANY,
  DEAL_CONTACT,
  DEAL_OWNER,
  DESCRIPTION,
  reportWorkspace,
  setLiveCount,
  spyStore,
  TAG,
  tagged,
  totalsCalls,
  totalsNeed,
  totalsStore,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/notifications/people.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/notifications/people.ts')>()),
  listPeople: vi.fn(async (_tenantId: string, q: { ids?: readonly string[] } = {}) =>
    (q.ids ?? []).map((id) => ({ id, name: `Person ${id.slice(-4)}` })),
  ),
}));

const NOW = '2026-12-17T09:00:00.000Z';
const scope: Scope = { user: { id: null }, now: NOW, today: '2026-12-17', page: {} };
const eur = (amount: number) => ({ amount, currency: 'EUR' });

let ws: PrintWorkspace;
type As = Awaited<ReturnType<typeof accessOf>>;
let admin: As;
let mover: As;
let company: RecordRow;
let contact: RecordRow;

beforeAll(async () => {
  ws = await reportWorkspace();
  admin = await accessOf(ws, ws.members.admin.userId);
  mover = await accessOf(ws, ws.mover.userId);
  company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Acme Report' } });
  contact = await admin.store.create(CONTACT, { values: { [CONTACT_LAST]: 'Hopper' } });
  const deal = (values: Record<string, unknown>) =>
    admin.store.create(DEAL, { values: { [TAG]: 'T', ...values } });
  await deal({
    [NAME]: 'One',
    [STAGE]: 'lead',
    [AMOUNT]: eur(10_000),
    [PROBABILITY]: 10,
    [DEAL_COMPANY]: company.id,
    [DEAL_CONTACT]: contact.id,
    [DEAL_OWNER]: ws.members.admin.userId,
  });
  await deal({
    [NAME]: 'Two',
    [STAGE]: 'lead',
    [AMOUNT]: eur(5_000),
    [PROBABILITY]: 30,
    [DEAL_COMPANY]: company.id,
    [DEAL_OWNER]: ws.members.sales.userId,
  });
  await deal({
    [NAME]: 'Three',
    [STAGE]: 'won',
    [AMOUNT]: eur(20_000),
    [PROBABILITY]: 90,
    [DEAL_OWNER]: ws.members.admin.userId,
  });
}, 180_000);

beforeEach(() => {
  vi.mocked(listPeople).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface LoadOptions {
  store?: ReturnType<typeof spyStore>['store'];
  deadline?: number;
}
const load = (as: As, needs: PrintNeed[], options: LoadOptions = {}) =>
  loadPrintCtx({
    store: options.store ?? as.store,
    schema: as.access.schema,
    policy: as.access.policy,
    needs,
    scope,
    lang: 'en',
    timeZone: 'UTC',
    tenantId: ws.tenantId,
    db: ws.db,
    recordTypes: as.access.config.recordTypes,
    ...(options.deadline !== undefined ? { deadline: options.deadline } : {}),
  });
/** `load` through a store that records every call. */
const loadSpied = async (as: As, needs: PrintNeed[], options: LoadOptions = {}) => {
  const spied = spyStore(as.store);
  const loaded = await load(as, needs, { ...options, store: spied.store });
  return { ...loaded, calls: spied.calls };
};
const byKeys = (result: ReturnType<Awaited<ReturnType<typeof load>>['ctx']['totals']>) =>
  [...(result?.groups ?? [])].sort((a, b) =>
    `${a.key}|${a.key2 ?? ''}`.localeCompare(`${b.key}|${b.key2 ?? ''}`),
  );

describe('loadPrintCtx for reports: thenBy', () => {
  it('passes thenBy to store.totals and counts its field as used', async () => {
    const need = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: STAGE },
      thenBy: { field: DEAL_OWNER },
      measures: [{ fn: 'count' }],
    });
    const { ctx, usedFieldIds, calls } = await loadSpied(admin, [need]);
    const [sent] = totalsCalls(calls);
    expect(sent?.thenBy).toEqual({ field: DEAL_OWNER });
    expect(sent?.groupBy).toEqual({ field: STAGE });
    expect(usedFieldIds).toEqual([DEAL_OWNER, STAGE, TAG].sort());
    const adminId = ws.members.admin.userId;
    const salesId = ws.members.sales.userId;
    expect(byKeys(ctx.totals(need))).toEqual(
      [
        { key: 'lead', key2: adminId, values: [1] },
        { key: 'lead', key2: salesId, values: [1] },
        { key: 'won', key2: adminId, values: [1] },
      ].sort((a, b) => `${a.key}|${a.key2}`.localeCompare(`${b.key}|${b.key2}`)),
    );
  });

  it('passes thenBy for a template too (no report flag)', async () => {
    const need = totalsNeed({ groupBy: { field: STAGE }, thenBy: { field: DEAL_OWNER } });
    const { calls, usedFieldIds } = await loadSpied(admin, [need]);
    expect(totalsCalls(calls)[0]?.thenBy).toEqual({ field: DEAL_OWNER });
    expect(usedFieldIds).toContain(DEAL_OWNER);
  });
});

describe('loadPrintCtx for reports: exact counts', () => {
  it('asks for exactCount only for a need with report: true', async () => {
    const report = totalsNeed({ filter: tagged('T'), report: true });
    const template = totalsNeed({ filter: tagged('T') });
    const { ctx, calls } = await loadSpied(admin, [report, template]);
    const sent = totalsCalls(calls);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.exactCount).toBe(true);
    expect(sent[1] && Object.hasOwn(sent[1], 'exactCount')).toBe(false);
    expect(ctx.totals(report)?.groups).toEqual([{ key: null, values: [3] }]);
    expect(ctx.totals(template)?.groups).toEqual([{ key: null, values: [3] }]);
  });

  it('passes capped through when the store sets it', async () => {
    const need = totalsNeed({ report: true });
    const store = totalsStore(async () => ({
      groups: [{ key: null, values: [10_000] }],
      truncated: false,
      capped: true,
    }));
    const { ctx } = await load(admin, [need], { store });
    expect(ctx.totals(need)).toEqual({
      groups: [{ key: null, values: [10_000] }],
      truncated: false,
      capped: true,
    });
  });
});

describe('loadPrintCtx for reports: hidden measures', () => {
  const measures: PrintTotalsNeed['measures'] = [
    { fn: 'count' },
    { fn: 'sum', field: AMOUNT },
    { fn: 'sum', field: PROBABILITY },
  ];

  it('gives a hidden measure as null in its position, the others with values', async () => {
    const need = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: STAGE },
      measures,
      report: true,
    });
    const { ctx, calls, hiddenFieldIds, empty } = await loadSpied(mover, [need]);
    // The hidden measure never reaches the store.
    expect(totalsCalls(calls)[0]?.measures).toEqual([
      { fn: 'count' },
      { fn: 'sum', field: PROBABILITY },
    ]);
    expect(byKeys(ctx.totals(need))).toEqual([
      { key: 'lead', values: [2, null, 40] },
      { key: 'won', values: [1, null, 90] },
    ]);
    expect(hiddenFieldIds).toEqual([AMOUNT]);
    expect(empty).toEqual({ tooSlow: 0, refused: 0, groupsTruncated: 0 });
    // The person who sees the amount gets it in the same position.
    const shown = await load(admin, [need]);
    expect(byKeys(shown.ctx.totals(need))).toEqual([
      { key: 'lead', values: [2, [eur(15_000)], 40] },
      { key: 'won', values: [1, [eur(20_000)], 90] },
    ]);
  });

  it('without report: true a hidden measure makes the need null, as before', async () => {
    const need = totalsNeed({ filter: tagged('T'), groupBy: { field: STAGE }, measures });
    const { ctx, calls, empty } = await loadSpied(mover, [need]);
    // The template sends every measure and the store refuses it.
    expect(totalsCalls(calls)[0]?.measures).toEqual(measures);
    expect(ctx.totals(need)).toBeNull();
    expect(empty.refused).toBe(1);
  });

  it('runs no query when every measure is hidden: one group of nulls without groupBy', async () => {
    const all: PrintTotalsNeed['measures'] = [
      { fn: 'sum', field: AMOUNT },
      { fn: 'avg', field: AMOUNT },
    ];
    const flat = totalsNeed({ filter: tagged('T'), measures: all, report: true });
    const { ctx, calls, empty } = await loadSpied(mover, [flat]);
    expect(totalsCalls(calls)).toEqual([]);
    expect(ctx.totals(flat)).toEqual({
      groups: [{ key: null, values: [null, null] }],
      truncated: false,
    });
    expect(empty).toEqual({ tooSlow: 0, refused: 0, groupsTruncated: 0 });
  });

  // Step T10BS08 (the K2 matrix of part 10B): a pivot or chart of one hidden measure printed an
  // empty block; design section 5 (T10B) makes a hidden measure an empty column, the keys of the
  // visible groupings kept.
  it('keeps the groups when every measure is hidden: keys by a count, every value null', async () => {
    const all: PrintTotalsNeed['measures'] = [
      { fn: 'sum', field: AMOUNT },
      { fn: 'avg', field: AMOUNT },
    ];
    const grouped = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: STAGE },
      measures: all,
      report: true,
    });
    const { ctx, calls, empty, hiddenFieldIds } = await loadSpied(mover, [grouped]);
    // Only a count reaches the store; the hidden field never does.
    expect(totalsCalls(calls).map((q) => q.measures)).toEqual([[{ fn: 'count' }]]);
    expect(byKeys(ctx.totals(grouped))).toEqual([
      { key: 'lead', values: [null, null] },
      { key: 'won', values: [null, null] },
    ]);
    expect(hiddenFieldIds).toEqual([AMOUNT]);
    expect(empty).toEqual({ tooSlow: 0, refused: 0, groupsTruncated: 0 });
  });
});

describe('loadPrintCtx for reports: hidden or unknown groupings', () => {
  it('makes the need null on a hidden thenBy, without a store call', async () => {
    const need = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: STAGE },
      thenBy: { field: DEAL_CONTACT },
      report: true,
    });
    const { ctx, calls, hiddenFieldIds, empty } = await loadSpied(mover, [need]);
    expect(totalsCalls(calls)).toEqual([]);
    expect(ctx.totals(need)).toBeNull();
    expect(hiddenFieldIds).toEqual([DEAL_CONTACT]);
    expect(empty.refused).toBe(1);
    // The admin, who sees the contact, gets the pairs.
    const shown = await load(admin, [need]);
    expect(shown.ctx.totals(need)?.groups).toHaveLength(3);
  });

  it('makes the need null on a hidden groupBy and on an unknown thenBy', async () => {
    const hiddenGroup = totalsNeed({ groupBy: { field: DEAL_CONTACT }, report: true });
    const unknownThen = totalsNeed({
      groupBy: { field: STAGE },
      thenBy: { field: newId() },
      report: true,
    });
    const { ctx, calls, empty } = await loadSpied(mover, [hiddenGroup, unknownThen]);
    expect(totalsCalls(calls)).toEqual([]);
    expect(ctx.totals(hiddenGroup)).toBeNull();
    expect(ctx.totals(unknownThen)).toBeNull();
    expect(empty.refused).toBe(2);
  });

  it('makes the need null on a type the person may not read, even when every measure is hidden', async () => {
    // The mover's only role reads deals, contacts and companies, never leads.
    const lead = objectOf('record_type', 'lead').id;
    const leadName = objectOf('field', 'name', lead).id;
    const sums = totalsNeed({
      typeId: lead,
      measures: [{ fn: 'sum', field: leadName }],
      report: true,
    });
    const counted = totalsNeed({ typeId: lead, report: true });
    const { ctx, calls, empty } = await loadSpied(mover, [sums, counted]);
    expect(totalsCalls(calls)).toEqual([]);
    expect(ctx.totals(sums)).toBeNull();
    expect(ctx.totals(counted)).toBeNull();
    expect(empty).toEqual({ tooSlow: 0, refused: 2, groupsTruncated: 0 });
    // The admin, who reads leads, gets the count.
    const shown = await load(admin, [counted]);
    expect(shown.ctx.totals(counted)?.groups).toHaveLength(1);
  });

  it('accepts a system field as a grouping', async () => {
    const need = totalsNeed({ filter: tagged('T'), groupBy: { field: 'ownerId' }, report: true });
    const { ctx, calls } = await loadSpied(admin, [need]);
    expect(totalsCalls(calls)).toHaveLength(1);
    const counts = ctx.totals(need)?.groups.map((g) => Number(g.values[0])) ?? [];
    expect(counts.reduce((x, y) => x + y, 0)).toBe(3);
  });
});

describe('loadPrintCtx for reports: labels of keys', () => {
  it('loads labels for reference keys and names for user keys', async () => {
    const need = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: DEAL_COMPANY },
      thenBy: { field: DEAL_OWNER },
      report: true,
    });
    const { ctx, calls } = await loadSpied(admin, [need]);
    expect(ctx.label(COMPANY, company.id)).toBe('Acme Report');
    // The labels come from the person's store.
    expect(calls.filter((c) => c.method === 'labels').map((c) => c.args)).toEqual([
      [COMPANY, [company.id]],
    ]);
    const adminId = ws.members.admin.userId;
    const salesId = ws.members.sales.userId;
    expect(listPeople).toHaveBeenCalledTimes(1);
    const asked = vi.mocked(listPeople).mock.calls[0]?.[1]?.ids ?? [];
    expect([...asked].sort()).toEqual([adminId, salesId].sort());
    expect(ctx.person(adminId)).toBe(`Person ${adminId.slice(-4)}`);
    expect(ctx.person(salesId)).toBe(`Person ${salesId.slice(-4)}`);
  });

  it('loads labels of a reference key in key2 and names of a system user field', async () => {
    const need = totalsNeed({
      filter: tagged('T'),
      groupBy: { field: 'createdBy' },
      thenBy: { field: DEAL_CONTACT },
      report: true,
    });
    const { ctx } = await load(admin, [need]);
    expect(ctx.label(CONTACT, contact.id)).toBe('Hopper');
    expect(listPeople).toHaveBeenCalledTimes(1);
  });

  // TUI10S06a review (the merge of main into the track joined this part of the loader): the system
  // fields a list prints are members of the row, not of its values. The deal is made by a member
  // whom no value of it names, so only the column `createdBy` can ask for the name.
  it('loads the name and the label for the system fields a list prints, and none without them', async () => {
    const sales = await accessOf(ws, ws.members.sales.userId);
    const salesId = ws.members.sales.userId;
    const made = await sales.store.create(DEAL, {
      values: { [TAG]: 'S', [NAME]: 'Made by sales', [STAGE]: 'lead' },
    });
    expect(made.createdBy).toBe(salesId);
    expect(JSON.stringify(made.values)).not.toContain(salesId);
    const list = (fields: string[]): PrintNeed => ({
      source: 'records',
      kind: 'list',
      typeId: DEAL,
      max: 10,
      filter: tagged('S'),
      fields,
    });

    const plain = await loadSpied(admin, [list([NAME])]);
    expect(listPeople).not.toHaveBeenCalled();
    expect(plain.calls.filter((c) => c.method === 'labels')).toEqual([]);
    expect(plain.ctx.person(salesId)).toBeUndefined();
    expect(plain.ctx.label(DEAL, made.id)).toBeUndefined();

    const { ctx, calls } = await loadSpied(admin, [list([NAME, 'createdBy', 'id'])]);
    expect(vi.mocked(listPeople).mock.calls.map((c) => c[1]?.ids)).toEqual([[salesId]]);
    expect(ctx.person(salesId)).toBe(`Person ${salesId.slice(-4)}`);
    // The label of the row's own id comes from the person's store.
    expect(calls.filter((c) => c.method === 'labels').map((c) => c.args)).toEqual([
      [DEAL, [made.id]],
    ]);
    expect(ctx.label(DEAL, made.id)).toBe('Made by sales');
  });

  it('loads no key labels for a template (no report flag)', async () => {
    const need = totalsNeed({ filter: tagged('T'), groupBy: { field: DEAL_COMPANY } });
    const { ctx, calls } = await loadSpied(admin, [need]);
    expect(ctx.totals(need)?.groups.some((g) => g.key === company.id)).toBe(true);
    expect(calls.filter((c) => c.method === 'labels')).toEqual([]);
    expect(ctx.label(COMPANY, company.id)).toBeUndefined();
    expect(listPeople).not.toHaveBeenCalled();
  });
});

describe('loadPrintCtx for reports: deadline', () => {
  it('throws PrintDeadlineError before the next store call once the deadline has passed', async () => {
    let clock = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const spied = spyStore(
      totalsStore(async () => {
        clock += 500;
        return { groups: [{ key: null, values: [1] }], truncated: false };
      }),
    );
    const first = totalsNeed({ report: true });
    const second = totalsNeed({ filter: tagged('T'), report: true });
    await expect(
      load(admin, [first, second], { store: spied.store, deadline: 1_200 }),
    ).rejects.toBeInstanceOf(PrintDeadlineError);
    expect(totalsCalls(spied.calls)).toHaveLength(1);
  });

  it('is not swallowed into an empty list', async () => {
    let clock = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const pages: number[] = [];
    const store = {
      ...totalsStore(async () => ({ groups: [], truncated: false })),
      async list(q: { limit?: number }) {
        pages.push(q.limit ?? 0);
        clock += 500;
        return { rows: [], nextCursor: 'more' };
      },
    } as unknown as ReturnType<typeof spyStore>['store'];
    const list: PrintNeed = { source: 'records', kind: 'list', typeId: DEAL, max: 450 };
    await expect(load(admin, [list], { store, deadline: 1_200 })).rejects.toBeInstanceOf(
      PrintDeadlineError,
    );
    expect(pages).toEqual([200]);
  });

  it('throws before any store call when it has already passed', async () => {
    const need = totalsNeed({ report: true });
    const spied = spyStore(admin.store);
    await expect(
      load(admin, [need], { store: spied.store, deadline: Date.now() - 1 }),
    ).rejects.toBeInstanceOf(PrintDeadlineError);
    expect(spied.calls).toEqual([]);
  });
});

describe('loadPrintCtx for reports: why a need came back empty', () => {
  it('counts a refused need', async () => {
    const unknownMeasure = totalsNeed({
      measures: [{ fn: 'sum', field: newId() }],
      report: true,
    });
    const { ctx, empty } = await load(admin, [unknownMeasure]);
    expect(ctx.totals(unknownMeasure)).toBeNull();
    expect(empty).toEqual({ tooSlow: 0, refused: 1, groupsTruncated: 0 });
  });

  it('counts a truncated totals result', async () => {
    const need = totalsNeed({ groupBy: { field: NAME }, report: true });
    const groups = Array.from({ length: 1_000 }, (_, i) => ({ key: `n${i}`, values: [1] }));
    const store = totalsStore(async () => ({ groups, truncated: true }));
    const { ctx, empty } = await load(admin, [need], { store });
    expect(ctx.totals(need)?.truncated).toBe(true);
    expect(ctx.totals(need)?.groups).toHaveLength(1_000);
    expect(empty).toEqual({ tooSlow: 0, refused: 0, groupsTruncated: 1 });
  });

  it('throws any other error for a report need; a template still prints empty', async () => {
    const store = totalsStore(async () => {
      throw new Error('database gone');
    });
    await expect(load(admin, [totalsNeed({ report: true })], { store })).rejects.toThrow(
      'database gone',
    );
    const template = totalsNeed({});
    const { ctx, empty } = await load(admin, [template], { store });
    expect(ctx.totals(template)).toBeNull();
    expect(empty).toEqual({ tooSlow: 0, refused: 0, groupsTruncated: 0 });
  });

  it('counts a need the guard stopped as too slow', async () => {
    const long = 'abcdefgh'.repeat(2_500);
    for (let i = 0; i < 20; i++) {
      await admin.store.create(DEAL, {
        values: { [NAME]: `Long ${i}`, [STAGE]: 'lead', [TAG]: 'L', [DESCRIPTION]: long },
      });
    }
    await setLiveCount(ws.tenantId, DEAL, GUARD_SLOW_FROM);
    setGuardLimits({ timeLimitMs: 1 });
    try {
      const need = totalsNeed({ filter: costly(DESCRIPTION), report: true });
      const { ctx, empty } = await load(admin, [need]);
      expect(ctx.totals(need)).toBeNull();
      expect(empty).toEqual({ tooSlow: 1, refused: 0, groupsTruncated: 0 });
    } finally {
      resetGuardLimits();
      await setLiveCount(ws.tenantId, DEAL, null);
    }
  }, 60_000);
});

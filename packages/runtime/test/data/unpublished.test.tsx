// The fields only the draft has in a preview (configuration.md §8.3): `config.resolved` marks them
// `unpublished`, the page draws them empty, and no record call of the runtime names one, since the
// record store refuses it. A condition on such a field is answered as if it were empty on every
// record; without a marked field the client is the one given.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedField, ResolvedRecordType } from '@erp/config';
import { type Expr, type ExprNode, evaluate } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { withoutUnpublished } from '../../src/data/unpublished.ts';
import { config, type MountedApp, mountApp, nav, node, page, settle } from '../render/helpers.tsx';
import { type FakeApi, FakeApiError, type Fn, fakeApi, meOf, row } from './helpers.tsx';

const id = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TITLE = id(11);
const STAGE = id(12);
const NEW_TEXT = id(21);
const NEW_DATE = id(22);
const NEW_CHOICE = id(23);
const NEW_MONEY = id(24);
const NEW_NUMBER = id(25);
const NEW = [NEW_TEXT, NEW_DATE, NEW_CHOICE, NEW_MONEY, NEW_NUMBER];
const ROW = id(31);

const field = (fieldId: string, type: ResolvedField['type'], name: string): ResolvedField => ({
  id: fieldId,
  key: `x_${name.toLowerCase().replace(' ', '_')}`,
  typeId: TYPE,
  type,
  name: { en: name },
  order: 1,
  readonly: false,
  ...(type === 'choice' ? { options: [{ id: 'one', label: { en: 'One' } }] } : {}),
  ...(NEW.includes(fieldId) ? { readonly: true, unpublished: true } : {}),
});
const published = [field(TITLE, 'text', 'Title'), field(STAGE, 'choice', 'Stage')];
const typeWith = (fields: ResolvedField[]): ResolvedRecordType => ({
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields,
  access: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
  },
});
const drawn = typeWith([
  ...published,
  field(NEW_TEXT, 'text', 'New text'),
  field(NEW_DATE, 'date', 'New date'),
  field(NEW_CHOICE, 'choice', 'New choice'),
  field(NEW_MONEY, 'money', 'New money'),
  field(NEW_NUMBER, 'number', 'New number'),
]);
const stored: RecordRow = {
  ...row(ROW, { [TITLE]: 'Stored', [STAGE]: 'one' }),
  typeId: TYPE,
};

/** The fake API of one stored record; like the record store, it refuses a field it does not know. */
function strictApi() {
  const fake: FakeApi = fakeApi([stored]);
  const exportCsv: Fn = vi.fn(async () => ({ csv: '', rows: 0, truncated: false }));
  fake.totals.mockImplementation(async (q: { groupBy?: unknown; measures: { fn: string }[] }) => ({
    groups: [
      { key: q.groupBy ? 'one' : null, values: q.measures.map((m) => (m.fn === 'count' ? 7 : 3)) },
    ],
    truncated: false,
  }));
  const calls = {
    list: fake.list,
    totals: fake.totals,
    create: fake.create,
    update: fake.update,
    exportCsv,
  };
  for (const call of Object.values(calls)) {
    const answer = call.getMockImplementation();
    call.mockImplementation(async (input: unknown) => {
      if (NEW.some((x) => JSON.stringify(input).includes(x))) {
        throw new FakeApiError('VALIDATION', { issues: [{ code: 'unknown_field' }] });
      }
      return answer?.(input);
    });
  }
  Object.assign(fake.api.records, { exportCsv });
  return { ...fake, exportCsv };
}

describe('withoutUnpublished', () => {
  it('is the client as given when no field is marked', () => {
    const { api } = strictApi();
    expect(withoutUnpublished(api, [typeWith(published)])).toBe(api);
    expect(withoutUnpublished(api, [])).toBe(api);
  });

  it('asks a condition as if the field were empty on every record', async () => {
    const fake = strictApi();
    const api = withoutUnpublished(fake.api, [drawn]);
    const x = { field: NEW_TEXT };
    const title = { field: TITLE };
    const nodes: ExprNode[] = [
      { op: 'empty', arg: x },
      { op: 'eq', left: x, right: { value: 'Stored' } },
      { op: 'ne', left: x, right: { value: 'Stored' } },
      { op: 'contains', left: title, right: x },
      { op: 'lt', left: { field: NEW_DATE }, right: { value: '2026-01-01' } },
      { op: 'in', left: x, right: [{ value: 'Stored' }] },
      { op: 'in', left: title, right: [x, { value: 'Stored' }] },
      { op: 'in', left: title, right: [x] },
      { op: 'eq', left: title, right: { value: 'Stored' } },
    ];
    const scope = { user: { id: null }, now: '2026-01-01T00:00:00.000Z' };
    const all = nodes.flatMap((n): ExprNode[] => [
      n,
      { op: 'not', arg: n },
      { op: 'and', args: [n, { op: 'eq', left: title, right: { value: 'Stored' } }] },
      { op: 'or', args: [n, { op: 'eq', left: title, right: { value: 'Other' } }] },
    ]);
    for (const root of all) {
      const filter: Expr = { v: 1, root };
      await api.records.list({ typeId: TYPE, filter, sort: [] });
      const sent = fake.list.mock.lastCall?.[0] as { filter: Expr };
      expect(
        evaluate(sent.filter, { type: typeWith(published), row: stored }, scope),
        JSON.stringify(root),
      ).toBe(evaluate(filter, { type: drawn, row: stored }, scope));
    }
  });

  it('leaves the field out of a sort, an export and a save', async () => {
    const fake = strictApi();
    const api = withoutUnpublished(fake.api, [drawn]);
    const sort = [
      { field: NEW_TEXT, dir: 'asc' as const },
      { field: TITLE, dir: 'desc' as const },
    ];
    await api.records.list({ typeId: TYPE, sort, limit: 5 });
    const kept = [{ field: TITLE, dir: 'desc' }];
    expect(fake.list.mock.lastCall?.[0]).toEqual({ typeId: TYPE, sort: kept, limit: 5 });
    await api.records.exportCsv({ typeId: TYPE, sort });
    expect(fake.exportCsv.mock.lastCall?.[0]).toEqual({ typeId: TYPE, sort: kept });
    const values = { [TITLE]: 'New', [NEW_TEXT]: 'Sent' };
    await api.records.create({ id: ROW, typeId: TYPE, values });
    expect(fake.create.mock.lastCall?.[0]).toEqual({
      id: ROW,
      typeId: TYPE,
      values: { [TITLE]: 'New' },
    });
    await api.records.update({ typeId: TYPE, id: ROW, expectedVersion: 1, values });
    expect(fake.update.mock.lastCall?.[0]).toMatchObject({ values: { [TITLE]: 'New' } });
  });

  it('groups and measures as for a field without a value', async () => {
    const fake = strictApi();
    const api = withoutUnpublished(fake.api, [drawn]);
    const measures = [
      { fn: 'count' as const },
      { fn: 'sum' as const, field: NEW_NUMBER },
      { fn: 'avg' as const, field: NEW_NUMBER },
      { fn: 'sum' as const, field: NEW_MONEY },
    ];
    const values = [7, 0, null, []];
    const totals = async (by: object) =>
      (await api.records.totals({ typeId: TYPE, measures, ...by })).groups;
    expect(await totals({})).toEqual([{ key: null, values }]);
    expect(await totals({ groupBy: { field: NEW_CHOICE } })).toEqual([{ key: null, values }]);
    expect(await totals({ groupBy: { field: STAGE }, thenBy: { field: NEW_CHOICE } })).toEqual([
      { key: 'one', key2: null, values },
    ]);
    expect(await totals({ groupBy: { field: NEW_CHOICE }, thenBy: { field: STAGE } })).toEqual([
      { key: null, key2: 'one', values },
    ]);
    expect(fake.totals.mock.lastCall?.[0]).toMatchObject({ groupBy: { field: STAGE } });
    expect(fake.totals.mock.lastCall?.[0]).not.toHaveProperty('thenBy');
  });
});

describe('a page that names fields only the draft has', () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  beforeAll(async () => {
    for (const type of ['list', 'form', 'detail', 'board', 'figure', 'chart', 'calendar']) {
      await registry.get(type)?.component();
    }
  }, 60_000);
  let app: MountedApp | undefined;
  afterEach(async () => {
    await app?.unmount();
    app = undefined;
  });
  async function open(root: BlockNode) {
    const fake = strictApi();
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'calendar.view'] }));
    const cfg: ResolvedConfig = {
      ...config([page('p', 'Page', root)], [nav('i', 'Page', 'p')]),
      recordTypes: [drawn],
    };
    app = await mountApp(cfg, '/p/p', { api: fake.api, registry });
    // The block's chunk is loaded (beforeAll); what suspends on it settles within a few turns.
    for (let i = 0; i < 50 && !app.host.querySelector('[data-block-id]'); i++) await settle();
    return { fake, host: app.host };
  }
  const isNew: Expr = { v: 1, root: { op: 'empty', arg: { field: NEW_TEXT } } };

  it('draws them empty in every standard block, and no call fails', async () => {
    const sections = [{ fields: [TITLE, NEW_TEXT, NEW_CHOICE] }];
    const recordId = { value: ROW };
    const measure = { fn: 'sum', field: NEW_MONEY };
    const blocks: Record<string, Record<string, unknown>> = {
      list: {
        columns: [{ field: TITLE }, { field: NEW_TEXT }, { field: NEW_NUMBER, total: 'sum' }],
        filter: isNew,
        sort: [{ field: NEW_TEXT, dir: 'asc' }],
        pageSize: 10,
        userFilter: true,
      },
      form: { mode: 'edit', recordId, sections },
      detail: { recordId, sections },
      board: {
        columnFieldId: NEW_CHOICE,
        titleFieldId: TITLE,
        cardFieldIds: [NEW_TEXT],
        sumFieldId: NEW_MONEY,
        filter: isNew,
        pageSize: 10,
      },
      figure: { measure, filter: isNew },
      chart: { groupBy: { field: NEW_DATE, period: 'month' }, measure: { fn: 'count' } },
    };
    for (const [type, settings] of Object.entries(blocks)) {
      const { host, fake } = await open(node(type, { typeId: TYPE, ...settings }));
      expect(host.querySelector(`[data-slot="${type}-block"]`), type).not.toBeNull();
      expect(host.querySelector('[role="alert"]')?.textContent ?? '', type).toBe('');
      for (const call of [fake.list, fake.totals]) {
        for (const result of call.mock.settledResults) expect(result.type, type).toBe('fulfilled');
      }
      if (type === 'list') {
        const head = host.querySelector(`th[data-column="${NEW_TEXT}"]`);
        expect(head?.textContent).toBe('New text');
        // No sort is offered on it, and it is among the fields of no filter.
        expect(head?.querySelector('button')).toBeNull();
        expect(host.querySelector(`th[data-column="${TITLE}"] button`)).not.toBeNull();
        const cell = host.querySelector(`tr[data-row-id="${ROW}"] td[data-column="${NEW_TEXT}"]`);
        expect(cell?.querySelector('[data-empty]')).not.toBeNull();
      }
      if (type === 'form') {
        const input = host.querySelector(`[data-field="${NEW_TEXT}"]`);
        expect(input?.querySelector('[data-empty]')).not.toBeNull();
        expect(input?.querySelector('input')).toBeNull();
      }
      if (type === 'detail') {
        expect(host.querySelector(`[data-field="${NEW_TEXT}"] [data-empty]`)).not.toBeNull();
      }
      if (type === 'board') {
        expect(host.querySelector(`[data-card-id="${ROW}"]`)?.hasAttribute('data-draggable')).toBe(
          false,
        );
      }
      await app?.unmount();
      app = undefined;
    }
    const start = { typeId: TYPE, startFieldId: NEW_DATE };
    const { host, fake } = await open(node('calendar', { sources: [start] }));
    expect(host.querySelector('[data-slot="calendar-block"]')).not.toBeNull();
    expect(fake.list).toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent ?? '').toBe('');
    for (const result of fake.list.mock.settledResults) expect(result.type).toBe('fulfilled');
  }, 30_000);
});

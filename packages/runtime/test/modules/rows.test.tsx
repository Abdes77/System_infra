// The reading hook for records and for a view of a module (`packages/blocks/src/rows.ts`; design part
// 60, 4.3) over the real data layer: records from a fake API, the view from the server of `stand-in.ts`.
// One component draws both. The hook alone, over a fake runtime: `packages/blocks/test/rows.test.tsx`
// (blocks import nothing of the runtime).
import {
  type RowsLabel,
  type RowsQuery,
  type RowsSource,
  type RowsState,
  useRows,
} from '@erp/blocks';
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { fakeApi, meOf, row } from '../data/helpers.tsx';
import { refusal, type ViewServer, viewEntry, viewRow, viewServer } from './stand-in.ts';

const catalogue = vi.hoisted(() => ({ entries: [] as unknown[], loads: 0 }));
vi.mock('../../../module-registry/src/catalogue.json', () => {
  catalogue.loads += 1;
  return { default: catalogue.entries };
});

// ---------- the same things, as records and as a view ----------

const TASKS = { typeId: 'task' };
const PEOPLE = { view: 'people.list' };

const field = (id: string, name: string, over: Partial<ResolvedField> = {}): ResolvedField =>
  ({
    id,
    key: id,
    type: 'text',
    name: { en: name },
    readonly: false,
    order: 1,
    ...over,
  }) as ResolvedField;
const STATES = [
  { id: 'open', label: { en: 'Open' } },
  { id: 'done', label: { en: 'Done' } },
];
const typeOf = (...more: ResolvedField[]) =>
  ({
    id: 'task',
    key: 'task',
    fields: [
      field('name', 'Name'),
      field('state', 'State', { type: 'choice', options: STATES }),
      ...more,
    ],
  }) as unknown as ResolvedRecordType;

const VIEW = viewEntry('people.list', {
  columns: {
    name: { type: 'text', labelKey: 'test:name', sort: true, filter: true },
    state: {
      type: 'choice',
      labelKey: 'test:state',
      sort: true,
      filter: true,
      options: [
        { value: 'open', labelKey: 'test:open' },
        { value: 'done', labelKey: 'test:done', tone: 'good' },
      ],
    },
  },
});
/** With a column that can neither be sorted nor filtered by, and one that is kept from some. */
const SALARIES = viewEntry('people.paid', {
  columns: {
    ...VIEW.columns,
    note: { type: 'text', labelKey: 'test:note' },
    salary: { type: 'number', labelKey: 'test:salary', sort: true, filter: true },
  },
});
const PAID = { view: 'people.paid' };
catalogue.entries.push(VIEW, SALARIES, viewEntry('people.seats', { kind: 'one' }));

const TEXTS: Record<string, string> = {
  'test:name': 'Name',
  'test:state': 'State',
  'test:open': 'Open',
  'test:done': 'Done',
};
const THINGS = [
  { id: 'a', values: { name: 'Ada', state: 'open' } },
  { id: 'b', values: { name: 'Bea', state: 'done' } },
  { id: 'c', values: { name: 'Cem', state: 'open' } },
];

// ---------- the one component ----------

let states: RowsState[];
const last = (): RowsState => {
  const state = states.at(-1);
  if (!state) throw new Error('nothing was drawn');
  return state;
};
const textOf = (label: RowsLabel) => ('key' in label ? TEXTS[label.key] : label.text.en);

function Table({ source, query }: { source: RowsSource | null; query?: RowsQuery }) {
  const state = useRows(source, query);
  // What was on screen, not a drawing React threw away.
  useLayoutEffect(() => void states.push(state));
  return (
    <table data-status={state.status} data-more={state.hasMore}>
      <thead>
        <tr>
          {state.columns.map((c) => (
            <th key={c.name} data-type={c.type} data-sort={c.sort} data-filter={c.filter}>
              {textOf(c.label)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {state.rows.map((r) => (
          <tr key={r.id}>
            {state.columns.map(({ name, options }) => {
              const option = options?.find((o) => o.value === r.values[name]);
              return <td key={name}>{option ? textOf(option.label) : String(r.values[name])}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

let server: ViewServer;
let records: ReturnType<typeof fakeApi>;
let recordTypes: ResolvedRecordType[];
let features: string[];
let extra: Partial<RuntimeApi>;
let api: RuntimeApi | undefined;
let host: HTMLElement;
let root: Root;
let errors: ReturnType<typeof vi.spyOn>;
let client: ReturnType<typeof createRuntimeQueryClient>;

async function settle() {
  await act(async () => vi.dynamicImportSettled());
  for (let i = 0; i < 8; i += 1) {
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  }
}
async function draw(source: RowsSource | null, query?: RowsQuery, { modules = true } = {}) {
  // One client for as long as the page is open.
  const opened: RuntimeApi = {
    ...records.api,
    me: { get: async () => ({ ...meOf(), features }) } as unknown as RuntimeApi['me'],
    ...(modules && { call: server.call }),
    ...extra,
  };
  api ??= opened;
  const held = api;
  await act(async () =>
    root.render(
      <RuntimeDataProvider api={held} queryClient={client} recordTypes={recordTypes}>
        <Table source={source} {...(query && { query })} />
      </RuntimeDataProvider>,
    ),
  );
  await settle();
}
const names = () => last().rows.map((r) => r.values.name);
/** What the views were asked, without the empty params. */
const sent = () => server.requests.map(({ input: { params: _params, ...rest } }) => rest);

beforeEach(() => {
  server = viewServer([VIEW, SALARIES], {
    'people.list': THINGS.map(({ id, values }) => viewRow(id, values)),
    'people.paid': THINGS.map(({ id, values }, i) => viewRow(id, { ...values, salary: 9 - i })),
  });
  const all = THINGS.map(({ id, values }) => row(id, values));
  records = fakeApi(all);
  // Page by page, as the record store.
  records.list.mockImplementation(async ({ limit = 25, cursor = '0' }) => {
    const to = Number(cursor) + limit;
    return {
      rows: all.slice(Number(cursor), to),
      nextCursor: to < all.length ? String(to) : null,
    };
  });
  recordTypes = [typeOf()];
  features = ['core'];
  extra = {};
  api = undefined;
  states = [];
  client = createRuntimeQueryClient();
  errors = vi.spyOn(console, 'error');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  // React says here when a component runs other hooks than before.
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

// ---------- the cases ----------

describe('one component', () => {
  it('draws the same table over records and over a view, page by page', async () => {
    const drawn: string[][] = [];
    for (const source of [TASKS, PEOPLE]) {
      await draw(null);
      await draw(source, { pageSize: 2 });
      const first = host.innerHTML;
      expect(names()).toEqual(['Ada', 'Bea']);
      expect(last().hasMore).toBe(true);
      await act(async () => last().loadMore());
      await settle();
      drawn.push([first, host.innerHTML]);
    }
    expect(host.querySelector('tbody')?.textContent).toBe('AdaOpenBeaDoneCemOpen');
    expect(host.querySelector('thead')?.textContent).toBe('NameState');
    expect(drawn[1]).toEqual(drawn[0]);
  });

  it('gives both one shape, with columns of the same types', async () => {
    await draw(TASKS);
    const ofRecords = last();
    expect(ofRecords.rows[0]).toMatchObject({ id: 'a', version: 1, values: { name: 'Ada' } });
    await draw(PEOPLE);
    const ofView = last();
    expect(Object.keys(ofView).toSorted()).toEqual(Object.keys(ofRecords).toSorted());
    const plain = (s: RowsState) => s.columns.map(({ label: _l, options: _o, ...c }) => c);
    expect(plain(ofView)).toEqual(plain(ofRecords));
    expect(ofRecords.columns[1]).toMatchObject({
      label: { text: { en: 'State' } },
      options: [{ value: 'open', label: { text: { en: 'Open' } } }, { value: 'done' }],
    });
    expect(ofView.columns[1]).toMatchObject({
      label: { key: 'test:state' },
      options: [
        { value: 'open', label: { key: 'test:open' } },
        { value: 'done', tone: 'good' },
      ],
    });
  });

  it('is given another source while it is drawn: the one not named asks nothing', async () => {
    await draw(TASKS);
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(server.count()).toBe(0);
    records.list.mockClear();

    await draw(PEOPLE, { filter: eq('name', 'Bea') });
    expect(names()).toEqual(['Bea']);
    expect(records.list).not.toHaveBeenCalled();
    // Neither when everything on screen is read again.
    server.forget();
    await act(async () => void client.refetchQueries({ type: 'active' }));
    await settle();
    expect(server.count()).toBe(1);
    expect(records.list).not.toHaveBeenCalled();

    server.forget();
    await draw(null);
    expect(last()).toMatchObject({ status: 'success', columns: [], rows: [], error: null });
    await draw(TASKS);
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(records.list).toHaveBeenCalled();
    expect(server.count()).toBe(0);
  });

  it('without `modules` reads records as ever, and a view is `unavailable`', async () => {
    await draw(PEOPLE, {}, { modules: false });
    expect(last()).toMatchObject({ status: 'unavailable', columns: [], rows: [], error: null });
    await draw(TASKS, {}, { modules: false });
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(server.count()).toBe(0);
  });

  it.each<[string, RowsSource]>([
    ['a record type this person does not see', { typeId: 'secret' }],
    ['an unknown view', { view: 'people.nothing' }],
    ['a view of one thing', { view: 'people.seats' }],
  ])('%s is `unavailable` and asks nothing', async (_what, source) => {
    await draw(source, { sort: [{ field: 'name', dir: 'asc' }] });
    expect(last()).toMatchObject({ status: 'unavailable', columns: [], rows: [], error: null });
    expect(server.count()).toBe(0);
    expect(records.list).not.toHaveBeenCalled();
  });

  it('gives the same rows, columns and state of a view while nothing changed', async () => {
    await draw(PEOPLE);
    const before = last();
    await draw(PEOPLE);
    expect(last()).toBe(before);
  });

  it('says when a view looked at its first rows only', async () => {
    await draw(PEOPLE);
    expect(last()).not.toHaveProperty('truncated');
    server.answer('people.list', { rows: [], nextCursor: null, hidden: [], truncated: true });
    await act(async () => last().refetch());
    await settle();
    expect(last().truncated).toBe(true);
  });
});

const eq = (name: string, value: string | number): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: name }, right: { value } },
});
const all = (...of: Expr[]): Expr => ({
  v: 1,
  root: { op: 'and', args: of.map((e) => e.root) },
});

describe('an old setting', () => {
  it('of records: a sort or a filter by a field that is gone or only in the draft is left out', async () => {
    recordTypes = [typeOf(field('draft', 'Draft', { unpublished: true }))];
    await draw(TASKS, {
      sort: ['gone', 'draft', 'name', 'createdAt'].map((f) => ({ field: f, dir: 'desc' })),
      filter: all(eq('gone', 'x'), eq('name', 'Ada'), eq('draft', 'x')),
    });
    expect(records.list.mock.calls.map(([input]) => input)).toEqual([
      {
        typeId: 'task',
        sort: [
          { field: 'name', dir: 'desc' },
          { field: 'createdAt', dir: 'desc' },
        ],
        filter: all(eq('name', 'Ada')),
      },
    ]);
    expect(last().status).toBe('success');
    expect(last().columns.at(-1)).toMatchObject({ name: 'draft', sort: false, filter: false });
  });

  it('of a view: what the server would refuse is not sent, and the rows are drawn', async () => {
    await draw(PAID, {
      sort: ['gone', '__proto__', 'note', 'state', 'state', 'name', 'salary'].map((f) => ({
        field: f,
        dir: 'asc',
      })),
      filter: all(eq('gone', 'x'), eq('state', 'open'), eq('note', 'x')),
    });
    expect(sent()).toEqual([
      {
        sort: [
          { column: 'state', dir: 'asc' },
          { column: 'name', dir: 'asc' },
        ],
        filter: all(eq('state', 'open')),
      },
    ]);
    expect(names()).toEqual(['Ada', 'Cem']);
  });

  it('by a column hidden from this person: the rows are drawn by what is left, without an error', async () => {
    server.hide('people.paid', ['salary']);
    await draw(PAID, {
      sort: [
        { field: 'salary', dir: 'asc' },
        { field: 'name', dir: 'desc' },
      ],
      filter: all(eq('salary', 9), eq('state', 'open')),
    });
    expect(names()).toEqual(['Cem', 'Ada']);
    expect(last()).toMatchObject({ status: 'success', error: null, hidden: ['salary'] });
    expect(last().columns.map((c) => c.name)).toEqual(['name', 'state', 'note']);
    expect(sent().at(-1)).toEqual({
      sort: [{ column: 'name', dir: 'desc' }],
      filter: all(eq('state', 'open')),
    });
    expect(states.filter((s) => s.error)).toEqual([]);
    // It is found out once, not at every read.
    server.forget();
    await act(async () => last().refetch());
    await settle();
    expect(server.count()).toBe(1);
    // The right comes back, and with it the column; the question stays as it is until a new drawing.
    server.hide('people.paid', []);
    server.forget();
    await act(async () => last().refetch());
    await settle();
    expect(last().columns.map((c) => c.name)).toContain('salary');
    expect(names()).toEqual(['Cem', 'Ada']);
    expect(server.count()).toBe(1);
  });

  it('that is refused although nothing is hidden is asked without once, not for ever', async () => {
    const wrong = refusal('VALIDATION', { issues: [{ path: 'sort', code: 'unknown_column' }] });
    extra = {
      call: async (procedure, input) => {
        const answer = await server.call(procedure, input);
        if ((input as { sort?: unknown }).sort) throw wrong;
        return answer;
      },
    };
    await draw(PEOPLE, { sort: [{ field: 'name', dir: 'desc' }] });
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(sent()).toEqual([{ sort: [{ column: 'name', dir: 'desc' }] }, {}]);
  });

  it('refused for anything else is the error of the block', async () => {
    server.refuse(
      'people.list',
      refusal('VALIDATION', { issues: [{ path: 'params', code: 'x' }] }),
    );
    await draw(PEOPLE, { sort: [{ field: 'name', dir: 'desc' }] });
    expect(last()).toMatchObject({ status: 'error', rows: [], error: { code: 'VALIDATION' } });
    expect(server.count()).toBe(1);
  });
});

describe('a computed field', () => {
  const computed = { formula: 'x' };
  it('is sorted and filtered by unless it is computed on read; a view asks no plans', async () => {
    const plans = vi.fn(async () => ({
      types: {
        task: {
          computed: { live: { plan: {}, mode: 'read' }, kept: { plan: {}, mode: 'save' } },
          defaults: {},
          showWhen: {},
          rules: [],
        },
      },
    }));
    features = ['core', 'formulas.core'];
    extra = {
      formulas: { plans },
      records: { ...records.api.records, computed: async () => ({}) },
    } as unknown as Partial<RuntimeApi>;
    recordTypes = [
      typeOf(field('live', 'Live', { computed }), field('kept', 'Kept', { computed })),
    ];
    await draw(PEOPLE);
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(plans).not.toHaveBeenCalled();

    await draw(TASKS, {
      sort: [
        { field: 'live', dir: 'asc' },
        { field: 'kept', dir: 'asc' },
      ],
      filter: all(eq('live', 'x'), eq('kept', 'x')),
    });
    expect(plans).toHaveBeenCalledTimes(1);
    expect(records.list.mock.calls.at(-1)?.[0]).toEqual({
      typeId: 'task',
      sort: [{ field: 'kept', dir: 'asc' }],
      filter: all(eq('kept', 'x')),
    });
    expect(last().columns.slice(-2)).toMatchObject([
      { name: 'live', sort: false, filter: false },
      { name: 'kept', sort: true, filter: true },
    ]);
  });
});

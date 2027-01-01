// One reading hook for records and for a view of a module (`src/rows.ts`; design part 60, 4.3), over a
// fake runtime whose two sources hold the same things. What the real data layer sends, keeps and reads
// again for it is tested in `packages/runtime/test/modules/rows.test.tsx`: blocks import no runtime.
import type { ResolvedRecordType } from '@erp/config';
import type { Expr, ExprNode } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { act, useLayoutEffect, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type ModuleRowsQuery,
  type ModuleRowsState,
  type ModulesAccess,
  type RecordsQuery,
  type RowsLabel,
  type RowsSource,
  type RowsState,
  useRows,
  type ViewInfo,
  type ViewRecordsQuery,
} from '../src/index.ts';
import { knownFilter, type RowsQuery } from '../src/known-rows.ts';
import { fakeRuntime } from './contract/helpers.tsx';

// ---------- the same things, as records and as a view ----------

const TASKS = { typeId: 'task' };
const PEOPLE = { view: 'people.list' };
const THINGS = [
  { id: 'a', version: 1, values: { name: 'Ada', state: 'open' } },
  { id: 'b', version: 1, values: { name: 'Bea', state: 'done' } },
  { id: 'c', version: 1, values: { name: 'Cem', state: 'open' } },
];
const TASK = {
  id: 'task',
  key: 'task',
  fields: [
    { id: 'name', key: 'name', type: 'text', name: { en: 'Name' } },
    {
      id: 'state',
      key: 'state',
      type: 'choice',
      name: { en: 'State' },
      options: [
        { id: 'open', label: { en: 'Open' } },
        { id: 'done', label: { en: 'Done' } },
      ],
    },
  ],
} as unknown as ResolvedRecordType;
const VIEW: ViewInfo = {
  name: 'people.list',
  kind: 'rows',
  labelKey: 'test:people',
  title: 'name',
  columns: {
    name: { type: 'text', labelKey: 'test:Name', sort: true, filter: true },
    state: {
      type: 'choice',
      labelKey: 'test:State',
      sort: true,
      filter: true,
      options: [
        { value: 'open', labelKey: 'test:Open' },
        { value: 'done', labelKey: 'test:Done' },
      ],
    },
  },
};

const eq = (name: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field: name },
  right: { value },
});
const and = (...args: ExprNode[]): Expr => ({ v: 1, root: { op: 'and', args } });

// ---------- the fake runtime ----------

/** What was asked of the two sources, one entry per question. */
let asked: { records: RecordsQuery[]; view: ModuleRowsQuery[] };
/** The columns of the view this person may not see. */
let hidden: readonly string[];
const none = () => {};

/** The rows for a filter of `and` and `eq`, sorted and cut, or the column that is not known. */
function answer(
  filter: Expr | undefined,
  sort: readonly { name: string; dir: 'asc' | 'desc' }[],
  size: number,
  knows: (name: string) => boolean,
) {
  const holds = (node: ExprNode, values: Record<string, string>): boolean => {
    if (node.op === 'and') return node.args.every((arg) => holds(arg, values));
    if (node.op !== 'eq' || !('field' in node.left) || !('value' in node.right)) return false;
    if (!knows(node.left.field)) throw new Error('filter');
    return values[node.left.field] === node.right.value;
  };
  try {
    const rows = THINGS.filter(({ values }) => !filter || holds(filter.root, values));
    for (const { name, dir } of sort.toReversed()) {
      if (!knows(name)) throw new Error('sort');
      const sign = dir === 'asc' ? 1 : -1;
      const of = (thing: (typeof THINGS)[number]) => (thing.values as Record<string, string>)[name];
      rows.sort((x, y) => sign * String(of(x)).localeCompare(String(of(y))));
    }
    return { rows: rows.slice(0, size), hasMore: rows.length > size, error: null };
  } catch (error) {
    const path = (error as Error).message;
    const issues = [{ path, code: 'unknown_column' }];
    return { rows: [], hasMore: false, error: { code: 'VALIDATION', message: path, issues } };
  }
}

/** As the runtime: a view of the configuration it does not have is an error and asks nothing. */
function useRecords(query: RecordsQuery | ViewRecordsQuery) {
  const [pages, setPages] = useState(1);
  const text = JSON.stringify(query);
  return useMemo(() => {
    const q = JSON.parse(text) as RecordsQuery | ViewRecordsQuery;
    const base = { loadMore: () => setPages((n) => n + 1), refetch: none };
    if ('viewId' in q) {
      const error = { code: 'NOT_FOUND', message: 'view_unavailable' };
      return { ...base, status: 'error' as const, rows: [], hasMore: false, error };
    }
    asked.records.push(q);
    const sort = (q.sort ?? []).map(({ field, dir }) => ({ name: field, dir }));
    const known = (name: string) => TASK.fields.some((f) => f.id === name);
    const { rows, hasMore, error } = answer(q.filter, sort, pages * (q.limit ?? 25), known);
    const status = error ? ('error' as const) : ('success' as const);
    return { ...base, status, rows: rows as unknown as RecordRow[], hasMore, error };
  }, [text, pages]);
}

/** With other React hooks than `useRecords` has. */
function useViewRows(query: ModuleRowsQuery | null): ModuleRowsState {
  const [pages, setPages] = useState(1);
  const [, again] = useState(0);
  const text = JSON.stringify(query);
  const kept = hidden.join();
  const more = useMemo(() => () => setPages((n) => n + 1), []);
  return useMemo(() => {
    const q = JSON.parse(text) as ModuleRowsQuery | null;
    const base = { loadMore: more, refetch: () => again((n) => n + 1) };
    const gone = kept.split(',').filter(Boolean);
    if (!q)
      return { ...base, status: 'success', rows: [], hidden: [], hasMore: false, error: null };
    if (q.view !== VIEW.name)
      return { ...base, status: 'unavailable', rows: [], hidden: [], hasMore: false, error: null };
    asked.view.push(q);
    const sort = (q.sort ?? []).map(({ column, dir }) => ({ name: column, dir }));
    const known = (name: string) => Object.hasOwn(VIEW.columns, name) && !gone.includes(name);
    const { rows, hasMore, error } = answer(q.filter, sort, pages * (q.pageSize ?? 25), known);
    const status = error ? 'error' : 'success';
    return { ...base, status, rows, hidden: error ? [] : gone, hasMore, error };
  }, [text, pages, kept, more]);
}

const MODULES = {
  view: (name: string) => (name === VIEW.name ? VIEW : null),
  useRows: useViewRows,
} as Partial<ModulesAccess> as ModulesAccess;
const WITHOUT: BlockRuntime = { ...fakeRuntime(['core']), recordTypes: [TASK], useRecords };
const WITH: BlockRuntime = { ...WITHOUT, modules: MODULES };

// ---------- the one component ----------

let states: RowsState[];
const last = (): RowsState => {
  const state = states.at(-1);
  if (!state) throw new Error('nothing was drawn');
  return state;
};
const textOf = (label: RowsLabel | undefined) =>
  label && ('key' in label ? label.key.replace('test:', '') : label.text.en);

function Table({ source, query }: { source: RowsSource | null; query?: RowsQuery }) {
  const state = useRows(source, query);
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
            {state.columns.map(({ name, options }) => (
              <td key={name}>
                {textOf(options?.find((o) => o.value === r.values[name])?.label) ??
                  String(r.values[name])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

let host: HTMLElement;
let root: Root;
let errors: ReturnType<typeof vi.spyOn>;
const draw = (source: RowsSource | null, query?: RowsQuery, runtime = WITH) =>
  act(async () =>
    root.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <Table source={source} {...(query && { query })} />
      </BlockRuntimeContext.Provider>,
    ),
  );
const names = () => last().rows.map((r) => r.values.name);

beforeEach(() => {
  asked = { records: [], view: [] };
  hidden = [];
  states = [];
  errors = vi.spyOn(console, 'error');
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  // React says here when a component runs other hooks than before.
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

// ---------- the cases ----------

describe('one component', () => {
  it('draws the same table over records and over a view, sorted, filtered and page by page', async () => {
    const query: RowsQuery = { sort: [{ field: 'name', dir: 'desc' }], pageSize: 1 };
    const open: RowsQuery = { ...query, filter: and(eq('state', 'open')) };
    const drawn: string[][] = [];
    for (const source of [TASKS, PEOPLE]) {
      const pages: string[] = [];
      await draw(source, open);
      expect(last().hasMore).toBe(true);
      pages.push(host.innerHTML);
      await act(async () => last().loadMore());
      pages.push(host.innerHTML);
      expect(host.querySelector('tbody')?.textContent).toBe('CemOpenAdaOpen');
      expect(host.querySelector('thead')?.textContent).toBe('NameState');
      drawn.push(pages);
      await act(async () => root.unmount());
      root = createRoot(host);
    }
    expect(drawn[1]).toEqual(drawn[0]);
  });

  it('is given another source while it is drawn: the one not named asks nothing', async () => {
    await draw(TASKS);
    expect([asked.records.length, asked.view.length]).toEqual([1, 0]);
    await draw(PEOPLE);
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    expect(last().columns[0]?.label).toEqual({ key: 'test:Name' });
    expect([asked.records.length, asked.view.length]).toEqual([1, 1]);
    await draw(null);
    expect(last()).toMatchObject({ status: 'success', columns: [], rows: [], error: null });
    await draw(TASKS);
    expect(last().columns[0]?.label).toEqual({ text: { en: 'Name' } });
    expect([asked.records.length, asked.view.length]).toEqual([2, 1]);
  });

  it('without `modules` reads records as ever, and a view is `unavailable`', async () => {
    await draw(TASKS, {}, WITHOUT);
    expect(names()).toEqual(['Ada', 'Bea', 'Cem']);
    await draw(PEOPLE, {}, WITHOUT);
    expect(last()).toMatchObject({ status: 'unavailable', columns: [], rows: [], error: null });
    expect(asked.view).toEqual([]);
  });

  it('a type or a view this person does not have is `unavailable`, which is no error', async () => {
    for (const source of [{ typeId: 'secret' }, { view: 'people.nothing' }]) {
      await draw(source);
      expect(last()).toMatchObject({ status: 'unavailable', columns: [], rows: [], error: null });
    }
    expect(asked).toEqual({ records: [], view: [] });
  });
});

describe('an old setting', () => {
  const OLD: RowsQuery = {
    sort: [
      { field: 'gone', dir: 'asc' },
      { field: 'name', dir: 'desc' },
    ],
    filter: and(eq('gone', 'x'), eq('state', 'open')),
  };

  it.each([
    ['records', TASKS],
    ['a view', PEOPLE],
  ])(
    'an unknown sort or filter is left out for %s, and the rows are drawn',
    async (_of, source) => {
      await draw(source, OLD);
      expect(last()).toMatchObject({ status: 'success', error: null });
      expect(names()).toEqual(['Cem', 'Ada']);
      const [question] = 'view' in source ? asked.view : asked.records;
      expect(question?.filter).toEqual(and(eq('state', 'open')));
      expect(question?.sort).toHaveLength(1);
    },
  );

  it('by a column of a view that is hidden from this person draws the rows, never an error', async () => {
    hidden = ['name'];
    await draw(PEOPLE, {
      sort: [{ field: 'name', dir: 'desc' }],
      filter: and(eq('name', 'Ada'), eq('state', 'open')),
    });
    expect(last()).toMatchObject({ status: 'success', hidden: ['name'] });
    expect(last().rows.map((r) => r.id)).toEqual(['a', 'c']);
    expect(last().columns.map((c) => c.name)).toEqual(['state']);
    expect(asked.view.at(-1)).toEqual({ ...PEOPLE, filter: and(eq('state', 'open')) });
    expect(states.filter((s) => s.error)).toEqual([]);
  });
});

describe('knownFilter', () => {
  const takes = (name: string) => name !== 'gone';
  const [good, bad] = [eq('name', 'x'), eq('gone', 'x')];
  const of = (root: Expr['root']) => knownFilter({ v: 1, root }, takes)?.root;

  it('takes whole conditions out of an `and`, however deep, and nothing out of an `or` or a `not`', () => {
    expect(of(good)).toBe(good);
    expect(of(bad)).toBeUndefined();
    expect(of({ op: 'and', args: [bad, { op: 'and', args: [bad, good] }] })).toEqual({
      op: 'and',
      args: [{ op: 'and', args: [good] }],
    });
    expect(of({ op: 'and', args: [bad] })).toBeUndefined();
    expect(of({ op: 'or', args: [good, bad] })).toBeUndefined();
    expect(of({ op: 'not', arg: { op: 'and', args: [good, bad] } })).toBeUndefined();
    expect(of({ op: 'and', args: [good, { op: 'or', args: [good, bad] }] })).toEqual({
      op: 'and',
      args: [good],
    });
    expect(knownFilter(undefined, takes)).toBeUndefined();
  });

  it('finds the column wherever a condition may name it', () => {
    expect(of({ op: 'empty', arg: { field: 'gone' } })).toBeUndefined();
    expect(of({ op: 'eq', left: { value: 1 }, right: { field: 'gone' } })).toBeUndefined();
    expect(
      of({ op: 'in', left: { field: 'name' }, right: [{ value: 1 }, { field: 'gone' }] }),
    ).toBeUndefined();
    // An `and` of nothing is always true: it stays as it is.
    const none: Expr['root'] = { op: 'and', args: [] };
    expect(of(none)).toBe(none);
  });
});

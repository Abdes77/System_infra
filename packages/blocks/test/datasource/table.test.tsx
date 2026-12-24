// The block `datasource.table` on a page: each of its states, the calls it makes, its pages and its
// cells. The runtime is a fake with the semantics of the real one (`packages/runtime/src/data/
// data-sources.ts`): one call per source and values, one per `refetch`, and the last answer kept
// when a later call fails. The same through the real provider is in
// `packages/runtime/test/data/datasource-table.test.tsx`.
import type { BlockNode, ResolvedDataSource } from '@erp/config';
import { act, useEffect, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  DATA_SOURCE_UNAVAILABLE,
  type DataSourceRowsState,
  type PageScope,
  registerStandardBlocks,
} from '../../src';
import { datasourceTableBlock } from '../../src/blocks/datasource.table/definition.ts';
import { datasourceTableSettings } from '../../src/blocks/datasource.table/settings.ts';
import { fakeRuntime, i18n, type Mounted, mount } from '../contract/helpers.tsx';

const id = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SOURCE: ResolvedDataSource = {
  id: id(1),
  key: 'orders',
  name: { en: 'Orders' },
  params: [
    { name: 'city', type: 'text', required: true },
    { name: 'year', type: 'number' },
    { name: 'open', type: 'boolean' },
    { name: 'since', type: 'date' },
  ],
  columns: [
    { key: 'name', name: { en: 'Name' }, type: 'text' },
    { key: 'total', name: { en: 'Total' }, type: 'number' },
    { key: 'paid', name: { en: 'Paid' }, type: 'boolean' },
    { key: 'day', name: { en: 'Day' }, type: 'date' },
    { key: 'at', name: { en: 'At' }, type: 'datetime' },
  ],
};
const PLAIN: ResolvedDataSource = {
  id: id(2),
  key: 'cities',
  name: { en: 'Cities' },
  params: [],
  columns: [{ key: 'name', name: { en: 'Name' }, type: 'text' }],
};

type Rows = DataSourceRowsState['rows'];
type Params = Readonly<Record<string, string | number | boolean | null>>;
interface Answer {
  columns: DataSourceRowsState['columns'];
  rows: Rows;
  truncated: boolean;
  fetchedAt: string;
}
type Call = (dataSourceId: string, params: Params) => Promise<Answer>;

const FETCHED = '2026-12-22T10:00:00.000Z';
const answer = (rows: Rows, over: Partial<Answer> = {}): Answer => ({
  columns: SOURCE.columns,
  rows,
  truncated: false,
  fetchedAt: FETCHED,
  ...over,
});
const many = (n: number): Rows =>
  Array.from({ length: n }, (_, i) => [`Row ${i + 1}`, i + 1, true, null, null]);
const refusal = (code: string, issues?: { path: string; code: string }[]): BlockDataError => ({
  code,
  message: 'server text',
  ...(issues ? { issues } : {}),
});

/** `useRows` as the runtime has it. */
function useFakeRows(call: Call, known: boolean, sourceId: string, params: Params) {
  const key = JSON.stringify([sourceId, Object.entries(params).sort()]);
  type Entry = {
    status: DataSourceRowsState['status'];
    data?: Answer;
    error: BlockDataError | null;
  };
  const PENDING: Entry = { status: 'pending', error: null };
  const [cache, setCache] = useState<Record<string, Entry>>({});
  const entry = cache[key] ?? PENDING;
  const ask = () =>
    call(sourceId, params).then(
      (data) => setCache((c) => ({ ...c, [key]: { status: 'success', data, error: null } })),
      (error: BlockDataError) =>
        setCache((c) => ({ ...c, [key]: { ...c[key], status: 'error', error } })),
    );
  useEffect(() => {
    if (known) void ask();
  }, [key, known]);
  const refetch = () => {
    // Without an answer the state is pending again; with one it stays as it is.
    if (!entry.data) setCache((c) => ({ ...c, [key]: PENDING }));
    void ask();
  };
  if (!known) return DATA_SOURCE_UNAVAILABLE;
  return {
    status: entry.status,
    columns: entry.data?.columns ?? [],
    rows: entry.data?.rows ?? [],
    truncated: entry.data?.truncated ?? false,
    fetchedAt: entry.data?.fetchedAt ?? null,
    error: entry.error,
    refetch,
  };
}

let view: Mounted;
let call: ReturnType<typeof vi.fn<Call>>;
let scope: PageScope['scope'];
let list: ResolvedDataSource[];
const registry = createRegistry();
registerStandardBlocks(registry);

beforeAll(async () => {
  await datasourceTableBlock.component();
});
beforeEach(() => {
  view = mount();
  call = vi.fn<Call>(async () => answer(many(3)));
  scope = { user: { id: id(90) }, now: '2026-12-24T09:30:00.000Z', page: {}, vars: {} };
  list = [SOURCE, PLAIN];
});
afterEach(() => {
  view.unmount();
});

function runtime(): BlockRuntime {
  const sources = list;
  const page: PageScope = {
    pageId: id(91),
    scope,
    recordTypes: [],
    setVariable: () => {},
  };
  return {
    ...fakeRuntime(['core', 'datasources.core']),
    usePageScope: () => page,
    dataSources: {
      list: sources,
      useRows: (sourceId, params) =>
        useFakeRows(
          call,
          sources.some((s) => s.id === sourceId),
          sourceId,
          params,
        ),
    },
  };
}

const SETTINGS = { dataSourceId: SOURCE.id, params: { city: { value: 'Antwerp' } } };
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: id(92), type: 'datasource.table', v: 1, settings }) as BlockNode;

async function show(settings: Record<string, unknown> = SETTINGS): Promise<void> {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime()}>
      <BlockBoundary registry={registry} node={node(settings)} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
}

const q = (selector: string) => view.host.querySelector<HTMLElement>(selector);
const text = (selector: string) => q(selector)?.textContent ?? null;
const slot = (name: string) => text(`[data-slot="datasource-table-${name}"]`);
const alertText = () => text('[role="alert"]');
const heads = () => [...view.host.querySelectorAll('th')].map((th) => th.textContent);
const column = (key: string) =>
  [...view.host.querySelectorAll(`td[data-column="${key}"]`)].map((td) => td.textContent);
const buttons = () => [...view.host.querySelectorAll('button')].map((b) => b.textContent);
const button = (label: string) => {
  const found = [...view.host.querySelectorAll('button')].find((b) => b.textContent === label);
  if (!found) throw new Error(`no button "${label}" among ${buttons().join(', ')}`);
  return found;
};
/** Presses a button the way a person does: it has the focus. */
async function press(label: string): Promise<void> {
  const b = button(label);
  await act(async () => {
    b.focus();
    b.click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
const when = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

describe('settings', () => {
  it('take a source, operands, columns, one of three values of pageSize and a title', () => {
    expect(datasourceTableSettings.parse({ dataSourceId: SOURCE.id })).toEqual({
      dataSourceId: SOURCE.id,
      params: {},
      pageSize: 25,
    });
    const ok = (over: object) =>
      datasourceTableSettings.safeParse({ dataSourceId: SOURCE.id, ...over }).success;
    for (const pageSize of [10, 25, 50]) expect(ok({ pageSize })).toBe(true);
    for (const pageSize of [0, 11, 100, '25']) expect(ok({ pageSize })).toBe(false);
    expect(ok({ params: { city: { var: 'page.city' }, year: { value: 2026 } } })).toBe(true);
    // Outside rows have no record: `field` names nothing.
    expect(ok({ params: { city: { field: 'x' } } })).toBe(false);
    expect(ok({ columns: ['name', 'name'] })).toBe(false);
    expect(ok({ dataSourceId: 'orders' })).toBe(false);
    expect(ok({ dataSourceId: undefined })).toBe(false);
  });

  it('declare no data need, no events and no print: nothing is asked ahead of the block', () => {
    expect(datasourceTableBlock.data).toBeUndefined();
    expect(datasourceTableBlock.events).toBeUndefined();
    expect(datasourceTableBlock.print).toBeUndefined();
    expect(datasourceTableBlock.feature).toBe('datasources.core');
  });
});

describe('states', () => {
  it('loading: skeleton rows and a status, then the table with fetchedAt', async () => {
    let resolve: (a: Answer) => void = () => {};
    call.mockImplementationOnce(() => new Promise<Answer>((r) => (resolve = r)));
    await show();
    expect(q('[data-slot="datasource-table-loading"] [data-slot="skeleton"]')).not.toBeNull();
    expect(slot('status')).toBe('Loading…');
    expect(q('table')).toBeNull();
    // The button is there but does nothing; it is never `disabled`.
    expect(button('Refresh').getAttribute('aria-disabled')).toBe('true');
    expect(button('Refresh').disabled).toBe(false);
    await press('Refresh');
    expect(call).toHaveBeenCalledTimes(1);

    await act(async () => resolve(answer(many(3))));
    expect(slot('loading')).toBeNull();
    expect(slot('status')).toBe(`Fetched at ${when(FETCHED)}`);
    expect(q('[data-slot="datasource-table-status"]')?.getAttribute('role')).toBe('status');
    expect(column('name')).toEqual(['Row 1', 'Row 2', 'Row 3']);
  });

  it('no rows: its own text, still with Refresh and fetchedAt', async () => {
    call.mockResolvedValue(answer([]));
    await show();
    expect(slot('empty')).toBe('The source has no rows.');
    expect(q('table')).toBeNull();
    expect(slot('range')).toBeNull();
    expect(slot('status')).toContain('Fetched at');
    expect(buttons()).toEqual(['Refresh']);
  });

  it('not available: a source that is not in the configuration, without a call', async () => {
    list = [PLAIN];
    await show();
    expect(slot('notice')).toBe('This data is not available to you.');
    expect(buttons()).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])('not available: %s of the server', async (code) => {
    call.mockRejectedValue(refusal(code));
    await show();
    expect(slot('notice')).toBe('This data is not available to you.');
    expect(buttons()).toEqual([]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('not set up: no dataSourceId, as the builder stores a new block', async () => {
    await show({ dataSourceId: '', params: {}, pageSize: 25 });
    expect(slot('notice')).toBe('This table is not set up yet.');
    expect(call).not.toHaveBeenCalled();
  });

  it.each([
    ['no operand', {}],
    ['an empty text', { city: { value: '' } }],
    ['null', { city: { value: null } }],
    ['a page variable without a value', { city: { var: 'page.city' } }],
    ['a variable of no kind', { city: { var: 'constructor' } }],
  ])('not set up: a required parameter with %s, and no call', async (_, params) => {
    await show({ ...SETTINGS, params });
    expect(slot('notice')).toBe('This table is not set up yet.');
    expect(buttons()).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });

  it('not set up: none of the chosen columns is left, and what the server finds missing', async () => {
    await show({ ...SETTINGS, columns: ['gone'] });
    expect(slot('notice')).toBe('This table is not set up yet.');
    expect(call).not.toHaveBeenCalled();

    call.mockRejectedValue(refusal('VALIDATION', [{ path: 'params.city', code: 'param_missing' }]));
    await show();
    expect(alertText()).toBe('This table is not set up yet.');
    expect(buttons()).toEqual([]);
  });

  it.each([
    ['upstream_status'],
    ['upstream_invalid'],
    ['too_large'],
    ['timeout'],
    ['connection_missing'],
    ['connection_disabled'],
    ['some_later_code'],
  ])('the outside service does not answer: %s, with Try again', async (code) => {
    call.mockRejectedValue(refusal('VALIDATION', [{ path: 'dataSource', code }]));
    await show();
    expect(alertText()).toBe('The outside service does not answer.');
    expect(buttons()).toEqual(['Try again']);
    expect(view.host.textContent).not.toContain('server text');
    expect(call).toHaveBeenCalledTimes(1);

    call.mockResolvedValue(answer(many(2)));
    await press('Try again');
    expect(call).toHaveBeenCalledTimes(2);
    expect(alertText()).toBeNull();
    expect(column('name')).toEqual(['Row 1', 'Row 2']);
    // One button all the time: the focus stays on it.
    expect(document.activeElement).toBe(button('Refresh'));
  });

  it('QUOTA_EXCEEDED: the text of the month, without Try again', async () => {
    call.mockRejectedValue(refusal('QUOTA_EXCEEDED'));
    await show();
    expect(alertText()).toBe(i18n.t('limits:quota.datasources.calls_month'));
    expect(alertText()).toMatch(/calls to outside systems are used up/);
    expect(buttons()).toEqual([]);
  });

  it('RATE_LIMITED, a value the server refuses and an unknown code each have a text', async () => {
    call.mockRejectedValue(refusal('RATE_LIMITED'));
    await show();
    expect(alertText()).toMatch(/^Too many requests/);
    expect(buttons()).toEqual(['Try again']);

    call.mockRejectedValue(refusal('VALIDATION', [{ path: 'params.city', code: 'invalid_param' }]));
    await press('Try again');
    expect(alertText()).toBe('The source cannot use a value this table gives it.');
    expect(buttons()).toEqual([]);
    // The button is gone; the focus it had is on the reason.
    expect(document.activeElement).toBe(q('[role="alert"]'));

    call.mockRejectedValue(refusal('SOMETHING_NEW'));
    await show({ ...SETTINGS, params: { city: { value: 'Gent' } } });
    expect(alertText()).toBe('The rows could not be loaded.');
    expect(buttons()).toEqual(['Try again']);
  });
});

describe('calls', () => {
  it('one for a mount, one per Refresh, none for a block drawn again', async () => {
    await show();
    expect(call).toHaveBeenCalledTimes(1);
    await show();
    await show({ ...SETTINGS, title: { en: 'Other title' }, pageSize: 10, columns: ['name'] });
    expect(call).toHaveBeenCalledTimes(1);
    await press('Refresh');
    expect(call).toHaveBeenCalledTimes(2);
    await press('Refresh');
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('one per changed parameter, with the values resolved against the page', async () => {
    scope = {
      ...scope,
      today: '2026-12-24',
      page: { city: 'Gent', open: 'true' },
      vars: { year: '2026' },
    };
    const settings = {
      ...SETTINGS,
      params: {
        city: { var: 'page.city' },
        year: { var: 'vars.year' },
        open: { var: 'page.open' },
        since: { var: 'today' },
        // The source has no such parameter: the server would refuse it.
        old: { value: 'x' },
      },
    };
    await show(settings);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenLastCalledWith(SOURCE.id, {
      city: 'Gent',
      year: 2026,
      open: true,
      since: '2026-12-24',
    });
    scope = { ...scope, page: { ...scope.page, city: 'Luik' } };
    await show(settings);
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.lastCall?.[1]).toMatchObject({ city: 'Luik' });
  });

  it('sends null for an optional parameter without a value', async () => {
    await show();
    expect(call).toHaveBeenCalledWith(SOURCE.id, {
      city: 'Antwerp',
      year: null,
      open: null,
      since: null,
    });
  });

  it.each([
    ['year', 'next year'],
    ['year', '  '],
    ['open', 'maybe'],
    ['since', '2026-02-30'],
  ])('none for a value %s cannot take', async (name, value) => {
    await show({ ...SETTINGS, params: { ...SETTINGS.params, [name]: { value } } });
    expect(slot('notice')).toBe('The source cannot use a value this table gives it.');
    expect(call).not.toHaveBeenCalled();
  });

  it('`now` stays the moment the block was drawn first', async () => {
    const settings = { ...SETTINGS, params: { city: { var: 'now' } } };
    await show(settings);
    scope = { ...scope, now: '2026-12-24T09:31:00.000Z' };
    await show(settings);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.lastCall?.[1]).toMatchObject({ city: '2026-12-24T09:30:00.000Z' });
  });
});

describe('a refresh that fails', () => {
  it('keeps the old rows with the reason above them, and says each failure anew', async () => {
    await show();
    call.mockImplementation(async () => {
      throw refusal('VALIDATION', [{ path: 'dataSource', code: 'timeout' }]);
    });
    await press('Refresh');
    const alert = q('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toBe('The outside service does not answer.');
    expect(column('name')).toEqual(['Row 1', 'Row 2', 'Row 3']);
    expect(slot('status')).toBe(`Fetched at ${when(FETCHED)}`);
    const table = q('table') as HTMLElement;
    expect(alert.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(document.activeElement).toBe(button('Try again'));

    await press('Try again');
    expect(call).toHaveBeenCalledTimes(3);
    expect(q('[role="alert"]')).not.toBe(alert);
    expect(alertText()).toBe('The outside service does not answer.');

    call.mockResolvedValue(answer(many(1), { fetchedAt: '2026-12-22T11:00:00.000Z' }));
    await press('Try again');
    expect(alertText()).toBeNull();
    expect(column('name')).toEqual(['Row 1']);
    expect(slot('status')).toBe(`Fetched at ${when('2026-12-22T11:00:00.000Z')}`);
  });

  it('keeps them when the month is used up, without Try again', async () => {
    await show();
    call.mockRejectedValue(refusal('QUOTA_EXCEEDED'));
    await press('Refresh');
    expect(alertText()).toMatch(/used up/);
    expect(column('name')).toHaveLength(3);
    expect(buttons()).toEqual(['Refresh']);
  });

  it('takes them away when the source is not given to the person any more', async () => {
    await show();
    call.mockRejectedValue(refusal('NOT_FOUND'));
    await press('Refresh');
    expect(slot('notice')).toBe('This data is not available to you.');
    expect(q('table')).toBeNull();
    expect(buttons()).toEqual([]);
    expect(document.activeElement).toBe(q('[data-slot="datasource-table-notice"]'));
  });
});

describe('pages', () => {
  it.each([10, 25, 50])('of a pageSize of %i, over the rows already here', async (pageSize) => {
    call.mockResolvedValue(answer(many(112)));
    await show({ ...SETTINGS, pageSize });
    expect(slot('range')).toBe(`1 to ${pageSize} of 112`);
    expect(column('name')).toHaveLength(pageSize);
    expect(q('nav')?.getAttribute('aria-label')).toBe('Pages of Orders');
    expect(button('Previous').getAttribute('aria-disabled')).toBe('true');

    await press('Next');
    expect(slot('range')).toBe(`${pageSize + 1} to ${2 * pageSize} of 112`);
    expect(column('name')[0]).toBe(`Row ${pageSize + 1}`);
    while (button('Next').getAttribute('aria-disabled') !== 'true') await press('Next');
    const last = Math.floor(111 / pageSize) * pageSize + 1;
    expect(slot('range')).toBe(`${last} to 112 of 112`);
    // At the end the button keeps the focus and does nothing.
    expect(button('Next').disabled).toBe(false);
    expect(document.activeElement).toBe(button('Next'));
    await press('Next');
    expect(slot('range')).toBe(`${last} to 112 of 112`);
    await press('Previous');
    expect(slot('range')).toBe(`${last - pageSize} to ${last - 1} of 112`);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('go back to the first when a parameter or the source changes, also on the way back', async () => {
    call.mockResolvedValue(answer(many(60)));
    await show();
    await press('Next');
    expect(slot('range')).toBe('26 to 50 of 60');
    await show({ ...SETTINGS, params: { city: { value: 'Gent' } } });
    expect(slot('range')).toBe('1 to 25 of 60');
    await show();
    expect(slot('range')).toBe('1 to 25 of 60');
    await press('Next');
    await show({ dataSourceId: PLAIN.id });
    expect(slot('range')).toBe('1 to 25 of 60');
  });

  it('stay within the rows after a refresh with fewer', async () => {
    call.mockResolvedValue(answer(many(60)));
    await show();
    await press('Next');
    await press('Next');
    expect(slot('range')).toBe('51 to 60 of 60');
    call.mockResolvedValue(answer(many(30)));
    await press('Refresh');
    expect(slot('range')).toBe('26 to 30 of 30');
    call.mockResolvedValue(answer(many(3)));
    await press('Refresh');
    expect(slot('range')).toBe('1 to 3 of 3');
    expect(q('nav')).toBeNull();
  });

  it('says so when the answer was truncated', async () => {
    call.mockResolvedValue(answer(many(500), { truncated: true }));
    await show();
    expect(slot('truncated')).toBe('Only the first 500 rows are shown.');
    call.mockResolvedValue(answer(many(500)));
    await press('Refresh');
    expect(slot('truncated')).toBeNull();
  });
});

describe('the table', () => {
  it('is named by the title, else by the source, and its frame can be scrolled by keyboard', async () => {
    await show();
    expect(q('table')?.getAttribute('aria-label')).toBe('Orders');
    await show({ ...SETTINGS, title: { en: 'Open orders' } });
    const table = q('table') as HTMLElement;
    const label = document.getElementById(table.getAttribute('aria-labelledby') ?? '');
    expect(label?.textContent).toBe('Open orders');
    expect(table.closest('section[tabindex="0"]')?.getAttribute('aria-labelledby')).toBe(label?.id);
  });

  it('shows the source’s columns, or only those of `columns` in that order', async () => {
    await show();
    expect(heads()).toEqual(['Name', 'Total', 'Paid', 'Day', 'At']);
    expect(q('th')?.getAttribute('scope')).toBe('col');
    await show({ ...SETTINGS, columns: ['total', 'gone', 'name'] });
    expect(heads()).toEqual(['Total', 'Name']);
    expect(column('total')).toEqual(['1', '2', '3']);
    expect(column('name')).toEqual(['Row 1', 'Row 2', 'Row 3']);
    await show({ ...SETTINGS, columns: [] });
    expect(heads()).toHaveLength(5);
  });

  it('finds a cell by its column’s key, whatever the order of the answer', async () => {
    call.mockResolvedValue({
      ...answer([[7, 'Seven']]),
      columns: [SOURCE.columns[1], SOURCE.columns[0]] as Answer['columns'],
    });
    await show({ ...SETTINGS, columns: ['name', 'total', 'day'] });
    expect(column('name')).toEqual(['Seven']);
    expect(column('total')).toEqual(['7']);
    expect(column('day')).toEqual(['—No value']);
  });

  it('tells two columns of one type apart by their keys', async () => {
    const text = (key: string, name: string) => ({
      key,
      name: { en: name },
      type: 'text' as const,
    });
    const columns = [text('from', 'From'), text('to', 'To')];
    list = [{ ...PLAIN, columns }];
    call.mockResolvedValue(answer([['Gent', 'Luik']], { columns }));
    await show({ dataSourceId: PLAIN.id, columns: ['to', 'from'] });
    expect(heads()).toEqual(['To', 'From']);
    expect(column('to')).toEqual(['Luik']);
    expect(column('from')).toEqual(['Gent']);
  });

  it('formats each type, and shows a value that does not fit its type as its text', async () => {
    const at = '2026-12-22T10:15:00.000Z';
    call.mockResolvedValue(
      answer([
        ['Antwerp', 1234567.5, true, '2026-01-05', at],
        [42, 'twelve', 'yes', '2026-02-30', '7'],
        [false, true, 0, 'soon', 1700000000000],
        [null, null, null, null, null],
        ['', 0, false, '', ''],
      ]),
    );
    await show();
    expect(column('name')).toEqual(['Antwerp', '42', 'false', '—No value', '']);
    expect(column('total')).toEqual(['1,234,567.5', 'twelve', 'true', '—No value', '0']);
    expect(column('paid')).toEqual(['Yes', 'yes', '0', '—No value', 'No']);
    expect(column('day')).toEqual(['Jan 5, 2026', '2026-02-30', 'soon', '—No value', '']);
    expect(column('at')).toEqual([when(at), '7', '1700000000000', '—No value', '']);
  });

  it('keeps the whole of a long text in the cell, wrapped', async () => {
    const long = 'word '.repeat(200).trim();
    call.mockResolvedValue(answer([[long, 1, true, null, null]]));
    await show();
    expect(column('name')).toEqual([long]);
    expect(q('td[data-column="name"] > div')?.className).toMatch(/max-w-80.*break-words/);
  });
});

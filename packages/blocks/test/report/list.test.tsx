// `report.list` on the page (QU10.11, QU10.14): the cells the PDF prints from the same settings and
// rows, names that load, that may not be read and that come with a later page, "Load more" with its
// focus, and every state.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportList } from '../../../print/src/report/list.ts';
import {
  ACME_ID,
  D,
  DEAL,
  DEAL_TYPE,
  GLOBEX,
  LOST,
  OPEN,
  REPORT_TYPES,
  reportCtx,
  SCOPE,
  WON,
} from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type RecordsState,
  registerStandardBlocks,
} from '../../src';
import { data } from '../../src/blocks/report.list/Component.tsx';
import { reportListBlock } from '../../src/blocks/report.list/definition.ts';
import { listSettings } from '../../src/blocks/report.list/settings.ts';
import { reportTimeZone } from '../../src/report/context.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  type Names,
  node,
  printedCells,
  type ReportOptions,
  reportRuntime,
  shownCells,
} from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const say = en.reports.screen;
const NOT_AVAILABLE = en.reports.notAvailable;
const COMPANY = DEAL_TYPE.fields.find((f) => f.id === D.company)?.targetTypeId as string;
/** Fields of the kinds the deal type of the fixtures lacks. */
const X = {
  partners: '60000000-0000-4000-8000-000000000021',
  tags: '60000000-0000-4000-8000-000000000022',
  notes: '60000000-0000-4000-8000-000000000023',
  mail: '60000000-0000-4000-8000-000000000024',
  entity: '60000000-0000-4000-8000-000000000025',
  files: '60000000-0000-4000-8000-000000000026',
  site: '60000000-0000-4000-8000-000000000027',
} as const;
const extra = (id: string, type: string, name: string, more: object = {}) => ({
  ...DEAL_TYPE.fields[0],
  options: undefined,
  id,
  key: `x_${id.slice(-2)}`,
  type,
  name: { en: name },
  ...more,
});
const TYPES = REPORT_TYPES.map((t) =>
  t.id === DEAL
    ? {
        ...t,
        fields: [
          ...t.fields,
          extra(X.partners, 'multiReference', 'Partners', { targetTypeId: COMPANY }),
          extra(X.tags, 'multiChoice', 'Tags', {
            options: [
              { id: OPEN, label: { en: 'Red' } },
              { id: WON, label: { en: 'Blue' } },
            ],
          }),
          extra(X.notes, 'longText', 'Notes'),
          extra(X.mail, 'email', 'Mail'),
          extra(X.entity, 'legalEntity', 'Legal entity'),
          extra(X.files, 'attachment', 'Files'),
          extra(X.site, 'url', 'Website'),
        ],
      }
    : t,
) as typeof REPORT_TYPES;

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await reportListBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(async () => {
  view.unmount();
  document.body.innerHTML = '';
  await i18n.changeLanguage('en');
});

type Settings = Record<string, unknown>;
const base = (more: Settings = {}): Settings => ({
  typeId: DEAL,
  columns: [D.name, D.stage, D.amount],
  ...more,
});
const row = (n: number, values: Record<string, unknown> = {}, more: object = {}) =>
  ({
    id: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    typeId: DEAL,
    version: 1,
    ownerId: 'u1',
    createdAt: '2026-03-04T23:30:00.000Z',
    createdBy: 'u1',
    updatedAt: '2026-03-05T09:15:00.000Z',
    updatedBy: 'u2',
    values: { [D.name]: `Deal ${n}`, ...values },
    ...more,
  }) as unknown as RecordsState['rows'][number];
const page = (rows: RecordsState['rows'], more: Partial<RecordsState> = {}): RecordsState => ({
  status: 'success',
  rows,
  error: null,
  hasMore: false,
  loadMore: () => {},
  refetch: () => {},
  ...more,
});
const gives = (state: RecordsState, more: Partial<ReportOptions> = {}): ReportOptions => ({
  totals: () => {
    throw new Error('a list reads no totals');
  },
  records: () => state,
  recordTypes: TYPES,
  ...more,
});

async function show(settings: Settings, options: ReportOptions) {
  const rt = reportRuntime(options);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node('report.list', settings)} />
    </BlockRuntimeContext.Provider>,
  );
  return rt;
}
const q = (selector: string) => view.host.querySelector(selector);
const state = () => q('[data-slot="report-frame"]')?.getAttribute('data-state');
const button = (name: string) =>
  [...view.host.querySelectorAll('button')].find((b) => b.textContent === name);

const NAMES: Names = {
  labels: { [`${COMPANY}:${ACME_ID}`]: 'Acme B.V.' },
  people: { u1: 'Ann' },
};
/** The page, and the paper's `print` over the same settings, rows and names. */
async function both(settings: Settings, rows: RecordsState['rows'], names = NAMES) {
  await show(settings, gives(page(rows), { names }));
  const printed = reportList.print(
    listSettings.parse(settings),
    reportCtx({
      recordTypes: TYPES,
      scope: SCOPE,
      timeZone: reportTimeZone(),
      labels: names.labels ?? {},
      people: names.people ?? {},
      lists: { [DEAL]: rows },
    }),
    {},
  );
  return { screen: shownCells(view.host), print: printedCells(printed) };
}

describe('the cells of the PDF', () => {
  it('every kind of value, and what has none', async () => {
    const columns = [
      D.name,
      D.stage,
      D.amount,
      D.qty,
      D.closed,
      D.closedAt,
      D.won,
      D.company,
      D.owner,
      X.partners,
      X.notes,
      X.mail,
      X.site,
      'id',
      'createdAt',
      'createdBy',
      'updatedBy',
      'version',
    ];
    const full = row(1, {
      [D.stage]: WON,
      [D.amount]: { amount: 123456, currency: 'EUR' },
      [D.qty]: 1234.5,
      [D.closed]: '2026-03-05',
      [D.closedAt]: '2026-03-05T10:00:00.000Z',
      [D.won]: true,
      [D.company]: ACME_ID,
      [D.owner]: 'u1',
      [X.partners]: [ACME_ID, GLOBEX],
      [X.notes]: 'one\ntwo',
      [X.mail]: 'a@example.test',
      [X.site]: 'https://example.test/a',
    });
    const other = row(2, {
      [D.stage]: LOST,
      [D.amount]: { amount: -500, currency: 'JPY' },
      [D.won]: false,
      [D.company]: GLOBEX,
      [D.owner]: 'u2',
      [X.partners]: [],
    });
    const { screen, print } = await both(base({ columns }), [full, other]);
    expect(screen).toEqual(print);
    const cells = (r: number) => Object.fromEntries(columns.map((c, i) => [c, screen[r]?.[i]]));
    expect(cells(0)).toMatchObject({ [D.name]: 'Name', id: 'Record', updatedBy: 'Updated by' });
    expect(cells(1)).toMatchObject({
      [D.amount]: '€1,234.56',
      [D.company]: 'Acme B.V.',
      [D.owner]: 'Ann',
      [X.partners]: `Acme B.V., ${NOT_AVAILABLE}`,
      createdBy: 'Ann',
      updatedBy: NOT_AVAILABLE,
      version: '1',
    });
    expect(cells(2)).toMatchObject({
      [D.amount]: '-¥500',
      [D.company]: NOT_AVAILABLE,
      [D.owner]: NOT_AVAILABLE,
      [X.partners]: '—',
      [X.notes]: '—',
    });
    expect(view.host.innerHTML).not.toContain(GLOBEX);
  });

  it('money shows its own amount only, and an address is a link', async () => {
    await both(base({ columns: [D.amount, X.mail] }), [
      row(1, { [D.amount]: { amount: 100, currency: 'USD' }, [X.mail]: 'a@example.test' }),
    ]);
    expect(shownCells(view.host)[1]).toEqual(['$1.00', 'a@example.test']);
    expect(q('a')?.getAttribute('href')).toBe('mailto:a@example.test');
    expect(q('td')?.className).toMatch(/\btext-end\b/);
  });

  it('several choices are drawn as marks with the words of the file', async () => {
    const { print } = await both(base({ columns: [X.tags] }), [row(1, { [X.tags]: [OPEN, WON] })]);
    const marks = [...view.host.querySelectorAll('td [data-slot="field-value"] > span')];
    expect(marks.map((m) => m.textContent)).toEqual(print[1]?.[0]?.split(', '));
  });

  it('files are counted, in the words of the catalog', async () => {
    const rows = [row(1, { [X.files]: ['f1', 'f2'] }), row(2, { [X.files]: ['f1'] }), row(3)];
    await show(base({ columns: [X.files] }), gives(page(rows)));
    expect(shownCells(view.host).slice(1)).toEqual([['2 files'], ['1 file'], ['—']]);
  });

  it('a company by its name, as the file', async () => {
    const id = '0190a2c4-0000-7000-8000-00000000ab01';
    const rows = [row(1, { [X.entity]: id.toUpperCase() }), row(2, { [X.entity]: 'gone' })];
    const money = {
      status: 'ready',
      context: { entities: [{ id, name: 'Vanyre Ltd' }] },
      rates: null,
    } as unknown as NonNullable<ReportOptions['money']>;
    await show(base({ columns: [X.entity] }), gives(page(rows), { money }));
    expect(shownCells(view.host).slice(1)).toEqual([['Vanyre Ltd'], [en.money.unknownEntity]]);
  });

  it.each(['en', 'ar-XB'])('headings, caption and frame in %s', async (lang) => {
    await i18n.changeLanguage(lang);
    await show(base({ title: { en: 'Open deals' } }), gives(page([row(1)])));
    expect(q('h2')?.textContent).toBe('Open deals');
    expect(q('caption')?.textContent).toBe('Open deals');
    const region = q('[data-slot="report-table"]');
    expect(region?.getAttribute('aria-label')).toBe('Open deals');
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(view.host.querySelectorAll('th[scope="col"]')).toHaveLength(3);
    expect(view.host.innerHTML).not.toMatch(/\b(text|m[lr]|p[lr])-(left|right)\b/);
  });

  it('without a title it is named by its type', async () => {
    await show(base(), gives(page([row(1)])));
    expect(q('h2')).toBeNull();
    expect(q('caption')?.textContent).toBe('Deals');
  });
});

describe('names on their way', () => {
  const settings = base({ columns: [D.name, D.company, D.owner] });
  const rows = [row(1, { [D.company]: ACME_ID, [D.owner]: 'u1' }), row(2)];

  it('a skeleton in the cell, not "Not available"; the rest of the row is there', async () => {
    const rt = await show(settings, gives(page(rows), { names: { status: 'pending' } }));
    expect(state()).toBe('ready');
    expect(view.host.querySelectorAll('td [data-slot="skeleton"]')).toHaveLength(2);
    expect(view.host.textContent).not.toContain(NOT_AVAILABLE);
    expect(shownCells(view.host)).toEqual([
      ['Name', 'Company', 'Owner'],
      ['Deal 1', say.loading, say.loading],
      ['Deal 2', '—', '—'],
    ]);
    // One of the two is here.
    await rt.answer({ names: { people: { u1: 'Ann' }, status: 'pending' } });
    expect(shownCells(view.host)[1]).toEqual(['Deal 1', say.loading, 'Ann']);
    await rt.answer({ names: { people: { u1: 'Ann' } } });
    expect(shownCells(view.host)[1]).toEqual(['Deal 1', NOT_AVAILABLE, 'Ann']);
    expect(q('td [data-slot="skeleton"]')).toBeNull();
  });
});

describe('"Load more"', () => {
  const settings = base({ columns: [D.name, D.company], limit: 2 });
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((n) => row(n, { [D.company]: ACME_ID }));
  const rows = [a, b, c, d, e] as RecordsState['rows'];

  it('adds a page, keeps the rows that stand, the focus and the scroll', async () => {
    const loadMore = vi.fn();
    const more = { hasMore: true, loadMore };
    const rt = await show(settings, gives(page(rows.slice(0, 2), more), { names: NAMES }));
    const table = q('table');
    const first = q('tbody tr');
    const press = button(en.records.list.loadMore);
    press?.focus();
    await act(async () => press?.click());
    expect(loadMore).toHaveBeenCalledTimes(1);
    const live = () => [...view.host.querySelectorAll('[role="status"]')].at(-1)?.textContent;
    expect(live()).toBe(say.loading);
    await rt.answer({ records: () => page(rows.slice(0, 4), more) });
    expect(live()).toBe('');
    expect(shownCells(view.host)).toHaveLength(5);
    expect(q('table')).toBe(table);
    expect(q('tbody tr')).toBe(first);
    expect(document.activeElement).toBe(press);
    // Each page asks for its own names.
    expect(rt.useLabels.mock.calls.every(([, ids]) => ids.length <= 2)).toBe(true);

    // The last page takes the button away: the focus goes to the rows.
    await act(async () => press?.click());
    await rt.answer({ records: () => page(rows) });
    expect(button(en.records.list.loadMore)).toBeUndefined();
    expect(document.activeElement).toBe(q('[data-slot="report-table"]'));
  });

  it('a focus that is elsewhere stays there', async () => {
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    const rt = await show(settings, gives(page(rows.slice(0, 2), { hasMore: true })));
    await act(async () => button(en.records.list.loadMore)?.click());
    elsewhere.focus();
    await rt.answer({ records: () => page(rows.slice(0, 3)) });
    expect(document.activeElement).toBe(elsewhere);
  });

  it('a page that fails is said, in the words of the catalog', async () => {
    const rt = await show(settings, gives(page(rows.slice(0, 2), { hasMore: true })));
    await act(async () => button(en.records.list.loadMore)?.click());
    const error = { code: 'QUERY_LIMIT', message: 'server words', issues: [] };
    await rt.answer({ records: () => page(rows.slice(0, 2), { status: 'error', error }) });
    expect(q('[role="alert"]')?.textContent).toBe(say.error.tooSlow);
    expect(view.host.textContent).not.toContain('server words');
  });
});

describe('what is asked', () => {
  const settings = base({
    range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
    filter: { v: 1, root: { op: 'eq', left: { field: D.name }, right: { var: 'vars.gone' } } },
    sort: [
      { field: D.margin, dir: 'asc' },
      { field: 'createdAt', dir: 'desc' },
    ],
  });
  const env = { timeZone: reportTimeZone() };

  it('the condition of the file with the values of the page, and the same read ahead', async () => {
    const rt = await show(settings, gives(page([row(1)])));
    const [asked] = rt.useRecords.mock.calls[0] ?? [];
    expect(asked).toEqual({
      typeId: DEAL,
      limit: 100,
      // A sort by a field the person does not see is left out.
      sort: [{ field: 'createdAt', dir: 'desc' }],
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            // A variable the page does not declare is left to the store, where it reads as empty.
            { op: 'eq', left: { field: D.name }, right: { var: 'vars.gone' } },
            { op: 'gte', left: { field: D.closed }, right: { value: '2026-03-01' } },
            { op: 'lt', left: { field: D.closed }, right: { value: '2026-04-01' } },
          ],
        },
      },
    });
    expect(data(listSettings.parse(settings), SCOPE, TYPES, undefined, env)).toEqual([
      { source: 'records', kind: 'list', ...asked },
    ]);
    expect(data(listSettings.parse(settings), SCOPE)).toEqual([]);
  });

  it('at most the 200 rows the store gives at once', async () => {
    const rt = await show(base({ limit: 1000 }), gives(page([row(1)])));
    expect(rt.useRecords.mock.calls[0]?.[0]).toEqual({ typeId: DEAL, limit: 200 });
  });
});

describe('the states', () => {
  it('loading, empty and ready', async () => {
    const rt = await show(base(), gives(page([], { status: 'pending' })));
    expect(state()).toBe('loading');
    expect(q('[role="status"]')?.textContent).toBe(say.loading);
    expect(q('table')).toBeNull();
    await rt.answer({ records: () => page([]) });
    expect(state()).toBe('empty');
    expect(q('[role="status"]')?.textContent).toBe(say.empty);
    expect(q('table')).toBeNull();
    await rt.answer({ records: () => page([row(1)]) });
    expect(state()).toBe('ready');
  });

  it('an error in words of the catalog, with "Try again" and no rows', async () => {
    const refetch = vi.fn();
    const error = { code: 'SERVICE_UNAVAILABLE', message: 'server words' };
    await show(base(), gives(page([row(1)], { status: 'error', error, refetch })));
    expect(state()).toBe('error');
    expect(q('[role="alert"]')?.textContent).toBe(say.error.unreachable);
    expect(q('table')).toBeNull();
    await act(async () => button(say.tryAgain)?.click());
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('"Try again" after a later page failed says "Loading" until the answer is here', async () => {
    let settle = () => {};
    const refetch = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    const error = { code: 'SERVICE_UNAVAILABLE', message: 'server words' };
    const rt = await show(base(), gives(page([row(1)], { status: 'error', error, refetch })));
    await act(async () => button(say.tryAgain)?.click());
    expect(state()).toBe('loading');
    expect(q('[role="status"]')?.textContent).toBe(say.loading);
    expect(q('[role="alert"]')).toBeNull();
    expect(button(say.tryAgain)).toBeUndefined();
    await rt.answer({ records: () => page([row(1), row(2)]) });
    await act(async () => settle());
    expect(state()).toBe('ready');
    expect(view.host.querySelectorAll('tbody tr')).toHaveLength(2);
  });
});

describe('a type or a field the person does not see', () => {
  const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: D.margin } } } };
  it.each([
    ['the type', base({ typeId: '50000000-0000-4000-8000-0000000000ff' })],
    ['every column', base({ columns: [D.margin] })],
    ['the range', base({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } })],
    ['a range over no date', base({ range: { fieldId: D.name, fromVar: 'from', toVar: 'to' } })],
    ['the filter', base({ filter })],
  ])('%s: nothing is drawn, asked or said', async (_, settings) => {
    const rt = await show(
      { ...settings, title: { en: 'Margins' } },
      gives(page([row(1)]), { building: true }),
    );
    expect(view.host.textContent).toBe('');
    expect(q('[data-slot]')).toBeNull();
    expect(rt.useRecords).not.toHaveBeenCalled();
  });

  it('one column: it is left out, without a word', async () => {
    await show(
      base({ columns: [D.name, D.margin] }),
      gives(page([row(1, { [D.margin]: 'secret' })])),
    );
    expect(shownCells(view.host)).toEqual([['Name'], ['Deal 1']]);
    expect(view.host.innerHTML).not.toMatch(new RegExp(`secret|${D.margin}`));
  });
});

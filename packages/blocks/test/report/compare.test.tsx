// `report.compare` on the page (QU10.10, QU10.14): the figures of the PDF, the change as one
// sentence with its direction in words, the two earlier periods, every state, and what a person who
// does not see a field is shown (nothing).
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportCompare } from '../../../print/src/report/compare.ts';
import { D, DEAL, SCOPE } from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type TotalsQuery,
  type TotalsState,
} from '../../src';
import { reportCompareBlock } from '../../src/blocks/report.compare/definition.ts';
import { data } from '../../src/blocks/report.compare/query.ts';
import { compareSettings } from '../../src/blocks/report.compare/settings.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  failed,
  node,
  PENDING,
  paper,
  type ReportOptions,
  ready,
  reportRuntime,
} from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const say = en.reports.screen;

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await reportCompareBlock.component();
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
/** A read need without what only says which read it is. */
const queryOf = (need: object) =>
  Object.fromEntries(Object.entries(need).filter(([key]) => key !== 'source' && key !== 'kind'));
const base = (more: Settings = {}): Settings => ({
  typeId: DEAL,
  dateFieldId: D.closed,
  fromVar: 'from',
  toVar: 'to',
  measure: { fn: 'count' },
  compareWith: 'previousPeriod',
  label: { en: 'Deals' },
  ...more,
});
const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });
const scopeOf = (from: string | null, to: string | null) => ({ ...SCOPE, vars: { from, to } });

/** `now` for the period of the page's variables (which starts at `from`), `before` for the other. */
const values =
  (now: unknown, before: unknown, more: Partial<TotalsState> = {}, from = '2026-03-01') =>
  (query: TotalsQuery): TotalsState => {
    const current = JSON.stringify(query.filter).includes(
      `"gte","left":{"field":"${D.closed}"},"right":{"value":"${from}"}`,
    );
    const value = current ? now : before;
    return ready([{ key: null, values: [value as never] }], more);
  };

async function show(settings: Settings, options: ReportOptions) {
  const rt = reportRuntime(options);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node('report.compare', settings)} />
    </BlockRuntimeContext.Provider>,
  );
  return rt;
}
const q = (selector: string) => view.host.querySelector(selector);
const state = () => q('[data-slot="report-frame"]')?.getAttribute('data-state');
const figures = () =>
  [...view.host.querySelectorAll('[data-slot="report-figure"] bdi')].map((n) => n.textContent);
const sentences = () =>
  [...view.host.querySelectorAll('[data-slot="report-change"]')].map((n) => n.textContent);
const signs = () =>
  [...view.host.querySelectorAll('[data-slot="report-change"]')].map(
    (n) =>
      n
        .querySelector('svg')
        ?.getAttribute('class')
        ?.match(/lucide-(arrow-up|arrow-down|minus)/)?.[1],
  );
/** The printed rows of the same settings and answers: value, earlier, change, per cent. */
function printedRows(settings: Settings, options: ReportOptions) {
  const doc = reportCompare.print(compareSettings.parse(settings), paper(options), {});
  const kv = doc?.kind === 'stack' ? doc.children.find((n) => n.kind === 'keyValues') : null;
  if (kv?.kind !== 'keyValues') throw new Error('nothing printed');
  return kv.rows.map((r) => r.value);
}

describe('the figure and its change', () => {
  it.each([
    ['a rise', 162, 150, 'Up 12 (8%) from 150', 'arrow-up', 'text-primary'],
    ['a fall', 120, 150, 'Down 30 (20%) from 150', 'arrow-down', 'text-destructive'],
    ['no change', 150, 150, 'No change from 150', 'minus', 'text-muted-foreground'],
    ['from zero', 12, 0, 'Up 12 from 0', 'arrow-up', 'text-primary'],
  ])('%s', async (_, now, before, sentence, sign, colour) => {
    const options = { totals: values(now, before) };
    await show(base(), options);
    expect(figures()).toEqual([String(now)]);
    expect(sentences()).toEqual([sentence]);
    expect(signs()).toEqual([sign]);
    const line = q('[data-slot="report-change"]');
    expect(line?.className).toContain(colour);
    expect(line?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // The sentence is one text for a reader.
    expect(line?.querySelector('span')?.childNodes).toHaveLength(1);
    // The same figures as the paper.
    const [value, earlier, change, percent] = printedRows(base(), options);
    expect(value).toBe(figures()[0]);
    expect(sentence).toContain(`from ${earlier}`);
    expect(sentence.startsWith(change as string)).toBe(true);
    if (sentence.includes('%')) expect(percent).toContain(sentence.match(/\((.*)\)/)?.[1]);
  });

  it('no earlier value: a dash and no per cent', async () => {
    const settings = base({ measure: { fn: 'avg', field: D.qty } });
    const options = { totals: values(4, null) };
    await show(settings, options);
    expect(figures()).toEqual(['4']);
    expect(sentences()).toEqual(['Earlier value: —']);
    expect(signs()).toEqual([undefined]);
    expect(printedRows(settings, options)).toEqual(['4', '—', '—', '—']);
  });

  it('money in two currencies: a figure and a sentence for each, never converted', async () => {
    const settings = base({ measure: { fn: 'sum', field: D.amount } });
    const options = { totals: values([eur(2000), usd(500)], [eur(1000)]) };
    await show(settings, options);
    expect(figures()).toEqual(['€20.00', '$5.00']);
    expect(sentences()).toEqual(['Up €10.00 (100%) from €10.00', 'Up $5.00 from $0.00']);
    expect(printedRows(settings, options).slice(0, 2)).toEqual(['€20.00\n$5.00', '€10.00\n$0.00']);
  });

  it('an average of money with no records before: a dash, no change and no per cent', async () => {
    const settings = base({ measure: { fn: 'avg', field: D.amount } });
    const options = { totals: values([eur(2000)], []) };
    await show(settings, options);
    expect(figures()).toEqual(['€20.00']);
    expect(sentences()).toEqual(['Earlier value: —']);
    expect(signs()).toEqual([undefined]);
    expect(printedRows(settings, options)).toEqual(['€20.00', '—', '—', '—']);
  });

  it('a count that stopped at the cap reads "10,000+", and nothing is compared with it', async () => {
    const totals = (query: TotalsQuery): TotalsState => {
      const state = values(10000, 150)(query);
      return state.groups[0]?.values[0] === 10000 ? { ...state, capped: true } : state;
    };
    await show(base(), { totals });
    expect(figures()).toEqual(['10,000+']);
    expect(sentences()).toEqual(['Earlier value: 150']);
  });

  it('keeps the label and says "Figures as of" for stored totals', async () => {
    await show(base(), {
      totals: values(2, 1, { computedAt: '2026-03-05T10:30:00.000Z' }),
    });
    expect(q('[data-slot="report-figure"] p')?.textContent).toBe('Deals');
    expect(q('[data-slot="report-as-of"]')).not.toBeNull();
  });
});

describe('the earlier period', () => {
  const asked = (rt: ReturnType<typeof reportRuntime>) =>
    [...new Set(rt.useTotals.mock.calls.map(([query]) => JSON.stringify(query)))].map(
      (text) => [...text.matchAll(/"value":"(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]) as string[],
    );

  it.each([
    ['previousPeriod', '2028-03-01', '2028-03-31', ['2028-01-30', '2028-03-01']],
    ['previousYear', '2028-03-01', '2028-03-31', ['2027-03-01', '2027-04-01']],
    // 29 February has no day a year before: the 28th.
    ['previousYear', '2028-02-29', '2028-02-29', ['2027-02-28', '2027-03-01']],
    ['previousPeriod', '2028-02-29', '2028-02-29', ['2028-02-28', '2028-02-29']],
  ])('%s of %s to %s', async (compareWith, from, to, earlier) => {
    const rt = await show(base({ compareWith }), {
      totals: values(1, 1, {}, from),
      scope: scopeOf(from, to),
    });
    expect(asked(rt)).toHaveLength(2);
    expect(asked(rt)[1]).toEqual(earlier);
  });

  it('is read ahead by the same two queries', async () => {
    const rt = await show(base(), { totals: values(1, 1) });
    const read = data(
      compareSettings.parse(base()),
      SCOPE,
      paper({ totals: values(1, 1) }).recordTypes,
      undefined,
      {
        timeZone: 'UTC',
      },
    );
    expect(read.map((need) => JSON.stringify(queryOf(need)))).toEqual([
      ...new Set(rt.useTotals.mock.calls.map(([query]) => JSON.stringify(query))),
    ]);
  });
});

describe('the states', () => {
  it.each([
    [null, '2026-03-31'],
    ['2026-03-01', null],
    ['2026-03-31', '2026-03-01'],
  ])(
    'without both dates in order (%s, %s): choose a period, and nothing is asked',
    async (a, b) => {
      const rt = await show(base(), { totals: values(1, 1), scope: scopeOf(a, b) });
      expect(state()).toBe('empty');
      expect(q('[role="status"]')?.textContent).toBe(say.compare.choosePeriod);
      expect(q('h2')?.textContent).toBe('Deals');
      expect(rt.useTotals).not.toHaveBeenCalled();
    },
  );

  it('loading, then the figure', async () => {
    const rt = await show(base(), { totals: () => PENDING });
    expect(state()).toBe('loading');
    expect(q('[role="status"]')?.textContent).toBe(say.loading);
    expect(q('[data-slot="report-figure"]')).toBeNull();
    await rt.answer({ totals: values(2, 1) });
    expect(state()).toBe('ready');
  });

  it('empty', async () => {
    await show(base({ measure: { fn: 'avg', field: D.qty } }), { totals: values(null, null) });
    expect(state()).toBe('empty');
    expect(q('[role="status"]')?.textContent).toBe(say.empty);
  });

  it('an error in words of the catalog, with "Try again" and no figure', async () => {
    const refetch = vi.fn(async () => {});
    await show(base(), { totals: () => failed('SERVICE_UNAVAILABLE', undefined, { refetch }) });
    expect(state()).toBe('error');
    expect(q('[role="alert"]')?.textContent).toBe(say.error.unreachable);
    expect(view.host.textContent).not.toContain('server words');
    const retry = [...view.host.querySelectorAll('button')].find(
      (b) => b.textContent === say.tryAgain,
    );
    await act(async () => retry?.click());
    expect(refetch).toHaveBeenCalled();
  });

  it('right to left: the words and the figure as they are', async () => {
    await i18n.changeLanguage('ar-XB');
    await show(base(), { totals: values(162, 150) });
    expect(figures()).toEqual(['162']);
    expect(sentences()).toHaveLength(1);
    expect(signs()).toEqual(['arrow-up']);
  });
});

describe('a type or a field the person does not see', () => {
  const filter = {
    v: 1,
    root: { op: 'not', arg: { op: 'empty', arg: { field: D.margin } } },
  };
  it.each([
    ['the type', base({ typeId: '50000000-0000-4000-8000-0000000000ff' })],
    ['the date field', base({ dateFieldId: D.margin })],
    ['a date field that is none', base({ dateFieldId: D.qty })],
    ['the measure', base({ measure: { fn: 'sum', field: D.margin } })],
    ['the filter', base({ filter })],
  ])('%s: nothing is drawn, asked or said', async (_, settings) => {
    const rt = await show(settings, { totals: values(1, 1), building: true });
    expect(view.host.textContent).toBe('');
    expect(q('[data-slot]')).toBeNull();
    expect(rt.useTotals).not.toHaveBeenCalled();
  });
});

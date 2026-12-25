// The setting `convertMoney` of `figure`, `chart`, `board` and `list` (autobuild/SPEC.md QU06.7):
// what each block asks the totals call, and what it shows of a converted answer.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  type MoneyState,
  registerStandardBlocks,
  settingsJsonSchema,
  type TotalsConversion,
  type TotalsQuery,
  type TotalsState,
} from '../../src';
import { boardBlock } from '../../src/blocks/board/definition.ts';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { figureBlock } from '../../src/blocks/figure/definition.ts';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { conversionSummary, splitConverted } from '../../src/fields/convertedTotal.ts';
import { formatDate, formatMoney } from '../../src/fields/format.ts';
import { boardRuntime } from '../board/helpers.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { PRICE, STATUS, TITLE, TYPE, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000b1';
const BLOCKS = {
  figure: figureBlock,
  chart: chartBlock,
  board: boardBlock,
  list: listBlock,
} as const;
type Kind = keyof typeof BLOCKS;
const KINDS = Object.keys(BLOCKS) as Kind[];

const SETTINGS: Record<Kind, Record<string, unknown>> = {
  figure: { typeId: TYPE, measure: { fn: 'sum', field: PRICE } },
  chart: { typeId: TYPE, groupBy: { field: STATUS }, measure: { fn: 'sum', field: PRICE } },
  board: { typeId: TYPE, columnFieldId: STATUS, titleFieldId: TITLE, sumFieldId: PRICE },
  list: { typeId: TYPE, columns: [{ field: TITLE }, { field: PRICE, total: 'sum' }] },
};

const sek = { currency: 'SEK', amount: 123400 };
const gbp = { currency: 'GBP', amount: 7700 };
const eur = { currency: 'EUR', amount: 100 };
const rate = { rate: '11.25', day: '2026-12-23', source: 'ecb' as const, stale: false };

const conversion = (more: Partial<TotalsConversion> = {}): TotalsConversion => ({
  currency: 'SEK',
  day: '2026-12-24',
  rateType: 'spot',
  rates: { EUR: rate },
  missing: [],
  ...more,
});

/** Grouped blocks get one group per option; the others one group. */
function answer(kind: Kind, money: { currency: string; amount: number }[][], c?: TotalsConversion) {
  const grouped = kind === 'chart' || kind === 'board';
  const keys = grouped ? ['open', 'closed'] : [null];
  return {
    status: 'success' as const,
    truncated: false,
    error: null,
    groups: keys.map((key, i) => ({ key, values: [money[i] ?? []] })),
    ...(c ? { conversion: c } : {}),
  } satisfies TotalsState;
}

const context = (defaultEntityId: string | null): MoneyState => ({
  status: 'ready',
  rates: null,
  context: { entities: [], defaultEntityId, baseCurrency: 'SEK', currencies: ['SEK'] },
});

interface Options {
  convertMoney?: boolean;
  feature?: boolean;
  /** Settings beside those of `SETTINGS`. */
  more?: Record<string, unknown>;
  money?: MoneyState;
  /** The answer to a query with and without `convert`. */
  totals?: (query: TotalsQuery) => TotalsState;
}

let view: Mounted;
beforeAll(async () => {
  for (const def of Object.values(BLOCKS)) await def.component();
});
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());

async function show(kind: Kind, options: Options = {}) {
  const rt = boardRuntime();
  const queries: TotalsQuery[] = [];
  const useMoney = vi.fn(() => options.money ?? context('e1'));
  const totals =
    options.totals ?? (() => answer(kind, [[{ currency: 'EUR', amount: 100 }]]) as TotalsState);
  const runtime = {
    ...rt.runtime,
    hasMoneyRates: options.feature ?? true,
    useMoney,
    useTotals: (query: TotalsQuery) => {
      queries.push(query);
      return totals(query);
    },
  };
  const settings = {
    ...SETTINGS[kind],
    ...options.more,
    ...(options.convertMoney === undefined ? {} : { convertMoney: options.convertMoney }),
  };
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        registry={registry}
        node={{ id: ID, type: kind, v: 1, settings } as BlockNode}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
  const one = (slot: string) => view.host.querySelector(`[data-slot="${slot}"]`);
  return {
    queries,
    useMoney,
    one,
    text: () => view.host.textContent ?? '',
    /** The queries without repeats (a block renders more than once). */
    asked: () => [...new Set(queries.map((q) => JSON.stringify(q)))].map((q) => JSON.parse(q)),
  };
}

/** Where each block shows the total of its first group. */
const TOTAL: Record<Kind, string> = {
  figure: '[data-slot="figure-block"]',
  chart: '[data-slot="chart-table"] tbody tr:first-child td',
  board: '[data-slot="board-column"][data-column-id="open"] [data-slot="board-column-total"]',
  list: `[data-slot="list-totals"] [data-column="${PRICE}"]`,
};
const total = (kind: Kind) => view.host.querySelector(TOTAL[kind])?.textContent ?? '';
const money = (m: { currency: string; amount: number }) => formatMoney(m, 'en');

describe.each(KINDS)('%s with convertMoney', (kind) => {
  const mixed = [[eur, gbp], [eur]];
  const plain = () => answer(kind, mixed) as TotalsState;

  it('off: the query, the picture and no money call, as without the setting', async () => {
    const without = await show(kind, { totals: plain });
    const picture = view.host.innerHTML.replace(/recharts\d+|_r_\w+_|Dnd\w+-\d+/g, '');
    const asked = without.asked();
    await view.unmount();
    view = mount();
    const off = await show(kind, { totals: plain, convertMoney: false });
    expect(off.asked()).toEqual(asked);
    expect(view.host.innerHTML.replace(/recharts\d+|_r_\w+_|Dnd\w+-\d+/g, '')).toBe(picture);
    expect(asked.some((q) => 'convert' in q)).toBe(false);
    expect(off.useMoney).not.toHaveBeenCalled();
    expect(without.useMoney).not.toHaveBeenCalled();
  });

  it('on: asks convert and shows one amount and that it is converted', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: () => answer(kind, [[sek], [sek]], conversion()) as TotalsState,
    });
    expect(p.asked()).toHaveLength(1);
    expect(p.asked()[0].convert).toEqual({});
    expect(total(kind)).toContain(money(sek));
    const note = p.one('converted-note');
    expect(note?.textContent).toContain('converted');
    const used = `Rates used: 1 EUR = 11.25 SEK (${formatDate('2026-12-23', 'en')})`;
    expect(note?.querySelector('.sr-only')?.textContent?.trim()).toBe(used);
    expect(note?.querySelector('[title]')?.getAttribute('title')).toBe(used);
    expect(p.one('money-rate-day')).toBeNull();
    expect(p.one('convert-refused')).toBeNull();
    expect(p.one('chart-left-over')).toBeNull();
  });

  it('on without the feature: the setting does nothing', async () => {
    const p = await show(kind, { convertMoney: true, feature: false, totals: plain });
    expect(p.asked().some((q) => 'convert' in q)).toBe(false);
    expect(p.useMoney).not.toHaveBeenCalled();
    expect(p.one('converted-note')).toBeNull();
  });

  it.each([
    ['without a default company', context(null)],
    ['when the money context cannot be read', { status: 'error', context: null, rates: null }],
  ])('on %s: the setting does nothing', async (_, state) => {
    const p = await show(kind, {
      convertMoney: true,
      money: state as MoneyState,
      totals: plain,
    });
    expect(p.asked().some((q) => 'convert' in q)).toBe(false);
    expect(p.one('converted-note')).toBeNull();
    expect(total(kind)).toContain(money(eur));
  });

  it('asks no total while the money context loads', async () => {
    const p = await show(kind, {
      convertMoney: true,
      money: { status: 'loading', context: null, rates: null },
    });
    expect(p.queries).toHaveLength(0);
  });

  it('keeps a currency without a rate as it is, beside the amount', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: () =>
        answer(kind, [[gbp, sek], [sek]], conversion({ missing: ['GBP'] })) as TotalsState,
    });
    if (kind === 'chart') {
      expect(total(kind)).toBe(money(sek));
      expect(p.one('chart-table')?.textContent).not.toContain('GBP');
      expect(p.one('chart-table')?.textContent).not.toContain(money(gbp));
      expect(p.one('chart-drawing')?.textContent).not.toContain('GBP');
      expect(p.one('chart-left-over')?.textContent).toBe(
        `Not converted and not in the chart:Open: ${money(gbp)}`,
      );
    } else {
      const shown = total(kind);
      expect(shown.indexOf(money(sek))).toBeGreaterThan(-1);
      expect(shown.indexOf(money(gbp))).toBeGreaterThan(shown.indexOf(money(sek)));
    }
  });

  it('says the day of the oldest old rate', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: () =>
        answer(
          kind,
          [[sek], [sek]],
          conversion({
            rates: {
              EUR: { ...rate, day: '2026-12-10', stale: true },
              USD: { ...rate, day: '2026-12-01', stale: true },
              NOK: rate,
            },
          }),
        ) as TotalsState,
    });
    expect(p.one('money-rate-day')?.textContent?.trim()).toBe(
      `rate from ${formatDate('2026-12-01', 'en')}`,
    );
  });

  it('says nothing about a total without a foreign currency', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: () => answer(kind, [[sek], [sek]], conversion({ rates: {} })) as TotalsState,
    });
    expect(p.one('converted-note')).toBeNull();
    expect(p.one('list-totals-note')).toBeNull();
  });

  const refusal = (path: string, code: string): TotalsState => ({
    status: 'error',
    groups: [],
    truncated: false,
    error: { code: 'VALIDATION', message: 'server text', issues: [{ path, code }] },
  });

  it('refused as out of range: asks once more without convert and says so', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: (q) => (q.convert ? refusal('convert', 'out_of_range') : plain()),
    });
    expect(p.asked().map((q) => 'convert' in q)).toEqual([true, false]);
    expect(total(kind)).toContain(money(eur));
    expect(total(kind)).toContain(kind === 'chart' ? '' : money(gbp));
    expect(p.one('convert-refused')?.textContent).toBe('These amounts could not be converted.');
    expect(p.text()).not.toContain('server text');
  });

  it.each([
    ['of the second call', 2, (q: TotalsQuery) => (q.convert ? 'convert' : 'measures')],
    ['of another path', 1, () => 'convert.currency'],
  ])('a refusal %s is the block error, without a loop', async (_, calls, path) => {
    const p = await show(kind, {
      convertMoney: true,
      totals: (q) => refusal(path(q), 'out_of_range'),
    });
    expect(p.asked()).toHaveLength(calls);
    expect(p.queries.length).toBeLessThan(12);
    if (kind === 'figure' || kind === 'chart') {
      expect(view.host.querySelector('[role="alert"]')).not.toBeNull();
    } else {
      expect(total(kind)).toBe('…');
    }
    expect(p.text()).not.toContain('server text');
  });

  it('a refusal counts for its own query: another filter is asked converted again', async () => {
    const totals = (q: TotalsQuery) => {
      if (q.convert && !q.filter) return refusal('convert', 'out_of_range');
      return q.convert ? (answer(kind, [[sek], [sek]], conversion()) as TotalsState) : plain();
    };
    const first = await show(kind, { convertMoney: true, totals });
    expect(first.one('convert-refused')).not.toBeNull();
    // The same mounted block with a filter: what it remembers of the refusal is still there.
    const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: PRICE } } } };
    const second = await show(kind, { convertMoney: true, totals, more: { filter } });
    expect(second.asked().map((q) => 'convert' in q)).toEqual([true]);
    expect(second.one('convert-refused')).toBeNull();
    expect(second.one('converted-note')).not.toBeNull();
  });

  it('refused twice: the block error alone, not also that the amounts are not converted', async () => {
    const p = await show(kind, {
      convertMoney: true,
      totals: (q) => refusal(q.convert ? 'convert' : 'measures', 'out_of_range'),
    });
    expect(p.asked().map((q) => 'convert' in q)).toEqual([true, false]);
    expect(p.one('convert-refused')).toBeNull();
    expect(p.one('list-totals-note')).toBeNull();
  });

  it('a failed read again says nothing of the conversion of the last answer', async () => {
    // The runtime keeps the groups and the conversion of the last answer beside the error.
    const p = await show(kind, {
      convertMoney: true,
      totals: () => ({
        ...answer(kind, [[sek, gbp], [sek]], conversion({ missing: ['GBP'] })),
        status: 'error',
        error: { code: 'INTERNAL', message: 'server text' },
      }),
    });
    expect(p.asked()).toHaveLength(1);
    expect(p.one('converted-note')).toBeNull();
    expect(p.one('chart-left-over')).toBeNull();
    expect(p.one('list-totals-note')).toBeNull();
    expect(p.text()).not.toContain(money(gbp));
  });

  it('keeps a stored setting and offers it as a switch', () => {
    const def = BLOCKS[kind];
    const stored = def.settings.parse(SETTINGS[kind]) as Record<string, unknown>;
    expect('convertMoney' in stored).toBe(false);
    // `convertMoney` raised no version; 2 is the saved view (`viewId`).
    expect(def.version).toBe(2);
    const schema = settingsJsonSchema(def) as {
      properties: Record<string, Record<string, unknown>>;
      required?: string[];
    };
    expect(schema.properties.convertMoney).toMatchObject({
      type: 'boolean',
      'x-label': `records:${kind}.settings.convertMoney`,
    });
    expect(schema.required).not.toContain('convertMoney');
  });
});

describe('needs', () => {
  const scope = { user: { id: 'u' }, now: 'n' } as never;
  it.each(KINDS)('%s declares no totals read with convertMoney on', (kind) => {
    const def = BLOCKS[kind];
    const needs = (convertMoney: boolean) =>
      (def.data as (s: unknown, sc: never) => { kind: string }[])(
        def.settings.parse({ ...SETTINGS[kind], convertMoney }),
        scope,
      ).map((n) => n.kind);
    expect(needs(false)).toContain('totals');
    expect(needs(true)).not.toContain('totals');
  });
});

describe('splitConverted and conversionSummary', () => {
  it('leaves everything in its order without a conversion', () => {
    expect(splitConverted([eur, gbp], undefined)).toEqual({
      converted: [eur, gbp],
      leftOver: [],
    });
    expect(conversionSummary(undefined)).toBeNull();
    expect(conversionSummary(conversion({ rates: {}, missing: ['GBP'] }))).toBeNull();
    expect(conversionSummary(conversion())?.staleDay).toBeUndefined();
  });
});

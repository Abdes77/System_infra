// The chart block draws money in whole units: what its axis and tooltip say is what its hidden
// table says (step TUI16S08a). The table is the reference; the drawing is Recharts' own SVG.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type TotalsState,
} from '../../src';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { listRuntime, PRICE, STATUS, TYPE, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000b1';

let view: Mounted;
beforeAll(async () => {
  await chartBlock.component();
});
/** What Recharts measures of its own box; a legend or a text takes no room. */
const size = (element: Element) =>
  element.classList.contains('recharts-wrapper') ? { w: 480, h: 280 } : { w: 0, h: 0 };

beforeEach(() => {
  // The test's DOM has no layout. Without a ResizeObserver Recharts keeps the size the drawing
  // starts with, and it reads the pointer against the box of its wrapper.
  vi.stubGlobal('ResizeObserver', undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, size(this).w, size(this).h);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return size(this).w;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return size(this).h;
  });
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Kind = 'bar' | 'line' | 'pie';

async function show(
  kind: Kind,
  groups: TotalsState['groups'],
  more: { measure?: object; convertMoney?: boolean; state?: Partial<TotalsState> } = {},
) {
  const rt = listRuntime();
  const totals: TotalsState = {
    status: 'success',
    truncated: false,
    error: null,
    groups,
    ...more.state,
  };
  const runtime = {
    ...rt.runtime,
    hasMoneyRates: true,
    useMoney: () => ({
      status: 'ready' as const,
      rates: null,
      context: { entities: [], defaultEntityId: 'e1', baseCurrency: 'SEK', currencies: ['SEK'] },
    }),
    useTotals: () => totals,
  };
  const settings = {
    typeId: TYPE,
    groupBy: { field: STATUS },
    measure: more.measure ?? { fn: 'sum', field: PRICE },
    kind,
    ...(more.convertMoney ? { convertMoney: true } : {}),
  };
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        registry={registry}
        node={{ id: ID, type: 'chart', v: 1, settings } as BlockNode}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
}

const number = (text: string) => Number(text.replace(/[^0-9.-]/g, ''));

/** The hidden table: one row of amounts per group. */
const table = () =>
  [...view.host.querySelectorAll('[data-slot="chart-table"] tbody tr')].map((r) =>
    [...r.querySelectorAll('td')].flatMap((c) =>
      c.textContent === '—' ? [] : [number(c.textContent ?? '')],
    ),
  );

const axis = () =>
  [
    ...view.host.querySelectorAll(
      '.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value',
    ),
  ].map((t) => number(t.textContent ?? ''));

async function hover(target: Element, clientX: number) {
  await act(async () => {
    for (const type of ['mouseover', 'mouseenter', 'mousemove']) {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 100 }));
    }
    await new Promise((r) => setTimeout(r, 50));
  });
}

/** The numbers of the tooltip as it is shown for group `at` of two. */
async function tooltip(kind: Kind, at: number): Promise<number[]> {
  if (kind === 'pie') {
    const sector = view.host.querySelectorAll('.recharts-pie-sector')[at];
    await hover(sector as Element, 200);
  } else {
    await hover(view.host.querySelector('.recharts-wrapper') as Element, at === 0 ? 120 : 420);
  }
  return [...view.host.querySelectorAll('.recharts-tooltip-item-value')].map((v) =>
    number(v.textContent ?? ''),
  );
}

/** The axis reaches the largest amount of the table and no further than a round step above it. */
function expectAxisOfTable() {
  const largest = Math.max(...table().flat());
  expect(Math.max(...axis())).toBeGreaterThanOrEqual(largest);
  expect(Math.max(...axis())).toBeLessThan(largest * 2);
}

const amounts = (currency: string, first: number, second: number): TotalsState['groups'] => [
  { key: 'open', values: [[{ currency, amount: first }]] },
  { key: 'closed', values: [[{ currency, amount: second }]] },
];

async function sameAsTable(kind: Kind) {
  const rows = table();
  expect(rows).toHaveLength(2);
  if (kind !== 'pie') expectAxisOfTable();
  for (const at of [0, 1]) expect(await tooltip(kind, at)).toEqual(rows[at]);
}

/** A bar, a line and a pie of two sums in one currency each say the amounts of their table. */
async function drawsAsTable(currency: string, first: number, second: number, expected: number[][]) {
  for (const kind of ['bar', 'line', 'pie'] as const) {
    await show(kind, amounts(currency, first, second));
    expect(table()).toEqual(expected);
    await sameAsTable(kind);
    view.unmount();
    view = mount();
  }
}

describe('the drawing of the chart block says the amounts of its table', () => {
  it('two decimals', () => drawsAsTable('EUR', 15_050, 900, [[150.5], [9]]));

  it('no decimals', () => drawsAsTable('JPY', 15_050, 900, [[15_050], [900]]));

  it('three decimals', () => drawsAsTable('KWD', 150_500, 9_000, [[150.5], [9]]));

  it('a converted total', async () => {
    const rate = { rate: '11.25', day: '2026-12-23', source: 'ecb' as const, stale: false };
    await show('bar', amounts('SEK', 123_450, 5_000), {
      convertMoney: true,
      state: {
        conversion: {
          currency: 'SEK',
          day: '2026-12-24',
          rateType: 'spot',
          rates: { EUR: rate },
          missing: [],
        },
      },
    });
    expect(view.host.querySelector('[data-slot="converted-note"]')).not.toBeNull();
    expect(table()).toEqual([[1234.5], [50]]);
    await sameAsTable('bar');
  });

  it('a count stays as it is', async () => {
    await show(
      'bar',
      [
        { key: 'open', values: [12] },
        { key: 'closed', values: [345] },
      ],
      { measure: { fn: 'count' } },
    );
    expect(table()).toEqual([[12], [345]]);
    await sameAsTable('bar');
  });
});

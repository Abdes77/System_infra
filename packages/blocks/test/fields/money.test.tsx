// The money input and the money value (autobuild/SPEC.md QU06.5): the currency as a select over
// the usable currencies, the typed amount kept when the currency changes, and the converted
// amount beside a value, with every reason not to show it.
import type { BlockNode } from '@erp/config';
import type { FieldValue as Stored } from '@erp/records/model';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  FieldInput,
  FieldValue,
  type MoneyContext,
  type MoneyState,
  registerStandardBlocks,
  type WidgetField,
} from '../../src';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers.tsx';
import { formRuntime, formType, PRICE, RECORD, row, TYPE } from '../form/helpers.tsx';

type Issue = (code: string | null) => void;
const field: WidgetField = {
  id: '44444444-4444-4444-8444-444444444444',
  key: 'price',
  type: 'money',
};
const money = (amount: number, currency: string) => ({ amount, currency });

/** What `money.context` answers, with these `usable` currencies. */
const contextOf = (usable: string[], over: Partial<MoneyContext> = {}): MoneyContext => ({
  entities: [],
  defaultEntityId: 'e1',
  baseCurrency: 'SEK',
  currencies: usable,
  ...over,
});
const ready = (context: MoneyContext | null, rates: MoneyState['rates'] = null): MoneyState => ({
  status: 'ready',
  context,
  rates,
});
const LOADING: MoneyState = { status: 'loading', context: null, rates: null };
const FAILED: MoneyState = { status: 'error', context: null, rates: null };

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

function withMoney(state: MoneyState | undefined, hasRates?: boolean) {
  const useMoney = vi.fn<NonNullable<BlockRuntime['useMoney']>>(() => state as MoneyState);
  const runtime: BlockRuntime = {
    ...fakeRuntime(['core']),
    ...(state ? { useMoney } : {}),
    ...(hasRates === undefined ? {} : { hasMoneyRates: hasRates }),
  };
  return { runtime, useMoney };
}

/** The input as a form holds it: what it reports becomes its value. */
async function input(
  state: MoneyState | undefined,
  start: Stored | null = null,
  currency?: string,
) {
  const onChange = vi.fn<(value: Stored | null) => void>();
  const onIssue = vi.fn<Issue>();
  let setValue: (value: Stored | null) => void = () => {};
  function Holder() {
    const [value, set] = useState<Stored | null>(start);
    setValue = set;
    return (
      <FieldInput
        id="price"
        field={field}
        value={value}
        currency={currency}
        onIssue={onIssue}
        onChange={(next) => {
          onChange(next);
          set(next);
        }}
      />
    );
  }
  const mounted = mount();
  view = mounted;
  const show = (next: MoneyState | undefined) =>
    mounted.render(
      <BlockRuntimeContext.Provider value={withMoney(next).runtime}>
        <Holder />
      </BlockRuntimeContext.Provider>,
    );
  await show(state);
  const { host } = mounted;
  const amount = () => host.querySelector('input') as HTMLInputElement;
  const select = () => host.querySelector('select');
  return {
    host,
    onChange,
    onIssue,
    show,
    amount,
    select,
    outside: (value: Stored | null) => act(() => setValue(value)),
    codes: () => [...(select()?.options ?? [])].map((o) => o.value),
    alert: () => host.querySelector('[role=alert]')?.textContent ?? null,
    /** The text beside the amount when there is no select. */
    label: () => host.querySelector('[data-slot=money-input] > span:last-child')?.textContent,
    type(text: string) {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      act(() => {
        set?.call(amount(), text);
        amount().dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    choose(code: string) {
      const el = select() as HTMLSelectElement;
      act(() => {
        el.value = code;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
    },
  };
}

const FORMAT = 'This value is not in the right format.';

describe('the money input: which currency, and how it is shown', () => {
  it('with several usable currencies it is a select named "Currency", codes with their names', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR', 'JPY'])));
    expect(f.select()?.getAttribute('aria-label')).toBe('Currency');
    expect([...(f.select()?.options ?? [])].map((o) => o.textContent)).toEqual([
      'SEK – Swedish Krona',
      'EUR – Euro',
      'JPY – Japanese Yen',
    ]);
    expect(f.select()?.value).toBe('SEK');
    expect(f.host.querySelector('[data-slot=money-input]')).not.toBeNull();
  });

  it('with one usable currency it is the text of today, in the base currency', async () => {
    const f = await input(ready(contextOf(['SEK'])));
    expect(f.select()).toBeNull();
    expect(f.label()).toBe('SEK');
    f.type('12.50');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'SEK'));
  });

  it.each([
    ['loading', LOADING],
    ['failed', FAILED],
    ['no context', ready(null)],
    ['no runtime member', undefined],
  ])('%s: exactly the control of today', async (_name, state) => {
    const f = await input(state);
    expect(f.host.innerHTML).toBe(
      '<span class="flex items-center gap-2" data-slot="money-input">' +
        '<span class="flex flex-col gap-1" data-slot="field-input" data-type="money">' +
        '<input id="price" dir="ltr" class="border-input bg-background w-full rounded-md border px-3 py-1.5 text-sm aria-invalid:border-destructive" inputmode="decimal" type="text" value="">' +
        '</span><span class="text-muted-foreground text-sm">USD</span></span>',
    );
    f.type('12.50');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'USD'));
  });

  it('a stored code that is not usable stays in the list, selected, also after leaving it', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR'])), money(1000, 'GBP'));
    expect(f.codes()).toEqual(['SEK', 'EUR', 'GBP']);
    expect(f.select()?.value).toBe('GBP');
    f.choose('EUR');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1000, 'EUR'));
    expect(f.codes()).toEqual(['SEK', 'EUR', 'GBP']);
    f.choose('GBP');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1000, 'GBP'));
  });

  it('props.currency is the currency of a new value, before the base currency', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR'])), null, 'EUR');
    expect(f.select()?.value).toBe('EUR');
    f.type('1');
    expect(f.onChange).toHaveBeenLastCalledWith(money(100, 'EUR'));
  });

  it('a stored value keeps its own currency whatever props.currency says', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR'])), money(100, 'SEK'), 'EUR');
    expect(f.select()?.value).toBe('SEK');
  });
});

describe('the money input: an amount typed before the money context is there', () => {
  it('of a new value is read again in the base currency, in the same input', async () => {
    const f = await input(LOADING);
    const before = f.amount();
    f.type('12.5');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'USD'));
    act(() => before.focus());
    before.setSelectionRange(1, 3);
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'SEK'));
    expect(f.select()?.value).toBe('SEK');
    // Nobody chose the dollar, so it is not offered either.
    expect(f.codes()).toEqual(['SEK', 'EUR']);
    expect(f.amount()).toBe(before);
    expect(before.value).toBe('12.5');
    expect(document.activeElement).toBe(before);
    expect([before.selectionStart, before.selectionEnd]).toEqual([1, 3]);
    // Read once: a later answer of the same base leaves the value alone.
    expect(f.onChange).toHaveBeenCalledTimes(2);
    await f.show(ready(contextOf(['SEK', 'EUR', 'GBP'])));
    expect(f.onChange).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a select', ['JPY', 'EUR']],
    ['one currency', ['JPY']],
  ])('"12.50" in a workspace in JPY is refused and stays (%s)', async (_name, usable) => {
    const f = await input(LOADING);
    f.type('12.50');
    f.onChange.mockClear();
    await f.show(ready(contextOf(usable, { baseCurrency: 'JPY' })));
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onIssue).toHaveBeenLastCalledWith('invalid_format');
    expect(f.amount().value).toBe('12.50');
    expect(f.alert()).toBe(FORMAT);
    expect(f.select()?.value ?? f.label()).toBe('JPY');
    f.type('12');
    expect(f.onChange).toHaveBeenLastCalledWith(money(12, 'JPY'));
    expect(f.alert()).toBeNull();
  });

  it('a refused text is read again too', async () => {
    const f = await input(LOADING);
    f.type('12.505');
    expect(f.alert()).toBe(FORMAT);
    await f.show(ready(contextOf(['KWD', 'EUR'], { baseCurrency: 'KWD' })));
    expect(f.amount().value).toBe('12.505');
    expect(f.alert()).toBeNull();
    expect(f.onIssue).toHaveBeenLastCalledWith(null);
    expect(f.onChange).toHaveBeenLastCalledWith(money(12505, 'KWD'));
  });

  it('a cleared text reports nothing, and the next amount is in the base currency', async () => {
    const f = await input(LOADING);
    f.type('12');
    f.type('');
    f.onChange.mockClear();
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    expect(f.onChange).not.toHaveBeenCalled();
    f.type('5');
    expect(f.onChange).toHaveBeenLastCalledWith(money(500, 'SEK'));
  });

  it('a stored value keeps its currency, untouched, edited, or cleared and typed again', async () => {
    const answer = ready(contextOf(['SEK', 'EUR']));
    for (const typed of [[], ['11'], ['', '11']]) {
      const f = await input(LOADING, money(1000, 'USD'));
      for (const text of typed) f.type(text);
      f.onChange.mockClear();
      await f.show(answer);
      expect(f.onChange).not.toHaveBeenCalled();
      expect(f.select()?.value).toBe('USD');
      expect(f.amount().value).toBe(typed.at(-1) ?? '10.00');
      view?.unmount();
    }
  });

  it('a value that came from outside meanwhile is not changed', async () => {
    const f = await input(LOADING);
    f.type('12');
    f.outside(money(700, 'USD'));
    f.onChange.mockClear();
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.select()?.value).toBe('USD');
    expect(f.amount().value).toBe('7.00');
  });

  it('props.currency names the currency, so nothing is read again', async () => {
    const f = await input(LOADING, null, 'EUR');
    f.type('12');
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    expect(f.onChange).toHaveBeenCalledTimes(1);
    expect(f.onChange).toHaveBeenLastCalledWith(money(1200, 'EUR'));
    expect(f.select()?.value).toBe('EUR');
  });

  it('a currency the person chose is never changed by a later answer', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR'])));
    f.type('12');
    f.choose('EUR');
    f.onChange.mockClear();
    await f.show(LOADING);
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    await f.show(ready(contextOf(['NOK', 'EUR'], { baseCurrency: 'NOK' })));
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.select()?.value).toBe('EUR');
  });

  it('nor when the amount is typed on while the context is read anew', async () => {
    const f = await input(ready(contextOf(['SEK', 'EUR'])));
    f.type('12');
    f.choose('EUR');
    await f.show(LOADING);
    f.type('13');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1300, 'EUR'));
    f.onChange.mockClear();
    await f.show(ready(contextOf(['SEK', 'EUR'])));
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.select()?.value).toBe('EUR');
  });

  it('a context that fails or is missing changes nothing; one that comes later does', async () => {
    const f = await input(LOADING);
    f.type('12');
    await f.show(FAILED);
    await f.show(ready(null));
    expect(f.onChange).toHaveBeenCalledTimes(1);
    expect(f.label()).toBe('USD');
    await f.show(ready(contextOf(['SEK'])));
    expect(f.onChange).toHaveBeenLastCalledWith(money(1200, 'SEK'));
    expect(f.label()).toBe('SEK');
  });
});

describe('the money input: another currency', () => {
  const ALL = ready(contextOf(['SEK', 'JPY', 'KWD', 'EUR']));

  it.each([
    // typed, from, to, the stored amount
    ['12.50', 'SEK', 'EUR', 1250],
    ['12.5', 'SEK', 'KWD', 12500],
    ['12.50', 'SEK', 'KWD', 12500],
    ['500', 'SEK', 'JPY', 500],
    ['500', 'JPY', 'SEK', 50000],
    ['500', 'JPY', 'KWD', 500000],
    ['12.5', 'KWD', 'SEK', 1250],
  ])('%s from %s to %s keeps the typed text', async (typed, from, to, amount) => {
    const f = await input(ALL, null, from);
    f.type(typed);
    f.choose(to);
    expect(f.onChange).toHaveBeenLastCalledWith(money(amount, to));
    expect(f.amount().value).toBe(typed);
    expect(f.select()?.value).toBe(to);
    expect(f.alert()).toBeNull();
  });

  it.each([
    ['12.50', 'SEK', 'JPY'],
    ['12.505', 'KWD', 'SEK'],
    ['12.505', 'KWD', 'JPY'],
  ])('%s from %s to %s is refused, not rounded, and can be repaired', async (typed, from, to) => {
    const f = await input(ALL, null, from);
    f.type(typed);
    f.onChange.mockClear();
    f.choose(to);
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onIssue).toHaveBeenLastCalledWith('invalid_format');
    expect(f.amount().value).toBe(typed);
    expect(f.select()?.value).toBe(to);
    expect(f.alert()).toBe(FORMAT);
    expect(f.amount().getAttribute('aria-invalid')).toBe('true');
    // Repaired: the amount is read in the chosen currency, which was not lost.
    f.type('12');
    expect(f.onChange).toHaveBeenLastCalledWith(money(to === 'JPY' ? 12 : 1200, to));
    expect(f.onIssue).toHaveBeenLastCalledWith(null);
    expect(f.alert()).toBeNull();
  });

  it('going back to the first currency takes the message away', async () => {
    const f = await input(ALL, money(1250, 'SEK'));
    f.choose('JPY');
    expect(f.alert()).toBe(FORMAT);
    f.choose('SEK');
    expect(f.alert()).toBeNull();
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'SEK'));
    expect(f.amount().value).toBe('12.50');
  });

  it('"12.505" typed in a currency with two decimals gives the issue', async () => {
    const f = await input(ALL);
    f.type('12.505');
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onIssue).toHaveBeenLastCalledWith('invalid_format');
    expect(f.alert()).toBe(FORMAT);
  });

  it('an empty amount only remembers the currency', async () => {
    const f = await input(ALL);
    f.choose('JPY');
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onIssue).not.toHaveBeenCalled();
    expect(f.select()?.value).toBe('JPY');
    f.type('500');
    expect(f.onChange).toHaveBeenLastCalledWith(money(500, 'JPY'));
  });

  it('a cleared amount keeps the currency it had', async () => {
    const f = await input(ALL, money(1000, 'EUR'));
    f.type('');
    expect(f.onChange).toHaveBeenLastCalledWith(null);
    f.type('12');
    expect(f.onChange).toHaveBeenLastCalledWith(money(1200, 'EUR'));
  });

  it('a value changed from outside brings its own currency', async () => {
    const f = await input(ALL, money(1250, 'SEK'));
    f.choose('JPY');
    f.outside(money(700, 'EUR'));
    expect(f.select()?.value).toBe('EUR');
    expect(f.amount().value).toBe('7.00');
    expect(f.alert()).toBeNull();
  });

  it('a refused currency does not come back with a value that returns from outside', async () => {
    const f = await input(ALL, money(1250, 'SEK'));
    f.choose('JPY');
    f.outside(money(700, 'EUR'));
    f.outside(money(1250, 'SEK'));
    expect(f.select()?.value).toBe('SEK');
    expect(f.amount().value).toBe('12.50');
    expect(f.alert()).toBeNull();
  });

  it('works by keyboard: after the amount, never disabled or replaced while it changes', async () => {
    const f = await input(ALL, money(1250, 'SEK'));
    const select = f.select() as HTMLSelectElement;
    // A native select in the order of the page: Tab reaches it and the arrow keys change it.
    expect(select.tabIndex).toBe(0);
    expect(select.disabled).toBe(false);
    expect(
      f.amount().compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    act(() => select.focus());
    // What the browser does at each arrow key: the next option and a `change`.
    for (const code of ['JPY', 'KWD', 'EUR']) {
      f.choose(code);
      expect(document.activeElement).toBe(select);
      expect(f.select()).toBe(select);
      expect(select.value).toBe(code);
    }
    expect(f.onChange).toHaveBeenLastCalledWith(money(1250, 'EUR'));
    expect(f.amount().value).toBe('12.50');
  });
});

const RATES: NonNullable<MoneyState['rates']> = {
  base: 'SEK',
  day: '2026-12-24',
  rates: { EUR: { rate: '11.25', stale: false, day: '2026-12-23' } },
};
const CONTEXT = contextOf(['SEK', 'EUR', 'GBP']);

async function value(
  stored: Stored,
  state: MoneyState | undefined,
  { hasRates = true, converted }: { hasRates?: boolean; converted?: boolean } = {},
) {
  const { runtime, useMoney } = withMoney(state, hasRates);
  view = mount();
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <FieldValue
        field={field}
        value={stored}
        {...(converted === undefined ? {} : { converted })}
      />
    </BlockRuntimeContext.Provider>,
  );
  const { host } = view;
  return { host, useMoney, part: host.querySelector('[data-slot=money-converted]') };
}

describe('the money value: the amount in the base currency beside it', () => {
  it('shows it, read out as "about", without a day for a fresh rate', async () => {
    const { host, part, useMoney } = await value(money(10000, 'EUR'), ready(CONTEXT, RATES));
    expect(part?.querySelector('[aria-hidden=true]')?.textContent).toBe('≈ 1,125.00 SEK');
    expect(part?.querySelector('.sr-only')?.textContent).toBe('about 1,125.00 SEK');
    expect(host.querySelector('[data-slot=money-rate-day]')).toBeNull();
    expect(host.textContent?.startsWith('€100.00 ')).toBe(true);
    expect(useMoney).toHaveBeenCalledWith({ rates: true });
  });

  it('names the day of the rate when it is stale', async () => {
    const stale = { EUR: { rate: '11.25', stale: true, day: '2026-12-09' } };
    const { host } = await value(money(10000, 'EUR'), ready(CONTEXT, { ...RATES, rates: stale }));
    expect(host.querySelector('[data-slot=money-rate-day]')?.textContent?.trim()).toBe(
      'rate from Dec 9, 2026',
    );
  });

  it.each([
    // stored, base, rate, shown
    [money(12345, 'JPY'), 'SEK', '0.0625', '≈ 771.56 SEK'],
    [money(12345, 'KWD'), 'JPY', '500', '≈ 6,173 JPY'],
    [money(-1000, 'EUR'), 'KWD', '0.36', '≈ -3.600 KWD'],
  ])('respects the decimals of both currencies: %j in %s', async (stored, base, rate, shown) => {
    const { part } = await value(
      stored,
      ready(contextOf(['SEK', 'EUR'], { baseCurrency: base }), {
        ...RATES,
        base,
        rates: { [stored.currency]: { rate, stale: false } },
      }),
    );
    expect(part?.querySelector('[aria-hidden=true]')?.textContent).toBe(shown);
  });

  const none: [
    string,
    Stored,
    MoneyState | undefined,
    { hasRates?: boolean; converted?: boolean }?,
  ][] = [
    [
      'defaultEntityId is null',
      money(10000, 'EUR'),
      ready(contextOf(['SEK', 'EUR'], { defaultEntityId: null }), RATES),
    ],
    ['no rate for its currency', money(10000, 'GBP'), ready(CONTEXT, RATES)],
    ['no rates', money(10000, 'EUR'), ready(CONTEXT, null)],
    [
      'the rates are of another base',
      money(10000, 'EUR'),
      ready(CONTEXT, { ...RATES, base: 'USD' }),
    ],
    ['the value is in the base currency', money(10000, 'SEK'), ready(CONTEXT, RATES)],
    ['loading', money(10000, 'EUR'), { status: 'loading', context: CONTEXT, rates: null }],
    ['an error', money(10000, 'EUR'), { status: 'error', context: CONTEXT, rates: RATES }],
    ['no runtime member', money(10000, 'EUR'), undefined],
  ];
  it.each(none)('shows nothing more: %s', async (_name, stored, state) => {
    const today = await value(stored, undefined, { hasRates: false });
    const html = today.host.innerHTML;
    view?.unmount();
    expect(html).toContain('data-type="money"');
    expect((await value(stored, state)).host.innerHTML).toBe(html);
  });

  it.each([
    ['the feature is off', { hasRates: false }],
    ['converted={false}', { converted: false }],
  ])('%s: nothing more, and useMoney is not called at all', async (_name, options) => {
    const { host, useMoney } = await value(money(10000, 'EUR'), ready(CONTEXT, RATES), options);
    expect(host.innerHTML).toBe('<span data-slot="field-value" data-type="money">€100.00</span>');
    expect(useMoney).not.toHaveBeenCalled();
  });

  it('an empty money field asks nothing', async () => {
    const { runtime, useMoney } = withMoney(ready(CONTEXT, RATES), true);
    view = mount();
    await view.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <FieldValue field={field} value={null} />
      </BlockRuntimeContext.Provider>,
    );
    expect(view.host.textContent).toBe('—');
    expect(useMoney).not.toHaveBeenCalled();
  });

  it('converts a very large amount exactly, or not at all beyond 2^53', async () => {
    const at = (rate: string) =>
      ready(CONTEXT, { ...RATES, rates: { EUR: { rate, stale: false } } });
    // 2^53 - 1 minor units: a floating division would print another last digit for some of these.
    for (const [amount, shown] of [
      [Number.MAX_SAFE_INTEGER, '≈ 90,071,992,547,409.91 SEK'],
      [9007199254740904, '≈ 90,071,992,547,409.04 SEK'],
    ] as const) {
      const { part } = await value(money(amount, 'EUR'), at('1'));
      expect(part?.querySelector('[aria-hidden=true]')?.textContent).toBe(shown);
      view?.unmount();
    }
    expect((await value(money(Number.MAX_SAFE_INTEGER, 'EUR'), at('11.25'))).part).toBeNull();
    view?.unmount();
    expect((await value(money(2 ** 53, 'EUR'), at('1'))).part).toBeNull();
  });
});

describe('the blocks form and detail', () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);

  async function block(type: 'form' | 'detail', canUpdate: boolean) {
    const rt = formRuntime({ type: formType({ update: canUpdate }) });
    const useMoney = vi.fn<NonNullable<BlockRuntime['useMoney']>>(() => ready(CONTEXT, RATES));
    const node = {
      id: '0190a2c4-0000-7000-8000-0000000000b9',
      type,
      v: 1,
      settings: {
        typeId: TYPE,
        recordId: { value: RECORD },
        sections: [{ fields: [PRICE] }],
        ...(type === 'form' ? { mode: 'edit' } : {}),
      },
    } as BlockNode;
    const mounted = mount();
    view = mounted;
    await mounted.render(
      <BlockRuntimeContext.Provider value={{ ...rt.runtime, useMoney, hasMoneyRates: true }}>
        <BlockBoundary registry={registry} node={node} emit={() => {}} />
      </BlockRuntimeContext.Provider>,
    );
    await vi.waitFor(() =>
      expect(mounted.host.querySelector(`[data-slot=${type}-block]`)).not.toBeNull(),
    );
    return { host: mounted.host, useMoney };
  }

  it('detail shows the converted value', async () => {
    const { host } = await block('detail', true);
    expect(row(7).values[PRICE]).toEqual(money(7000, 'EUR'));
    expect(host.querySelector('[data-slot=money-converted]')?.textContent).toContain(
      '≈ 787.50 SEK',
    );
  });

  it('form shows the select, and asks no rates for it', async () => {
    const { host, useMoney } = await block('form', true);
    expect(host.querySelector<HTMLSelectElement>('[data-slot=money-currency]')?.value).toBe('EUR');
    expect(useMoney.mock.calls.every(([opts]) => opts === undefined)).toBe(true);
  });

  it('form shows the converted value of a field the person may not change', async () => {
    const { host } = await block('form', false);
    expect(host.querySelector('select')).toBeNull();
    expect(host.querySelector('[data-slot=money-converted]')?.textContent).toContain(
      '≈ 787.50 SEK',
    );
  });
});

// An amount typed into an empty money field is never saved in a currency nobody chose: the form
// waits for `money.context`, saves in the base currency, and refuses the save when that cannot be
// learned. Held with the input as it is and with a stand-in for one that reads its text again and
// offers a choice of currency.
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { FieldValue, RecordRow } from '@erp/records/model';
import { act, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  loadBlock,
  type MoneyState,
  registerStandardBlocks,
  useMoney,
} from '../../src';
import { formBlock } from '../../src/blocks/form/definition.ts';
import { readAgain } from '../../src/blocks/form/money.tsx';
import type { FieldInputProps } from '../../src/fields/FieldInput.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  PRICE,
  QTY,
  RECORD,
  row,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const input = vi.hoisted(() => ({ standIn: false }));
vi.mock('../../src/fields/index.ts', async (original) => {
  const real = await original<typeof import('../../src/fields/index.ts')>();
  return {
    ...real,
    FieldInput: (props: FieldInputProps) =>
      input.standIn && props.field.type === 'money' ? (
        <RereadingInput {...props} read={(text, code) => real.majorToMinor(text, code, 'en')} />
      ) : (
        <real.FieldInput {...props} />
      ),
  };
});

/**
 * A small input that behaves as the one track TUI06 builds: it asks for the money context itself,
 * reports USD until that is there, then reads the same text again in the base currency, and lets
 * the person choose a currency.
 */
function RereadingInput(
  props: FieldInputProps & { read(text: string, currency: string): number | null },
) {
  const { context } = useMoney();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const guessed = useRef(false);
  const base = context?.baseCurrency;
  const currency = chosen ?? props.currency ?? base ?? 'USD';
  const report = (next: string, code: string) => {
    const amount = props.read(next, code);
    if (Number.isNaN(amount)) props.onIssue?.('invalid_type');
    else {
      props.onIssue?.(null);
      props.onChange(amount === null ? null : { amount, currency: code });
    }
  };
  const again = useRef(report);
  again.current = report;
  const typed = useRef(text);
  typed.current = text;
  useEffect(() => {
    if (base === undefined || !guessed.current) return;
    guessed.current = false;
    if (base !== 'USD') again.current(typed.current, base);
  }, [base]);
  return (
    <span data-slot="stand-in">
      <input
        id={props.id}
        value={text}
        onChange={(e) => {
          guessed.current = base === undefined;
          setText(e.target.value);
          report(e.target.value, currency);
        }}
      />
      <select
        aria-label="currency"
        value={currency}
        onChange={(e) => {
          setChosen(e.target.value);
          report(text, e.target.value);
        }}
      >
        {['USD', 'EUR', 'GBP', 'KWD', 'JPY'].map((code) => (
          <option key={code}>{code}</option>
        ))}
      </select>
    </span>
  );
}

const COST = '0190a2c4-0000-7000-8000-000000000031';
const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b9';
const DEAL_TYPE = '0190a2c4-0000-7000-8000-0000000000c1';
const D_AMOUNT = '0190a2c4-0000-7000-8000-0000000000d3';
const DEAL = row(21).id;

const sections = [{ fields: [TITLE, QTY, PRICE, COST] }];
const create = { typeId: TYPE, mode: 'create', sections };
const edit = { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections };

/** The item type with a second money field. */
function moneyType(): ResolvedRecordType {
  const base = formType();
  const price = base.fields.find((f) => f.id === PRICE) as ResolvedField;
  return { ...base, fields: [...base.fields, { ...price, id: COST, key: 'x_cost' }] };
}

/** The money context as the runtime has it; `asked` counts the readers that were mounted. */
function moneyStore() {
  let state: MoneyState = { status: 'loading', context: null, rates: null };
  const listeners = new Set<() => void>();
  const set = (next: Partial<MoneyState>) =>
    act(async () => {
      state = { ...state, ...next };
      for (const l of listeners) l();
    });
  const store = {
    asked: 0,
    answer: (baseCurrency: string) =>
      set({
        status: 'ready',
        context: { entities: [], defaultEntityId: null, baseCurrency, currencies: [baseCurrency] },
      }),
    fail: () => set({ status: 'error' }),
    load: () => set({ status: 'loading', context: null }),
    useMoney(): MoneyState {
      useEffect(() => {
        store.asked += 1;
      }, []);
      return useSyncExternalStore(
        (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        () => state,
      );
    },
  };
  return store;
}

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let money: ReturnType<typeof moneyStore>;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await loadBlock(formBlock);
});
beforeEach(() => {
  input.standIn = false;
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  emit = vi.fn();
  money = moneyStore();
  rt = formRuntime({ type: moneyType(), page: { item: RECORD, deal: DEAL } });
  rt.runtime.useMoney = money.useMoney;
  stored({});
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

const $ = (sel: string) => view.host.querySelector(sel);
const field = (ref: string) => $(`[data-field="${ref}"] input`) as HTMLInputElement;
const submitButton = () => $('button[type=submit]') as HTMLButtonElement;
const cancelButton = () => $('[data-slot=form-footer] button[type=button]');
const again = (ref: string) => $(`[data-field="${ref}"] [data-slot=field-enter-again]`);
const complaint = (ref: string) => $(`[data-field="${ref}"] [role=alert]`);
const refusal = () => $('[data-slot=form-no-currency]');
const press = async () => {
  await click(submitButton());
  await wait(0);
};
const saves = () => rt.creates.length + rt.updates.length;

/** The record of an edit form: the title and what the test gives it. */
function stored(values: RecordRow['values']) {
  rt.server.row = { ...row(7), values: { [TITLE]: 'Item 7', ...values } };
}

async function show(settings: Record<string, unknown> = create, runtime = rt.runtime) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        node={{ id: NODE_ID, type: 'form', v: 1, settings } as BlockNode}
        registry={registry}
        emit={emit}
      />
    </BlockRuntimeContext.Provider>,
  );
  if (settings.mode === 'create') await setValue(field(TITLE), 'New');
}

/** The value the one save sent for the field; fails when there was not exactly one save. */
function sent(ref: string): FieldValue | null | undefined {
  expect(saves()).toBe(1);
  return (rt.creates[0] ?? rt.updates[0])?.values[ref];
}

describe('readAgain', () => {
  const usd = (amount: number) => ({ amount, currency: 'USD' });
  it('reads the major units again and never rounds', () => {
    expect(readAgain(usd(1250), 'KWD')).toEqual({ amount: 12500, currency: 'KWD' });
    expect(readAgain(usd(1250), 'EUR')).toEqual({ amount: 1250, currency: 'EUR' });
    expect(readAgain(usd(1200), 'JPY')).toEqual({ amount: 12, currency: 'JPY' });
    expect(readAgain(usd(10000), 'JPY')).toEqual({ amount: 100, currency: 'JPY' });
    expect(readAgain(usd(0), 'JPY')).toEqual({ amount: 0, currency: 'JPY' });
    expect(readAgain(usd(-1200), 'JPY')).toEqual({ amount: -12, currency: 'JPY' });
    expect(readAgain(usd(1250), 'JPY')).toBeNull();
    expect(readAgain(usd(5), 'JPY')).toBeNull();
    expect(readAgain(usd(Number.MAX_SAFE_INTEGER), 'KWD')).toBeNull();
  });
});

describe.each([
  ['create', create],
  ['edit', edit],
])('an amount typed into an empty money field, mode %s', (_mode, settings) => {
  it('waits for the currency and then saves once in the base currency', async () => {
    await show(settings);
    await setValue(field(PRICE), '12.50');
    await press();
    expect(saves()).toBe(0);
    expect(submitButton().disabled).toBe(true);
    expect(submitButton().textContent).toBe('Waiting for the currency…');
    await money.answer('EUR');
    await wait(0);
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
    expect($('[data-slot=form-saved]')).not.toBeNull();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('is not saved when the currency cannot be learned, until it is', async () => {
    await show(settings);
    await setValue(field(PRICE), '12.50');
    await money.fail();
    await press();
    expect(saves()).toBe(0);
    expect(refusal()?.getAttribute('role')).toBe('alert');
    expect(refusal()?.textContent).toContain('nothing was saved');
    expect(field(PRICE).value).toBe('12.50');
    if (settings.mode === 'create') expect(field(TITLE).value).toBe('New');
    await money.answer('EUR');
    await wait(0);
    // A refused save does not go on by itself; the next press saves.
    expect(saves()).toBe(0);
    expect(refusal()).toBeNull();
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
  });

  it('is in the base currency when that is known already', async () => {
    await show(settings);
    await money.answer('EUR');
    expect($(`[data-field="${PRICE}"]`)?.textContent).toContain('EUR');
    await setValue(field(PRICE), '12.50');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
  });
});

describe('the base currency', () => {
  it.each([
    ['KWD', '12.50', 12500],
    ['JPY', '12', 12],
    ['USD', '12.50', 1250],
  ])('%s: %s is read by its major units', async (currency, text, amount) => {
    await show();
    await setValue(field(PRICE), text);
    await press();
    expect(saves()).toBe(0);
    await money.answer(currency);
    await wait(0);
    expect(sent(PRICE)).toEqual({ amount, currency });
  });

  it('refuses an amount with more decimals than it has, and keeps the text', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await press();
    await money.answer('JPY');
    await wait(0);
    expect(saves()).toBe(0);
    expect(field(PRICE).value).toBe('12.50');
    // Said by the form, or by an input that reads its text again itself.
    expect(complaint(PRICE)).not.toBeNull();
    expect(submitButton().disabled).toBe(false);
    await press();
    expect(saves()).toBe(0);
    await setValue(field(PRICE), '13');
    expect(complaint(PRICE)).toBeNull();
    await press();
    expect(sent(PRICE)).toEqual({ amount: 13, currency: 'JPY' });
  });

  it('reads a text refused in the guessed currency again: it stands as typed, and is saved', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await setValue(field(PRICE), '12.505');
    await press();
    await money.answer('KWD');
    await wait(0);
    // The press was refused, not put off: nothing is saved without another one.
    expect(saves()).toBe(0);
    // The refused text is neither replaced by the amount before it nor dropped. The input itself
    // reads it in the currency that is known now and shown beside it, so nothing is asked again.
    expect(field(PRICE).value).toBe('12.505');
    expect($(`[data-field="${PRICE}"]`)?.textContent).toContain('KWD');
    expect(complaint(PRICE)).toBeNull();
    await press();
    expect(sent(PRICE)).toEqual({ amount: 12505, currency: 'KWD' });
  });

  it('keeps a text the base currency refuses as well, and saves nothing until it is changed', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await setValue(field(PRICE), '12.5055');
    await money.answer('KWD');
    await wait(0);
    expect(field(PRICE).value).toBe('12.5055');
    expect(complaint(PRICE)).not.toBeNull();
    await press();
    expect(saves()).toBe(0);
    await setValue(field(PRICE), '12.506');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 12506, currency: 'KWD' });
  });

  it('leaves the text alone when it arrives while the person types', async () => {
    await show();
    await setValue(field(PRICE), '1');
    await money.answer('EUR');
    expect(field(PRICE).value).toBe('1');
    await setValue(field(PRICE), '15');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1500, currency: 'EUR' });
  });

  it('is the one the person saw, also when another one is told later', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await money.answer('EUR');
    await money.answer('KWD');
    await setValue(field(COST), '1.505');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
    expect(rt.creates[0]?.values[COST]).toEqual({ amount: 1505, currency: 'KWD' });
  });

  it('stays beside an amount typed in it when another one is told later', async () => {
    await show();
    await money.answer('EUR');
    await setValue(field(PRICE), '12.50');
    await money.answer('KWD');
    expect($(`[data-field="${PRICE}"]`)?.textContent).toContain('EUR');
    await setValue(field(PRICE), '13.50');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1350, currency: 'EUR' });
  });

  it('stays in use when a later read fails or starts again', async () => {
    await show();
    await money.answer('EUR');
    await money.fail();
    await money.load();
    await setValue(field(PRICE), '12.50');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
  });

  it('is used by a second record typed after a save', async () => {
    await show();
    await setValue(field(PRICE), '1');
    await press();
    await money.answer('EUR');
    await wait(0);
    expect(sent(PRICE)).toEqual({ amount: 100, currency: 'EUR' });
    await setValue(field(TITLE), 'Second');
    await setValue(field(PRICE), '2');
    await press();
    expect(rt.creates[1]?.values[PRICE]).toEqual({ amount: 200, currency: 'EUR' });
  });

  it('holds for two money fields in one save', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await setValue(field(COST), '3');
    await press();
    await money.answer('KWD');
    await wait(0);
    expect(sent(PRICE)).toEqual({ amount: 12500, currency: 'KWD' });
    expect(rt.creates[0]?.values[COST]).toEqual({ amount: 3000, currency: 'KWD' });
  });
});

describe('a currency that is not a guess', () => {
  it('a stored one stays, also when the field is emptied and filled again', async () => {
    stored({ [PRICE]: { amount: 700, currency: 'USD' }, [COST]: { amount: 900, currency: 'GBP' } });
    await show(edit);
    await setValue(field(PRICE), '');
    await setValue(field(PRICE), '8');
    await setValue(field(COST), '');
    await setValue(field(COST), '9.50');
    await press();
    // Nothing is guessed, so the save does not wait for the context.
    expect(sent(PRICE)).toEqual({ amount: 800, currency: 'USD' });
    expect(rt.updates[0]?.values[COST]).toEqual({ amount: 950, currency: 'GBP' });
  });

  it('a stored one stays after the answer', async () => {
    stored({ [PRICE]: { amount: 700, currency: 'USD' } });
    await show(edit);
    await money.answer('EUR');
    await setValue(field(PRICE), '');
    await setValue(field(PRICE), '8');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 800, currency: 'USD' });
  });

  const copyFrom = [
    { typeId: DEAL_TYPE, recordId: { var: 'page.deal' }, fields: [{ from: D_AMOUNT, to: PRICE }] },
  ];
  it.each([false, true])('a copied one stays, typed again: %s', async (typedAgain) => {
    rt.server.row = { ...row(21), values: { [D_AMOUNT]: { amount: 500, currency: 'USD' } } };
    await show({ ...create, copyFrom });
    if (typedAgain) {
      await setValue(field(PRICE), '');
      await setValue(field(PRICE), '6');
    }
    await press();
    expect(sent(PRICE)).toEqual({ amount: typedAgain ? 600 : 500, currency: 'USD' });
  });

  it.each(['1', 'abc'])(
    'a copy that arrives after %s was typed does not turn the guess into a choice',
    async (text) => {
      rt.server.status = 'pending';
      rt.server.row = null;
      await show({ ...create, copyFrom });
      await setValue(field(PRICE), text);
      rt.server.status = 'success';
      rt.server.row = { ...row(21), values: { [D_AMOUNT]: { amount: 500, currency: 'GBP' } } };
      await show({ ...create, copyFrom });
      expect(field(PRICE).value).toBe(text);
      await setValue(field(PRICE), '12');
      await press();
      expect(saves()).toBe(0);
      await money.answer('EUR');
      await wait(0);
      expect(sent(PRICE)).toEqual({ amount: 1200, currency: 'EUR' });
    },
  );

  it('a default beside a guess is sent as it is', async () => {
    const defaults = [{ field: QTY, from: { value: 4 } }];
    await show({ ...create, defaults });
    await setValue(field(PRICE), '1');
    await press();
    await money.answer('EUR');
    await wait(0);
    expect(sent(QTY)).toBe(4);
  });
});

describe('while the save waits', () => {
  beforeEach(async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await press();
    expect(submitButton().disabled).toBe(true);
  });

  it('a second press sends nothing more', async () => {
    await act(async () => {
      ($('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(saves()).toBe(0);
    await money.answer('EUR');
    await wait(5);
    expect(saves()).toBe(1);
  });

  it('what is typed meanwhile is saved; an emptied amount does not send early', async () => {
    await setValue(field(PRICE), '');
    await wait(0);
    expect(saves()).toBe(0);
    await setValue(field(PRICE), '15');
    await setValue(field(QTY), '3');
    await money.answer('EUR');
    await wait(0);
    expect(sent(PRICE)).toEqual({ amount: 1500, currency: 'EUR' });
    expect(rt.creates[0]?.values[QTY]).toBe(3);
  });

  it('everything is checked again', async () => {
    await setValue(field(TITLE), '');
    await money.answer('EUR');
    await wait(0);
    expect(saves()).toBe(0);
    expect($(`[data-field="${TITLE}"] [data-slot=field-required]`)).not.toBeNull();
    expect(submitButton().disabled).toBe(false);
    await setValue(field(TITLE), 'New');
    await setValue(field(PRICE), 'abc');
    await press();
    expect(saves()).toBe(0);
  });

  it('Cancel ends the wait', async () => {
    await click(cancelButton());
    expect(emit.mock.calls).toEqual([['cancelled']]);
    await money.answer('EUR');
    await wait(5);
    expect(saves()).toBe(0);
    expect(field(PRICE).value).toBe('');
  });

  it('a form that is gone sends nothing', async () => {
    await view.render(null);
    await money.answer('EUR');
    await wait(5);
    expect(saves()).toBe(0);
  });

  it('a context that fails refuses the save with the sentence', async () => {
    await money.fail();
    await wait(0);
    expect(saves()).toBe(0);
    expect(refusal()).not.toBeNull();
    expect(submitButton().disabled).toBe(false);
    expect(field(PRICE).value).toBe('12.50');
  });
});

it('Cancel ends the wait of a form that could be saved as it starts', async () => {
  await show({ ...create, defaults: [{ field: TITLE, from: { value: 'Default' } }] });
  await setValue(field(PRICE), '12.50');
  await press();
  await click(cancelButton());
  expect(submitButton().textContent).toBe('Save');
  await money.answer('EUR');
  await wait(5);
  expect(saves()).toBe(0);
});

it('reports a conflict of a save that waited, with the amount in the base currency kept', async () => {
  rt.conflict = { ...row(7), version: 4, values: { [TITLE]: 'Theirs' } };
  await show(edit);
  await setValue(field(PRICE), '12.50');
  await press();
  await money.answer('EUR');
  await wait(5);
  expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'EUR' });
  expect($('[data-slot=form-conflict]')).not.toBeNull();
  expect(field(PRICE).value).toBe('12.50');
});

describe('a form that has no guessed amount', () => {
  it('neither waits for the context nor is refused for it', async () => {
    await show();
    await press();
    expect(rt.creates).toHaveLength(1);
    await money.fail();
    await setValue(field(TITLE), 'Second');
    // Typed and emptied again.
    await setValue(field(PRICE), '5');
    await setValue(field(PRICE), '');
    await press();
    expect(rt.creates).toHaveLength(2);
    expect(rt.creates[1]?.values).not.toHaveProperty(PRICE);
  });

  it('does not ask for the context without a money field that can be edited', async () => {
    await show({ ...create, sections: [{ fields: [TITLE, QTY] }] });
    expect(money.asked).toBe(0);
    const readonly = moneyType();
    rt = formRuntime({
      type: {
        ...readonly,
        fields: readonly.fields.map((f) => (f.type === 'money' ? { ...f, readonly: true } : f)),
      },
    });
    rt.runtime.useMoney = money.useMoney;
    await show(create);
    expect(money.asked).toBe(0);
  });

  it('asks for the context again when a press was refused', async () => {
    await show();
    const before = money.asked;
    expect(before).toBeGreaterThan(0);
    await setValue(field(PRICE), '1');
    await money.fail();
    await press();
    expect(money.asked).toBe(before + 1);
  });

  it('saves as before with a runtime that has no useMoney', async () => {
    const { useMoney: _none, ...without } = rt.runtime;
    await show(create, without);
    await setValue(field(PRICE), '12.50');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: 'USD' });
  });
});

describe.each([
  ['the input', false],
  ['the stand-in', true],
])('a money field nobody touched, with %s', (_input, standIn) => {
  const defaults = [{ field: TITLE, from: { value: 'Default' } }];
  const copyFrom = [
    { typeId: DEAL_TYPE, recordId: { var: 'page.deal' }, fields: [{ from: D_AMOUNT, to: PRICE }] },
  ];
  beforeEach(() => {
    input.standIn = standIn;
  });

  it.each(['before', 'after'])('is not in a create sent %s the answer', async (when) => {
    await show({ ...create, defaults });
    // Cancel drops the title that `show` typed: nothing is typed, the title comes from the page.
    await click(cancelButton());
    if (when === 'after') await money.answer('KWD');
    await press();
    expect(rt.creates).toEqual([{ typeId: TYPE, values: { [TITLE]: 'Default' } }]);
  });

  it.each(['before', 'after'])('is not in an update sent %s the answer', async (when) => {
    stored({ [PRICE]: { amount: 700, currency: 'GBP' } });
    // `defaults` and `copyFrom` are for a new record: an edit takes neither.
    await show({ ...edit, defaults, copyFrom });
    if (when === 'after') await money.answer('KWD');
    // Untouched: Save is off, and a submit that comes anyway sends nothing.
    expect(submitButton().disabled).toBe(true);
    await act(async () => {
      ($('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(saves()).toBe(0);
    await setValue(field(QTY), '3');
    await press();
    // Neither the stored amount nor the empty one is sent, nor the default of the title.
    expect(rt.updates.map((u) => u.values)).toEqual([{ [QTY]: 3 }]);
  });
});

describe('with an input that reads its text again and offers a choice', () => {
  beforeEach(() => {
    input.standIn = true;
  });
  const choose = (code: string) => setValue($(`[data-field="${PRICE}"] select`), code);

  it.each([
    ['EUR', '12.50', 1250],
    ['KWD', '12.50', 12500],
    ['KWD', '12.505', 12505],
    ['USD', '12.50', 1250],
  ])('%s: one save of %s with the right amount', async (currency, text, amount) => {
    await show();
    expect($('[data-slot=stand-in]')).not.toBeNull();
    await setValue(field(PRICE), text);
    // Text the guessed currency refuses is refused at the press; it is good after the answer.
    await press();
    await money.answer(currency);
    await wait(5);
    if (text === '12.505') {
      expect(saves()).toBe(0);
      expect(again(PRICE)).toBeNull();
      await press();
    }
    expect(sent(PRICE)).toEqual({ amount, currency });
  });

  it('saves nothing when the input refuses its text in the base currency', async () => {
    await show();
    await setValue(field(PRICE), '12.50');
    await press();
    await money.answer('JPY');
    await wait(5);
    expect(saves()).toBe(0);
    expect(field(PRICE).value).toBe('12.50');
    await setValue(field(PRICE), '12');
    await press();
    expect(sent(PRICE)).toEqual({ amount: 12, currency: 'JPY' });
  });

  it.each([
    ['before', 'GBP'],
    ['after', 'GBP'],
    ['after', 'USD'],
  ])('keeps a currency chosen %s the answer: %s', async (when, code) => {
    await show();
    await setValue(field(PRICE), '12.50');
    if (when === 'after') await money.answer('KWD');
    await choose(code);
    // Not a guess any more: the save does not wait.
    await press();
    expect(sent(PRICE)).toEqual({ amount: 1250, currency: code });
  });
});

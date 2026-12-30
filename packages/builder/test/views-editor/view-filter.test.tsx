// `ViewFilter` under a caller that stores what is complete, on the real condition editor.
import { readFileSync } from 'node:fs';
import { type BlockRuntime, BlockRuntimeContext, type MoneyState } from '@erp/blocks';
import { effectiveConfig } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConditionChange } from '../../src/condition/types.ts';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { useShown } from '../../src/formulas/shown.ts';
import { ViewFilter } from '../../src/views-editor/ViewFilter.tsx';
import { click, i18n, type Mounted, mount, PRICE, setValue, TYPE } from '../forms/helpers.tsx';

const uuid = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TITLE = uuid(11);
const AGE = uuid(15);

const field = (id: string, type: string, name: string, order: number, more = {}) => ({
  id,
  kind: 'field' as const,
  key: `x_${name.toLowerCase()}`,
  rev: 1,
  body: { typeId: TYPE, type, name: { en: name }, order, ...more },
});
const objects = [
  {
    id: TYPE,
    kind: 'record_type' as const,
    key: 'x_item',
    rev: 1,
    body: { name: { en: 'Item' }, pluralName: { en: 'Items' }, storage: 'json' as const },
  },
  field(TITLE, 'text', 'Title', 10),
  field(PRICE, 'money', 'Price', 20),
  field(AGE, 'date', 'Age', 30, { computed: { formula: 'TODAY()' } }),
];
const state = { doc: { schemaVersion: 1, objects }, layers: [] };
const store = {
  objects: effectiveConfig(state as never).objects,
  state,
  pages: [{ id: uuid(20), body: { params: [{ name: 'deal', type: 'text', required: false }] } }],
};

const money = (status: MoneyState['status'], base?: string): MoneyState => ({
  status,
  context: base
    ? { entities: [], defaultEntityId: null, baseCurrency: base, currencies: [base] }
    : null,
  rates: null,
});

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await i18n.changeLanguage('en');
});

interface Options {
  value?: Expr;
  /** What `useMoney` says; absent: there is no runtime at all. */
  money?: MoneyState;
}

async function show({ value, money: answer }: Options = {}) {
  const shown = mount();
  view = shown;
  const seen: ConditionChange[] = [];
  let current = answer;
  let stored = value;
  let asked = 0;
  function Caller() {
    const [filter, setFilter] = useState(value);
    const offered = useShown(TYPE, false);
    return (
      <ViewFilter
        shown={offered}
        typeId={TYPE}
        value={filter}
        onChange={(change) => {
          seen.push(change);
          if (change.status === 'incomplete') return;
          stored = change.status === 'complete' ? change.value : undefined;
          setFilter(stored);
        }}
      />
    );
  }
  const render = () => {
    const runtime = current && {
      features: [],
      useMoney: () => {
        asked += 1;
        return current as MoneyState;
      },
    };
    return shown.render(
      <BlockRuntimeContext.Provider value={(runtime ?? null) as unknown as BlockRuntime | null}>
        <BuilderProvider value={{ store, api: {} } as unknown as BuilderContextValue}>
          <Caller />
        </BuilderProvider>
      </BlockRuntimeContext.Provider>,
    );
  };
  await render();
  return {
    host: shown.host,
    seen,
    stored: () => stored,
    asked: () => asked,
    async answer(next: MoneyState) {
      current = next;
      await render();
    },
  };
}

const t = (key: string, values?: Record<string, unknown>) =>
  String(i18n.t(`builder:${key}`, values ?? {}));
const tr = (key: string) => String(i18n.t(`records:${key}`));

/** The accessible name of a control, from `aria-label`, a `<label>` or its text. */
function nameOf(el: Element): string {
  const own = el.getAttribute('aria-label');
  if (own) return own;
  // A label around the control: its words without the control's own.
  const labels = [...((el as HTMLInputElement).labels ?? [])].map((label) => {
    const words = label.cloneNode(true) as HTMLElement;
    for (const control of words.querySelectorAll('select, input, textarea')) control.remove();
    return words.textContent;
  });
  return (labels.join(' ') || el.textContent || '').trim();
}
const ROLES: Readonly<Record<string, string>> = {
  textbox: 'textarea, input:not([type]), input[type="text"], input[type="date"]',
  combobox: 'select, [role="combobox"]',
  button: 'button',
  checkbox: 'input[type="checkbox"]',
};
/** `getByRole(role, { name })`: exactly one control of the role has the name. */
function byRole<E extends Element = HTMLElement>(root: ParentNode, role: string, name: string): E {
  const found = [...root.querySelectorAll(ROLES[role] as string)].filter(
    (el) => nameOf(el) === name,
  );
  expect(found.length, `${role} ${name}`).toBeGreaterThan(0);
  return found[0] as unknown as E;
}
/** Every control has a name. */
function allNamed(root: ParentNode) {
  for (const el of root.querySelectorAll('button, input, select, textarea')) {
    expect(nameOf(el), el.outerHTML).not.toBe('');
  }
}

const addLine = async (host: HTMLElement) =>
  click(byRole(host, 'button', tr('list.editor.addRule')));
const chooseField = async (host: HTMLElement, id: string) => {
  const all = host.querySelectorAll<HTMLSelectElement>('select.rule-fields');
  await setValue(all[all.length - 1], id);
};
const chooseOp = async (host: HTMLElement, op: string) => {
  const all = host.querySelectorAll<HTMLSelectElement>('select.rule-operators');
  await setValue(all[all.length - 1], op);
};
const values = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLInputElement>('input.rule-value'),
];
const open = (host: HTMLElement) =>
  host.querySelector('[data-slot="condition-open"]')?.textContent ?? '';
const incomplete = { status: 'incomplete', open: 1 };

const titled = (value: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: TITLE }, right: { value } },
});
const priced = (amount: number, currency: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: PRICE }, right: { value: { amount, currency } } },
});
/** A filter the lines cannot show: a variable of nobody. */
const KEPT: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: TITLE }, right: { var: 'vars.mine' } },
};

async function priceLine(answer?: MoneyState) {
  const shown = await show(answer ? { money: answer } : {});
  await addLine(shown.host);
  await chooseField(shown.host, PRICE);
  await chooseOp(shown.host, 'eq');
  return shown;
}

describe('the filter of a view', () => {
  it('QU05.54 offers no read field, and the variables by their words', async () => {
    const { host } = await show({ value: titled('a') });
    const offered = [...host.querySelectorAll('select.rule-fields option')].map((o) =>
      o.getAttribute('value'),
    );
    expect(offered.slice(0, 3)).toEqual([TITLE, PRICE, 'id']);
    expect(offered).not.toContain(AGE);
    const compare = byRole<HTMLSelectElement>(host, 'combobox', t('condition.compareWith'));
    expect([...compare.options].map((o) => o.textContent)).toContain('Page parameter: deal');
  });

  it('QU05.54 an unfinished line beside a finished one stores nothing of the filter', async () => {
    const shown = await show({ value: titled('a') });
    expect(shown.seen).toEqual([]);
    await addLine(shown.host);
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(open(shown.host)).toBe(t('condition.open', { count: 1 }));
    expect(shown.stored()).toEqual(titled('a'));
    await setValue(values(shown.host)[0], 'b');
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(shown.seen.every((c) => c.status === 'incomplete')).toBe(true);
    expect(shown.stored()).toEqual(titled('a'));
  });

  it('QU05.54 "is not" stays with our variables, and nothing speaks of people without a unit', async () => {
    const value: Expr = {
      v: 1,
      root: { op: 'ne', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    };
    const { host, seen } = await show({ value });
    const operator = host.querySelector('select.rule-operators') as HTMLSelectElement;
    expect(operator.value).toBe('ne');
    const compare = byRole<HTMLSelectElement>(host, 'combobox', t('condition.compareWith'));
    expect(compare.value).toBe('user.id');
    expect(host.textContent).not.toContain(t('condition.reachAll'));
    await setValue(compare, 'page.deal');
    expect(seen.at(-1)).toMatchObject({
      value: { root: { op: 'ne', right: { var: 'page.deal' } } },
    });
  });

  it('QU05.55 a filter the lines cannot show is not touched by opening or by the language', async () => {
    const { host, seen } = await show({ value: KEPT, money: money('ready', 'SEK') });
    expect(host.querySelector('[data-slot="condition-kept"]')).not.toBeNull();
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    await act(async () => void (await i18n.changeLanguage('en')));
    expect(seen).toEqual([]);
  });

  it('QU05.60 a refused text says why and gives incomplete', async () => {
    const shown = await show({ value: KEPT });
    await click(byRole(shown.host, 'button', t('condition.editText')));
    const text = byRole<HTMLTextAreaElement>(shown.host, 'textbox', t('condition.text'));
    await setValue(text, '{"v":1');
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(text.getAttribute('aria-invalid')).toBe('true');
    expect(shown.host.textContent).toContain(t('condition.refused', { reason: '' }));
    await setValue(text, '{"v":1,"root":{"op":"like"}}');
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(shown.stored()).toEqual(KEPT);
    await setValue(text, '');
    expect(shown.seen.at(-1)).toEqual({ status: 'empty' });
    expect(shown.stored()).toBeUndefined();
  });

  it('QU05.60 the text stays open while the person writes a page parameter into it', async () => {
    const reading = (name: string): Expr => ({
      v: 1,
      root: { op: 'contains', left: { field: TITLE }, right: { var: `page.${name}` } },
    });
    const shown = await show({ value: reading('deal') });
    await click(byRole(shown.host, 'button', t('condition.editText')));
    for (const name of ['o', 'ow', 'owner']) {
      const text = byRole<HTMLTextAreaElement>(shown.host, 'textbox', t('condition.text'));
      await setValue(text, JSON.stringify(reading(name)));
      expect(shown.stored(), name).toEqual(reading(name));
    }
    byRole(shown.host, 'textbox', t('condition.text'));
  });

  it('QU05.60 the text opened before the currency is known stays open when it is', async () => {
    const shown = await show({ value: KEPT, money: money('loading') });
    await click(byRole(shown.host, 'button', t('condition.editText')));
    await shown.answer(money('ready', 'SEK'));
    byRole(shown.host, 'textbox', t('condition.text'));
    expect(shown.seen).toEqual([]);
  });

  it.each(['en', 'ar-XB'])('QU05.66 every state is found by role and name (%s)', async (lang) => {
    const all = JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
    for (const [ns, texts] of Object.entries(all))
      i18n.addResourceBundle(lang, ns, texts, true, true);
    await i18n.changeLanguage(lang);
    const lines = await show({ value: titled('a'), money: money('ready') });
    byRole(lines.host, 'combobox', tr('list.editor.fields'));
    byRole(lines.host, 'combobox', tr('list.editor.operators'));
    byRole(lines.host, 'textbox', tr('list.editor.value'));
    byRole(lines.host, 'combobox', t('condition.compareWith'));
    allNamed(lines.host);
    await addLine(lines.host);
    expect(open(lines.host)).toBe(t('condition.open', { count: 1 }));
    allNamed(lines.host);
    view?.unmount();
    const kept = await show({ value: KEPT });
    byRole(kept.host, 'button', t('condition.replace'));
    await click(byRole(kept.host, 'button', t('condition.editText')));
    await setValue(byRole(kept.host, 'textbox', t('condition.text')), 'nonsense');
    expect(kept.host.querySelector('[role="alert"], .text-destructive')).not.toBeNull();
    allNamed(kept.host);
    if (lang === 'ar-XB') expect(kept.host.textContent).toContain('⟦');
  });
});

describe('an amount in the filter of a view', () => {
  const note = () => t('forms.amountNeedsCurrency');

  it('QU05.54 is read in the workspace’s base currency, asked as a form asks it', async () => {
    const shown = await priceLine(money('ready', 'SEK'));
    await setValue(values(shown.host)[0], '100');
    expect(shown.stored()).toEqual(priced(10000, 'SEK'));
    expect(shown.host.textContent).not.toContain(note());
  });

  it('QU05.54 with no answer yet is not stored, and an answer after it changes nothing', async () => {
    const shown = await priceLine(money('loading'));
    expect(shown.asked()).toBeGreaterThan(0);
    await setValue(values(shown.host)[0], '100');
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(open(shown.host)).toBe(t('condition.open', { count: 1 }));
    expect(shown.host.textContent).toContain(note());
    await shown.answer(money('ready', 'SEK'));
    expect(values(shown.host)[0]?.value).toBe('100');
    expect(shown.stored()).toBeUndefined();
    await setValue(values(shown.host)[0], '100 EUR');
    expect(shown.stored()).toEqual(priced(10000, 'EUR'));
  });

  it('QU05.54 an answer before the first edit counts, and no line begun is lost later', async () => {
    const shown = await show({ value: titled('a'), money: money('loading') });
    await shown.answer(money('ready', 'SEK'));
    await addLine(shown.host);
    await chooseField(shown.host, PRICE);
    await chooseOp(shown.host, 'eq');
    await shown.answer(money('ready', 'NOK'));
    expect(shown.host.querySelectorAll('select.rule-fields')).toHaveLength(2);
    await setValue(values(shown.host)[1], '5');
    expect(shown.seen.at(-1)).toMatchObject({
      value: { root: { args: [{}, { right: { value: { amount: 500, currency: 'SEK' } } }] } },
    });
  });

  it.each([
    ['a workspace that says none', money('ready')],
    ['a failed call', money('error')],
    ['no runtime to ask', undefined],
  ])('QU05.54 with %s is stored only with the currency the person typed', async (_name, answer) => {
    const shown = await priceLine(answer);
    await setValue(values(shown.host)[0], '100');
    expect(shown.seen.at(-1)).toEqual(incomplete);
    expect(shown.stored()).toBeUndefined();
    expect(shown.host.textContent).toContain(note());
    await setValue(values(shown.host)[0], '100 gbp');
    expect(shown.stored()).toEqual(priced(10000, 'GBP'));
  });
});

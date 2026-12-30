// Amounts in a condition are read and written with the decimal sign of the person's language, as in
// the money field; one with two readings is never handed on, and the editor says why.
import type { Expr } from '@erp/records/expr';
import { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConditionWords, treeOf } from '../../src/condition/index.ts';
import { linesIn } from '../../src/condition/model.ts';
import type { ConditionChange, Lines } from '../../src/condition/types.ts';
import { ExprEditor, FormLookupsProvider } from '../../src/index.tsx';
import {
  click,
  PRICE as FORM_PRICE,
  i18n,
  lookups,
  type Mounted,
  mount,
  setValue,
  TYPE,
} from '../forms/helpers.tsx';
import { FIELDS, PRICE, TITLE } from './cases.ts';
import { names, type Shown, show } from './kit.tsx';

let shown: Shown | undefined;
let view: Mounted | undefined;
afterEach(async () => {
  shown?.view.unmount();
  view?.unmount();
  shown = undefined;
  view = undefined;
  await i18n.changeLanguage('en');
});

const speak = (lang: string) =>
  act(async () => {
    await i18n.changeLanguage(lang);
  });
const over = (field: string, amount: number, currency: string): Expr => ({
  v: 1,
  root: { op: 'gte', left: { field }, right: { value: { amount, currency } } },
});
const input = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input.rule-value');
const TWO = /This amount can be read in two ways/;

describe('the condition editor', () => {
  it('writes a stored amount with the sign of the language, and hands nothing on', async () => {
    await i18n.changeLanguage('de');
    shown = await show({ value: over(PRICE, 2500, 'KWD') });
    expect(input(shown.view.host)?.value).toBe('2,500 KWD');
    // So does the name of the button that takes the line away.
    const remove = () => shown?.view.host.querySelector('.rule-remove')?.getAttribute('aria-label');
    expect(remove()).toContain('2,500 KWD');
    await speak('en');
    expect(remove()).toContain('2.500 KWD');
    expect(input(shown.view.host)?.value).toBe('2.500 KWD');
    expect(shown.seen).toEqual([]);
  });

  it('reads what is typed by the language, and holds back what has two readings', async () => {
    shown = await show({ value: over(PRICE, 1000, 'KWD') });
    await setValue(input(shown.view.host), '2,500 KWD');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    expect(shown.view.host.textContent).toMatch(TWO);
    await setValue(input(shown.view.host), '2.500 KWD');
    expect(shown.seen.at(-1)).toEqual({ status: 'complete', value: over(PRICE, 2500, 'KWD') });
    expect(shown.view.host.textContent).not.toMatch(TWO);
  });

  it('another language keeps an unfinished line and says when the text became readable', async () => {
    const two: Expr = {
      v: 1,
      root: {
        op: 'and',
        args: [
          over(PRICE, 1050, 'EUR').root,
          { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } },
        ],
      },
    };
    shown = await show({ value: two });
    await setValue(input(shown.view.host), '2,500 KWD');
    const before = shown.seen.length;
    await speak('de');
    expect(input(shown.view.host)?.value).toBe('2,500 KWD');
    expect(shown.view.host.textContent).not.toMatch(TWO);
    const said = shown.seen.slice(before) as ConditionChange[];
    expect(said).toHaveLength(1);
    expect(JSON.stringify(said[0])).toContain('{"amount":2500,"currency":"KWD"}');
  });
});

describe('amounts of lines in another language', () => {
  it('are written anew at every depth and in lists; what cannot be read and what is no amount stay', () => {
    const lines = (a: string, b: string): Lines => ({
      combinator: 'and',
      rules: [
        { field: TITLE, operator: 'eq', value: '10.50 EUR' },
        {
          combinator: 'or',
          rules: [{ field: PRICE, operator: 'in', value: [a, '2,5000 EUR', { var: 'x' }] }],
        },
        { field: PRICE, operator: 'gte', value: b },
      ],
    });
    const en = lines('1234.50 EUR', '2.500 KWD');
    expect(linesIn(en, FIELDS, 'en', 'de')).toEqual(lines('1234,50 EUR', '2,500 KWD'));
    expect(linesIn(linesIn(en, FIELDS, 'en', 'de'), FIELDS, 'de', 'en')).toEqual(en);
  });
});

describe('the words of a condition', () => {
  it('write an amount as the language does', async () => {
    await i18n.changeLanguage('de');
    view = mount();
    await view.render(<ConditionWords node={treeOf(over(PRICE, 1050, 'EUR'))} names={names} />);
    expect(view.host.textContent).toContain('10,50 EUR');
  });
});

describe('the expression editor', () => {
  it('says why an amount with two readings waits, and hands on nothing', async () => {
    const seen: (Expr | undefined)[] = [];
    view = mount();
    await view.render(
      <FormLookupsProvider lookups={lookups}>
        <ExprEditor
          typeId={TYPE}
          value={over(FORM_PRICE, 1000, 'KWD')}
          onChange={(e) => seen.push(e)}
        />
      </FormLookupsProvider>,
    );
    await setValue(input(view.host), '2,500 KWD');
    expect(view.host.textContent).toMatch(TWO);
    expect(seen).toEqual([]);
    await setValue(input(view.host), '2.500 KWD');
    expect(view.host.textContent).not.toMatch(TWO);
    expect(seen).toEqual([over(FORM_PRICE, 2500, 'KWD')]);
  });

  async function open(value: Expr | undefined) {
    const seen: (Expr | undefined)[] = [];
    function Held() {
      const [held, set] = useState(value);
      const take = (e: Expr | undefined) => {
        seen.push(e);
        set(e);
      };
      return (
        <FormLookupsProvider lookups={lookups}>
          <ExprEditor typeId={TYPE} value={held} onChange={take} />
        </FormLookupsProvider>
      );
    }
    view = mount();
    await view.render(<Held />);
    return { seen, host: view.host };
  }

  it('writes a stored amount with the sign of the language, and hands nothing on', async () => {
    const { seen, host } = await open(over(FORM_PRICE, 1050, 'EUR'));
    await speak('de');
    expect(input(host)?.value).toBe('10,50 EUR');
    await speak('en');
    expect(input(host)?.value).toBe('10.50 EUR');
    expect(seen).toEqual([]);
  });

  it('another language keeps an amount that waits, and a line only begun', async () => {
    const { seen, host } = await open(over(FORM_PRICE, 1050, 'EUR'));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add condition');
    await click(add);
    await setValue(input(host), '250');
    const waits = () => host.textContent?.includes(String(i18n.t('builder:forms.amountWaits')));
    expect(waits()).toBe(true);
    await speak('de');
    expect(input(host)?.value).toBe('250');
    expect(host.querySelectorAll('.rule')).toHaveLength(2);
    expect(waits()).toBe(true);
    expect(seen).toEqual([]);
  });

  it('another language hands on an amount that has one reading there', async () => {
    const { seen, host } = await open(over(FORM_PRICE, 1000, 'KWD'));
    await setValue(input(host), '2,500 KWD');
    expect(seen).toEqual([]);
    await speak('de');
    expect(input(host)?.value).toBe('2,500 KWD');
    expect(host.textContent).not.toMatch(TWO);
    expect(seen).toEqual([over(FORM_PRICE, 2500, 'KWD')]);
  });

  it('another language keeps the text of an expression the lines cannot show', async () => {
    const { seen, host } = await open({ v: 1, root: { op: 'empty', arg: { var: 'page.item' } } });
    await setValue(host.querySelector('textarea'), '{"v":1,');
    await speak('de');
    expect(host.querySelector('textarea')?.value).toBe('{"v":1,');
    expect(seen).toEqual([]);
  });
});

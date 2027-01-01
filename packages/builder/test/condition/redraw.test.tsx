// A condition may have a hundred lines: a line is drawn again only when something of it changed.
import type { Expr } from '@erp/records/expr';
import { act } from 'react';
import { afterEach, expect, it } from 'vitest';
import { linesIn } from '../../src/condition/model.ts';
import type { ConditionVariable } from '../../src/condition/types.ts';
import { i18n } from '../forms/helpers.tsx';
import { FIELDS, PRICE, TITLE } from './cases.ts';
import { rules, type Shown, setValue, show } from './kit.tsx';

let shown: Shown | undefined;
afterEach(async () => {
  shown?.view.unmount();
  shown = undefined;
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

/** A line asks each variable whether it fits its field, once per drawing. */
let drawn = 0;
const variables: ConditionVariable[] = [
  {
    name: 'user.id',
    kind: 'value',
    label: 'me',
    mayBeEmpty: false,
    fits: () => {
      drawn++;
      return false;
    },
  },
];
const titles = (count: number): Expr => ({
  v: 1,
  root: {
    op: 'or',
    args: Array.from({ length: count }, (_, i) => ({
      op: 'eq' as const,
      left: { field: TITLE },
      right: { value: `Title ${i}` },
    })),
  },
});

it('typing in one line draws that line, and another language draws each line once', async () => {
  shown = await show({ value: titles(10), variables });
  const { host } = shown.view;
  expect(rules(host)).toHaveLength(10);
  expect(drawn).toBe(10);

  drawn = 0;
  const input = rules(host)[7]?.querySelector('input.rule-value');
  await setValue(input as HTMLInputElement, 'Other');
  expect(shown.seen.at(-1)).toMatchObject({ status: 'complete' });
  expect(rules(host)[7]?.querySelector('.rule-remove')?.getAttribute('aria-label')).toContain(
    'Other',
  );
  expect(drawn).toBe(1);

  drawn = 0;
  await act(async () => {
    await i18n.changeLanguage('ar-XB');
  });
  expect(drawn).toBe(10);
});

it('lines without an amount that is written otherwise stay the same object', () => {
  const line = (field: string, value: unknown) => ({ field, operator: 'eq', value });
  const lines = {
    combinator: 'and' as const,
    rules: [line(TITLE, '1.50'), line(PRICE, ['100 JPY']), line(PRICE, 'half typed')],
  };
  expect(linesIn(lines, FIELDS, 'en', 'de')).toBe(lines);
  const amount = { ...lines, rules: [...lines.rules, line(PRICE, '1.50 EUR')] };
  const german = linesIn(amount, FIELDS, 'en', 'de');
  expect(german.rules[3]).toMatchObject({ value: '1,50 EUR' });
  expect(german.rules[0]).toBe(amount.rules[0]);
});

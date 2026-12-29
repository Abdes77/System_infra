// An amount in a condition is typed and written with the decimal sign of the person's language, as
// in the filters and the fields; an amount with two readings is said, never guessed.
import type { Expr } from '@erp/records/expr';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { fromLines, sentenceOf, toLines, treeOf } from '../../src/condition/index.ts';
import { i18n } from '../forms/helpers.tsx';
import { FIELDS, PRICE } from './cases.ts';
import { byLabel, names, type Shown, setValue, show } from './kit.tsx';

const price: Expr = {
  v: 1,
  root: { op: 'gte', left: { field: PRICE }, right: { value: { amount: 1050, currency: 'EUR' } } },
};
const lineOf = (value: string) => ({
  combinator: 'and' as const,
  rules: [{ field: PRICE, operator: 'gte', value }],
});

describe('an amount in the lines and in words', () => {
  it('is written with the decimal sign of the language and read back', () => {
    expect(toLines(price, FIELDS, [])).toEqual(lineOf('10.50 EUR'));
    expect(toLines(price, FIELDS, [], 'sv')).toEqual(lineOf('10,50 EUR'));
    for (const lang of ['en', 'sv']) {
      for (const text of ['10.50 EUR', '10,50 EUR']) {
        expect(fromLines(lineOf(text), FIELDS, [], lang), `${text} in ${lang}`).toEqual({
          status: 'complete',
          value: price,
        });
      }
    }
    const t = (key: string, values?: Record<string, unknown>) => String(i18n.t(key, values ?? {}));
    expect(sentenceOf(treeOf(price), names, t)).toContain('10.50 EUR');
    expect(sentenceOf(treeOf(price), names, t, 'sv')).toContain('10,50 EUR');
  });

  it('with two readings is not finished', () => {
    expect(fromLines(lineOf('2,500 KWD'), FIELDS, [])).toEqual({ status: 'incomplete', open: 1 });
    expect(fromLines(lineOf('2,500 KWD'), FIELDS, [], 'sv')).toMatchObject({ status: 'complete' });
    expect(fromLines(lineOf('2.500 KWD'), FIELDS, [], 'sv')).toEqual({
      status: 'incomplete',
      open: 1,
    });
  });
});

describe('an amount in the condition editor', () => {
  let shown: Shown | undefined;
  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    await shown?.view.unmount();
    shown = undefined;
  });
  const input = () => byLabel(shown?.view.host as HTMLElement, 'Value') as HTMLInputElement;
  const inLanguage = (lang: string) =>
    act(async () => {
      await i18n.changeLanguage(lang);
    });

  it('says that an amount has two readings, and stores nothing of it', async () => {
    shown = await show({ value: price });
    expect(shown.view.host.textContent).not.toContain('two');
    await setValue(input(), '2,500 KWD');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    const said = String(i18n.t('records:field.twoReadings', { sign: '.' }));
    expect(shown.view.host.textContent).toContain(said);
    await setValue(input(), '2.500 KWD');
    expect(shown.seen.at(-1)).toMatchObject({ status: 'complete' });
    expect(shown.view.host.textContent).not.toContain(said);
  });

  it('is written anew in another language, and an unfinished line stays as typed', async () => {
    shown = await show({ value: price });
    expect(input().value).toBe('10.50 EUR');
    await inLanguage('sv');
    expect(input().value).toBe('10,50 EUR');
    expect(shown.seen).toEqual([]);
    await setValue(input(), '2,500 KWD');
    expect(shown.seen.at(-1)).toMatchObject({ status: 'complete' });
    await setValue(input(), '10 E');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    await inLanguage('en');
    expect(input().value).toBe('10 E');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
  });
});

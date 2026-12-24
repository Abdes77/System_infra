// Sentences that would mislead (review of TUI02S02b): a group around one part hides no brackets,
// and a comparison of which the reader may see nothing does not break off after its operator.
import { describe, expect, it } from 'vitest';
import type { ConditionNames, WordsNode } from '../../src/condition/types.ts';
import { sentenceOf, treeOf } from '../../src/condition/words.ts';
import { i18n } from '../forms/helpers.tsx';
import { QUANTITY } from './cases.ts';

const t = (key: string, values?: Record<string, unknown>): string => i18n.t(key, { ...values });
const names: ConditionNames = {
  fields: { [QUANTITY]: { name: 'Quantity', type: 'number' } },
  variables: {},
};

type Json = Record<string, unknown>;
const is = (value: number): Json => ({ op: 'eq', left: { field: QUANTITY }, right: { value } });
const and = (...args: Json[]): Json => ({ op: 'and', args });
const or = (...args: Json[]): Json => ({ op: 'or', args });
const say = (root: Json): string => sentenceOf(treeOf({ v: 1, root }), names, t);

describe('a group of one part', () => {
  const nested = 'Quantity is 1 and (Quantity is 2 or Quantity is 3)';

  it('keeps the brackets of the group inside it', () => {
    expect(say(and(is(1), or(is(2), is(3))))).toBe(nested);
    expect(say(and(is(1), or(or(is(2), is(3)))))).toBe(nested);
    expect(say(and(is(1), and(and(or(is(2), is(3))))))).toBe(nested);
    expect(say(and(and(is(1), or(or(is(2), is(3))))))).toBe(nested);
  });

  it('gets no brackets for one line', () => {
    expect(say(and(is(1), or(and(is(2)))))).toBe('Quantity is 1 and Quantity is 2');
  });
});

describe('a comparison of a field the reader cannot see', () => {
  const hidden = (op: string): WordsNode => ({ kind: 'line', field: null, op, values: null });

  it('is said as that field alone, without an operator that leads nowhere', () => {
    expect(sentenceOf(hidden('in'), names, t)).toBe('a field you cannot see');
    const both: WordsNode = { kind: 'all', items: [hidden('gt'), treeOf({ v: 1, root: is(1) })] };
    expect(sentenceOf(both, names, t)).toBe('a field you cannot see and Quantity is 1');
  });

  it('keeps "is empty" and "is not empty", which need no value', () => {
    expect(sentenceOf(hidden('empty'), names, t)).toBe('a field you cannot see is empty');
    expect(sentenceOf({ kind: 'not', item: hidden('empty') }, names, t)).toBe(
      'a field you cannot see is not empty',
    );
  });
});

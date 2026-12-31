import { describe, expect, it } from 'vitest';
import { callAt, choiceAt, suggestionsAt, wordAt } from '../../src/formula-editor/suggest.ts';
import { functions, names } from './names.ts';

/** `|` marks the cursor. */
function at(marked: string): [string, number] {
  return [marked.replace('|', ''), marked.indexOf('|')];
}

const offered = (marked: string) =>
  suggestionsAt(...at(marked), names, functions, 'en').map((s) => s.name);

/** The text and cursor after the first suggestion (or the one named) is accepted. */
function accepted(marked: string, name?: string) {
  const [text, caret] = at(marked);
  const all = suggestionsAt(text, caret, names, functions, 'en');
  const s = name ? all.find((o) => o.name === name) : all[0];
  if (!s) throw new Error(`nothing to accept in ${marked}`);
  const next = text.slice(0, s.from) + s.insert + text.slice(s.to);
  return `${next.slice(0, s.from + s.cursor)}|${next.slice(s.from + s.cursor)}`;
}

describe('wordAt', () => {
  it.each([
    ['1 + tot|al', { from: 4, to: 9, word: 'tot', path: [], literal: false }],
    ['customer.region.na|', { from: 16, to: 18, word: 'na', path: ['customer', 'region'] }],
    ['customer.|', { from: 9, to: 9, word: '', path: ['customer'] }],
    ['status = "in|" & x', { from: 9, to: 13, word: 'in', literal: true }],
    ['status = "in|', { from: 9, to: 12, word: 'in', literal: true }],
    ['"a""b|"', { from: 0, to: 6, word: 'a""b', literal: true }],
    ['"a" & na|', { word: 'na', literal: false }],
    // A quote just typed before other literals: the formula after the cursor is not its text.
    ['IF(status = "in|, "a", "b")', { from: 12, to: 15, word: 'in', literal: true }],
    ['IN(status, "Open, wai|ting")', { from: 11, to: 26, word: 'Open, wai', literal: true }],
  ])('%s', (marked, expected) => {
    expect(wordAt(...at(marked))).toMatchObject(expected);
  });
});

describe('callAt', () => {
  it.each([
    ['SUM(|', { name: 'SUM', index: 0 }],
    ['IF(a, ROUND(b, |', { name: 'ROUND', index: 1 }],
    ['IF(a, ROUND(b, 2), |', { name: 'IF', index: 2 }],
    ['IF((a + 1) * 2, |', { name: 'IF', index: 1 }],
    ['IF(a, (1 + |', { name: 'IF', index: 1 }],
    ['IF(a, "x, (y", |', { name: 'IF', index: 2 }],
    ['IF(a, b)|', null],
    ['(a|', null],
    ['total|', null],
  ])('%s', (marked, expected) => {
    expect(callAt(...at(marked))).toEqual(expected);
  });
});

describe('choiceAt', () => {
  it.each([
    ['status = |', 'status'],
    ['customer.status<>|', 'customer.status'],
    ['IN(status, "a", |', 'status'],
    ['SWITCH(status, |', 'status'],
    ['SWITCH(status, "a", |', null],
    ['total <= |', null],
    ['total >= |', null],
    ['CONCAT(status, |', null],
  ])('%s', (marked, expected) => {
    const [text, caret] = at(marked);
    expect(choiceAt(text, caret)).toBe(expected);
  });
});

describe('suggestionsAt', () => {
  it('orders names that start with the word, then functions, then other matches', () => {
    expect(offered('s|')).toEqual([
      'status',
      'SUM',
      'SWITCH',
      // by name or label ("Gross total")
      'total',
      'customer',
      'task',
    ]);
    expect(offered('Gross|')).toEqual(['total']);
    expect(offered('ROU|')).toEqual(['ROUND']);
  });

  it('finds names and functions whatever the capitals of the language', () => {
    const turkish = (word: string) =>
      suggestionsAt(word, word.length, names, functions, 'tr').map((s) => s.name);
    expect(turkish('if')).toEqual(['IF']);
    expect(turkish('SWI')).toEqual(['SWITCH']);
  });

  it('offers every name and function on an empty word, and nothing for a number', () => {
    expect(offered('1 + |')).toEqual([
      ...names.map((n) => n.name),
      ...functions.map((f) => f.name),
    ]);
    expect(offered('12|')).toEqual([]);
    expect(offered('1.|')).toEqual([]);
  });

  it.each([
    ['customer.|', ['name', 'status', 'region']],
    ['customer.region.|', ['name', 'country']],
    ['customer.region.country.|', []],
    ['old.|', ['status', 'customer']],
    ['old.customer.|', []],
    ['task.|', ['hours', 'assignee']],
    ['task.assignee.|', []],
    ['nothing.|', []],
  ])('paths: %s', (marked, expected) => {
    expect(offered(marked)).toEqual(expected);
  });

  it.each([
    ['cust|', 'customer', 'customer.|'],
    ['customer.reg|', 'region', 'customer.region.|'],
    // A third reference cannot be followed, so it gets no dot.
    ['customer.region.cou|', 'country', 'customer.region.country|'],
    ['ol|', 'old', 'old.|'],
    ['old.cus|', 'customer', 'old.customer|'],
    ['COUNT(tas|)', 'task', 'COUNT(task|)'],
    ['1 + ro|', 'ROUND', '1 + ROUND(|'],
    ['ro|(x)', 'ROUND', 'ROUND(|x)'],
    ['to|tal + 1', 'total', 'total| + 1'],
  ])('inserts: %s', (marked, name, expected) => {
    expect(accepted(marked, name)).toBe(expected);
  });

  it.each([
    ['status = "|', 'o1', 'status = "o1"|'],
    ['status <> "do|" & 1', 'o2', 'status <> "o2"| & 1'],
    ['customer.status = "go|', 's1', 'customer.status = "s1"|'],
    ['IN(status, "o1", "Do|', 'o2', 'IN(status, "o1", "o2"|'],
    ['SWITCH(status, "op|', 'o1', 'SWITCH(status, "o1"|'],
    ['COUNT(task WHERE assignee = "An|', 'a1', 'COUNT(task WHERE assignee = "a1"|'],
    ['IF(status = "|, "a", "b")', 'o1', 'IF(status = "o1"|, "a", "b")'],
  ])('option ids in a literal: %s', (marked, id, expected) => {
    expect(accepted(marked, id)).toBe(expected);
  });

  it('offers no option where the literal is compared with no choice field', () => {
    expect(offered('total = "|')).toEqual([]);
    expect(offered('"do|')).toEqual([]);
  });

  it('nested calls: the names at the cursor, after WHERE those of the related type', () => {
    expect(offered('IF(total > 0, ROUND(SUM(cus|')).toEqual(['customer']);
    expect(offered('COUNT(task WHERE ho|')).toEqual(['hours']);
    expect(offered('SUM(task.hours WHERE as|')).toEqual(['assignee']);
    expect(offered('COUNT(task WHERE hours > 0) + tot|')).toEqual(['total']);
  });
});

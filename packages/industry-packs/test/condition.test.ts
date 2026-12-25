import { describe, expect, it } from 'vitest';
// By path and only here: the package itself imports nothing of the workspace.
import { parseFormula, stripPositions } from '../../formula/src/parse/index.ts';
import { classCondition, conditionTooLong } from '../src/condition.ts';
import { PACK_LIMITS } from '../src/lists.ts';

const keys = (n: number) => Array.from({ length: n }, (_, i) => `sam_kind_${i}`);

describe('the condition of a field on its classes', () => {
  it('condition: the text names the classes in the given order', () => {
    expect(classCondition('class', ['sam_a'])).toBe('IN(class, "sam_a")');
    expect(classCondition('class', ['sam_b', 'sam_a'])).toBe('IN(class, "sam_b", "sam_a")');
  });

  it('condition: the formula parser reads it for 1, 2 and 100 classes', () => {
    for (const n of [1, 2, 100]) {
      const parsed = parseFormula(classCondition('class', keys(n)));
      if (!parsed.ok) throw new Error(`${n} classes: ${JSON.stringify(parsed.issues)}`);
      const call = stripPositions(parsed.ast) as unknown as {
        k: string;
        fn: string;
        args: object[];
      };
      expect(call).toMatchObject({ k: 'call', fn: 'IN' });
      expect(call.args).toHaveLength(n + 1);
      expect(JSON.stringify(call.args[0])).toContain('"class"');
      expect(call.args.slice(1).map((a) => (a as { v: unknown }).v)).toEqual(keys(n));
    }
  });

  it('condition: anything that is not a key throws a TypeError', () => {
    const bad = [
      '',
      'A',
      '1a',
      '_a',
      'a b',
      'a-b',
      'a"',
      'a", "b',
      'a)',
      'a\n',
      'å',
      `a${'b'.repeat(40)}`,
      null,
      undefined,
      7,
      ['a'],
      { toString: () => 'a' },
    ];
    for (const value of bad as string[]) {
      expect(() => classCondition(value, ['sam_a']), String(value)).toThrow(TypeError);
      expect(() => classCondition('class', ['sam_a', value]), String(value)).toThrow(TypeError);
      expect(() => conditionTooLong(['sam_a', value]), String(value)).toThrow(TypeError);
    }
    expect(() => classCondition('class', new Array(2))).toThrow(TypeError);
    expect(() => classCondition('class', [])).toThrow(TypeError);
    expect(classCondition('a'.repeat(40), ['b'])).toBe(`IN(${'a'.repeat(40)}, "b")`);
  });

  it('condition: too long is judged with a field name of 40 characters, at the limit and one over', () => {
    // `IN(` + 40 + `)` are 44 characters; each class adds its key and `, ""`, 4 characters.
    const full = Array.from({ length: 89 }, () => 'k'.repeat(40)); // 44 + 89 * 44 = 3960
    const atLimit = [...full, 'k'.repeat(36)];
    const field = 'f'.repeat(40);
    expect(classCondition(field, atLimit)).toHaveLength(PACK_LIMITS.formula);
    expect(conditionTooLong(atLimit)).toBe(false);
    expect(conditionTooLong([...full, 'k'.repeat(37)])).toBe(true);
    expect(parseFormula(classCondition(field, atLimit)).ok).toBe(true);
    expect(conditionTooLong([])).toBe(false);
  });
});

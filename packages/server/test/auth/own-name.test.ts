// What a person may give as their own name (`../../src/auth/own-name.ts`), and what counts as none.
import { describe, expect, it } from 'vitest';
import { isNameless, OWN_NAME_MAX, ownNameOf } from '../../src/auth/own-name.ts';

describe('ownNameOf', () => {
  it.each([
    ['Ana', 'Ana'],
    ['  Ana   Maria \u00a0 Lopez ', 'Ana Maria Lopez'],
    ['عبد الله', 'عبد الله'],
    // A joiner is part of how a name is written in Persian and Hindi.
    ['علی\u200cرضا', 'علی\u200cرضا'],
    ["Dr. J. O'Neill-Smith", "Dr. J. O'Neill-Smith"],
    ['👩‍🔧 Kim', '👩‍🔧 Kim'],
    ['😀'.repeat(OWN_NAME_MAX), '😀'.repeat(OWN_NAME_MAX)],
  ])('keeps %j as %j', (typed, name) => {
    expect(ownNameOf(typed)).toEqual({ name });
  });

  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['\u200b\u00ad\u2060', 'required'],
    ['\u202e\u0007\t', 'required'],
    ['Ana\u0000', 'characters'],
    ['Ana\nLopez', 'characters'],
    ['Ana\u202eLopez', 'characters'],
    ['\u2067Ana', 'characters'],
    ['Ana\ud800', 'characters'],
    ['x'.repeat(OWN_NAME_MAX + 1), 'too_long'],
    ['ana@example.test', 'address'],
    ['Ana ana@example.test', 'address'],
    ['ana＠example.test', 'address'],
    ['https://example.test', 'address'],
    ['www.example.test', 'address'],
  ])('refuses %j: %s', (typed, refusal) => {
    expect(ownNameOf(typed)).toEqual({ refusal });
  });
});

it('an account is nameless with nothing anybody sees', () => {
  for (const name of ['', ' ', '\u200b', '\u202e\u0001']) expect(isNameless(name)).toBe(true);
  for (const name of ['A', '\u202eA', '0']) expect(isNameless(name)).toBe(false);
});

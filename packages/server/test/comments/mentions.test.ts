// T07CS02b: the mention tokens of a comment body. `@[<uuid>]` with the id in any case is a
// mention; the ids come back lower case, each once, in order of first use; anything else, a
// malformed token included, is plain text.
import { describe, expect, it } from 'vitest';
import { MENTION_MAX, parseMentions } from '../../src/comments/mentions.ts';

const A = '0190f300-0000-7000-8000-0000000000aa';
const B = '0190f300-0000-7000-8000-0000000000bb';
const C = '0190f300-0000-7000-8000-0000000000cc';

describe('parseMentions', () => {
  it('mentions: reads the tokens in order of first appearance', () => {
    expect(parseMentions(`Hello @[${B}] and @[${A}], see @[${C}].`)).toEqual([B, A, C]);
    expect(parseMentions(`@[${A}]@[${B}]`)).toEqual([A, B]);
    expect(parseMentions(`line one\n@[${A}]\nline three`)).toEqual([A]);
  });

  it('mentions: a body without tokens has none', () => {
    expect(parseMentions('')).toEqual([]);
    expect(parseMentions('no mention here, mail me at a@example.test')).toEqual([]);
  });

  it('mentions: any case, returned lower case', () => {
    expect(parseMentions(`@[${A.toUpperCase()}]`)).toEqual([A]);
    const mixed = '0190F300-0000-7000-8000-0000000000Aa';
    expect(parseMentions(`hi @[${mixed}]`)).toEqual([A]);
  });

  it('mentions: a repeated id counts once, at its first place', () => {
    expect(parseMentions(`@[${A}] @[${B}] @[${A}] @[${A.toUpperCase()}] @[${B}]`)).toEqual([A, B]);
  });

  it('mentions: malformed tokens are plain text', () => {
    const malformed = [
      `@${A}`,
      `[${A}]`,
      `@(${A})`,
      `@ [${A}]`,
      `@[${A}`,
      `@[ ${A}]`,
      `@[${A} ]`,
      `@[${A}0]`,
      `@[${A.slice(1)}]`,
      `@[${A.replaceAll('-', '')}]`,
      `@[${A.replace('a', 'g')}]`,
      '@[not-an-id]',
      '@[]',
      `@[[${A}]]`,
      `@{${A}}`,
    ];
    for (const text of malformed) expect(parseMentions(text), text).toEqual([]);
    expect(parseMentions(`@[${A} @[${B}]`)).toEqual([B]);
  });

  it('mentions: the most a comment may mention is 20', () => {
    expect(MENTION_MAX).toBe(20);
    const many = Array.from(
      { length: 30 },
      (_, i) => `0190f300-0000-7000-8000-${String(i).padStart(12, '0')}`,
    );
    // The parser reads them all; the store refuses more than 20 members.
    expect(parseMentions(many.map((id) => `@[${id}]`).join(' '))).toEqual(many);
  });
});

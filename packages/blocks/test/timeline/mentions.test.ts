// The draft of a comment: what an edit of the text does to the mentions in it, the word searched
// for after an `@`, and the way to the sent body and back.
import { describe, expect, it } from 'vitest';
import {
  asShown,
  type Draft,
  EMPTY_DRAFT,
  edit,
  fromBody,
  insertMention,
  length,
  peopleCount,
  queryAt,
  toBody,
} from '../../src/blocks/timeline/mentions.ts';

const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NAMES = { [ANA]: 'Ana Silva', [BEN]: 'Ben' };

/** "Hi @Ben!" with the mention of Ben. */
const hi = (): Draft => fromBody(`Hi @[${BEN}]!`, NAMES);

describe('edit', () => {
  it('moves a mention behind an edit before it', () => {
    const next = edit(hi(), 'Hello @Ben!');
    expect(toBody(next)).toBe(`Hello @[${BEN}]!`);
  });

  it('keeps a mention before an edit behind it', () => {
    expect(toBody(edit(hi(), 'Hi @Ben, ok?'))).toBe(`Hi @[${BEN}], ok?`);
    expect(toBody(edit(hi(), 'Hi @Benn!', 8))).toBe(`Hi @[${BEN}]n!`);
  });

  it('turns a touched mention into plain text', () => {
    for (const next of ['Hi @Bn!', 'Hi @Bexn!', 'Hi Ben!', 'Hi @Be', '']) {
      const after = edit(hi(), next);
      expect(after.mentions).toEqual([]);
      expect(toBody(after)).toBe(next);
    }
  });

  it('knows by the caret that an "@" or the same name was typed before a mention', () => {
    expect(toBody(edit(hi(), 'Hi @@Ben!', 4))).toBe(`Hi @@[${BEN}]!`);
    expect(toBody(edit(hi(), 'Hi @Ben @Ben!', 8))).toBe(`Hi @Ben @[${BEN}]!`);
  });

  it('does not trust a caret that does not explain the change', () => {
    // A word corrected at the start while the caret stands at the end.
    const next = edit(fromBody(`teh @[${BEN}] ok`, NAMES), 'the @Ben ok', 11);
    expect(toBody(next)).toBe(`the @[${BEN}] ok`);
  });

  it('counts emoji before a mention as it should', () => {
    const next = edit(hi(), '👩‍👩‍👦 Hi @Ben!', 9);
    expect(toBody(next)).toBe(`👩‍👩‍👦 Hi @[${BEN}]!`);
  });
});

describe('asShown', () => {
  it('has the line ends of a text area and the mentions at their places', () => {
    const stored = fromBody(`a\r\n@[${ANA}]\r\r\n@[${BEN}]`, NAMES);
    const shown = asShown(stored);
    expect(shown.text).toBe('a\n@Ana Silva\n\n@Ben');
    expect(shown.mentions.map((m) => shown.text.slice(m.start, m.end))).toEqual([
      '@Ana Silva',
      '@Ben',
    ]);
    expect(toBody(shown)).toBe(`a\n@[${ANA}]\n\n@[${BEN}]`);
  });

  it('is the same draft without them', () => {
    const draft = hi();
    expect(asShown(draft)).toBe(draft);
  });
});

describe('insertMention', () => {
  it('replaces the "@" and its word, with one space behind', () => {
    const typed = edit(EMPTY_DRAFT, 'Hi @an');
    const { draft, caret } = insertMention(typed, { start: 3, end: 6 }, { id: ANA, name: 'Ana' });
    expect(draft.text).toBe('Hi @Ana ');
    expect(caret).toBe(8);
    expect(toBody(draft)).toBe(`Hi @[${ANA}] `);
  });

  it('adds no second space and moves the mentions behind it', () => {
    const typed = edit(hi(), '@an Hi @Ben!', 3);
    const { draft, caret } = insertMention(typed, { start: 0, end: 3 }, { id: ANA, name: 'Ana' });
    expect(draft.text).toBe('@Ana Hi @Ben!');
    expect(caret).toBe(5);
    expect(toBody(draft)).toBe(`@[${ANA}] Hi @[${BEN}]!`);
  });

  it('shows the id of a member without a name, and keeps two people of one name apart', () => {
    const one = insertMention(edit(EMPTY_DRAFT, '@'), { start: 0, end: 1 }, { id: ANA, name: '' });
    expect(one.draft.text).toBe(`@${ANA} `);
    const a = insertMention(edit(EMPTY_DRAFT, '@'), { start: 0, end: 1 }, { id: ANA, name: 'Sam' });
    const typed = edit(a.draft, '@Sam @', 6);
    const b = insertMention(typed, { start: 5, end: 6 }, { id: BEN, name: 'Sam' });
    expect(toBody(b.draft)).toBe(`@[${ANA}] @[${BEN}] `);
    expect(peopleCount(b.draft)).toBe(2);
  });
});

describe('queryAt', () => {
  it('gives the word after an "@" at a word start', () => {
    expect(queryAt('@', 1)).toBe('');
    expect(queryAt('@an', 3)).toBe('an');
    expect(queryAt('Hi @an more', 6)).toBe('an');
    expect(queryAt('Hi\n@an', 6)).toBe('an');
    expect(queryAt('שלום @דנ', 8)).toBe('דנ');
    expect(queryAt(`@${'x'.repeat(40)}`, 41)).toHaveLength(40);
    expect(queryAt(`@${'😀'.repeat(40)}`, 81)).not.toBeNull();
  });

  it('gives null elsewhere', () => {
    expect(queryAt('mail@host', 9)).toBeNull();
    expect(queryAt('@an ', 4)).toBeNull();
    expect(queryAt('@an', 0)).toBeNull();
    expect(queryAt('hello', 5)).toBeNull();
    expect(queryAt(`@${'x'.repeat(41)}`, 42)).toBeNull();
  });
});

describe('toBody and fromBody', () => {
  it('shows names and leaves the token of a person who left', () => {
    const gone = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const body = `@[${ANA.toUpperCase()}] and @[${gone}]`;
    const draft = fromBody(body, NAMES);
    expect(draft.text).toBe(`@Ana Silva and @[${gone}]`);
    expect(toBody(draft)).toBe(body);
    expect(peopleCount(draft)).toBe(2);
  });

  it('gives back each of 500 generated bodies', () => {
    const pieces = [
      ...[ANA, BEN, ANA.toUpperCase(), 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'].map(
        (id) => `@[${id}]`,
      ),
      ...['a', ' ', '\n', '@', '[', ']', '@[', '@Ben', '😀', 'שלום', 'https://x.test/@'],
    ];
    // A fixed seed: a failure repeats.
    let seed = 20261225;
    const below = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 16) % n;
    };
    for (let i = 0; i < 500; i++) {
      const body = Array.from({ length: below(12) }, () => pieces[below(pieces.length)]).join('');
      expect(toBody(fromBody(body, NAMES))).toBe(body);
    }
  });

  it('counts the people as the server does, also in an address', () => {
    const body = `https://x.test/@[${ANA}] @[${BEN}] @[${BEN.toUpperCase()}]`;
    expect(peopleCount(edit(EMPTY_DRAFT, body))).toBe(2);
  });

  it('counts the code points of the sent body', () => {
    expect(length(hi())).toBe([...`Hi @[${BEN}]!`].length);
    expect(length(edit(EMPTY_DRAFT, '😀😀'))).toBe(2);
  });
});

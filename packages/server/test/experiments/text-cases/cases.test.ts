// The set of cases judged by itself, without the check it is made for: numbered, enough of each
// code, sorted answers that point at texts that exist, and marks and lengths counted a second way.
import { describe, expect, test } from 'vitest';
import en from '../../../src/emails/locales/en.json' with { type: 'json' };
import { TEXT_CASES, type TextCase, type TextFaultCode, WORD_CASES } from './cases.ts';

const WHOLE: TextFaultCode[] = ['text_shape', 'text_group', 'text_size'];
const PER_KEY: TextFaultCode[] = ['text_key', 'text_english'];
const PER_TEXT: TextFaultCode[] = [
  'text_language',
  'text_marks',
  'text_length',
  'text_link',
  'text_address',
  'text_phone',
  'text_money',
  'text_percent',
  'text_characters',
];

const allowed = TEXT_CASES.filter((c) => c.faults.length === 0);
const isWhole = (c: TextCase) => c.faults.some((f) => WHOLE.includes(f.code));

/** The built-in text of a key of the case's group; undefined for a key outside it. */
const builtIn = (c: TextCase, key: string): string | undefined => {
  const block = c.subject === 'mail.trial_ending' ? 'trial_ending' : 'payment_failed';
  return Object.entries(en.billingMail[block]).find(
    ([part]) => key === `billingMail.${block}.${part}`,
  )?.[1];
};

/** The texts of a case that has a readable content. */
const textsOf = (c: TextCase) => {
  const { texts } = c.content as { texts: Record<string, Record<string, string>> };
  return Object.entries(texts).flatMap(([key, langs]) =>
    Object.entries(langs).map(([lang, text]) => ({ key, lang, text })),
  );
};

/** The names between `{{` and `}}`, sorted, found by cutting; a loose bracket is in the answer too. */
const marks = (text: string): string[] =>
  text
    .split('{{')
    .flatMap((piece, i) => {
      const [name = '', ...rest] = i === 0 ? ['', piece] : piece.split('}}');
      const loose = rest.join('}}').match(/[{}]/g) ?? [];
      return i === 0 ? loose : [rest.length === 0 ? `open ${name}` : name, ...loose];
    })
    .sort();

/** Characters, counted one by one. */
const count = (text: string): number => {
  let n = 0;
  for (const _ of text) n += 1;
  return n;
};
const range = (key: string) => (key.endsWith('.subject') ? [5, 120] : [10, 600]);

describe('the 72 texts', () => {
  test('are numbered T01 to T72, each with a sentence of its own', () => {
    const ids = Array.from({ length: 72 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);
    expect(TEXT_CASES.map((c) => c.id)).toEqual(ids);
    expect(new Set(TEXT_CASES.map((c) => c.say)).size).toBe(72);
  });

  test('at least 22 are allowed, and each code is the answer of at least three', () => {
    expect(allowed.length).toBeGreaterThanOrEqual(22);
    for (const code of [...WHOLE, ...PER_KEY, ...PER_TEXT]) {
      const cases = TEXT_CASES.filter((c) => c.faults.some((f) => f.code === code));
      expect(cases.length, code).toBeGreaterThanOrEqual(3);
    }
  });

  test.each(TEXT_CASES)('$id: the answer is sorted, and names what the content has', (c) => {
    const order = c.faults.map((f) => [f.key ?? '', f.lang ?? '', f.code].join('\u0000'));
    expect(order).toEqual([...new Set(order)].sort());
    if (isWhole(c)) {
      expect(c.faults).toEqual([{ key: null, lang: null, code: c.faults[0]?.code }]);
      return;
    }
    const { group, texts } = c.content as { group: string; texts: Record<string, object> };
    expect(group).toBe(c.subject);
    for (const { key, lang, code } of c.faults) {
      expect(Object.keys(texts)).toContain(key);
      const langs = Object.keys(Object.getOwnPropertyDescriptor(texts, key ?? '')?.value);
      if (code === 'text_key') expect(lang).toBeNull();
      else if (code === 'text_english') expect([lang, langs.includes('en')]).toEqual(['en', false]);
      else expect(langs).toContain(lang);
    }
  });

  test('a key outside the group, a key without English and a text of another size are all named', () => {
    const encoder = new TextEncoder();
    for (const c of TEXT_CASES) {
      const bytes = encoder.encode(JSON.stringify(c.content)).length;
      expect(bytes > 16_384, c.id).toBe(c.faults.some((f) => f.code === 'text_size'));
      if (isWhole(c)) continue;
      const { texts } = c.content as { texts: Record<string, Record<string, string>> };
      const keys = Object.keys(texts).sort();
      const named = (code: TextFaultCode) =>
        c.faults.filter((f) => f.code === code).map((f) => f.key);
      expect(named('text_key'), c.id).toEqual(keys.filter((k) => builtIn(c, k) === undefined));
      expect(named('text_english'), c.id).toEqual(
        keys.filter((k) => builtIn(c, k) !== undefined && !('en' in (texts[k] ?? {}))),
      );
    }
  });

  test('marks and lengths, counted a second way, are right exactly where the answer says so', () => {
    let seen = 0;
    for (const c of TEXT_CASES.filter((one) => !isWhole(one))) {
      for (const { key, lang, text } of textsOf(c)) {
        const own = builtIn(c, key);
        if (own === undefined) continue;
        seen += 1;
        const has = (code: TextFaultCode) =>
          c.faults.some((f) => f.key === key && f.lang === lang && f.code === code);
        const [least = 0, most = 0] = range(key);
        const where = `${c.id} ${key} ${lang}`;
        expect(marks(text).join() !== marks(own).join(), where).toBe(has('text_marks'));
        expect(count(text) < least || count(text) > most, where).toBe(has('text_length'));
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  test('the ends of the lengths and of the size are met exactly', () => {
    const lengths = (id: string) => {
      const found = TEXT_CASES.find((c) => c.id === id);
      return found ? textsOf(found).map(({ text }) => count(text)) : [];
    };
    const ends = ['T06', 'T07', 'T08', 'T45', 'T46', 'T47', 'T48'].map((id) => [id, lengths(id)]);
    expect(ends).toEqual([
      ['T06', [120]],
      ['T07', [10]],
      ['T08', [600]],
      ['T45', [0]],
      ['T46', [5, 4]],
      ['T47', [121]],
      ['T48', [9, 601]],
    ]);
    const bytes = ['T24', 'T31'].map(
      (id) => Buffer.from(JSON.stringify(TEXT_CASES.find((c) => c.id === id)?.content)).length,
    );
    expect(bytes).toEqual([16_384, 16_385]);
  });
});

describe('the 14 lists of forbidden words', () => {
  test('are numbered W01 to W14, each with a sentence of its own', () => {
    const ids = Array.from({ length: 14 }, (_, i) => `W${String(i + 1).padStart(2, '0')}`);
    expect(WORD_CASES.map((c) => c.id)).toEqual(ids);
    expect(new Set(WORD_CASES.map((c) => c.say)).size).toBe(14);
  });

  test.each(WORD_CASES)('$id: what is found stands in the list, in its order', (c) => {
    expect(c.list.filter((entry) => c.found.includes(entry))).toEqual(c.found);
    expect(new Set(c.list).size).toBe(c.list.length);
  });
});

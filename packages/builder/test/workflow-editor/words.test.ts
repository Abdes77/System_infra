// The words of the workflows' screens say one thing in one way, as the rest of the product does.
import { describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };

const all = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : Object.values(node as object).flatMap(all);

describe('the words of the workflows', () => {
  const words = [...all(en.workflows), ...all(en.workflowEditor)];

  it('say "email" and "connected system", as Settings does', () => {
    expect(words.filter((w) => /e-mail|outside system|connector call/i.test(w))).toEqual([]);
  });

  it('do not take the reader for a man', () => {
    expect(words.filter((w) => /\b(he|him|his|himself)\b/i.test(w))).toEqual([]);
  });
});

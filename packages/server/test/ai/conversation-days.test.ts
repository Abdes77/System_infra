// The retention limit of the chat's conversations (T13DS01): a pure helper, no database.
import { describe, expect, it } from 'vitest';
import {
  CONVERSATION_DAYS_KEY,
  conversationDaysOf,
  DEFAULT_CONVERSATION_DAYS,
  MAX_CONVERSATION_DAYS,
  MAX_CONVERSATION_MESSAGES,
  MAX_GROUNDS,
} from '../../src/ai/history.ts';

const of = (v: unknown) => conversationDaysOf({ [CONVERSATION_DAYS_KEY]: v as number });

describe('conversationDaysOf', () => {
  it('names the key and the bounds', () => {
    expect(CONVERSATION_DAYS_KEY).toBe('ai.conversationDays');
    expect(DEFAULT_CONVERSATION_DAYS).toBe(90);
    expect(MAX_CONVERSATION_DAYS).toBe(3650);
    expect(MAX_CONVERSATION_MESSAGES).toBe(40);
    expect(MAX_GROUNDS).toBe(200);
  });

  it('gives 90 when the key is absent', () => {
    expect(conversationDaysOf({})).toBe(90);
    expect(conversationDaysOf({ seats: 5 })).toBe(90);
  });

  it('counts a whole number from 0 to 3,650', () => {
    expect(of(0)).toBe(0);
    expect(of(1)).toBe(1);
    expect(of(30)).toBe(30);
    expect(of(365)).toBe(365);
    expect(of(3650)).toBe(3650);
  });

  it('gives 3,650 for anything above', () => {
    expect(of(3651)).toBe(3650);
    expect(of(1_000_000)).toBe(3650);
    expect(of(Number.MAX_SAFE_INTEGER)).toBe(3650);
  });

  it('gives 90 for negatives, fractions and non-numbers', () => {
    for (const v of [
      -1,
      -90,
      1.5,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '30',
      null,
      undefined,
    ]) {
      expect(of(v), String(v)).toBe(90);
    }
  });

  it('ignores an inherited key', () => {
    expect(conversationDaysOf(Object.create({ [CONVERSATION_DAYS_KEY]: 7 }))).toBe(90);
  });
});

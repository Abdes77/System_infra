// What the tests of the operations share: an answer of Meta made from a value, and the checks that
// hold for every operation that reads.
import { expect } from 'vitest';
import type { WireAnswer, WireContext, WireOperation, WireResponse } from '../src/wire.ts';
import { brokenAnswers, FAKE_TOKEN } from './broken.ts';
import { defaultContext } from './conformance/context.ts';

export const respond = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});

/** The value of a good answer; fails the test on an error. */
export function goodOf<T>(answer: WireAnswer<T>): T {
  if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`);
  return answer.value;
}

/** The error of an answer; fails the test on a value. */
export function errorOf(answer: WireAnswer<unknown>) {
  if (answer.ok) throw new Error(`taken for good: ${JSON.stringify(answer.value)}`);
  return answer.error;
}

/** Our own error for an answer that cannot be read or proves nothing. */
export const unreadable = { class: 'unknown', code: 'unreadable', outcome: 'unknown' };

export const queryOf = (url: string): Record<string, string> =>
  Object.fromEntries(new URL(url).searchParams);

/** 5,000 broken answers: `parse` never throws, and nothing that looks like a token comes out. */
export function expectSturdy<I>(
  operation: WireOperation<I, unknown>,
  input: I,
  samples: readonly unknown[],
  ctx: WireContext = defaultContext,
): void {
  let good = 0;
  for (const response of brokenAnswers(5, 5_000, samples)) {
    const answer = operation.parse(ctx, input, response);
    if (answer.ok) good += 1;
    else expect(JSON.stringify(answer.error)).not.toContain(FAKE_TOKEN);
  }
  // Some faults hit a member that may be wrong or absent; the run must reach the reading itself.
  expect(good).toBeGreaterThan(0);
  expect(good).toBeLessThan(5_000);
}

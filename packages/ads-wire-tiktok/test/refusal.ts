import { expect } from 'vitest';
import type { Refusal } from '../src/refuse.ts';

/** Expects `run` to throw the refusal `code` for `field`, complete and with nothing else in it. */
export function expectRefusal(run: () => unknown, code: Refusal, field: string): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  const message = `ads-wire-tiktok: ${code}: ${field}`;
  expect(thrown).toBeInstanceOf(TypeError);
  expect((thrown as Error).message).toBe(message);
  expect((thrown as Error).cause).toEqual({
    class: 'invalid',
    code,
    message,
    retryAfterMs: null,
    field,
    outcome: 'not_applied',
  });
}

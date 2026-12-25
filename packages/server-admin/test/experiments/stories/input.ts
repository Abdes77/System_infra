// A valid test to begin a story with.
import { newId } from '@erp/db/id';
import type { Goal, TestInput } from '@erp/experiments';

export function goal(key: string, over: Partial<Goal> = {}): Goal {
  return {
    key,
    measure: 'share',
    better: 'more',
    role: 'winner',
    afterHours: 336,
    baseline: 0.1,
    capMinor: null,
    uncutCapMinor: null,
    uncutBaseline: null,
    currency: null,
    tolerance: 0.1,
    ...over,
  };
}

/** The version `ref` of a test. */
export const version = (ref: string): TestInput['versions'][number] => ({
  ref,
  content: { headline: `Words of ${ref}`, steps: [1, 2.5, 'three'], note: null, open: true },
});

/** Two versions, 9,000 and 1,000 parts, one goal, 14 to 60 days, about a subject of its own. */
export function testInput(kind: string, over: Partial<TestInput> = {}): TestInput {
  return {
    kind,
    subject: newId(),
    name: 'A test of a story',
    versions: [version('first'), version('second')],
    shares: { a: 9000, b: 1000 },
    goals: [goal('booked_14d')],
    minDays: 14,
    maxDays: 60,
    ...over,
  };
}

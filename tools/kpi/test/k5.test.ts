// Tests of the K5 measurement: reading the test's result line and judging both targets. The
// browser test itself is not run here.
import { describe, expect, it } from 'vitest';
import { k5Reading, parseResult } from '../k5.mjs';

describe('K5', () => {
  it('reads the result line out of the test output', () => {
    const out = 'noise\nK5_RESULT {"signupMs":3662,"provisionMs":831}\n  ok 1\n';
    expect(parseResult(out)).toEqual({ signupMs: 3662, provisionMs: 831 });
    expect(parseResult('nothing here')).toBeNull();
    expect(parseResult('K5_RESULT not json')).toBeNull();
    expect(parseResult('K5_RESULT {"signupMs":1}')).toBeNull();
  });

  it('passes only when signup is at most 60 s and provisioning at most 5 s', () => {
    expect(k5Reading({ signupMs: 3662, provisionMs: 831 })).toMatchObject({
      value: 3.66,
      pass: true,
    });
    expect(k5Reading({ signupMs: 60_000, provisionMs: 5000 }).pass).toBe(true);
    expect(k5Reading({ signupMs: 60_010, provisionMs: 1000 }).pass).toBe(false);
    expect(k5Reading({ signupMs: 10_000, provisionMs: 5010 }).pass).toBe(false);
  });
});

// Tests of the K4 measurement: reading the rehearsal's result line and judging the target (0
// failed requests of at least 5,000, and an old browser session that kept working). The
// rehearsal itself (`pnpm rehearse:upgrade`) is not run here.
import { describe, expect, it } from 'vitest';
import { k4Reading, parseResult } from '../k4.mjs';

const line = (r: object) => `rehearse: totals\nK4_RESULT ${JSON.stringify(r)}\n`;

describe('K4', () => {
  it('reads the result line out of the rehearsal output', () => {
    const r = { failed: 0, total: 5400, oldSession: true, rate: 60 };
    expect(parseResult(line(r))).toMatchObject(r);
    expect(parseResult('nothing here')).toBeNull();
    expect(parseResult('K4_RESULT not json')).toBeNull();
    expect(parseResult(line({ failed: 0, total: 5400 }))).toBeNull();
  });

  it('passes only with no failed request and a working old session', () => {
    expect(k4Reading({ failed: 0, total: 5400, oldSession: true })).toMatchObject({
      value: 0,
      pass: true,
    });
    expect(k4Reading({ failed: 1, total: 5400, oldSession: true })).toMatchObject({
      value: 1,
      pass: false,
    });
    expect(k4Reading({ failed: 0, total: 5400, oldSession: false }).pass).toBe(false);
  });

  it('refuses a reading over fewer than 5,000 requests', () => {
    expect(() => k4Reading({ failed: 0, total: 4999, oldSession: true })).toThrow(
      /fewer than 5000/,
    );
  });
});

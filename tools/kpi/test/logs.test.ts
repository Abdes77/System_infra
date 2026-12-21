// Tests of the KL1 and KL2 measurements of `pnpm kpi:logs`: reading the rehearsal's and the save
// harness's result lines, refusing a result that cannot be recorded, the readings and the log
// row, and the order of the timed blocks. Neither the rehearsal nor the harness is run here.
import { describe, expect, it } from 'vitest';
import {
  BLOCK,
  blockOrder,
  KL1_TARGET,
  KL2_TARGET,
  kl1Reading,
  kl1Refusal,
  kl2Reading,
  kl2Refusal,
  kl2Row,
  parseKl1,
  parseKl2,
  RUNS,
} from '../logs.mjs';

const T1 = '11111111-1111-4111-8111-111111111111';

const kl1 = (over: Record<string, unknown> = {}) => ({
  requests: 6000,
  failed: 0,
  duringSwitch: 4500,
  audit: {
    written: 500,
    unknown: 0,
    found: 500,
    before: 800,
    lost: 0,
    doubled: 0,
    differentTwins: 0,
  },
  events: { events: 600, lost: 0, twice: 0 },
  mismatched: 0,
  copied: 1300,
  deleted: 1300,
  flag: 'v2',
  tenants: { [T1]: { written: 500 } },
  ...over,
});
const line = (marker: string, r: unknown) =>
  `rehearse: something\n${marker} ${JSON.stringify(r)}\nmore\n`;

describe('KL1', () => {
  it('reads the result line and refuses one without its counts', () => {
    expect(parseKl1(line('KL1_RESULT', kl1()))).toEqual(kl1());
    expect(parseKl1('no line')).toBeNull();
    expect(parseKl1('KL1_RESULT {not json')).toBeNull();
    expect(parseKl1(line('KL1_RESULT', kl1({ audit: { lost: 0 } })))).toBeNull();
    expect(parseKl1(line('KL1_RESULT', kl1({ events: {} })))).toBeNull();
    expect(parseKl1(line('KL1_RESULT', kl1({ requests: -1 })))).toBeNull();
  });

  it('records nothing without a result, under 5,000 requests, or when the exit code contradicts it', () => {
    expect(kl1Refusal(null)).toBe('the rehearsal printed no KL1_RESULT line');
    expect(kl1Refusal(kl1({ requests: 4999 }))).toBe(
      'the rehearsal made 4999 requests, fewer than 5000',
    );
    expect(kl1Refusal(kl1(), 1)).toBe(
      'the rehearsal exited 1 although its result meets the target',
    );
    expect(kl1Refusal(kl1())).toBeNull();
    // A missed target exits 1 and is still a reading.
    expect(kl1Refusal(kl1({ failed: 3 }), 1)).toBeNull();
  });

  it('counts the problems as the value and passes only a clean switch', () => {
    const met = kl1Reading(kl1());
    expect(met).toMatchObject({ value: 0, pass: true, target: KL1_TARGET });
    expect(met.detail).toContain('0 failed of 6000 requests (4500 while the switch ran)');
    expect(met.detail).toContain('mismatched 0; copied 1300, deleted 1300; flag v2');
    const missed = kl1Reading(
      kl1({
        failed: 1,
        audit: { ...kl1().audit, lost: 2, doubled: 3 },
        events: { events: 600, lost: 4, twice: 0 },
        mismatched: 5,
      }),
    );
    expect(missed).toMatchObject({ value: 15, pass: false });
    expect(missed.detail).toContain('missed: 1 request(s) failed; 2 audit row(s) lost');
  });
});

const kl2 = (legacy: number, v2: number, over: Record<string, unknown> = {}) => ({
  legacy: { p50: legacy / 2, p95: legacy, runs: RUNS },
  v2: { p50: v2 / 2, p95: v2, runs: RUNS },
  warmup: 20,
  block: 1,
  records: 200,
  rows: { legacy: 220, v2: 220 },
  ...over,
});

describe('KL2', () => {
  it('reads the result line', () => {
    expect(parseKl2(line('KL2_RESULT', kl2(4, 4.2)))).toEqual(kl2(4, 4.2));
    expect(parseKl2('nothing')).toBeNull();
    expect(parseKl2(line('KL2_RESULT', { legacy: { p95: 1 } }))).toBeNull();
  });

  it('refuses a result with too few saves or no percentile', () => {
    expect(kl2Refusal(null)).toBe('the save harness printed no KL2_RESULT line');
    expect(kl2Refusal(kl2(4, 4, { v2: { p50: 2, p95: 4, runs: RUNS - 1 } }))).toBe(
      `${RUNS - 1} timed saves on v2, not ${RUNS}`,
    );
    expect(kl2Refusal(kl2(0, 4))).toBe('no p95 on legacy');
    expect(kl2Refusal(kl2(4, 4, { v2: { p50: null, p95: 4, runs: RUNS } }))).toBe('no p50 on v2');
    expect(kl2Refusal(kl2(4, 4.4))).toBeNull();
  });

  it('passes v2 at most 10 % above legacy', () => {
    expect(kl2Reading(kl2(4, 4.4))).toMatchObject({ value: 10, pass: true, target: KL2_TARGET });
    expect(kl2Reading(kl2(4, 4.41))).toMatchObject({ value: 10.3, pass: false });
    expect(kl2Reading(kl2(4, 3))).toMatchObject({ value: -25, pass: true });
  });

  it('writes the log row', () => {
    const reading = kl2Reading(kl2(4, 4.2));
    expect(kl2Row('2026-12-18', 'T11AS10', reading)).toBe(
      '| 2026-12-18 | T11AS10 | KL2 | p95 v2 4.2 ms against legacy 4 ms (+5 %); p50 v2 2.1 ms, legacy 2 ms; ' +
        `${RUNS} saves each, interleaved save by save after 20 untimed, on one database | target met; pnpm kpi:logs |`,
    );
    expect(kl2Reading(kl2(4, 4.2, { block: 10 })).detail).toContain(
      `${RUNS} saves each, in alternating blocks of 10 after 20 untimed`,
    );
    expect(kl2Row('2026-12-18', 'T11AS10', kl2Reading(kl2(4, 5)), 'round 2')).toContain(
      '| target missed; round 2; pnpm kpi:logs |',
    );
  });

  it('alternates the order of the blocks and gives each flag its runs', () => {
    expect(BLOCK).toBe(1);
    expect(blockOrder(4, 1)).toEqual([
      'legacy',
      'v2',
      'v2',
      'legacy',
      'legacy',
      'v2',
      'v2',
      'legacy',
    ]);
    expect(blockOrder(40, 10)).toEqual([
      'legacy',
      'v2',
      'v2',
      'legacy',
      'legacy',
      'v2',
      'v2',
      'legacy',
    ]);
    const order = blockOrder();
    expect(order.filter((f) => f === 'legacy').length * BLOCK).toBe(RUNS);
    expect(order.filter((f) => f === 'v2').length * BLOCK).toBe(RUNS);
  });
});

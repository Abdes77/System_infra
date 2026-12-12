// Where the time of `pnpm rehearse:upgrade` goes (TPERFS04a): the load's `latencyBy`, the
// latency per phase of the rehearsal (`before`, `switch`, `online`, `after`), per operation and
// per build, and of the steady phases together. No database, no server.
import { describe, expect, it } from 'vitest';
import {
  createLoad,
  latencyBy,
  PHASES,
  phaseOf,
  STEADY,
  SWITCH_TAIL_MS,
  summary,
} from '../load.mjs';

describe('phaseOf', () => {
  const marks = { switchAt: 100, switchEnd: 200, onlineAt: 300, afterAt: 400 };

  it('places a request by the time it was issued', () => {
    expect(phaseOf(0, marks)).toBe('before');
    expect(phaseOf(99, marks)).toBe('before');
    expect(phaseOf(100, marks)).toBe('switch');
    expect(phaseOf(199, marks)).toBe('switch');
    expect(phaseOf(200, marks)).toBe('after');
    expect(phaseOf(300, marks)).toBe('online');
    expect(phaseOf(399, marks)).toBe('online');
    expect(phaseOf(400, marks)).toBe('after');
  });

  it('is before without marks, and switch while build B has not answered', () => {
    expect(phaseOf(5000, {})).toBe('before');
    expect(phaseOf(5000, { switchAt: 100 })).toBe('switch');
    expect(phaseOf(350, { ...marks, afterAt: null })).toBe('online');
  });

  it('keeps the switch when the online steps start before it ends', () => {
    expect(phaseOf(250, { ...marks, onlineAt: 150 })).toBe('online');
    expect(phaseOf(160, { ...marks, onlineAt: 150 })).toBe('switch');
  });
});

describe('latencyBy', () => {
  const sample = (at: number, ms: number, op = 'list', build: string | null = 'A') => ({
    at,
    op,
    build,
    ms,
  });

  it('summarises each phase, per operation and per build, and the steady phases', () => {
    const samples = [
      sample(1_000, 10),
      sample(2_000, 30, 'get'),
      sample(10_000, 900), // switch: the migration started at 5 s
      sample(20_000, 50, 'list', 'B'), // the first answer of B, at 20.05 s
      sample(25_000, 700, 'create', null), // a failed request, still in the switch
      sample(31_000, 40, 'get', 'B'), // online from 30 s
      sample(41_000, 20, 'list', 'B'), // after from 40 s
    ];
    const r = latencyBy(samples, { switch: 5_000, online: 30_000, after: 40_000 }, 0);
    expect(Object.keys(r.phases)).toEqual(PHASES);
    expect(r.marks).toEqual({ switch: 5, firstB: 20.1, switchEnd: 30.1, online: 30, after: 40 });
    expect(r.phases.before).toMatchObject({ p50: 10, p95: 30, max: 30, count: 2 });
    expect(r.phases.before.byOp).toEqual({ get: summary([30]), list: summary([10]) });
    expect(r.phases.switch.count).toBe(3);
    expect(r.phases.switch.byBuild).toEqual({
      A: summary([900]),
      B: summary([50]),
      none: summary([700]),
    });
    expect(r.phases.switch.byOp.create).toEqual({ p50: 700, p95: 700, max: 700, count: 1 });
    // The switch lasts until 10 s after B's first answer: the request at 31 s is online.
    expect(SWITCH_TAIL_MS).toBe(10_000);
    expect(r.phases.online).toMatchObject({ count: 1, p95: 40 });
    expect(r.phases.after).toMatchObject({ count: 1, p95: 20 });
    expect(STEADY).toEqual(['before', 'after']);
    expect(r.steady).toEqual(summary([10, 30, 20]));
  });

  it('puts everything in before without marks, and has empty phases without values', () => {
    const r = latencyBy([sample(1, 5), sample(2, 7)]);
    expect(r.phases.before.count).toBe(2);
    expect(r.phases.switch).toEqual({
      p50: null,
      p95: null,
      max: null,
      count: 0,
      byOp: {},
      byBuild: {},
    });
    expect(r.steady.count).toBe(2);
  });

  it('finds the first answer of B among more answers than a call takes arguments', () => {
    // 300,000 answers of B: `Math.min(...answers)` throws a RangeError here.
    const samples = Array.from({ length: 300_000 }, (_, i) => sample(70_000 + i, 5, 'get', 'B'));
    samples.push(sample(50_000, 10, 'get', 'B'));
    const r = latencyBy(samples, { switch: 40_000 }, 0);
    expect(r.marks.firstB).toBe(50);
    expect(r.marks.switchEnd).toBe(60);
    expect(r.phases.switch.count).toBe(1);
    expect(r.phases.after.count).toBe(300_000);
  });
});

describe('the load', () => {
  it('reports latencyBy with the phases it was told of', async () => {
    let build = 'A';
    const s = {
      email: 'x@test',
      host: 'acme.localhost',
      call: async () => ({
        status: 200,
        data: { id: 'c1', version: 1, rows: [] },
        text: '{}',
        build,
      }),
    };
    const load = createLoad(
      [
        {
          session: s,
          writtenType: 't',
          nameField: 'f',
          listedType: 'l',
          readIds: ['r1'],
          idle: [],
        },
      ],
      { rate: 400 },
    );
    load.start();
    await new Promise((r) => setTimeout(r, 100));
    load.phase('switch');
    await new Promise((r) => setTimeout(r, 100));
    build = 'B';
    await new Promise((r) => setTimeout(r, 100));
    load.phase('online');
    const stats = await load.stop();
    const by = stats.latencyBy;
    const counts = PHASES.map((p) => by.phases[p].count);
    expect(counts.reduce((a: number, b: number) => a + b, 0)).toBe(stats.total);
    expect(by.phases.before.count).toBeGreaterThan(0);
    expect(by.phases.switch.count).toBeGreaterThan(0);
    expect(by.phases.switch.byBuild.B?.count).toBeGreaterThan(0);
    expect(by.marks.switch).not.toBeNull();
    expect(by.marks.firstB).not.toBeNull();
    expect(by.steady.count).toBe(by.phases.before.count + by.phases.after.count);
  });
});

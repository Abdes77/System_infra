// Tests of the pure parts of KWS9 (tools/kpi/sites/kws9.mjs): the verdict, each target missed
// alone; the groups, their sizes and shares, the same for the same seed; what counts as stored,
// refused and suspect; the simulated clock; and what a run answers to the runner and writes. The
// measurement itself (the door, the database, Chromium) is not run here.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DoorDeps, SiteRef } from '../../../packages/server/src/sites/door/index.ts';
import { openDoor } from '../../../packages/server/src/sites/door/index.ts';
import {
  newPlace,
  newRule,
  newSite,
  newStand,
} from '../../../packages/server/test/sites/door/support.ts';
import { readKpi, repoRoot } from '../lib.mjs';
import { childEnv, DATABASE, judge, kpi, measure, parseArgs } from '../sites/kws9.mjs';
import { hourFrom, newClock } from '../sites/kws9-clock.mjs';
import { type Hour, straightRequest } from '../sites/kws9-hour.ts';
import {
  countStored,
  HOUR,
  KWS9_RULE,
  lastWords,
  planOf,
  STRAIGHT,
  wordsOf,
} from '../sites/kws9-plan.mjs';
import { runSites } from '../sites.mjs';

// No test here touches a database: a run that wants one finds that it does not answer. With
// `stand.child` set the database answers, and each command ends well and prints that text.
const stand = vi.hoisted(() => ({ child: null as string | null }));
vi.mock('../../db/lib.mjs', async (original) => ({
  ...(await original<object>()),
  psql: () => {
    if (stand.child === null) throw new Error('psql failed: no server');
  },
}));
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>();
  const spawn = (...args: Parameters<typeof real.spawn>) => {
    const text = stand.child;
    if (text === null) return real.spawn(...args);
    const stdout = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdout, exitCode: null as number | null });
    stdout.once('end', () => {
      child.exitCode = 0;
      child.emit('close', 0, null);
    });
    setImmediate(() => stdout.end(text));
    return child;
  };
  return { ...real, spawn };
});

const plan = planOf();
const share = <T>(list: T[], pick: (one: T) => unknown) => {
  const out: Record<string, number> = {};
  for (const one of list) out[String(pick(one))] = (out[String(pick(one))] ?? 0) + 1;
  return out;
};

/** What the child reports when every target is just met. */
function result(of = plan) {
  return {
    made: {
      people: { script: 180, plain: 20 },
      office: { script: 9, plain: 1 },
      straight: share(of.straight, (one) => one.kind),
      programs: share(of.programs, (one) => one.kind),
    },
    answers: { programs: { stored: 900 }, 'straight old': { confirm: 909 } },
    stored: {
      people: { count: 200, refused: 0, suspect: 2, twice: 0 },
      office: { count: 10, refused: 4, suspect: 3, twice: 0 },
      straight: { stored: 0 },
      programs: { stored: Math.floor(of.sizes.programs / 100), suspect: 800 },
      browsers: { stored: of.sizes.browserAddresses * KWS9_RULE.perAddress.max },
      solver: { stored: of.sizes.solverAddresses * KWS9_RULE.perAddress.max },
    },
    browsers: {
      answers: Array.from({ length: of.sizes.browsers }, (_, i) =>
        i < of.sizes.browsers / 2 ? 'stored' : 'too_many',
      ),
      sums: Array.from({ length: 100 }, (_, i) => i + 1),
    } as { answers: string[]; sums: number[] } | null,
    noBrowser: null as string | null,
    solver: { answers: Array(of.sizes.solver).fill('stored'), sums: [7] },
    seconds: 50,
  };
}

describe('the verdict', () => {
  it('is a pass when every target is just met, and names every number', () => {
    const { value, pass, detail } = judge(result(), plan);
    expect(pass).toBe(true);
    expect(value).toBe(
      '(a) 0 stored; (b) 100 stored and not suspect; people refused 0, suspect 2, same words twice 0',
    );
    expect(detail).not.toContain('missed');
    expect(detail).toContain('800 stored as suspect');
    expect(detail).toContain('500 of 1000 stored (at most 500), held: too_many 500');
    expect(detail).toContain('100 sums, middle 50 ms, 95th percentile 95 ms');
    expect(detail).toContain("office of 10 behind a robot's address: refused 4, suspect 3");
  });

  it.each([
    ['(a)', (r: ReturnType<typeof result>) => (r.stored.straight.stored = 1)],
    ['(b)', (r: ReturnType<typeof result>) => (r.stored.programs.stored = 101)],
    ['people refused', (r: ReturnType<typeof result>) => (r.stored.people.refused = 1)],
    ['people suspect', (r: ReturnType<typeof result>) => (r.stored.people.suspect = 3)],
    ['the same words twice', (r: ReturnType<typeof result>) => (r.stored.people.twice = 1)],
    // TWS18-F4: 25 and 10 addresses, 20 an hour each: what the lanes let through and no more.
    ['(c)', (r: ReturnType<typeof result>) => (r.stored.browsers.stored = 501)],
    ['the solving program', (r: ReturnType<typeof result>) => (r.stored.solver.stored = 201)],
  ])('is a miss when only %s is over its target', (name, spoil) => {
    const spoiled = result();
    spoil(spoiled);
    const { pass, detail } = judge(spoiled, plan);
    expect(pass).toBe(false);
    expect(detail.startsWith(`missed: ${name};`)).toBe(true);
  });

  it('is no pass without Chromium, and says why (TWS18-F9)', () => {
    const without = { ...result(), browsers: null, noBrowser: 'no Chromium at /x' };
    const { pass, detail } = judge(without, plan);
    expect(pass).toBe(false);
    expect(detail.startsWith('missed: (c) not measured;')).toBe(true);
    expect(detail).toContain('(c) not measured: no Chromium at /x');
  });

  it('is none when a group sent less than planned', () => {
    const one = result();
    one.made.programs.reuse = 2_499;
    expect(() => judge(one, plan)).toThrow('(b): 9999 sent, not 10000');
    const two = result();
    two.browsers?.answers.pop();
    expect(() => judge(two, plan)).toThrow('(c): 999 sent, not 1000');
  });
});

describe('the plan', () => {
  it('is the same for the same seed and another one for another seed', () => {
    expect(planOf()).toEqual(plan);
    expect(planOf({ seed: 1 })).not.toEqual(plan);
    expect(share(planOf({ seed: 1 }).programs, (b) => b.kind)).toEqual(
      share(plan.programs, (b) => b.kind),
    );
  });

  it('has 200 people, 20 without script, 180 with an address of their own', () => {
    const { people } = plan;
    expect(people).toHaveLength(200);
    expect(share(people, (p) => p.script)).toEqual({ true: 180, false: 20 });
    expect(share(people, (p) => p.office)).toEqual({ null: 180, 0: 10, 1: 10 });
    for (const office of [0, 1]) {
      const inside = people.filter((p) => p.office === office);
      expect(inside.filter((p) => !p.script)).toHaveLength(1);
      expect(new Set(inside.map((p) => p.address)).size).toBe(1);
    }
    expect(new Set(people.map((p) => p.address)).size).toBe(182);
    for (const script of [true, false]) {
      const kinds = new Set(people.filter((p) => p.script === script).map((p) => p.kind));
      for (const kind of ['simple', 'old', 'repeat', 'double', 'correction']) {
        expect(kinds).toContain(kind);
      }
    }
    const hasty = people.filter((p) => p.kind === 'hasty');
    expect(hasty).toHaveLength(6);
    for (const p of hasty) expect([p.script, (p.presses[0] ?? 0) < 2_000]).toEqual([false, true]);
  });

  it('has 10,000 straight to the address, every way alike', () => {
    expect(plan.straight).toHaveLength(10_000);
    const counts = share(plan.straight, (a) => a.kind);
    expect(Object.keys(counts).toSorted()).toEqual(STRAIGHT.toSorted());
    for (const n of Object.values(counts)) expect([909, 910]).toContain(n);
  });

  it('has 10,000 by programs from 50 addresses: a quarter, a quarter and the rest', () => {
    expect(plan.programs).toHaveLength(10_000);
    expect(share(plan.programs, (b) => b.kind)).toEqual({
      reuse: 2500,
      garbage: 2500,
      again: 5000,
    });
    const each = Object.values(share(plan.programs, (b) => b.address));
    expect(each).toEqual(Array(50).fill(200));
    // The challenge is only asked of a ticket that was fetched.
    expect(share(plan.programs, (b) => `${b.kind} ${b.from}`)).toEqual({
      'reuse fetched': 1250,
      'reuse confirm': 1250,
      'garbage fetched': 2500,
      'again fetched': 2500,
      'again confirm': 2500,
    });
    for (const b of plan.programs) expect(b.wait).toBeGreaterThan(2_000);
  });

  it('has 1,000 by browsers from 25 addresses and 500 by the program that solves', () => {
    expect(plan.browsers.map((c) => c.count)).toEqual(Array(25).fill(40));
    expect(plan.solver.map((s) => s.count)).toEqual(Array(10).fill(50));
  });

  it('puts an office behind the address of a robot, late, and nobody else', () => {
    const robots = new Set(plan.programs.map((b) => b.address));
    expect(plan.office).toHaveLength(10);
    expect(plan.office.filter((o) => !o.script)).toHaveLength(1);
    for (const o of plan.office) {
      expect(robots).toContain(o.address);
      expect(o.at).toBeGreaterThanOrEqual(HOUR / 2);
    }
    const rest = [plan.people, plan.straight, plan.browsers, plan.solver].flat();
    for (const { address } of rest) expect(robots).not.toContain(address);
  });

  it('lies within the hour and shrinks with --sendings, 200 of (b) to an address', () => {
    for (const { at } of [plan.people, plan.office, plan.straight, plan.programs].flat()) {
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(HOUR);
    }
    const small = planOf({ sendings: 500 });
    expect(small.people).toHaveLength(200);
    expect([small.straight.length, small.programs.length]).toEqual([500, 500]);
    expect(new Set(small.programs.map((b) => b.address)).size).toBe(2);
    expect(share(small.browsers, (c) => c.count)).toEqual({ 50: 1 });
  });
});

describe('a sending straight to the address', () => {
  const site: SiteRef = newSite();
  const { deps } = newStand();
  const rule = newRule();
  const hour = {
    deps,
    site,
    rule,
    otherSite: { ...site, siteId: newSite().siteId },
    otherTenant: { ...site, tenantId: newSite().tenantId },
    place: newPlace(),
  } as Omit<Hour, 'clock' | 'endpoint'> as Hour;
  const ask = (request: Request) => openDoor(request, site, rule, deps as DoorDeps);

  it.each(STRAIGHT)(
    '%s: held in every form, let in with the wrong part put right',
    async (kind) => {
      for (const variant of [0, 1, 2]) {
        for (const withPlace of [true, false]) {
          const address = `10.${variant}.${Number(withPlace)}.${STRAIGHT.indexOf(kind)}`;
          const one = { id: 'a1', at: 0, kind, address, withPlace, variant };
          expect((await ask(straightRequest(hour, one))).ok).toBe(false);
          expect(await ask(straightRequest(hour, one, true))).toMatchObject({
            ok: true,
            body: { who: ['a1'], message: [wordsOf('a1')] },
            suspect: false,
          });
        }
      }
    },
  );
});

describe('what the stored rows say', () => {
  const row = (who: string, over = {}) => ({ who, words: wordsOf(who), suspect: false, ...over });
  const all = plan.people.map((p) => row(p.id, { words: lastWords(p) }));
  const [first, second] = plan.people.filter((p) => p.kind === 'correction');

  it('nothing is wrong when everybody has their last words stored once', () => {
    expect(countStored(plan, all)).toMatchObject({
      people: { count: 200, refused: 0, suspect: 0, twice: 0 },
      office: { count: 10, refused: 10 },
      straight: { stored: 0 },
      programs: { stored: 0, suspect: 0 },
    });
  });

  it('refused is who has nothing stored, or only words corrected since', () => {
    const { id = '' } = first ?? {};
    const others = all.filter((r) => r.who !== id && r.who !== second?.id);
    const { people } = countStored(plan, [...others, row(id)]);
    expect(people).toMatchObject({ refused: 2, twice: 0 });
  });

  it('the first words beside the corrected ones are no repeat; the same twice are', () => {
    const { id = '' } = first ?? {};
    expect(countStored(plan, [...all, row(id)]).people.twice).toBe(0);
    expect(countStored(plan, [...all, row(id), row(id)]).people.twice).toBe(1);
  });

  it('counts the groups apart, and of (b) the suspect ones apart', () => {
    const suspect = { suspect: true };
    const rows = [row('a1', suspect), row('b1'), row('b2', suspect), row('b3', suspect)];
    const counted = countStored(plan, [
      ...rows,
      row('c0-1'),
      row('s0-1'),
      row('o1', suspect),
      row('p1', suspect),
    ]);
    expect(counted).toMatchObject({
      people: { suspect: 1 },
      office: { suspect: 1, refused: 9 },
      straight: { stored: 1 },
      programs: { stored: 1, suspect: 2 },
      browsers: { stored: 1 },
      solver: { stored: 1 },
    });
  });
});

describe('the simulated clock', () => {
  it('begins now, or at the next midnight UTC from 22:55 on', () => {
    const noon = Date.UTC(2026, 11, 23, 12);
    expect(hourFrom(noon)).toBe(noon);
    const last = Date.UTC(2026, 11, 23, 22, 55);
    expect(hourFrom(last)).toBe(last);
    expect(hourFrom(last + 1)).toBe(Date.UTC(2026, 11, 24));
  });

  it('plays an hour in order, and nothing under way takes longer than the lag', async () => {
    const start = Date.now();
    const clock = newClock({ start, lag: 10_000 });
    const seen: [string, number][] = [];
    const see = (what: string) => seen.push([what, Math.round((clock.now() - start) / 1000)]);
    await clock.play([
      { at: HOUR - 1_000, run: async () => void see('last') },
      { at: 5_000, run: async () => void see('second') },
      {
        at: 1_000,
        run: async () => {
          see('first');
          // Slow in real time: the clock stands still before the last one.
          await clock.during(() => new Promise((go) => setTimeout(go, 50)));
          see('answered');
          await clock.wait(60_000);
          see('waited');
        },
      },
    ]);
    expect(seen).toEqual([
      ['first', 1],
      ['second', 5],
      ['answered', 5],
      ['waited', 65],
      ['last', 3_599],
    ]);
  });

  it('is never behind the real one, and ends with the first failure', async () => {
    let real = 1_000;
    const clock = newClock({ start: 0, real: () => real });
    expect(clock.now()).toBe(1_000);
    real = 5_000;
    expect(clock.now()).toBe(5_000);
    const failing = { at: 0, run: () => Promise.reject(new Error('the door threw')) };
    const waiting = { at: 0, run: () => clock.wait(HOUR) };
    await expect(clock.play([failing, waiting])).rejects.toThrow('the door threw');
  });
});

describe('the command', () => {
  let root = '';
  const printed: string[] = [];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'kws9-'));
    for (const folder of ['docs', 'autobuild']) mkdirSync(join(root, folder));
    // The commands of a run start in the root and read its test environment.
    for (const name of ['tools', '.env.test']) symlinkSync(join(repoRoot, name), join(root, name));
    printed.length = 0;
  });
  afterEach(() => {
    stand.child = null;
    rmSync(root, { recursive: true });
    vi.restoreAllMocks();
  });
  const run = (...argv: string[]) => {
    const log = (line: string) => printed.push(line);
    const env = { KWS_STEP: 'TWS18S08' };
    const only = ['--only', 'KWS9', ...argv];
    return runSites({ argv: only, root, env, date: '2026-12-23', log, fail: log });
  };
  const childSays = (of: ReturnType<typeof planOf>, spoil = 0) => {
    const said = result(of);
    said.stored.straight.stored = spoil;
    stand.child = `KWS9_RESULT ${JSON.stringify(said)}\n`;
  };
  const log = () => readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
  const nothingRecorded = () => {
    expect(readKpi(root)).toEqual({});
    expect(existsSync(join(root, 'docs', 'KPI_LOG.md'))).toBe(false);
  };

  it('writes the reading and one row; --gate ends with 1 on a miss', async () => {
    const value =
      '(a) 0 stored; (b) 100 stored and not suspect; people refused 0, suspect 2, same words twice 0';
    childSays(plan);
    expect(await run('--gate')).toBe(0);
    expect(readKpi(root).KWS9).toMatchObject({ value, pass: true, target: kpi.target });
    expect(log().trimEnd().split('\n').at(-1)).toContain(
      `| 2026-12-23 | TWS18S08 | KWS9 | ${value} | target met; `,
    );
    childSays(plan, 1);
    expect(await run('--gate')).toBe(1);
    expect(log()).toContain('| target missed; missed: (a);');
    expect(await run()).toBe(0);
  });

  it('a trial answers reading null and writes nothing, met or missed', async () => {
    const small = planOf({ sendings: 500 });
    childSays(small);
    const answered = await measure({ argv: ['--sendings', '500'] });
    expect(answered).toMatchObject({ pass: true, reading: null });
    expect(await run('--gate', '--sendings', '500')).toBe(0);
    childSays(small, 1);
    expect(await run('--sendings', '500')).toBe(1);
    childSays(plan);
    expect(await run('--address-trust', '20')).toBe(0);
    expect(printed.at(-1)).toContain('a trial, nothing recorded: passed');
    nothingRecorded();
  });

  it('a run that broke throws its reason, records nothing and ends with 1', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const signals = process.listenerCount('SIGTERM');
    const reason = 'measurement broke: psql failed: no server';
    await expect(measure({ argv: ['--sendings', '500'] })).rejects.toThrow(reason);
    // The drop at the end was tried as well, and did not hide the reason.
    expect(error).toHaveBeenCalledWith(expect.stringContaining('not dropped'));
    expect(process.listenerCount('SIGTERM')).toBe(signals);
    for (const argv of [['--gate'], ['--gate', '--sendings', '500'], []]) {
      expect(await run(...argv)).toBe(1);
      expect(printed.at(-1)).toBe(`KWS9: no reading, nothing recorded: ${reason}`);
    }
    nothingRecorded();
  });

  it('a wrong argument throws and writes nothing', async () => {
    await expect(measure({ argv: ['--sendings', 'many'] })).rejects.toThrow('--sendings takes');
    expect(await run('--sendings', 'many')).toBe(1);
    nothingRecorded();
  });

  it('takes --sendings and --address-trust; without them it is the measurement', () => {
    expect(parseArgs(['--only', 'KWS9', '--gate'])).toEqual({
      sendings: 10_000,
      addressTrust: 2,
      small: false,
    });
    expect(parseArgs(['--sendings', '500', '--address-trust', '20'])).toEqual({
      sendings: 500,
      addressTrust: 20,
      small: true,
    });
    expect(() => parseArgs(['--address-trust', '21'])).toThrow('from 0 to 20');
    expect(KWS9_RULE).toEqual({
      perAddress: { window: 3600, max: 20 },
      perSite: { window: 3600, max: 2000 },
      proofAfter: 400,
      addressTrust: 2,
    });
  });

  it('points the child at its own database only', () => {
    const env = childEnv({
      OTHER_DATABASE_URL: 'postgres://prod/x',
      CLIENT_IP_HEADER: 'x-real-ip',
    });
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThan(5);
    for (const [, url] of urls) expect(new URL(String(url)).pathname).toBe(`/${DATABASE}`);
    expect(env).not.toHaveProperty('CLIENT_IP_HEADER');
    expect(env).not.toHaveProperty('TENANT_TX_LIMIT_MS');
  });
});

// The platform is away, slow or answers nonsense: every automation runs all the same (TSI1S06,
// docs/design/part-44.md section 5.6). The platform is a stand-in and the clock is vitest's, so
// nothing here reaches a database: a state that was not read records nothing.
import type { AutomationDef } from '@erp/automations';
import type { AutomationStateRow } from '@erp/db';
import { newTenantId } from '@erp/db/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  automationHooks,
  contentSha256,
  type PickedVersion,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  withVersion,
} from '../../src/automations/index.ts';
import {
  ACTS,
  automation,
  type FakeVersion,
  never,
  type Platform,
  runUnit,
  secretError,
  stateRow,
} from './support.ts';

const ONE: FakeVersion = { number: 1, content: { prompt: 'one' }, state: 'kept' };
const TWO: FakeVersion = { number: 2, content: { prompt: 'two' } };
const THREE: FakeVersion = { number: 3, content: { prompt: 'three' } };
const FIVE_MINUTES = 5 * 60_000;

let logged: string[] = [];
let stateReads = 0;
let contentReads: number[] = [];
let state: Platform['automation_state'];
let content: (number: number) => ReturnType<Platform['automation_content']>;
let def: AutomationDef;
let tenantId: string;

const answers = (row: AutomationStateRow | null) => {
  state = async () => row;
};
const contentOf = async (number: number) => {
  const found = [ONE, TWO, THREE].find((v) => v.number === number);
  return found
    ? { format: 1, content: { ...found.content }, sha256: contentSha256(found.content) }
    : null;
};

beforeEach(() => {
  vi.useFakeTimers();
  logged = [];
  stateReads = 0;
  contentReads = [];
  content = contentOf;
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    logged.push(args.join(' '));
  });
  automationHooks.platform = {
    automation_state: (key, tenant) => {
      stateReads += 1;
      return state(key, tenant);
    },
    automation_content: (_key, number) => {
      contentReads.push(number);
      return content(number);
    },
    automation_totals_put: () => Promise.reject(new Error('no totals without a state')),
  };
  def = automation('own');
  tenantId = newTenantId();
});
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  automationHooks.platform = null;
  automationHooks.now = null;
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const picked = (v: PickedVersion) => ({ number: v.number, prompt: v.content.prompt });
const OWN = { number: 0, prompt: 'own' };
/** What a run is given; the clock moves on by `ms` while it waits. */
async function pick(ms = 0, tenant = tenantId) {
  const running = runUnit(def.key, tenant, async (v) => picked(v));
  await vi.advanceTimersByTimeAsync(ms);
  return running;
}
const line = (event: string, code: string, more = '') =>
  `automations.${event} {"key":"${def.key}","tenantId":"${tenantId}"${more},"code":"${code}"}`;

describe.each([
  ['fails', () => Promise.reject(secretError()), 0, 'ECONNREFUSED'],
  ['never answers', () => never<AutomationStateRow>(), 1_000, 'timeout'],
  [
    'throws before it asks',
    () => {
      throw secretError('NO_URL');
    },
    0,
    'NO_URL',
  ],
  ['answers half a state', async () => ({ rev: 1 }) as AutomationStateRow, 0, 'state_malformed'],
])('a state that %s, 100 times in a row', (_how, broken, ms, code) => {
  it('runs the own base without a memory: 100 of 100, one log line each', async () => {
    state = broken;
    const runs = [];
    for (let i = 0; i < 100; i++) runs.push(await pick(ms));
    expect(runs).toEqual(Array(100).fill(OWN));
    expect(logged).toEqual(Array(100).fill(line('state_unreadable', code)));
  });

  it('runs the version in use of the last state: 100 of 100', async () => {
    answers(stateRow(TWO, ONE));
    expect(await pick()).toEqual({ number: 2, prompt: 'two' });
    state = broken;
    const runs = [];
    for (let i = 0; i < 100; i++) runs.push(await pick(ms));
    expect(runs).toEqual(Array(100).fill({ number: 2, prompt: 'two' }));
    expect(logged).toEqual(Array(100).fill(line('state_unreadable', code)));
  });
});

describe('a remembered state', () => {
  const broken = () => Promise.reject(secretError());

  it('keeps a returned base from running', async () => {
    answers(stateRow(TWO, ONE, { returnedBases: [contentSha256(def.base)] }));
    await pick();
    state = broken;
    expect(await pick()).toEqual({ number: 2, prompt: 'two' });
    // The same with a version in use from the code, which this process would not run otherwise.
    const code = { ...TWO, origin: 'code' as const };
    answers(stateRow(code, null));
    expect(await pick()).toEqual(OWN);
    answers(stateRow(code, null, { returnedBases: [contentSha256(def.base)] }));
    await pick();
    state = broken;
    expect(await pick()).toEqual({ number: 2, prompt: 'two' });
  });

  it('is used for five minutes and no longer', async () => {
    answers(stateRow(TWO));
    await pick();
    state = broken;
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES);
    expect((await pick()).number).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pick()).toEqual(OWN);
  });

  it('is as old as its question, not as its answer', async () => {
    state = () =>
      new Promise((resolve) => {
        setTimeout(() => resolve(stateRow(TWO)), 900);
      });
    expect((await pick(900)).number).toBe(2);
    state = broken;
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES - 900);
    expect((await pick()).number).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pick()).toEqual(OWN);
  });

  it('gets the content that came too late for the run that asked', async () => {
    answers(stateRow(TWO));
    content = async (number) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 1_500);
      });
      return contentOf(number);
    };
    expect(await pick(1_000)).toEqual(OWN);
    state = broken;
    expect(await pick()).toEqual(OWN);
    await vi.advanceTimersByTimeAsync(500);
    expect(await pick()).toEqual({ number: 2, prompt: 'two' });
  });

  it('gets older by the clock that only moves forward, whatever the time of day does', async () => {
    let now = 1_000_000;
    automationHooks.now = () => now;
    answers(stateRow(TWO));
    await pick();
    state = broken;
    vi.setSystemTime(Date.now() + 24 * 3_600_000);
    expect((await pick()).number).toBe(2);
    vi.setSystemTime(Date.now() - 48 * 3_600_000);
    now += FIVE_MINUTES + 1;
    expect(await pick()).toEqual(OWN);
  });

  it('with the switch base gives the base, and is that of its own tenant', async () => {
    const other = newTenantId();
    answers(stateRow(TWO, null, { base: true }));
    expect(await pick()).toEqual(OWN);
    answers(stateRow(THREE));
    expect((await pick(0, other)).number).toBe(3);
    state = broken;
    expect(await pick()).toEqual(OWN);
    expect((await pick(0, other)).number).toBe(3);
  });

  it('never gives the version before the one in use', async () => {
    answers(stateRow({ ...TWO, state: 'returned' }, ONE));
    expect((await pick()).number).toBe(1);
    state = broken;
    expect(await pick()).toEqual(OWN);
  });

  it('is gone once the automation is no longer registered', async () => {
    answers(stateRow(TWO));
    await pick();
    answers(null);
    expect(await pick()).toEqual(OWN);
    state = broken;
    expect(await pick()).toEqual(OWN);
  });

  it('is also the answer that came too late, unless a later question was answered', async () => {
    let answer: (row: AutomationStateRow) => void = () => {};
    state = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    expect(await pick(1_000)).toEqual(OWN);
    const late = answer;
    late(stateRow(TWO));
    await vi.advanceTimersByTimeAsync(0);
    expect(contentReads).toEqual([]);
    // Its content was never fetched, so the version cannot run yet.
    state = broken;
    expect(await pick()).toEqual(OWN);

    state = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    expect(await pick(1_000)).toEqual(OWN);
    const later = answer;
    answers(stateRow(THREE));
    expect((await pick()).number).toBe(3);
    later(stateRow(TWO));
    await vi.advanceTimersByTimeAsync(0);
    state = broken;
    expect((await pick()).number).toBe(3);
  });

  it('checks the limits, and records nothing', async () => {
    answers(stateRow(TWO));
    await pick();
    state = broken;
    logged = [];
    const seen = await runUnit(def.key, tenantId, async (v) => {
      const given = [];
      for (const act of [ACTS.fine, ACTS.touch, ACTS.unknown]) given.push((await v.mayAct(act)).ok);
      // A transaction that would throw on any statement.
      await v.noteRun({ tenantId } as Parameters<PickedVersion['noteRun']>[0], { ok: true });
      return given;
    });
    expect(seen).toEqual([true, false, false]);
    // One line for the state; a record would have failed here (this tenant does not exist).
    expect(logged).toEqual([line('state_unreadable', 'ECONNREFUSED')]);
  });
});

describe('a state that is read, and a content that is not', () => {
  const hidden = (number: number, how: () => ReturnType<typeof contentOf>) => {
    content = (n) => (n === number ? how() : contentOf(n));
  };

  it.each([
    ['fails', () => Promise.reject(secretError()), 0, 'ECONNREFUSED'],
    ['is late', () => never<null>(), 1_000, 'timeout'],
    ['is not there', async () => null, 0, 'content_missing'],
    [
      'is another one',
      async () => ({ format: 1, content: { prompt: 'x' }, sha256: 'f'.repeat(64) }),
      0,
      'content_missing',
    ],
    [
      'has another format',
      async () => ({ format: 2, content: THREE.content, sha256: contentSha256(THREE.content) }),
      0,
      'content_missing',
    ],
  ])('%s: never the version of the older memory, which was returned', async (_, how, ms, code) => {
    answers(stateRow(TWO));
    expect((await pick()).number).toBe(2);
    // Version 2 was returned meanwhile and 3 is in use, whose content does not come.
    answers(stateRow(THREE, { ...TWO, state: 'returned' }));
    hidden(3, how);
    expect(await pick(ms)).toEqual(OWN);
    expect(logged).toEqual([line('content_unreadable', code, ',"number":3')]);
    // The state is what this process remembers, although the content is still missing.
    state = () => Promise.reject(secretError());
    expect(await pick()).toEqual(OWN);
  });

  it('gives the version before when that one may run', async () => {
    answers(stateRow(THREE, ONE));
    hidden(3, () => Promise.reject(secretError()));
    expect(await pick()).toEqual({ number: 1, prompt: 'one' });
    // From the next run on when the content is there again; the other one is not read twice.
    content = contentOf;
    expect(await pick()).toEqual({ number: 3, prompt: 'three' });
    expect(contentReads).toEqual([3, 1, 3]);
  });

  it('has one second for the state and the content together', async () => {
    const after = <T>(ms: number, value: T) =>
      new Promise<T>((resolve) => {
        setTimeout(() => resolve(value), ms);
      });
    state = () => after(600, stateRow(TWO));
    content = async (n) => after(600, await contentOf(n));
    let done = false;
    const running = pick().then((v) => {
      done = true;
      return v;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await running).toEqual(OWN);
    // The content that came late is there for the next run.
    await vi.advanceTimersByTimeAsync(200);
    answers(stateRow(TWO));
    expect((await pick()).number).toBe(2);
    expect(contentReads).toEqual([2]);
  });

  it('reads a content anew when the row holds another one than this process has', async () => {
    answers(stateRow(TWO));
    await pick();
    const again = { number: 2, content: { prompt: 'written anew' } };
    answers(stateRow(again));
    content = async () => ({ ...again, format: 1, sha256: contentSha256(again.content) });
    expect(await pick()).toEqual({ number: 2, prompt: 'written anew' });
  });
});

describe('the reads of a run', () => {
  it('are one state, and each content once', async () => {
    answers(stateRow(TWO, ONE));
    for (let i = 0; i < 5; i++) await pick();
    expect(stateReads).toBe(5);
    expect(contentReads).toEqual([2, 1]);
    // The switch base needs no content.
    answers(stateRow(THREE, TWO, { base: true }));
    expect(await pick()).toEqual(OWN);
    expect(contentReads).toEqual([2, 1]);
  });

  it('keep 200 contents, and the one used longest ago goes first', async () => {
    content = async (number) => {
      const own = { prompt: `text ${number}` };
      return { format: 1, content: own, sha256: contentSha256(own) };
    };
    const use = async (number: number) => {
      answers(stateRow({ number, content: { prompt: `text ${number}` } }));
      expect((await pick()).number).toBe(number);
    };
    for (let n = 1; n <= 200; n++) await use(n);
    await use(1);
    await use(201);
    contentReads = [];
    await use(1);
    await use(200);
    expect(contentReads).toEqual([]);
    await use(2);
    expect(contentReads).toEqual([2]);
  });

  it('leave a remembered state its content, also when 200 others were read since', async () => {
    content = async (number) => {
      const own = { prompt: `text ${number}` };
      return { format: 1, content: own, sha256: contentSha256(own) };
    };
    const use = (number: number, tenant?: string) => {
      answers(stateRow({ number, content: { prompt: `text ${number}` } }));
      return pick(0, tenant);
    };
    await use(1);
    const other = newTenantId();
    for (let n = 2; n <= 202; n++) await use(n, other);
    state = () => Promise.reject(secretError());
    expect(await pick()).toEqual({ number: 1, prompt: 'text 1' });
  });

  it('keep 10,000 states, and the one used longest ago goes first', async () => {
    answers(stateRow(TWO));
    const tenants = Array.from({ length: 10_000 }, newTenantId);
    for (const tenant of tenants) await runUnit(def.key, tenant, async () => {});
    await pick();
    state = () => Promise.reject(secretError());
    expect(await pick(0, tenants[0])).toEqual(OWN);
    expect((await pick(0, tenants[1])).number).toBe(2);
    expect((await pick()).number).toBe(2);
  });
});

describe('a run that is cut off', () => {
  it('before it began reads nothing and throws as the jobs do', async () => {
    answers(stateRow(TWO));
    const run = vi.fn(async () => {});
    const input = { tenantId, key: def.key, unit: 'u1', signal: AbortSignal.abort() };
    await expect(withVersion(input, run)).rejects.toThrow(`${def.key}: run cut off`);
    expect(run).not.toHaveBeenCalled();
    expect(stateReads).toBe(0);
  });

  it('while it waits for the state or a content stops waiting at once', async () => {
    const cases = [
      () => {
        state = () => never();
      },
      () => {
        answers(stateRow(TWO));
        content = () => never();
      },
    ];
    for (const arrange of cases) {
      arrange();
      const run = vi.fn(async () => {});
      const cut = new AbortController();
      const input = { tenantId, key: def.key, unit: 'u1', signal: cut.signal };
      const running = withVersion(input, run);
      const ended = expect(running).rejects.toThrow('run cut off');
      await vi.advanceTimersByTimeAsync(10);
      cut.abort();
      await ended;
      expect(run).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});

it('a run waits no longer than 1.5 seconds, by the real clock', async () => {
  vi.useRealTimers();
  state = () => never();
  const started = performance.now();
  expect(await runUnit(def.key, tenantId, async (v) => picked(v))).toEqual(OWN);
  const waited = performance.now() - started;
  expect(waited).toBeGreaterThan(900);
  expect(waited).toBeLessThan(1_500);
  // For the check of the timers after each case.
  vi.useFakeTimers();
});

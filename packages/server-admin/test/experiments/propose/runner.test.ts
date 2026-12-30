// The loop that asks (TAB4S05d), always through `runProposalTick` on the real database with a scripted
// model: what a pass does and in which order, what a question costs whatever comes back, and that
// nothing of a text gets out. Other files share the tables, so this one works from 2004 on.
import { readFileSync } from 'node:fs';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json } from '@erp/experiments';
import { modelHooks } from '@erp/server/adapters';
import { defineTestKind, proposalHash } from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../../server/src/experiments/kinds.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../../server/test/experiments/platform-tests.ts';
import {
  by,
  hangs,
  heard,
  MARK,
  type Result,
  refusedBy,
  requestText,
  type Step,
  scripted,
  submits,
} from '../../../../server/test/experiments/propose/support.ts';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';
import { countStatements } from '../../../../server/test/support/statements.ts';
import {
  experimentsPart,
  type ProposalTickOptions,
  runProposalTick,
  startProposalRunner,
} from '../../../src/experiments/index.ts';
import type { Held, Proposal } from '../../../src/experiments/propose/home.ts';
import { monthUse } from '../../../src/experiments/propose/money.ts';
import {
  type AiSettings,
  readAiSettings,
  saveAiSettings,
} from '../../../src/experiments/propose/settings.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { runFleetTick } from '../../../src/fleet/tick.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { killChildren, startChild } from './child.ts';
import { defineRunnerKind, IN_USE, type RunnerKindOver } from './runner-kinds.ts';
import { written } from './store-kinds.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DOLLAR = 1_000_000;
/** One answer of `PRICED`: 60 tokens in, 30 read from the cache, 10 written to it and 20 out. */
const COST = 60 * 4 + 30 * 0.2 + 10 * 5 + 20 * 20;
const PRICED = 'claude-opus-5-5';
const priced = (result: Result): Result => by(PRICED, result);
const fits = (words = 'Start now') => priced(submits({ words }, 'It is shorter.'));
const misfit = (content: Json = { word: 'Start now' }) => priced(submits(content));

const db = authDb('admin');
const home = platformHome();
const prefixes = `tab4-runner-${newId()}`;
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdAiSettings();
}, 600_000);
afterAll(async () => {
  killChildren();
  await deletePlatformTests();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${prefixes}%`]),
  );
  await release?.();
});

/** Each case has a month, a cursor and kinds of its own. */
let cases = 0;
let t0 = new Date(0);
let now = t0;
let prefix = '';
const kinds: string[] = [];
beforeEach(async () => {
  t0 = new Date(Date.UTC(2004, cases, 3, 12));
  now = t0;
  cases += 1;
  prefix = `${prefixes}-${cases}`;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // No key: a case has a model when it scripts one.
  for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES']) {
    vi.stubEnv(name, '');
  }
});
afterEach(async () => {
  modelHooks.languageModel = null;
  for (const key of kinds.splice(0)) removeTestKindForTests(key);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await db.query(`delete from platform.experiment_proposals where at < '2020-01-01Z'`);
});

const later = (ms: number, from = t0) => new Date(from.getTime() + ms);
const newKey = () => `tab4_runner.k${newId().replaceAll('-', '').slice(-12)}`;
function kind(subjects: readonly string[], over: RunnerKindOver = {}): string {
  const key = newKey();
  defineRunnerKind(key, subjects, over);
  kinds.push(key);
  return key;
}
const use = (...steps: Step[]) => {
  const model = scripted(...steps);
  modelHooks.languageModel = model;
  return model;
};
/** The loop alone: what goes on with an answer is told in worth.test.ts, so here its row stays as it was saved. */
const pass = (options: ProposalTickOptions = {}) =>
  runProposalTick({
    clock: async () => now,
    cursorPrefix: prefix,
    tenantIds: [],
    afterWritten: async () => {},
    ...options,
  });
const monthCost = async () => (await monthUse(t0)).costMicroUsd;
const rowsOf = async (key: string): Promise<Proposal[]> => {
  const rows = await db.query<{ subject: string }>(
    'select distinct subject from platform.experiment_proposals where kind = $1 order by subject',
    [key],
  );
  return (await Promise.all(rows.map((r) => home.of(key, r.subject)))).flat();
};
/** The one row of the kind. */
async function rowOf(key: string): Promise<Proposal> {
  const rows = await rowsOf(key);
  expect(rows).toHaveLength(1);
  return rows[0] as Proposal;
}
const slots = () =>
  db.query('select name from platform.job_cursors where name like $1', [`${prefix}%`]);
/** Begun by a process that is gone. */
async function begun(key: string, subject: string, at: Date): Promise<Held> {
  await home.addDue([{ kind: key, subject }], at);
  const held = await home.begin({ kind: key, subject }, newId(), at);
  if (typeof held === 'string') throw new Error(`not begun: ${held}`);
  return held;
}
async function writtenRow(key: string, subject: string, at: Date): Promise<Proposal> {
  const row = await home.finish(await begun(key, subject, at), written({ words: newId() }), at);
  if (!row) throw new Error('not saved');
  return row;
}
const errors = () => vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
const ranThrough = { kind: 'pass', lost: 0, entered: 0, chosen: 0, dropped: 0, failed: 0 };

describe('a pass', () => {
  it('without a kind the AI writes versions of, or once it is stopping, reads nothing', async () => {
    const clock = vi.fn(async () => now);
    const plain = newKey();
    defineTestKind({ ...standIns().platform, key: plain });
    kinds.push(plain);
    const idle = await countStatements(async () => {
      expect(await pass({ clock })).toEqual({ kind: 'idle' });
      kind(['s']);
      expect(await pass({ clock, signal: AbortSignal.abort() })).toEqual({ kind: 'idle' });
    });
    expect(idle).toBe(0);
    expect(clock).not.toHaveBeenCalled();
    // The count sees what a pass sends.
    expect(await countStatements(async () => void (await pass()))).toBeGreaterThan(0);
  });

  it('refuses a time limit that the lease does not cover', async () => {
    await expect(pass({ askTimeoutMs: 540_001 })).rejects.toThrow('askTimeoutMs');
    expect(() => startProposalRunner({ askTimeoutMs: Number.NaN })).toThrow('askTimeoutMs');
  });

  it('chooses, asks once and saves a good answer with its cost; then it rests', async () => {
    const key = kind(['s']);
    const model = use(fits());
    const entered = vi.fn(async () => {});
    const tenants = vi.fn(async () => null);
    const at = [0, 1, 2].map((n) => later(n * 1_000));
    const clock = async () => at.shift() as Date;
    expect(await pass({ clock, afterWritten: entered, askTenants: tenants })).toEqual({
      ...ranThrough,
      chosen: 1,
      entered: 1,
      asked: { scope: 'platform', state: 'written', codes: [], requests: 1 },
    });
    const row = await rowOf(key);
    expect(row).toMatchObject({
      state: 'written',
      subject: 's',
      sha256: proposalHash({ words: 'Start now' }),
      reason: 'It is shorter.',
      codes: [],
      model: PRICED,
      requests: 1,
      inputTokens: 100,
      outputTokens: 20,
      costMicroUsd: COST,
      at: t0,
      askedAt: later(1_000),
      updatedAt: later(2_000),
    });
    expect(row.versions).toMatchObject([
      { key: 'a', ...IN_USE },
      { key: 'b', ref: null, content: { words: 'Start now' } },
    ]);
    expect(await monthCost()).toBe(COST);
    expect(entered.mock.calls).toEqual([
      [expect.objectContaining({ scope: 'platform' }), row.id, later(2_000)],
    ]);
    expect(tenants).not.toHaveBeenCalled();
    const request = requestText(model, 0);
    expect(request).toContain('Sign up');
    expect(request).toContain('1200');
    expect(vi.mocked(console.log).mock.calls).toEqual([
      ['experiment proposals: entered=1 chosen=1 asked=platform written requests=1'],
    ]);

    now = later(3_000);
    expect(await pass({ askTenants: tenants })).toMatchObject({ chosen: 0, asked: null });
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(tenants).toHaveBeenCalledTimes(1);
  });

  it('keeps as version `a` the one that was asked about when another comes into use', async () => {
    let inUse = IN_USE;
    const key = kind(['s'], { current: async () => inUse });
    use(() => {
      inUse = { ref: 'newer', content: { words: 'Came meanwhile' } };
      return fits();
    });
    await pass();
    expect((await rowOf(key)).versions?.[0]).toMatchObject({ key: 'a', ...IN_USE });
  });

  it('asks about one thing after the other, one a pass', async () => {
    const key = kind(['a', 'b']);
    const model = use(fits('One'), fits('Two'));
    expect(await pass()).toMatchObject({ chosen: 2, asked: { state: 'written' } });
    expect((await rowsOf(key)).map((r) => r.state).sort()).toEqual(['due', 'written']);
    expect(await pass()).toMatchObject({ chosen: 0, asked: { state: 'written' } });
    expect((await rowsOf(key)).map((r) => r.state)).toEqual(['written', 'written']);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('two at once: one request', async () => {
    const key = kind(['s']);
    await home.addDue([{ kind: key, subject: 's' }], t0);
    const model = use(async () => {
      await new Promise((r) => setTimeout(r, 200));
      return fits();
    });
    const asked = (await Promise.all([pass(), pass()])).map((p) => p.kind === 'pass' && p.asked);
    expect(asked.filter((a) => a !== null)).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await rowOf(key)).toMatchObject({ state: 'written', costMicroUsd: COST });
    expect(await monthCost()).toBe(COST);
  });

  it('runs every part though the one before it throws', async () => {
    kind(['s']);
    use(fits());
    const tenants = vi.fn(async () => {
      throw Object.assign(new Error(MARK), { code: 'away' });
    });
    const clock = async () => new Date(Number.NaN);
    expect(await pass({ clock, askTenants: tenants })).toEqual({
      ...ranThrough,
      failed: 4,
      asked: null,
    });
    expect(errors()).toEqual([
      'experiments tick: tidy failed (RangeError)',
      'experiments tick: enter failed (RangeError)',
      'experiments tick: ask failed (RangeError)',
      'experiments tick: tenants failed (away)',
    ]);
  });
});

describe('before a dollar is reserved', () => {
  it.each<[string, RunnerKindOver, string]>([
    ['nothing is in use', { current: async () => null }, 'nothing_in_use'],
    ['`current` throws', { current: () => Promise.reject(new TypeError(MARK)) }, 'TypeError'],
    [
      'what is in use is no JSON',
      { current: async () => ({ ref: 'now', content: Number.NaN }) },
      'TypeError',
    ],
    [
      '`facts` throws',
      {
        facts: () => {
          throw new TypeError(MARK);
        },
      },
      'TypeError',
    ],
    ['`facts` is silent', { facts: () => new Promise<Json>(() => {}) }, 'no_answer'],
  ])(
    '%s: no reservation, no row left, and the next one is asked',
    async (_what, over, code) => {
      const broken = kind(['s'], over);
      const whole = kind(['s']);
      await home.addDue([{ kind: broken, subject: 's' }], later(-MINUTE));
      await home.addDue([{ kind: whole, subject: 's' }], t0);
      const model = use(fits());
      expect(await pass()).toMatchObject({ dropped: 1, failed: 1, asked: { state: 'written' } });
      expect(await rowsOf(broken)).toEqual([]);
      expect(await rowOf(whole)).toMatchObject({ state: 'written' });
      expect(model.doGenerateCalls).toHaveLength(1);
      expect((await monthUse(t0)).kinds.map((k) => k.kind)).toEqual([whole]);
      expect(errors()).toContain(`experiments tick: ask failed for the kind ${broken} (${code})`);
      expect(errors().join()).not.toContain(MARK);
    },
    20_000,
  );

  it('a row whose subject got an open test goes away, and so does one of an unknown kind', async () => {
    const key = kind(['s', 'free']);
    const gone = kind(['s']);
    await home.addDue([{ kind: gone, subject: 's' }], later(-2 * MINUTE));
    await home.addDue([{ kind: key, subject: 's' }], later(-MINUTE));
    await home.addDue([{ kind: key, subject: 'free' }], t0);
    removeTestKindForTests(gone);
    await storedPlatformTest({ kind: key, subject: 's' });
    use(fits());
    expect(await pass()).toMatchObject({ dropped: 2, failed: 0, asked: { state: 'written' } });
    expect(await rowsOf(gone)).toEqual([]);
    expect(await rowOf(key)).toMatchObject({ subject: 'free', state: 'written' });
  });

  it('a subject whose version in use is no JSON is not chosen, so it takes no place of the day', async () => {
    const broken = kind(['s'], { current: async () => ({ ref: 'now', content: Number.NaN }) });
    const whole = kind(['s']);
    use(fits());
    expect(await pass()).toMatchObject({ chosen: 1, dropped: 0, asked: { state: 'written' } });
    expect(await rowsOf(broken)).toEqual([]);
    expect(await rowOf(whole)).toMatchObject({ state: 'written' });
    expect(errors()).toEqual([
      `experiments tick: choose failed for the kind ${broken} (TypeError)`,
    ]);
  });

  it('a pass that is stopped before the choice leaves the day to the next one', async () => {
    const key = kind(['s']);
    await writtenRow(key, 'done', later(-MINUTE));
    const model = use(fits());
    const stop = new AbortController();
    const tenants = vi.fn(async () => null);
    const afterWritten = async () => stop.abort();
    expect(await pass({ afterWritten, signal: stop.signal, askTenants: tenants })).toEqual({
      ...ranThrough,
      entered: 1,
      asked: null,
    });
    expect(await slots()).toEqual([]);
    expect(await home.of(key, 's')).toEqual([]);
    expect(tenants).not.toHaveBeenCalled();
    expect(await pass()).toMatchObject({ chosen: 1, asked: { state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('leaves what was chosen after it began to the next pass', async () => {
    const key = kind([]);
    await home.addDue([{ kind: key, subject: 's' }], later(1));
    use(fits());
    expect(await pass()).toMatchObject({ dropped: 0, asked: null });
    now = later(1);
    expect(await pass()).toMatchObject({ asked: { state: 'written' } });
  });

  const setSettings = (change: Partial<AiSettings>) =>
    db.transaction(async (tx) => saveAiSettings(tx, { ...(await readAiSettings(tx)), ...change }));
  /** The settings as they were are back after each case. */
  let settings: AiSettings;
  beforeEach(async () => {
    settings = await readAiSettings(db);
  });
  afterEach(async () => {
    const { on, monthMostMicroUsd } = settings;
    await setSettings({ on, monthMostMicroUsd });
  });

  /** Nothing new may be asked, yet the rest of the pass is done. */
  async function asksNothing(before: () => unknown): Promise<void> {
    const key = kind(['wanted', 'lost', 'done', 'due']);
    await begun(key, 'lost', later(-20 * MINUTE));
    const done = await writtenRow(key, 'done', later(-10 * MINUTE));
    await home.addDue([{ kind: key, subject: 'due' }], later(-MINUTE));
    const [due] = await home.of(key, 'due');
    await before();
    const spent = await monthCost();
    const [entered, tenants] = [vi.fn(async () => {}), vi.fn(async () => null)];
    expect(await pass({ afterWritten: entered, askTenants: tenants })).toEqual({
      ...ranThrough,
      lost: 1,
      entered: 1,
      asked: null,
    });
    expect(await slots()).toEqual([]);
    expect(await home.of(key, 'due')).toEqual([due]);
    expect(await home.of(key, 'wanted')).toEqual([]);
    expect(await home.of(key, 'done')).toEqual([done]);
    expect(await home.of(key, 'lost')).toMatchObject([{ state: 'refused', codes: ['lost'] }]);
    expect(entered.mock.calls).toEqual([[expect.anything(), done.id, t0]]);
    expect(tenants).toHaveBeenCalledTimes(1);
    expect(await monthCost()).toBe(spent);
  }

  it('no key for the default route: only the tenants, and what needs no model', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    await asksNothing(() => {});
    expect(fetched).not.toHaveBeenCalled();
  });

  it('the amount of the month is used up: the same', async () => {
    const model = use(fits());
    // The lost question has its dollar in the books already.
    await asksNothing(() => setSettings({ monthMostMicroUsd: DOLLAR }));
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('the AI is switched off: the same', async () => {
    const model = use(fits());
    await asksNothing(() => setSettings({ on: false }));
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('switched off between the look and the claim: the row stays due', async () => {
    const key = kind(['s']);
    const model = use(fits());
    const tenants = vi.fn(async () => null);
    let reads = 0;
    const clock = async () => {
      reads += 1;
      // The second time is read right before the claim.
      if (reads === 2) await setSettings({ on: false });
      return now;
    };
    expect(await pass({ clock, askTenants: tenants })).toMatchObject({ chosen: 1, asked: null });
    expect(await rowOf(key)).toMatchObject({ state: 'due', costMicroUsd: 0 });
    expect(await monthCost()).toBe(0);
    expect(tenants).toHaveBeenCalledTimes(1);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('what was answered goes on', () => {
  it('five rows that throw wait a day; the sixth goes on in the next pass', async () => {
    const key = kind([]);
    const rows: Proposal[] = [];
    for (let i = 0; i < 6; i += 1) rows.push(await writtenRow(key, `s${i}`, later(i - 60_000)));
    const sixth = rows[5] as Proposal;
    const seen: string[] = [];
    const afterWritten = async (_home: unknown, id: string) => {
      seen.push(id);
      if (id !== sixth.id) throw new Error(MARK);
      await home.move(id, sixth.rev, { state: 'declined' }, now);
    };
    expect(await pass({ afterWritten })).toMatchObject({ entered: 0, failed: 5 });
    expect(seen).toEqual(rows.slice(0, 5).map((r) => r.id));
    for (const { id } of rows.slice(0, 5)) {
      expect(await home.get(id)).toMatchObject({ state: 'written', enterAfter: later(DAY) });
    }
    expect(errors()).toHaveLength(5);
    expect(errors().join()).not.toContain(MARK);

    seen.length = 0;
    now = later(MINUTE);
    expect(await pass({ afterWritten })).toMatchObject({ entered: 1, failed: 0 });
    expect(seen).toEqual([sixth.id]);
    expect(await home.get(sixth.id)).toMatchObject({ state: 'declined' });

    // After the day they are taken up again.
    seen.length = 0;
    now = later(DAY);
    await pass({ afterWritten });
    expect(seen).toHaveLength(5);
  });

  it('a row that changed before it threw waits as well, and one that ended stays as it is', async () => {
    const key = kind([]);
    const changed = await writtenRow(key, 'changed', later(-2));
    const ended = await writtenRow(key, 'ended', later(-1));
    const afterWritten = async (_home: unknown, id: string) => {
      const change = id === ended.id ? ({ state: 'declined' } as const) : { codes: ['seen'] };
      await home.move(id, changed.rev, change, now);
      throw new Error('after the change');
    };
    await pass({ afterWritten });
    expect(await home.get(changed.id)).toMatchObject({ codes: ['seen'], enterAfter: later(DAY) });
    expect(await home.get(ended.id)).toMatchObject({ state: 'declined', enterAfter: null });
  });

  it('a fresh answer that cannot go on is kept, and waits a day', async () => {
    const key = kind(['s']);
    use(fits());
    const afterWritten = () => Promise.reject(new Error(MARK));
    expect(await pass({ afterWritten })).toMatchObject({ failed: 1, asked: { state: 'written' } });
    expect(await rowOf(key)).toMatchObject({ state: 'written', enterAfter: later(DAY) });
  });
});

describe('what comes back', () => {
  /** One pass with one subject; answers its row, its request count and the month's cost. */
  async function ask(steps: Step[], options: ProposalTickOptions = {}, over: RunnerKindOver = {}) {
    const key = kind(['s'], over);
    const model = use(...steps);
    const tenants = vi.fn(async () => null);
    const result = await pass({ askTenants: tenants, ...options });
    const requests = model.doGenerateCalls.length;
    return { key, result, row: await rowOf(key), requests, cost: await monthCost(), tenants };
  }

  /** A question whose caller stops it once the request is out. */
  function stoppedInIt(): Parameters<typeof ask> {
    const stop = new AbortController();
    const step: Step = (options) => {
      setTimeout(() => stop.abort(new Error(MARK)), 5);
      return typeof hangs === 'function' ? hangs(options) : hangs;
    };
    return [[step], { signal: stop.signal }];
  }

  it('stopped before the request: `not_asked`, the dollar back, and the subject may come again', async () => {
    const stop = new AbortController();
    let reads = 0;
    const clock = async () => {
      reads += 1;
      if (reads === 2) stop.abort(new Error(MARK));
      return now;
    };
    const { row, requests, cost, tenants } = await ask([fits()], { clock, signal: stop.signal });
    expect(row).toMatchObject({ state: 'refused', codes: ['not_asked'], costMicroUsd: 0 });
    expect({ requests, cost }).toEqual({ requests: 0, cost: 0 });
    // A pass that is stopping begins nothing more.
    expect(tenants).not.toHaveBeenCalled();
    expect(await home.lastAsked()).toBeNull();
    now = later(DAY);
    expect(await pass()).toMatchObject({ chosen: 1, asked: { state: 'written' } });
  });

  it('stopped during it: `stopped`, and the dollar stays', async () => {
    const { row, requests, cost } = await ask(...stoppedInIt());
    expect(row).toMatchObject({ state: 'refused', codes: ['stopped'], costMicroUsd: DOLLAR });
    expect({ requests, cost }).toEqual({ requests: 1, cost: DOLLAR });
  });

  it('no answer in time: `timed_out`, and the dollar stays', async () => {
    const { row, cost } = await ask([hangs], { askTimeoutMs: 50 });
    expect(row).toMatchObject({ state: 'refused', codes: ['timed_out'], requests: 1 });
    expect(cost).toBe(DOLLAR);
  });

  it('an error 400: `failed`, and the dollar is back', async () => {
    const { row, cost, tenants } = await ask([refusedBy(400)]);
    expect(row).toMatchObject({
      state: 'refused',
      codes: ['failed'],
      requests: 1,
      costMicroUsd: 0,
    });
    expect(cost).toBe(0);
    // It was a question, so the tenants wait for the next pass.
    expect(tenants).not.toHaveBeenCalled();
  });

  it('malformed twice: `shape`, and both are paid', async () => {
    const { row, requests, cost } = await ask([misfit(), misfit()]);
    expect(row).toMatchObject({ state: 'refused', codes: ['shape'], versions: null, sha256: null });
    expect({ requests, cost }).toEqual({ requests: 2, cost: 2 * COST });
  });

  it('a version in use that fits into no prompt: `too_long`, which counts as a question', async () => {
    const current = async () => ({ ref: 'now', content: { words: 'x'.repeat(40_000) } });
    const { row, cost } = await ask([fits()], {}, { current });
    expect(row).toMatchObject({ state: 'refused', codes: ['too_long'], requests: 0 });
    expect(cost).toBe(0);
    now = later(DAY);
    expect(await pass()).toMatchObject({ chosen: 0, asked: null });
  });

  it('facts that cannot be written down: `not_asked`, and the dollar is back', async () => {
    const facts = async () => ({ many: 1n }) as unknown as Json;
    const { row, requests, cost, tenants } = await ask([fits()], {}, { facts });
    expect(row).toMatchObject({ state: 'refused', codes: ['not_asked'] });
    expect({ requests, cost }).toEqual({ requests: 0, cost: 0 });
    expect(tenants).toHaveBeenCalledTimes(1);
  });

  it('a version that is in use, or was tried: `tried_before`, paid, and the next pass goes on', async () => {
    const key = kind([]);
    const subject = 's';
    await home.addDue([{ kind: key, subject }], later(-MINUTE));
    // First the version in use, then one of an ended test, then a new one.
    const model = use(fits('Sign up'), fits('Words of a test'), fits());
    expect(await pass()).toMatchObject({
      asked: { state: 'refused', codes: ['tried_before'], requests: 1 },
    });
    const [first] = await home.of(key, subject);
    expect(first).toMatchObject({
      state: 'refused',
      codes: ['tried_before'],
      sha256: null,
      costMicroUsd: COST,
      versions: [{ key: 'a' }, { key: 'b', content: { words: 'Sign up' } }],
    });
    expect(await monthCost()).toBe(COST);

    await storedPlatformTest({
      kind: key,
      subject,
      state: 'ended',
      outcome: 'stopped',
      endedAt: later(-60 * DAY).toISOString(),
      versions: [IN_USE.content, { words: 'Words of a test' }].map((content, i) => ({
        key: i === 0 ? 'a' : 'b',
        ref: `r${i}`,
        content,
        droppedAt: null,
        dropCode: null,
      })),
    });
    now = later(8 * DAY);
    await home.addDue([{ kind: key, subject }], later(-MINUTE, now));
    expect(await pass()).toMatchObject({ asked: { codes: ['tried_before'] } });
    expect(await monthCost()).toBe(2 * COST);
    await home.addDue([{ kind: key, subject: 'next' }], now);
    expect(await pass()).toMatchObject({ asked: { state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(3);
  });

  it('an answer that cannot be saved is given up with its true cost', async () => {
    // The database stores no such character.
    const current = async () => ({ ref: 'now', content: { words: 'nul \u0000' } });
    const { row, result, cost } = await ask([fits()], {}, { current });
    expect(row).toMatchObject({ state: 'refused', codes: ['failed'], versions: null });
    expect(result).toMatchObject({ failed: 1, asked: { state: 'refused' } });
    expect(cost).toBe(COST);
  });

  it('a good answer whose saving fails once is saved all the same; twice, it is given up', async () => {
    const failing = (times: number) => {
      let reads = 0;
      return async () => {
        reads += 1;
        // From the third time on the clock is read right before the answer is saved.
        if (reads > 2 && reads <= 2 + times) throw new Error('no connection');
        return now;
      };
    };
    const once = await ask([fits()], { clock: failing(1) });
    expect(once.result).toMatchObject({ failed: 1, entered: 1, asked: { state: 'written' } });
    expect(once.row).toMatchObject({
      state: 'written',
      sha256: proposalHash({ words: 'Start now' }),
      costMicroUsd: COST,
    });

    const key = kind([]);
    await home.addDue([{ kind: key, subject: 's' }], t0);
    use(fits());
    expect(await pass({ clock: failing(2) })).toMatchObject({ failed: 2, entered: 1 });
    expect(await rowOf(key)).toMatchObject({
      state: 'refused',
      codes: ['failed'],
      versions: null,
      costMicroUsd: COST,
    });
    expect(await monthCost()).toBe(2 * COST);
  });

  it('a failure whose saving fails once keeps its own code', async () => {
    let reads = 0;
    const clock = async () => {
      reads += 1;
      // The third time is read right before the answer is saved.
      if (reads === 3) throw new Error('no connection');
      return now;
    };
    const { row, result, cost } = await ask([refusedBy(503)], { clock });
    expect(row).toMatchObject({ state: 'refused', codes: ['unavailable'], costMicroUsd: 0 });
    expect(result).toMatchObject({ failed: 1 });
    expect(cost).toBe(0);
  });

  it('an answer after the lease is not saved: the next pass closes the row as lost', async () => {
    const step: Step = () => {
      now = later(10 * MINUTE);
      return fits();
    };
    const { key, result, row, cost } = await ask([step]);
    expect(result).toMatchObject({ failed: 0, asked: { state: 'lost', requests: 1 } });
    expect(row).toMatchObject({ state: 'asking' });
    expect(cost).toBe(DOLLAR);
    expect(await pass()).toMatchObject({ lost: 1, asked: null });
    expect(await rowOf(key)).toMatchObject({ codes: ['lost'], costMicroUsd: DOLLAR });
    expect(await monthCost()).toBe(DOLLAR);
  });

  it('TAB4 attack 13: an aborted call and an answer of the wrong shape cost something', async () => {
    const aborted = await ask(...stoppedInIt());
    expect(aborted.cost).toBe(DOLLAR);
    // The second subject of the day.
    const other = kind(['s']);
    await home.addDue([{ kind: other, subject: 's' }], t0);
    use(misfit(), misfit());
    expect(await pass()).toMatchObject({ asked: { codes: ['shape'] } });
    expect(await monthCost()).toBe(DOLLAR + 2 * COST);
  });

  it('TAB4 attack 13: an answer with a usage and then one that broke off: the whole dollar stays', async () => {
    const { row, requests, cost } = await ask([misfit(), refusedBy(200)]);
    expect(row).toMatchObject({ codes: ['failed'], costMicroUsd: DOLLAR, requests: 2 });
    expect({ requests, cost }).toEqual({ requests: 2, cost: DOLLAR });
  });

  it('TAB4 attack 13: an error 503 gives the dollar back', async () => {
    const { row, cost } = await ask([refusedBy(503)]);
    expect(row).toMatchObject({ codes: ['unavailable'], costMicroUsd: 0, requests: 1 });
    expect(cost).toBe(0);
  });

  it('TAB4 attack 18: a mark in the facts and in a malformed answer is in no log, report or table', async () => {
    const key = kind(['s'], { facts: async () => ({ note: MARK }) });
    const throwing = kind(['s'], {
      facts: () => Promise.reject(Object.assign(new Error(MARK), { code: 'planted' })),
    });
    await home.addDue([{ kind: throwing, subject: 's' }], later(-MINUTE));
    await home.addDue([{ kind: key, subject: 's' }], t0);
    const model = use(misfit({ [MARK]: MARK }), refusedBy(400));
    const { result, said } = await heard(() => pass());
    expect(result).toMatchObject({ dropped: 1, asked: { codes: ['failed'], requests: 2 } });
    // It was there to get out.
    expect(requestText(model, 0)).toContain(MARK);
    expect(said).toContain('asked=platform refused codes=failed requests=2');
    expect(said.split('(planted)').length).toBeGreaterThan(2);
    expect(JSON.stringify(result) + said).not.toContain(MARK);
    for (const table of ['staff_audit', 'experiment_events', 'alerts', 'experiment_proposals']) {
      const found = await db.query(
        `select 1 from platform.${table} t where strpos(t::text, $1) > 0`,
        [MARK],
      );
      expect({ table, found }).toEqual({ table, found: [] });
    }
  });

  it('TAB4 attack 19: while a model takes minutes the fleet tick runs its part every time', async () => {
    const key = kind(['s']);
    let answer = () => {};
    let asked = () => {};
    const held = new Promise<void>((r) => {
      answer = r;
    });
    const isAsked = new Promise<void>((r) => {
      asked = r;
    });
    use(async () => {
      asked();
      await held;
      return fits();
    });
    const question = pass();
    await isAsked;
    for (let tick = 0; tick < 5; tick += 1) {
      now = later(tick * 30_000);
      const { parts, errors: codes } = await runFleetTick({
        budgetMs: 20_000,
        now,
        cursorPrefix: prefix,
        tenantIds: [],
        parts: [experimentsPart()],
      });
      expect(parts.experiments?.ran).toBe(true);
      expect(parts.experiments?.detail?.error).toBeUndefined();
      expect(codes).toEqual([]);
      expect(await rowOf(key)).toMatchObject({ state: 'asking' });
    }
    answer();
    expect(await question).toMatchObject({ asked: { state: 'written' } });
    expect(await rowOf(key)).toMatchObject({ state: 'written', updatedAt: later(2 * MINUTE) });
  });
});

describe('a process that is killed while the model answers', () => {
  it('leaves a row that is closed as lost: a dollar is counted and nothing is asked again', async () => {
    const key = kind(['s']);
    const child = startChild('runner-child.ts', prefix, {
      kind: key,
      subject: 's',
      now,
      cursorPrefix: prefix,
    });
    await child.saved;
    await child.kill();
    expect(await rowOf(key)).toMatchObject({ state: 'asking', costMicroUsd: DOLLAR });

    const model = use(fits());
    now = later(10 * MINUTE - 1);
    expect(await pass()).toMatchObject({ lost: 0, asked: null });
    now = later(10 * MINUTE);
    expect(await pass()).toMatchObject({ lost: 1, asked: null });
    // The next day another choice is made, and the subject rests.
    now = later(DAY);
    expect(await pass()).toMatchObject({ lost: 0, chosen: 0, asked: null });
    expect(await rowOf(key)).toMatchObject({ state: 'refused', codes: ['lost'] });
    expect(await monthCost()).toBe(DOLLAR);
    expect(model.doGenerateCalls).toHaveLength(0);
  }, 120_000);
});

describe('the loop', () => {
  const loop = () =>
    startProposalRunner({
      everyMs: 5,
      clock: async () => now,
      cursorPrefix: prefix,
      tenantIds: [],
    });

  it('`stop()` ends the question and answers when its row is saved', async () => {
    const key = kind(['s']);
    const model = use(hangs, fits());
    const runner = loop();
    await vi.waitFor(() => expect(model.doGenerateCalls).toHaveLength(1), { timeout: 10_000 });
    expect(await rowOf(key)).toMatchObject({ state: 'asking' });
    await runner.stop();
    expect(await rowOf(key)).toMatchObject({ state: 'refused', codes: ['stopped'] });
    await runner.stop();
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('never runs two passes at once', async () => {
    kind(['a', 'b', 'c']);
    let [running, most] = [0, 0];
    const slow = async (): Promise<Result> => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 50));
      running -= 1;
      return fits(newId());
    };
    const model = use(slow, slow, slow);
    const runner = loop();
    await vi.waitFor(() => expect(model.doGenerateCalls).toHaveLength(3), { timeout: 10_000 });
    await runner.stop();
    expect(most).toBe(1);
  });

  it('is one of the loops of the staff worker, off with FLEET_TICKS=off', () => {
    const worker = readFileSync(
      new URL('../../../../../apps/admin/server/worker.ts', import.meta.url),
      'utf8',
    );
    expect(worker).toMatch(/=== 'off'\s*\? null\s*: \[[\s\S]*startProposalRunner\(\),[\s\S]*\];/);
  });
});

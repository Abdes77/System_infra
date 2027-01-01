// A proposal and the start of its test (TAB4S04a), on the real database and each through the store's own
// start: what a start of a test that came from a proposal is refused for, that a refusal wrote nothing in
// a transaction that goes on, what there is to confirm in every case, and the end of a proposal nobody
// took up. The rows are shared by the whole database, so the file holds the lock of track TAB4.
import { authDb, type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, TestInput } from '@erp/experiments';
import {
  type By,
  type Confirm,
  ExperimentError,
  type StoredForecast,
  type TestKind,
} from '@erp/server/experiments';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changePlatformTest,
  deletePlatformTests,
  storedPlatformTest,
} from '../../../../server/test/experiments/platform-tests.ts';
import {
  applyVersion,
  registerPlatformApply,
  runProposalTick,
  startPlatformTest,
} from '../../../src/experiments/index.ts';
import type { Proposal, ProposalHome } from '../../../src/experiments/propose/home.ts';
import { readAiSettings, saveAiSettings } from '../../../src/experiments/propose/settings.ts';
import { declineProposal, proposalStarted } from '../../../src/experiments/propose/settle.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { adminTestApp } from '../../../src/testing.ts';
import { forgetThings, putThing, swapFns, thingsOf } from '../apply-kinds.ts';
import {
  AI,
  EACH,
  FLOOR,
  type GateKind,
  gateKind,
  platformSide,
  REVIEWED,
  removeKinds,
  STAFF,
  STAFF_ID,
  saveList,
  thing,
} from '../gate-sides.ts';
import { staffRowsOf } from '../staff-tools.ts';
import { testInput } from '../stories/input.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { wordsProposer } from './ended-tests.ts';
import { written } from './store-kinds.ts';

const db = authDb('admin');
const home = platformHome();
const side = platformSide();
const DAY = 86_400_000;
/** Day 0 of every proposal: a test that starts on day 5 still takes units today. */
const T0 = new Date(Date.now() - 31 * DAY);
const day = (n: number) => new Date(T0.getTime() + n * DAY);
const KIND_ITSELF: By = { origin: 'kind' };
const FORECAST: StoredForecast = {
  daysFor20: 30,
  daysFor50: 12,
  codes: [],
  at: T0.toISOString(),
};
const cursors = `tab4-settle-${newId()}`;
const applying: string[] = [];

let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdAiSettings();
  setDbRole('admin');
}, 600_000);
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // No key: no pass of this file asks a model.
  for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODEL', 'AI_TASK_OVERRIDES']) {
    vi.stubEnv(name, '');
  }
  return () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  };
});
afterAll(async () => {
  setDbRole('client');
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.experiment_applies where kind = any($1::text[])', [
      applying,
    ]);
    await c.query('delete from platform.job_cursors where name like $1', [`${cursors}%`]);
  });
  await forgetThings(applying);
  await side.close();
  await deletePlatformTests();
  await removeKinds();
  await release?.();
});

// ---------- what a case begins with ----------

/** A kind the AI writes versions of, with nothing it wants asked. */
const kindOf = (over: Partial<TestKind> = {}): GateKind =>
  gateKind('platform', { propose: wordsProposer([]), ...over });
/** One whose amounts staff confirm. */
const confirms = () => kindOf({ limits: [FLOOR, EACH, REVIEWED], confirmsMissing: true });
const ALL = { price_floor: 500, 'each_floor:EUR': 500 };

const draft = (
  { key: kind }: GateKind,
  over: Partial<TestInput> = {},
  by: By = AI,
): Promise<string> =>
  side.create(
    testInput(kind, {
      versions: [thing('old'), thing('new')],
      shares: { a: 8_000, b: 2_000 },
      ...over,
    }),
    by,
  );

async function proposal(kind: GateKind, at = T0): Promise<Proposal> {
  const subject = { kind: kind.key, subject: newId() };
  await home.addDue([subject], at);
  const held = await home.begin(subject, newId(), at);
  if (typeof held === 'string') throw new Error(held);
  const row = await home.finish(held, written({ words: newId() }), at);
  if (!row) throw new Error('not saved');
  return row;
}
/** How a proposal is found from its test. */
const FOUND = ['by its test_id', 'by the key of the test alone'] as const;
type Found = (typeof FOUND)[number];
type One = { id: string; testId: string };

/** A proposal with its draft: `written`, or `waits` when it names the test and `waits` is said. */
async function pair(
  kind: GateKind,
  { found = FOUND[0], waits = false, at = T0 }: { found?: Found; waits?: boolean; at?: Date } = {},
): Promise<One> {
  const { id, rev, subject } = await proposal(kind, at);
  const isNoted = found === FOUND[0];
  const testId = await draft(kind, { subject, ...(isNoted ? {} : { key: id }) });
  const change = { testId, testRev: 1, ...(waits ? { state: 'waits' as const } : {}) };
  if (isNoted || waits) expect(await home.move(id, rev, change, at)).not.toBeNull();
  return { id, testId };
}
const stored = async (id: string) => (await home.get(id)) as Proposal;
async function moved(id: string, change: Parameters<ProposalHome['move']>[2], at = T0) {
  const row = await home.move(id, (await stored(id)).rev, change, at);
  expect(row).not.toBeNull();
}
async function switchAi(on: boolean) {
  await db.transaction(async (tx) => saveAiSettings(tx, { ...(await readAiSettings(tx)), on }));
}
async function whileAiIsOff(work: () => Promise<unknown>) {
  await switchAi(false);
  try {
    await work();
  } finally {
    await switchAi(true);
  }
}

interface Start {
  by?: By;
  confirm?: Confirm;
  forecast?: StoredForecast | null;
  now?: Date;
}
const startIn = (tx: SqlRunner, testId: string, o: Start = {}) => {
  const { by = AI, confirm = { codes: [], rev: 1 }, forecast = FORECAST, now = day(5) } = o;
  return startPlatformTest(tx, testId, by, confirm, now, forecast);
};
const start = (testId: string, o?: Start) => db.transaction((tx) => startIn(tx, testId, o));

/**
 * The refusal of a start in a transaction that goes on and commits something else: the test, its
 * events and its proposal are as they were.
 */
async function refused(
  one: Partial<One> & { testId: string },
  o?: Start,
): Promise<ExperimentError> {
  const look = async () => [await side.written(one.testId), one.id && (await home.get(one.id))];
  const before = await look();
  const marker = gateKind('platform');
  let error: unknown = null;
  await db.transaction(async (tx) => {
    error = await startIn(tx, one.testId, o).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    await tx.query('insert into platform.experiment_kinds (kind) values ($1)', [marker.key]);
  });
  const [kept] = await side.sql(
    'select kind from platform.experiment_kinds where $1::text is null and kind = $2',
    [marker.key],
  );
  expect(kept).toEqual({ kind: marker.key });
  expect(await look()).toEqual(before);
  if (!(error instanceof ExperimentError)) throw error ?? new Error('it was not refused');
  return error;
}
const code = async (...args: Parameters<typeof refused>) => (await refused(...args)).code;
async function runs({ id, testId }: One) {
  expect((await side.read(testId)).state).toBe('running');
  expect(await stored(id)).toMatchObject({ state: 'started', testId, waitsSince: null });
}

// ---------- the start ----------

describe.each(FOUND)('a start of a test whose proposal is found %s', (found) => {
  it('is refused to everybody once the proposal was refused or declined', async () => {
    for (const state of ['refused', 'declined'] as const) {
      const one = await pair(kindOf(), { found });
      await moved(one.id, { state });
      for (const by of [AI, STAFF, KIND_ITSELF]) {
        expect(await code(one, { by }), `${state}, ${by.origin}`).toBe('proposal_declined');
      }
    }
  });

  it('is refused to the AI while it is switched off, and to staff it is not', async () => {
    const one = await pair(kindOf(), { found });
    await whileAiIsOff(async () => {
      for (const by of [AI, KIND_ITSELF]) expect(await code(one, { by })).toBe('ai_off');
      await start(one.testId, { by: STAFF });
    });
    await runs(one);
  });

  it('is refused to the AI without a forecast, and to staff it is not', async () => {
    const one = await pair(kindOf(), { found });
    expect(await code(one, { forecast: null })).toBe('no_forecast');
    await start(one.testId, { by: STAFF, forecast: null });
    await runs(one);
  });

  it('notes on the proposal which test runs, in one transaction with the start', async () => {
    for (const waits of [false, true]) {
      const one = await pair(kindOf(), { found, waits });
      const { rev } = await stored(one.id);
      await start(one.testId, { now: day(5) });
      await runs(one);
      expect(await stored(one.id)).toMatchObject({ rev: rev + 1, updatedAt: day(5) });
      expect(await side.read(one.testId)).toMatchObject({ rev: 2, forecast: FORECAST });
    }
  });

  it('is undone as a whole when the proposal cannot be noted', async () => {
    const one = await pair(kindOf(), { found });
    const before = [await side.written(one.testId), await stored(one.id)];
    const started = db.transaction((tx) => {
      const query: SqlRunner['query'] = async (text, params) => {
        const rows = await tx.query(text, params);
        // Right after the test was written its proposal gets another `rev`.
        if (/^\s*update platform\.experiments\s/.test(text)) {
          await tx.query(
            'update platform.experiment_proposals set rev = rev + 1 where id = $1::uuid',
            [one.id],
          );
        }
        return rows as never;
      };
      return startIn({ ...tx, query }, one.testId);
    });
    await expect(started).rejects.toMatchObject({ code: 'changed_since' });
    expect([await side.written(one.testId), await stored(one.id)]).toEqual(before);
  });
});

it('a proposal that is neither written nor waiting stops the start before its first write', async () => {
  const few = await pair(kindOf(), { found: FOUND[1] });
  await moved(few.id, { state: 'too_few' });
  for (const by of [AI, STAFF]) expect(await code(few, { by })).toBe('wrong_state');
});

it('a start on a proposal that moved on since throws and changes nothing', async () => {
  const one = await pair(kindOf());
  const row = await stored(one.id);
  const noted = db.transaction((tx) => proposalStarted(tx, { ...row, rev: row.rev - 1 }, day(1)));
  await expect(noted).rejects.toMatchObject({ code: 'changed_since' });
  expect(await stored(one.id)).toEqual(row);
});

it('the refusals of the gate and of a busy subject come before the word of the proposal', async () => {
  const kind = kindOf();
  const one = await pair(kind);
  await moved(one.id, { state: 'declined' });
  const { subject } = await stored(one.id);
  kind.facts.set('new', { reviewed: false });
  expect(await code(one)).toBe('reviewed');
  kind.facts.delete('new');
  await start(await draft(kind, { subject }, STAFF), { by: STAFF });
  expect(await code(one)).toBe('subject_busy');
});

describe('a test without a proposal', () => {
  it('of the AI with an id as its key is refused to everybody: only a proposal gives one', async () => {
    const testId = await draft(kindOf(), { key: newId() });
    for (const by of [AI, STAFF]) expect(await code({ testId }, { by })).toBe('proposal_declined');
  });

  it('starts as before, whatever the AI’s settings and the forecast say', async () => {
    await whileAiIsOff(async () => {
      for (const [by, key] of [
        [AI, undefined],
        [AI, `no id ${newId()}`],
        [STAFF, newId()],
      ] as const) {
        const testId = await draft(kindOf(), key === undefined ? {} : { key }, by);
        await start(testId, { by: AI, forecast: null });
        expect((await side.read(testId)).state).toBe('running');
      }
    });
  });

  it('of a kind that confirms starts on a complete list without amounts', async () => {
    const kind = confirms();
    await saveList(kind.key, ALL);
    const testId = await draft(kind, {}, STAFF);
    await start(testId, { by: STAFF, forecast: null });
    expect((await side.read(testId)).state).toBe('running');
  });
});

describe('a plan while the list is not complete', () => {
  const plan = (madeByStaff?: () => Promise<boolean>) => {
    const asked: Json[] = [];
    const kind = kindOf({
      family: 'plan',
      propose: {
        ...wordsProposer([]),
        ...(madeByStaff
          ? {
              madeByStaff: async (_read, content) => {
                asked.push(content);
                return madeByStaff();
              },
            }
          : {}),
      },
    });
    return { kind, asked };
  };

  it('does not start by itself unless staff made it, and by staff it does', async () => {
    for (const made of [undefined, async () => false, async () => 'yes' as never]) {
      const { kind } = plan(made);
      const one = await pair(kind);
      expect(await code(one)).toBe('plan_not_by_staff');
      await start(one.testId, { by: STAFF });
      await runs(one);
    }
    const { kind, asked } = plan(async () => true);
    const one = await pair(kind);
    await start(one.testId);
    await runs(one);
    // Of the new version alone: version `a` is in use.
    expect(asked).toEqual([thing('new').content]);
  });

  it('whose value staff took out after it was made is asked at the start', async () => {
    const { kind, asked } = plan(async () => false);
    // The whole list: the two limits of the engine as well.
    await saveList(kind.key, { price_floor: 500, test_share_most: 2_000, tests_at_once_most: 3 });
    const [first, second] = [await pair(kind), await pair(kind)];
    await start(first.testId);
    await runs(first);
    expect(asked).toEqual([]);
    await side.stop(first.testId);
    await saveList(kind.key, { price_floor: null });
    expect(await code(second)).toBe('plan_not_by_staff');
  });

  it('of another family is asked nothing', async () => {
    const one = await pair(kindOf());
    await start(one.testId);
    await runs(one);
  });
});

// ---------- the confirmation ----------

const eur = (minor: number) => ({ lowMinor: minor, highMinor: minor, currency: 'EUR' });
const amounts = (b: number) => ({ a: eur(900), b: eur(b) });
const CODES = ['price_floor', 'each_floor:EUR'];
type Sent = Required<Confirm>;

/** A waiting proposal whose version `b` costs 700, and what staff were shown of it. */
async function shown(kind = confirms()) {
  kind.facts.set('new', { price: 700 });
  const one = await pair(kind, { waits: true });
  const { code: why, detail } = await refused(one, { by: STAFF });
  expect([why, detail]).toEqual([
    'limits_missing',
    { codes: CODES, rev: 1, amounts: amounts(700) },
  ]);
  return { kind, one, sent: detail as unknown as Sent };
}
const refusedWith = async (one: One, confirm?: Confirm) => {
  const { code: why, detail } = await refused(one, { by: STAFF, ...(confirm ? { confirm } : {}) });
  return [why, detail];
};

describe('what staff confirmed of a proposal', () => {
  it('starts it while the codes are missing', async () => {
    const { one, sent } = await shown();
    await start(one.testId, { by: STAFF, confirm: sent });
    await runs(one);
    expect(await side.read(one.testId)).toMatchObject({ waived: CODES, waivedBy: STAFF_ID });
  });

  it('without the amounts is no confirmation, also of the right codes', async () => {
    const { one, sent } = await shown();
    const { codes, rev } = sent;
    expect(await refusedWith(one, { codes, rev })).toEqual(['changed_since', sent]);
  });

  it('is compared in every case once the list is complete', async () => {
    const { kind, one, sent } = await shown();
    await saveList(kind.key, ALL);
    const same = { codes: [], rev: 1, amounts: amounts(700) };
    // The amounts stayed: with the old codes, without amounts, and without a word.
    expect(await refusedWith(one, sent)).toEqual(['changed_since', same]);
    expect(await refusedWith(one, { codes: [], rev: 1 })).toEqual(['changed_since', same]);
    expect(await refusedWith(one)).toEqual(['changed_since', same]);
    // They became others: with the old codes and without any.
    kind.facts.set('new', { price: 650 });
    const now = { codes: [], rev: 1, amounts: amounts(650) };
    expect(await refusedWith(one, sent)).toEqual(['changed_since', now]);
    expect(await refusedWith(one, same)).toEqual(['changed_since', now]);
    await start(one.testId, { by: STAFF, confirm: now });
    await runs(one);
    expect(await side.read(one.testId)).toMatchObject({ waived: [], waivedBy: null });
  });

  it('is asked of nobody but staff', async () => {
    const { kind, one } = await shown();
    await saveList(kind.key, ALL);
    await start(one.testId);
    await runs(one);
  });
});

// ---------- the staff API ----------

const staffId = newId();
const owner = adminTestApp({
  session: { staffId, roleKey: 'owner', secondFactor: true },
  reportError: () => {},
});
const call = (procedure: string, input: unknown) => owner.call(`experiments.${procedure}`, input);
const decline = async (id: string) =>
  call('proposals.decide', {
    proposalId: id,
    rev: (await stored(id)).rev,
    decision: 'decline',
  });

describe('by the staff API', () => {
  it('`experiments.start` cannot go round what there is to confirm', async () => {
    const { kind, one, sent } = await shown();
    await saveList(kind.key, ALL);
    const { testId } = one;
    const now = { codes: [], rev: 1, amounts: amounts(700) };
    for (const confirm of [undefined, sent]) {
      const { status, data } = await call('start', { testId, rev: 1, confirm });
      expect(status).toBe(409);
      expect(data).toMatchObject({ code: 'CONFLICT', data: { reason: 'changed_since', ...now } });
    }
    const without = await call('start', { testId, rev: 1, confirm: { codes: [], rev: 1 } });
    // The contract itself refuses it, before any code of a procedure runs.
    expect(without).toMatchObject({ status: 400, data: { code: 'BAD_REQUEST' } });
    expect((await side.read(testId)).state).toBe('draft');
    expect(await call('start', { testId, rev: 1, confirm: now })).toMatchObject({ status: 200 });
    await runs(one);
  });

  it('a declined proposal is not started there', async () => {
    const one = await pair(kindOf(), { waits: true });
    expect((await decline(one.id)).status).toBe(200);
    const { status, data } = await call('start', { testId: one.testId, rev: 1 });
    expect([status, data]).toMatchObject([409, { data: { reason: 'proposal_declined' } }]);
    expect((await side.read(one.testId)).state).toBe('draft');
  });

  it('a decline of one whose test runs already says so, and the proposal is started', async () => {
    const one = await pair(kindOf(), { waits: true });
    await changePlatformTest(one.testId, {
      state: 'running',
      startedAt: day(1).toISOString(),
      intakeUntil: day(61).toISOString(),
    });
    const before = await side.read(one.testId);
    const { status, data } = await decline(one.id);
    expect([status, data]).toMatchObject([409, { data: { reason: 'wrong_state' } }]);
    expect(await stored(one.id)).toMatchObject({ state: 'started', decidedBy: null });
    expect(await side.read(one.testId)).toEqual(before);
    const rows = (await staffRowsOf(staffId)).filter((r) => r.target.endsWith(one.id));
    expect(rows).toMatchObject([{ detail: { state: 'started' } }]);
  });

  it('TAB4 attack 5: a declined proposal and `experiments.start` at once never run its test', {
    timeout: 120_000,
  }, async () => {
    for (let round = 0; round < 20; round += 1) {
      const waits = round % 4 < 2;
      const one = await pair(kindOf(), { waits, found: FOUND[round % 3 === 0 ? 1 : 0] });
      const both = [
        () => decline(one.id),
        () => call('start', { testId: one.testId, rev: 1 }),
      ] as const;
      const order = round % 2 ? [both[1], both[0]] : both;
      const answers = await Promise.all(order.map((fn) => fn()));
      const [declined, started] = (round % 2 ? [...answers].reverse() : answers).map(
        ({ status }) => status === 200,
      );
      expect([declined, started].filter(Boolean), `round ${round}`).toHaveLength(1);
      const ends = [(await stored(one.id)).state, (await side.read(one.testId)).state];
      expect(ends, `round ${round}`).toEqual(
        started ? ['started', 'running'] : ['declined', 'draft'],
      );
    }
  });
});

it('TAB4 attack 5: a start that waits for a decline under way is refused once that is written', async () => {
  for (const by of [AI, STAFF]) {
    const one = await pair(kindOf());
    const started = await side.whileHeld(
      (tx) =>
        tx.query(
          `update platform.experiment_proposals set state = 'declined', rev = rev + 1
            where id = $1::uuid`,
          [one.id],
        ),
      () => start(one.testId, { by }),
    );
    expect(started).toMatchObject({ status: 'rejected', reason: { code: 'proposal_declined' } });
    expect((await side.read(one.testId)).state).toBe('draft');
  }
});

// ---------- the end of a proposal ----------

const give = (id: string, o: Parameters<typeof declineProposal>[4] = {}, by: By = AI) =>
  declineProposal(home, id, by, day(30), o);
/** A test that runs, or whose winner is in use, and a proposal that does not know of it. */
async function unnoted(kind: GateKind, found: Found, state: 'running' | 'watching' | 'ended') {
  const { id, rev, subject } = await proposal(kind);
  const key = found === FOUND[1] ? id : null;
  const over = {
    running: {},
    watching: { winner: 'b' as const, watchFrom: day(20).toISOString() },
    ended: { outcome: 'stopped' as const, outcomeCode: 'by_staff', endedAt: day(9).toISOString() },
  }[state];
  const testId = newId();
  await storedPlatformTest({ id: testId, kind: kind.key, subject, key, state, ...over });
  if (!key) await home.move(id, rev, { state: 'waits', testId, testRev: 1 }, T0);
  return { id, testId };
}

describe('a proposal that is given up', () => {
  it('is declined with a draft and without a test, and by whom it says', async () => {
    const bare = (await proposal(kindOf())).id;
    const drafts = [await pair(kindOf()), await pair(kindOf(), { found: FOUND[1] })];
    for (const id of [bare, ...drafts.map((one) => one.id)]) {
      const { rev } = await stored(id);
      expect(await give(id)).toMatchObject({ state: 'declined', decidedBy: null, rev: rev + 1 });
    }
    for (const { testId } of drafts) {
      expect(await side.read(testId)).toMatchObject({ state: 'draft', rev: 1 });
    }
    const byStaff = (await proposal(kindOf())).id;
    expect(await give(byStaff, {}, STAFF)).toMatchObject({ decidedBy: STAFF_ID });
  });

  it.each(FOUND)('is started when its test has left the draft, found %s', async (found) => {
    for (const state of ['running', 'watching', 'ended'] as const) {
      const { id, testId } = await unnoted(kindOf(), found, state);
      const before = await side.written(testId);
      expect(await give(id, {}, STAFF), state).toMatchObject({
        ...{ state: 'started', testId, decidedBy: null },
      });
      expect(await side.written(testId), state).toEqual(before);
    }
  });

  it('is left alone on another rev, in another state, in another home, and when it is none', async () => {
    const one = await pair(kindOf());
    const row = await stored(one.id);
    expect(await give(one.id, { rev: row.rev - 1 })).toBeNull();
    expect(await give(newId())).toBeNull();
    expect(await give('no id')).toBeNull();
    const tenants = declineProposal({ ...home, scope: 'tenant' }, one.id, AI, day(30));
    await expect(tenants).rejects.toMatchObject({ code: 'wrong_home' });
    expect(await stored(one.id)).toEqual(row);
    await give(one.id, { rev: row.rev });
    const ended = await stored(one.id);
    await expect(give(one.id)).rejects.toMatchObject({ code: 'wrong_state' });
    expect(await stored(one.id)).toEqual(ended);
  });

  it('goes back with the transaction of its caller', async () => {
    const one = await pair(kindOf());
    const row = await stored(one.id);
    const undone = db.transaction(async (tx) => {
      expect(await give(one.id, { tx })).toMatchObject({ state: 'declined' });
      throw new Error('no audit row');
    });
    await expect(undone).rejects.toThrow('no audit row');
    expect(await stored(one.id)).toEqual(row);
  });

  it('waits for the row of the test before it takes its own', async () => {
    const one = await pair(kindOf());
    const ended = await side.whileHeld(
      (tx) =>
        tx.query('select 1 from platform.experiments where id = $1::uuid for update', [one.testId]),
      () => give(one.id),
      // Nobody holds the proposal yet: this would be refused at once.
      () =>
        db.transaction((tx) =>
          tx.query(
            'select 1 from platform.experiment_proposals where id = $1::uuid for update nowait',
            [one.id],
          ),
        ),
    );
    expect(ended).toMatchObject({ status: 'fulfilled', value: { state: 'declined' } });
  });

  it('whose draft is made at that moment is left to the next look', async () => {
    const kind = kindOf();
    const { id, subject } = await proposal(kind);
    const row = await stored(id);
    const ended = await side.whileHeld(
      (tx) =>
        tx.query('select 1 from platform.experiment_proposals where id = $1::uuid for update', [
          id,
        ]),
      () => give(id),
      () => draft(kind, { subject, key: id }),
    );
    expect(ended).toEqual({ status: 'fulfilled', value: null });
    expect(await stored(id)).toEqual(row);
    expect(await give(id)).toMatchObject({ state: 'declined' });
  });
});

/** One pass of the loop, which asks nothing and enters nothing. */
const pass = (now: Date) =>
  runProposalTick({
    clock: async () => now,
    cursorPrefix: cursors,
    tenantIds: [],
    afterWritten: async () => {},
  });

describe('after 30 days', () => {
  it('a written one is declined 30 days after it came, a waiting one 30 days after it waits', async () => {
    const [old, waiting] = [await proposal(kindOf()), await pair(kindOf())];
    await moved(waiting.id, { state: 'waits' }, day(10));
    await pass(new Date(day(30).getTime() - 1));
    expect((await stored(old.id)).state).toBe('written');
    await pass(day(30));
    expect(await stored(old.id)).toMatchObject({ state: 'declined', decidedBy: null });
    expect((await stored(waiting.id)).state).toBe('waits');
    // A pass that soon after looks again.
    await pass(new Date(day(40).getTime() - 1));
    expect((await stored(waiting.id)).state).toBe('waits');
    await pass(day(40));
    expect((await stored(waiting.id)).state).toBe('declined');
    expect((await side.read(waiting.testId)).state).toBe('draft');
    expect(await code(waiting, { by: STAFF })).toBe('proposal_declined');
  });

  it('a test whose row somebody holds fails that one alone, and the next pass does it', async () => {
    const [held, next] = [await pair(kindOf()), await pair(kindOf(), { at: day(1) })];
    const ended = await side.whileHeld(
      (tx) =>
        tx.query('select 1 from platform.experiments where id = $1::uuid for update', [
          held.testId,
        ]),
      () => pass(day(31)),
      async () => {
        await vi.waitFor(
          async () => expect((await stored(next.id)).state).toBe('declined'),
          10_000,
        );
      },
    );
    expect(ended).toMatchObject({ status: 'fulfilled', value: { kind: 'pass', failed: 1 } });
    expect((await stored(held.id)).state).toBe('written');
    await pass(day(31));
    expect((await stored(held.id)).state).toBe('declined');
  }, 30_000);

  it('TAB4 attack 6: a test that staff started on day 5 runs on, also with a winner in use', async () => {
    const key: { kind: string } = { kind: '' };
    const kind = kindOf({
      current: async () => thing((await thingsOf(key.kind)).get('in use') ?? 'old'),
    });
    key.kind = kind.key;
    applying.push(kind.key);
    registerPlatformApply(kind.key, swapFns(kind.key, []));
    const [runsOn, won] = [await pair(kind, { waits: true }), await pair(kind, { waits: true })];
    const { subject } = await stored(won.id);
    await putThing(kind.key, subject, 'old');
    for (const { testId } of [runsOn, won]) await start(testId, { by: STAFF, now: day(5) });
    const input = { kind: kind.key, subject, testId: won.testId, version: 'b' as const };
    await db.transaction((tx) => applyVersion(tx, { ...input, reason: 'it won' }, STAFF, day(20)));
    const look = async () =>
      Promise.all([runsOn, won].map(async ({ testId }) => side.written(testId)));
    const before = await look();
    await pass(day(31));
    expect(await look()).toEqual(before);
    expect((await side.read(runsOn.testId)).state).toBe('running');
    expect((await side.read(won.testId)).state).toBe('watching');
    expect((await thingsOf(kind.key)).get(subject)).toBe('new');
    for (const { id } of [runsOn, won]) expect((await stored(id)).state).toBe('started');
  });

  it('TAB4 attack 6: one whose start was not noted becomes started, and its test stays', async () => {
    for (const found of FOUND) {
      for (const state of ['running', 'watching'] as const) {
        const { id, testId } = await unnoted(kindOf(), found, state);
        const before = await side.written(testId);
        await pass(day(31));
        expect(await stored(id)).toMatchObject({ state: 'started', testId });
        expect(await side.written(testId)).toEqual(before);
      }
    }
  });

  it('TAB4 attack 6: a `too_few` one that waits since day 31 has 30 days from there', async () => {
    const kind = kindOf();
    const { id, subject } = await proposal(kind);
    await moved(id, { state: 'too_few', codes: ['too_few'] });
    await pass(day(31));
    expect((await stored(id)).state).toBe('too_few');
    const testId = await draft(kind, { subject, key: id });
    await moved(id, { state: 'waits', testId, testRev: 1 }, day(31));
    await pass(day(31));
    await pass(new Date(day(61).getTime() - 1));
    expect((await stored(id)).state).toBe('waits');
    await pass(day(61));
    expect(await stored(id)).toMatchObject({ state: 'declined', codes: ['too_few'] });
  });
});

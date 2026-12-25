// The platform's home of proposals (TAB4S02b), on the real database: a question is claimed once, paid
// once and saved once, whatever two processes do at the same time and wherever one of them is killed.
// Other test files share the tables, so this one works in 2001, with subjects of its own.
import { type ChildProcess, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { proposalHash } from '@erp/server/experiments';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type Change,
  DAY_MS,
  type Held,
  PROPOSAL_LEASE_MS,
  type Proposal,
  type ProposalState,
  proposalClock,
  type Saved,
} from '../../../src/experiments/propose/home.ts';
import { monthOf, monthUse } from '../../../src/experiments/propose/money.ts';
import { readAiSettings, saveAiSettings } from '../../../src/experiments/propose/settings.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { createPlatformTest } from '../../../src/experiments/store.ts';
import { deleteTests } from '../platform-home.ts';
import { testInput, version } from '../stories/input.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { COST, IN_USE, KIND, SPENT, TENANT_KIND, useStoreKinds, written } from './store-kinds.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..', '..', '..');
const db = authDb('admin');
const home = platformHome();
const DOLLAR = 1_000_000;
const MARK = 'zanzibar-mark';

let release: (() => Promise<void>) | undefined;
let undoKinds: (() => void) | undefined;
const tests: string[] = [];
beforeAll(async () => {
  undoKinds = useStoreKinds();
  release = await holdAiSettings();
}, 600_000);
afterAll(async () => {
  await deleteTests(tests);
  await release?.();
  undoKinds?.();
});

/** Each case has a month of its own, so that its sum is its own. */
let months = 0;
let t0 = new Date(0);
beforeEach(() => {
  t0 = new Date(Date.UTC(2001, months, 3, 12));
  months += 1;
});
const later = (ms: number, from = t0) => new Date(from.getTime() + ms);
const monthCost = async (at = t0) => (await monthUse(at)).costMicroUsd;
const newSubject = () => `s-${newId()}`;
const of = (subject: string) => ({ kind: KIND, subject });

/** The one row of the subject. */
async function rowOf(subject: string): Promise<Proposal> {
  const rows = await home.of(KIND, subject);
  expect(rows).toHaveLength(1);
  return rows[0] as Proposal;
}
async function due(subject = newSubject(), at = t0): Promise<Proposal> {
  expect(await home.addDue([of(subject)], at)).toBe(1);
  return (await home.of(KIND, subject)).at(-1) as Proposal;
}
async function begun(subject = newSubject(), at = t0): Promise<Held> {
  await due(subject, at);
  const held = await home.begin(of(subject), newId(), at);
  if (typeof held === 'string') throw new Error(`not begun: ${held}`);
  return held;
}
async function saved(what: Saved, subject = newSubject(), at = t0): Promise<Proposal> {
  const row = await home.finish(await begun(subject, at), what, at);
  if (!row) throw new Error('not saved');
  return row;
}
const words = () => ({ words: newId() });
async function moved(row: Proposal, change: Change, at = t0): Promise<Proposal> {
  const next = await home.move(row.id, row.rev, change, at);
  if (!next) throw new Error('not moved');
  return next;
}
/** What `move` needs beside the state. */
const changeTo = (state: ProposalState): Change =>
  state === 'waits' || state === 'started' ? { state, testId: newId(), testRev: 1 } : { state };
async function inState(state: ProposalState): Promise<Proposal> {
  if (state === 'due') return due();
  if (state === 'asking') return (await begun()).proposal;
  const row = await saved(written(words()));
  return state === 'written' ? row : moved(row, changeTo(state));
}
async function errorOf(call: Promise<unknown>): Promise<unknown> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') throw new Error('no refusal');
  return result.reason;
}
const refusal = (code: string) => ({ name: 'ExperimentError', code });

describe('a question', () => {
  it('is claimed with its dollar and saved with its true cost', async () => {
    const subject = newSubject();
    const row = await due(subject);
    expect(row).toMatchObject({ state: 'due', rev: 1, at: t0, updatedAt: t0, askedAt: null });
    const holder = newId();
    const held = (await home.begin(of(subject), holder, t0)) as Held;
    expect(held).toMatchObject({ holder, month: monthOf(t0) });
    expect(held.proposal).toEqual({
      ...row,
      state: 'asking',
      holder,
      leaseUntil: later(PROPOSAL_LEASE_MS),
      askedAt: t0,
      costMicroUsd: DOLLAR,
      rev: 2,
    });
    expect(await monthCost()).toBe(DOLLAR);

    const content = { words: 'new', list: [1, { b: 2, a: 1 }] };
    const at = later(60_000);
    const done = await home.finish(held, written(content), at);
    expect(done).toEqual({
      ...held.proposal,
      state: 'written',
      sha256: proposalHash({ list: [1, { a: 1, b: 2 }], words: 'new' }),
      versions: [
        { key: 'a', ...IN_USE, droppedAt: null, dropCode: null },
        { key: 'b', ref: null, content, droppedAt: null, dropCode: null },
      ],
      reason: 'Shorter',
      model: SPENT.model,
      requests: 1,
      inputTokens: 1_000,
      outputTokens: 100,
      costMicroUsd: COST,
      holder: null,
      leaseUntil: null,
      rev: 3,
      updatedAt: at,
    });
    expect(await home.get(row.id)).toEqual(done);
    expect(await monthCost()).toBe(COST);
    // Its answer is saved once.
    expect(await home.finish(held, written(words()), at)).toBeNull();
    expect(await home.get(row.id)).toEqual(done);
    expect(await monthCost()).toBe(COST);
  });

  it('is refused without a version, and a request that never cost anything gives the dollar back', async () => {
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const row = await saved({
      state: 'refused',
      codes: ['unavailable'],
      spent: { model: null, requests: 1, usage },
    });
    expect(row).toMatchObject({
      state: 'refused',
      codes: ['unavailable'],
      versions: null,
      sha256: null,
      reason: null,
      costMicroUsd: 0,
    });
    expect(await monthCost()).toBe(0);
  });

  it('keeps as version a what was handed in, and is refused without it', async () => {
    const held = await begun();
    const { inUse: _, ...without } = written(words());
    const error = await errorOf(home.finish(held, without, t0));
    expect(error).toMatchObject({
      ...refusal('invalid'),
      issues: [{ path: 'inUse', code: 'required' }],
    });
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await monthCost()).toBe(DOLLAR);
    // The kind says by now that another version is in use (store-kinds.ts).
    const row = await home.finish(held, written(words()), t0);
    expect(row?.versions?.[0]).toMatchObject({ key: 'a', ...IN_USE });
  });

  it('is written only with a version, and ends in no other state', async () => {
    const held = await begun();
    const { content: _, ...without } = written(words());
    expect(await errorOf(home.finish(held, without, t0))).toMatchObject(refusal('invalid'));
    for (const state of ['due', 'asking', 'too_few', 'waits', 'started', 'declined'] as const) {
      const wrong = { ...written(words()), state } as unknown as Saved;
      expect(await errorOf(home.finish(held, wrong, t0))).toMatchObject(refusal('wrong_state'));
    }
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await monthCost()).toBe(DOLLAR);
  });

  it('that was proposed before is `tried_before` and counted once', async () => {
    const subject = newSubject();
    const content = words();
    const first = await saved(written(content), subject);
    await moved(first, { state: 'declined' });
    const again = await saved(written(content), subject);
    expect(again).toMatchObject({
      state: 'refused',
      codes: ['tried_before'],
      sha256: null,
      costMicroUsd: COST,
      holder: null,
      leaseUntil: null,
    });
    const [use] = (await monthUse(t0)).kinds;
    expect(use).toMatchObject({
      calls: 2,
      costMicroUsd: 2 * COST,
      inputTokens: 2_000,
      outputTokens: 200,
    });
    // The same words about another subject are new.
    expect((await saved(written(content))).state).toBe('written');
  });
});

describe('two at once', () => {
  it('two `finish` of one holder: one is saved and the money is settled once', async () => {
    const held = await begun();
    const answers = await Promise.all(
      [1, 2].map(() => home.finish(held, written(words()), later(1))),
    );
    expect(answers.filter((a) => a === null)).toHaveLength(1);
    expect(await rowOf(held.proposal.subject)).toEqual(answers.find((a) => a !== null));
    expect(await monthCost()).toBe(COST);
  });

  it('two `begin`: one wins and one dollar is reserved', async () => {
    for (let round = 0; round < 5; round += 1) {
      const subject = newSubject();
      await due(subject);
      const answers = await Promise.all([1, 2].map(() => home.begin(of(subject), newId(), t0)));
      const won = answers.filter((a) => typeof a !== 'string') as Held[];
      expect(won).toHaveLength(1);
      expect(answers).toContain('taken');
      expect((await rowOf(subject)).holder).toBe(won[0]?.holder);
      expect(await monthCost()).toBe((round + 1) * DOLLAR);
    }
  });

  it('`dropDue` beside `begin`: one of them', async () => {
    let dollars = 0;
    for (let round = 0; round < 10; round += 1) {
      const { id, subject } = await due();
      const begin = () => home.begin(of(subject), newId(), t0);
      const drop = () => home.dropDue(id);
      const [held, dropped] =
        round % 2 === 0
          ? await Promise.all([begin(), drop()])
          : await Promise.all([drop(), begin()]).then(([d, h]) => [h, d] as const);
      expect(typeof held === 'string').toBe(dropped);
      if (dropped) expect(held).toBe('taken');
      else dollars += 1;
      expect(await home.of(KIND, subject)).toHaveLength(dropped ? 0 : 1);
      expect(await monthCost()).toBe(dollars * DOLLAR);
    }
  });

  it('two `addDue` in opposite order: one row per subject', async () => {
    const subjects = Array.from({ length: 8 }, () => of(newSubject()));
    const counts = await Promise.all([
      home.addDue(subjects, t0),
      home.addDue([...subjects].reverse(), t0),
    ]);
    expect(counts[0] + counts[1]).toBe(8);
    for (const { subject } of subjects) await rowOf(subject);
  });

  it('TAB4 attack 12: of 20 questions begun at once exactly 3 fit into the month', async () => {
    const set = (monthMostMicroUsd: number) =>
      db.transaction(async (tx) =>
        saveAiSettings(tx, { ...(await readAiSettings(tx)), monthMostMicroUsd }),
      );
    const before = await readAiSettings(db);
    await set(3 * DOLLAR);
    try {
      const subjects = Array.from({ length: 20 }, () => of(newSubject()));
      await home.addDue(subjects, t0);
      const answers = await Promise.all(subjects.map((s) => home.begin(s, newId(), t0)));
      expect(answers.filter((a) => typeof a !== 'string')).toHaveLength(3);
      expect(answers.filter((a) => a === 'amount_used')).toHaveLength(17);
      expect(await monthCost()).toBe(3 * DOLLAR);
      // Who found no room wrote nothing.
      const rows = await Promise.all(subjects.map((s) => rowOf(s.subject)));
      expect(rows.filter((r) => r.state === 'due' && r.rev === 1)).toHaveLength(17);
    } finally {
      await set(before.monthMostMicroUsd);
    }
  });
});

describe('a lease', () => {
  it('that ran out changes neither the row nor the month, closed already or not', async () => {
    const held = await begun();
    const end = later(PROPOSAL_LEASE_MS);
    expect(await home.finish(held, written(words()), end)).toBeNull();
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await monthCost()).toBe(DOLLAR);

    expect(await home.closeLost(end)).toBeGreaterThanOrEqual(1);
    const lost = await rowOf(held.proposal.subject);
    expect(lost).toEqual({
      ...held.proposal,
      state: 'refused',
      codes: ['lost'],
      holder: null,
      leaseUntil: null,
      rev: 3,
      updatedAt: end,
    });
    expect(await home.finish(held, written(words()), t0)).toBeNull();
    expect(await rowOf(held.proposal.subject)).toEqual(lost);
    expect(await monthUse(t0)).toMatchObject({
      costMicroUsd: DOLLAR,
      kinds: [{ inputTokens: 0, outputTokens: 0 }],
    });
  });

  it('of another holder is not his', async () => {
    const held = await begun();
    const other = { ...held, holder: newId() };
    expect(await home.finish(other, written(words()), t0)).toBeNull();
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await monthCost()).toBe(DOLLAR);
  });

  it('still runs a moment before its end', async () => {
    const held = await begun();
    const moment = later(PROPOSAL_LEASE_MS - 1);
    await home.closeLost(moment);
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await home.finish(held, written(words()), moment)).toMatchObject({ state: 'written' });
  });

  it('a `due` row nobody began goes after a day', async () => {
    const { subject } = await due();
    await home.closeLost(later(DAY_MS));
    await rowOf(subject);
    await home.closeLost(later(DAY_MS + 1));
    expect(await home.of(KIND, subject)).toEqual([]);
  });
});

describe('a process that is killed', () => {
  const children: ChildProcess[] = [];
  afterAll(() => {
    for (const child of children) child.kill('SIGKILL');
  });

  /** Starts store-child.ts; its connections are named `app`. */
  function start(app: string, input: object) {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', join(here, 'store-child.ts'), JSON.stringify(input)],
      { cwd: root, env: { ...process.env, PGAPPNAME: app }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    children.push(child);
    let said = '';
    let complaints = '';
    const closed = new Promise<void>((resolve) => child.on('close', () => resolve()));
    const saves = new Promise<void>((resolve, reject) => {
      // Its libraries may write lines of their own.
      child.stdout.on('data', (d) => {
        said += String(d);
        if (/^saved$/m.test(said)) resolve();
        else if (/^not saved: .*$/m.test(said)) reject(new Error(said));
      });
      child.stderr.on('data', (d) => {
        complaints += String(d);
      });
      child.on('close', () => reject(new Error(`ended: ${said}${complaints}`)));
    });
    // Waited for in one of the two cases only.
    saves.catch(() => {});
    const kill = () => {
      child.kill('SIGKILL');
      return closed;
    };
    return { saves, kill };
  }
  const connections = async (app: string, waiting: boolean) =>
    (
      await db.query(
        `select 1 from pg_stat_activity
          where application_name = $1 and ($2::boolean is false or wait_event_type = 'Lock')`,
        [app, waiting],
      )
    ).length;
  async function until(what: string, holds: () => Promise<boolean>) {
    const end = performance.now() + 60_000;
    while (!(await holds())) {
      if (performance.now() > end) throw new Error(`not seen in a minute: ${what}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  /**
   * Kills the process while the second statement of its transaction that writes waits for a row:
   * `begin` has reserved the dollar and waits for the proposal, `finish` has written the proposal and
   * waits for the money.
   */
  async function killBetween(waitsFor: string, param: string, input: object) {
    const app = `tab4-${newId()}`;
    let child: ReturnType<typeof start> | undefined;
    await db.transaction(async (tx) => {
      const rows = await tx.query(`select 1 from ${waitsFor} for update`, [param]);
      expect(rows).toHaveLength(1);
      child = start(app, input);
      await until('the wait for the row', async () => (await connections(app, true)) === 1);
      await child.kill();
    });
    await until('the end of its connection', async () => (await connections(app, false)) === 0);
  }

  it.each(['begin', 'finish'] as const)(
    'between the statements of `%s` it leaves neither',
    async (what) => {
      const holder = newId();
      const row = await due();
      const held = what === 'finish' ? await home.begin(of(row.subject), holder, t0) : undefined;
      const before = [await rowOf(row.subject), await monthUse(t0)];
      const [waitsFor, param] =
        what === 'begin'
          ? ['platform.experiment_proposals where id = $1::uuid', row.id]
          : ['platform.experiment_ai_use where month = $1', monthOf(t0)];
      await killBetween(waitsFor, param, { do: what, subject: row.subject, holder, now: t0, held });
      expect([await rowOf(row.subject), await monthUse(t0)]).toEqual(before);
      // Nothing of it is in the way.
      const now = held ?? (await home.begin(of(row.subject), holder, t0));
      expect(await home.finish(now as Held, written(words()), t0)).toMatchObject({
        state: 'written',
      });
      expect(await monthCost()).toBe(COST);
    },
    120_000,
  );

  it.each([
    ['begin', 'asking', DOLLAR],
    ['finish', 'written', COST],
  ])(
    'after `%s` it leaves both',
    async (what, state, cost) => {
      const holder = newId();
      const { subject } = await due();
      const held = what === 'finish' ? await home.begin(of(subject), holder, t0) : undefined;
      const child = start(`tab4-${newId()}`, { do: what, subject, holder, now: t0, held });
      await child.saves;
      await child.kill();
      expect(await rowOf(subject)).toMatchObject({ state, costMicroUsd: cost });
      expect(await monthCost()).toBe(cost);
    },
    120_000,
  );
});

describe('`move`', () => {
  const STATES: readonly ProposalState[] = [
    'due',
    'asking',
    'written',
    'refused',
    'too_few',
    'waits',
    'started',
    'declined',
  ];
  /** The arrows of the common page that are not `begin` or `finish`. */
  const ARROWS = [
    'written refused',
    'written too_few',
    'written waits',
    'written started',
    'written declined',
    'too_few waits',
    'too_few refused',
    'too_few declined',
    'waits started',
    'waits refused',
    'waits declined',
  ];

  it.each(STATES)('from `%s` goes only along the arrows', async (from) => {
    for (const to of STATES) {
      const row = await inState(from);
      const at = later(1_000);
      const call = home.move(row.id, row.rev, changeTo(to), at);
      if (ARROWS.includes(`${from} ${to}`)) {
        expect(await call).toMatchObject({
          state: to,
          rev: row.rev + 1,
          waitsSince: to === 'waits' ? at : null,
          enterAfter: null,
          updatedAt: at,
        });
      } else {
        expect(await errorOf(call), `${from} to ${to}`).toMatchObject(refusal('wrong_state'));
        expect(await home.get(row.id)).toEqual(row);
      }
    }
  });

  it('answers null for another rev, another id and what is no id', async () => {
    const row = await inState('written');
    for (const [id, rev] of [
      [row.id, row.rev - 1],
      [row.id, row.rev + 1],
      [newId(), row.rev],
      ['no id', row.rev],
    ] as const) {
      expect(await home.move(id, rev, { state: 'declined' }, t0)).toBeNull();
    }
    expect(await home.get(row.id)).toEqual(row);
    // Of two at once one is first.
    const both = await Promise.all(
      (['declined', 'refused'] as const).map((state) => home.move(row.id, row.rev, { state }, t0)),
    );
    expect(both.filter((r) => r === null)).toHaveLength(1);
  });

  it('without a state leaves the state and `waits_since`', async () => {
    const row = await inState('waits');
    const change: Change = {
      codes: ['price_floor:EUR'],
      forecast: { days: 12 },
      amounts: { b: { lowMinor: 1, highMinor: 2, currency: 'EUR' } },
      testId: newId(),
      testRev: 4,
    };
    const at = later(DAY_MS);
    const next = await moved(row, change, at);
    expect(next).toEqual({ ...row, ...change, rev: row.rev + 1, updatedAt: at });
    expect(next.waitsSince).toEqual(t0);
    // A null is SQL null.
    await moved(next, { forecast: null, amounts: null });
    const [nulls] = await db.query(
      `select forecast is null and amounts is null as sql_null
         from platform.experiment_proposals where id = $1::uuid`,
      [row.id],
    );
    expect(nulls).toEqual({ sql_null: true });
  });

  it('keeps `enter_after` in `written` only, and `decidedBy` with a state only', async () => {
    const row = await inState('written');
    const enterAfter = later(DAY_MS);
    const put = await moved(row, { enterAfter });
    expect(put).toMatchObject({ state: 'written', enterAfter });
    for (const change of [
      { decidedBy: newId() },
      { state: 'declined', enterAfter },
      { state: 'waits' },
      { state: 'waits', testId: newId() },
      { state: 'waits', testRev: 1 },
      { state: 'started' },
    ] satisfies Change[]) {
      expect(await errorOf(home.move(put.id, put.rev, change, t0))).toMatchObject(
        refusal('invalid'),
      );
    }
    expect(await home.get(row.id)).toEqual(put);
    // The draft may have been noted before it waits.
    const noted = await moved(await inState('written'), { testId: newId(), testRev: 2 });
    expect(await moved(noted, { state: 'waits' })).toMatchObject({
      state: 'waits',
      testId: noted.testId,
      testRev: 2,
      waitsSince: t0,
    });
    const decidedBy = newId();
    const end = await moved(put, { state: 'declined', decidedBy });
    expect(end).toMatchObject({ enterAfter: null, decidedBy });
    expect(await errorOf(home.move(end.id, end.rev, { enterAfter }, t0))).toMatchObject(
      refusal('invalid'),
    );
  });

  it('in a transaction that is rolled back changes nothing', async () => {
    const row = await inState('written');
    const undo = new Error('undo');
    const act = (end: (tx: SqlRunner) => void) =>
      db.transaction(async (tx) => {
        expect(await home.move(row.id, row.rev, { state: 'declined' }, t0, tx)).toMatchObject({
          state: 'declined',
        });
        end(tx);
      });
    await expect(
      act(() => {
        throw undo;
      }),
    ).rejects.toBe(undo);
    expect(await home.get(row.id)).toEqual(row);
    await act(() => {});
    expect(await home.get(row.id)).toMatchObject({ state: 'declined', rev: row.rev + 1 });
  });

  it('says in a code of its own that the subject or the test is taken', async () => {
    const subject = newSubject();
    const few = await moved(await saved(written(words()), subject), { state: 'too_few' });
    const open = await moved(await saved(written(words()), subject), changeTo('waits'));
    expect(await errorOf(home.move(few.id, few.rev, { ...changeTo('waits') }, t0))).toMatchObject(
      refusal('subject_busy'),
    );
    const other = await inState('written');
    expect(
      await errorOf(home.move(other.id, other.rev, { testId: open.testId }, t0)),
    ).toMatchObject(refusal('test_taken'));
  });
});

describe('the platform stores nothing of a tenant', () => {
  it.each([
    ['of a tenant', TENANT_KIND],
    ['nobody knows', 'tab4_store.unknown'],
  ])('a kind %s is refused and leaves no row', async (_what, kind) => {
    const subject = newSubject();
    const wrong = [of(subject), { kind, subject }];
    expect(await errorOf(home.addDue(wrong, t0))).toMatchObject(refusal('wrong_home'));
    expect(await home.of(kind, subject)).toEqual([]);
    expect(await home.of(KIND, subject)).toEqual([]);
    expect(await errorOf(home.begin({ kind, subject }, newId(), t0))).toMatchObject(
      refusal('wrong_home'),
    );
    const held = await begun(subject);
    const other = { ...held, proposal: { ...held.proposal, kind } };
    expect(await errorOf(home.finish(other, written(words()), t0))).toMatchObject(
      refusal('wrong_home'),
    );
    expect(await rowOf(subject)).toEqual(held.proposal);
    expect(await monthCost()).toBe(DOLLAR);
  });
});

describe('an error', () => {
  it('holds no word of a version or a reason', async () => {
    const good = await inState('written');
    const held = await begun();
    const mark = { words: MARK };
    const one = { key: 'a', ref: 'x', content: mark, droppedAt: null, dropCode: null } as const;
    const calls: [string, () => Promise<unknown>][] = [
      ['one version', () => home.move(good.id, good.rev, { versions: [one] }, t0)],
      ['a bad code', () => home.move(good.id, good.rev, { codes: [`${MARK} `] }, t0)],
      [
        'no version in a written one',
        () => home.move(good.id, good.rev, { versions: null, forecast: mark }, t0),
      ],
      [
        'a reason too long',
        () => home.finish(held, written(mark, { reason: MARK.repeat(100) }), t0),
      ],
      ['a text no column holds', () => home.finish(held, written({ words: `${MARK}\u0000` }), t0)],
      ['a subject too long', () => home.addDue([of(MARK.repeat(20))], t0)],
      [
        'in a transaction of the caller',
        () => db.transaction((tx) => home.move(good.id, good.rev, { versions: [one] }, t0, tx)),
      ],
    ];
    for (const [what, call] of calls) {
      const error = await errorOf(call());
      expect(error, what).toMatchObject(refusal('invalid'));
      expect(inspect(error, { depth: 10, showHidden: true }), what).not.toContain(MARK);
      expect((error as Error).cause, what).toBeUndefined();
    }
    expect(await home.get(good.id)).toEqual(good);
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
  });
});

describe('what the home is asked', () => {
  it('`nextDue` is the oldest, `dropDue` takes only a `due` one', async () => {
    // Older than any other row of the table.
    const old = new Date('1999-05-01T00:00:00Z');
    const second = await due(newSubject(), later(1, old));
    const first = await due(newSubject(), old);
    expect((await home.nextDue())?.id).toBe(first.id);
    expect(await home.dropDue(first.id)).toBe(true);
    expect(await home.dropDue(first.id)).toBe(false);
    expect((await home.nextDue())?.id).toBe(second.id);
    expect(await home.dropDue(second.id)).toBe(true);
    expect(await home.dropDue('no id')).toBe(false);
    const { id } = await inState('written');
    expect(await home.dropDue(id)).toBe(false);
    expect(await home.get(id)).not.toBeNull();
    expect(await home.get('no id')).toBeNull();
  });

  it('`chosenOn` counts the rows of a UTC day, of every state', async () => {
    const day = Date.UTC(1999, 6, 10);
    await due(newSubject(), new Date(day - 1));
    await due(newSubject(), new Date(day));
    await saved(written(words()), newSubject(), new Date(day + DAY_MS - 1));
    await due(newSubject(), new Date(day + DAY_MS));
    expect(await home.chosenOn('1999-07-10')).toBe(2);
    expect(await home.chosenOn('1999-07-12')).toBe(0);
  });

  it('a subject has one unanswered proposal', async () => {
    const row = await inState('written');
    expect(await home.addDue([of(row.subject)], t0)).toBe(0);
    await moved(row, { state: 'too_few' });
    expect(await home.addDue([of(row.subject), of(row.subject)], t0)).toBe(1);
    const all = await home.of(KIND, row.subject);
    expect(all.map((r) => r.state)).toEqual(['too_few', 'due']);
  });

  it('`toEnter`: written ones whose time has come, oldest first', async () => {
    const [b, a, waiting, ready] = [
      await saved(written(words()), newSubject(), later(2)),
      await saved(written(words()), newSubject(), later(1)),
      await saved(written(words())),
      await saved(written(words()), newSubject(), later(3)),
    ];
    await moved(waiting, { enterAfter: later(DAY_MS + 1) });
    await moved(ready, { enterAfter: later(DAY_MS) });
    const mine = new Set([a.id, b.id, waiting.id, ready.id]);
    const ids = async (now: Date) =>
      (await home.toEnter(now, 10_000)).map((r) => r.id).filter((id) => mine.has(id));
    expect(await ids(later(DAY_MS))).toEqual([a.id, b.id, ready.id]);
    expect(await ids(later(DAY_MS + 1))).toEqual([waiting.id, a.id, b.id, ready.id]);
    expect(await home.toEnter(later(DAY_MS), 1)).toHaveLength(1);
  });

  it('`expired`: 30 days written, or 30 days waiting whenever it was written', async () => {
    const [stays, few, straight] = [
      await inState('written'),
      await moved(await inState('written'), { state: 'too_few' }),
      await inState('waits'),
    ];
    const mine = new Set([stays.id, few.id, straight.id]);
    const ids = async (now: Date) =>
      (await home.expired(now, 10_000)).map((r) => r.id).filter((id) => mine.has(id));
    expect(await ids(later(30 * DAY_MS - 1))).toEqual([]);
    expect(await ids(later(30 * DAY_MS))).toEqual([stays.id, straight.id]);
    // Staff take up the other one on day 31.
    const day31 = later(31 * DAY_MS);
    const taken = await moved(few, changeTo('waits'), day31);
    expect(await ids(day31)).not.toContain(taken.id);
    expect(await ids(later(30 * DAY_MS - 1, day31))).not.toContain(taken.id);
    expect(await ids(later(30 * DAY_MS, day31))).toEqual([stays.id, straight.id, taken.id]);
  });

  it('`lastAsked` leaves out what never was a question', async () => {
    // Later than any other row of this file: 20 years on.
    const at = (day: number) => new Date(Date.UTC(2020, 0, day));
    const refused = (code: string, day: number) =>
      saved({ state: 'refused', codes: [code], spent: SPENT }, newSubject(), at(day));
    await refused('shape', 1);
    for (const code of ['amount_used', 'not_asked', 'unavailable']) await refused(code, 2);
    expect(await home.lastAsked()).toEqual(at(1));
    await begun(newSubject(), at(3));
    expect(await home.lastAsked()).toEqual(at(3));
  });

  it('`testsOf` and `versionsTried` know the tests of the subject', async () => {
    const subject = newSubject();
    expect(await home.testsOf(KIND, subject)).toEqual({ open: false, returnedAt: null });
    const draft = async (...names: string[]) => {
      const versions = names.map((name) => version(name));
      const input = { ...testInput(KIND, { versions, shares: { a: 5000, b: 5000 } }), subject };
      const { testId } = await db.transaction((tx) =>
        createPlatformTest(tx, input, { origin: 'ai' }),
      );
      tests.push(testId);
      return versions.slice(1).map((v) => proposalHash(v.content));
    };
    const tested = [...(await draft('in use', 'one')), ...(await draft('in use', 'two'))];
    const first = await saved(written(words()), subject);
    await moved(first, { state: 'declined' });
    const inUse = { words: 'in use now' };
    const tried = await home.versionsTried(KIND, subject, inUse);
    expect([...tried].sort()).toEqual([...tested, first.sha256, proposalHash(inUse)].sort());
    expect(await home.testsOf(KIND, subject)).toEqual({ open: false, returnedAt: null });

    // Ended by hand here: which moves lead there is told by the tests of the home of the tests.
    const end = async (id: string, state: string, outcome: string | null, at: Date | null) =>
      db.query(
        `update platform.experiments
            set state = $2, outcome = $3, ended_at = $4::timestamptz,
                started_at = '2001-01-01Z', intake_until = '2001-02-01Z'
          where id = $1::uuid`,
        [id, state, outcome, at?.toISOString() ?? null],
      );
    const [one, two] = tests.slice(-2) as [string, string];
    await end(one, 'ended', 'returned', later(1));
    await end(two, 'running', null, null);
    expect(await home.testsOf(KIND, subject)).toEqual({ open: true, returnedAt: later(1) });
    await end(two, 'ended', 'stopped', later(2));
    expect(await home.testsOf(KIND, subject)).toEqual({ open: false, returnedAt: later(1) });
  });
});

describe('the clock', () => {
  it('is the platform database, and no other is read anywhere in propose/', async () => {
    const dir = join(root, 'packages/server-admin/src/experiments/propose');
    const clocks =
      /Date\.now|new Date\(\s*\)|\bnow\(\)|current_(date|time)|localtime|(statement|transaction|clock)_timestamp|timeofday|performance|hrtime|'(now|today)'/gi;
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    );
    expect(files).toEqual(
      expect.arrayContaining(['home.ts', 'money.ts', 'settings.ts', 'store.ts']),
    );
    const found = files.flatMap((file) =>
      [...readFileSync(join(dir, file), 'utf8').matchAll(clocks)].map((m) => `${file}: ${m[0]}`),
    );
    expect(found).toEqual(['home.ts: clock_timestamp']);

    const [before] = await db.query<{ at: Date }>('select clock_timestamp() as at');
    const now = await proposalClock();
    const [after] = await db.query<{ at: Date }>('select clock_timestamp() as at');
    expect(now.getTime()).toBeGreaterThanOrEqual(before?.at.getTime() ?? Infinity);
    expect(now.getTime()).toBeLessThanOrEqual(after?.at.getTime() ?? 0);
  });
});

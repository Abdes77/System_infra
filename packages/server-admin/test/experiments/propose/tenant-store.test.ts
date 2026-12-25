// A tenant's home of proposals (TAB4S05b), on the real databases, also when platform and tenant are two
// (`pnpm test:split`): the row is in one and the money in the other, so each case looks at both, at two
// calls at once and after a kill between them. Other files share the money, so this one works in 2005.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  getTenantDb,
  OUTBOX_SOURCE,
  type SqlRunner,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { modelHooks } from '@erp/server/adapters';
import { ExperimentError, proposalHash } from '@erp/server/experiments';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asTenantOwner,
  endedAt,
  plantTest,
} from '../../../../server/test/experiments/planted-tests.ts';
import { factsOf, mayAsk, runProposalTick } from '../../../src/experiments/index.ts';
import {
  DAY_MS,
  type Held,
  PROPOSAL_LEASE_MS,
  type Proposal,
  type Saved,
} from '../../../src/experiments/propose/home.ts';
import { monthOf, monthUse } from '../../../src/experiments/propose/money.ts';
import { readAiSettings, saveAiSettings } from '../../../src/experiments/propose/settings.ts';
import { tenantHome } from '../../../src/experiments/propose/tenant-store.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { killChildren, killWhileItWaits, startChild } from './child.ts';
import { COST, IN_USE, KIND, SPENT, TENANT_KIND, useStoreKinds, written } from './store-kinds.ts';
import {
  DOLLAR,
  homeOf,
  newTenant,
  proposalsOf,
  remove,
  removeKinds,
  removeTenants,
  TESTS,
  tenantKind,
} from './tenant-support.ts';

const db = authDb('admin');
let release: (() => Promise<void>) | undefined;
let undoKinds: (() => void) | undefined;
let tenant: TestTenant;
let other: TestTenant;
let home: ReturnType<typeof tenantHome>;
beforeAll(async () => {
  undoKinds = useStoreKinds();
  release = await holdAiSettings();
  tenant = await newTenant(TESTS);
  other = await newTenant(TESTS);
  home = homeOf(tenant);
}, 600_000);
afterAll(async () => {
  killChildren();
  await removeTenants();
  await release?.();
  undoKinds?.();
});

/** Each case has a month of its own, so that its sum is its own. */
let months = 0;
let t0 = new Date(0);
beforeEach(async () => {
  t0 = new Date(Date.UTC(2005, months, 3, 12));
  months += 1;
  // What the case before left unanswered is not counted in this one.
  await home.closeLost(t0);
});
const later = (ms: number, from = t0) => new Date(from.getTime() + ms);
const monthCost = async () => (await monthUse(t0)).costMicroUsd;
const newSubject = () => `s-${newId()}`;
const of = (subject: string) => ({ kind: TENANT_KIND, subject });
const words = () => ({ words: newId() });
async function rowOf(subject: string, at = home): Promise<Proposal> {
  const rows = await at.of(TENANT_KIND, subject);
  expect(rows).toHaveLength(1);
  return rows[0] as Proposal;
}
async function begun(subject = newSubject(), at = t0, where = home): Promise<Held> {
  const held = await where.begin(of(subject), newId(), at);
  if (typeof held === 'string') throw new Error(`not begun: ${held}`);
  return held;
}
async function saved(what: Saved, subject = newSubject(), at = t0): Promise<Proposal> {
  const row = await home.finish(await begun(subject, at), what, at);
  if (!row) throw new Error('not saved');
  return row;
}
async function errorOf(call: Promise<unknown>): Promise<unknown> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') throw new Error('no refusal');
  return result.reason;
}
const refusal = (code: string) => ({ name: 'ExperimentError', code });

/** The settings for the time of `work`. */
async function withSettings<T>(
  change: { on?: boolean; monthMostMicroUsd?: number },
  work: () => Promise<T>,
): Promise<T> {
  const set = (to: typeof change) =>
    db.transaction(async (tx) => saveAiSettings(tx, { ...(await readAiSettings(tx)), ...to }));
  const { on, monthMostMicroUsd } = await readAiSettings(db);
  await set(change);
  try {
    return await work();
  } finally {
    await set({ on, monthMostMicroUsd });
  }
}
/** Runs `work` while a transaction holds the tenant's row `id`. */
const holdingAsOwner =
  (at: TestTenant) =>
  (work: (tx: SqlRunner) => Promise<void>): Promise<void> =>
    withConn('migrator', at.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [at.tenantId]);
      await work(c);
      await c.query('commit');
    });

/** The audit rows and events about the proposal, in the order they were written. */
async function trailOf(id: string) {
  return getTenantDb(tenant.tenantId, 'admin').read(async (tx) => ({
    audit: await tx.query(
      `select action, object_kind, detail, actor_user_id, actor_staff_id, request_id
         from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and object_id = $2 order by id`,
      [tenant.tenantId, id],
    ),
    events: await tx.query(
      `select topic, payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and payload->>'proposalId' = $2 order by id`,
      [tenant.tenantId, id],
    ),
  }));
}

describe('a question', () => {
  it('is written as `asking` with its dollar and saved with its true cost', async () => {
    const subject = newSubject();
    const holder = newId();
    const held = (await home.begin(of(subject), holder, t0)) as Held;
    expect(held).toMatchObject({ holder, month: monthOf(t0) });
    expect(held.proposal).toMatchObject({
      kind: TENANT_KIND,
      subject,
      state: 'asking',
      holder,
      leaseUntil: later(PROPOSAL_LEASE_MS),
      askedAt: t0,
      at: t0,
      updatedAt: t0,
      costMicroUsd: DOLLAR,
      rev: 1,
    });
    expect(await rowOf(subject)).toEqual(held.proposal);
    expect(await monthUse(t0)).toMatchObject({
      costMicroUsd: DOLLAR,
      tenantsMicroUsd: DOLLAR,
      kinds: [{ kind: TENANT_KIND, scope: 'tenant', calls: 1 }],
    });

    const content = { words: 'new', list: [1, { b: 2 }] };
    const at = later(60_000);
    const done = await home.finish(held, written(content), at);
    expect(done).toEqual({
      ...held.proposal,
      state: 'written',
      sha256: proposalHash(content),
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
      rev: 2,
      updatedAt: at,
    });
    expect(await rowOf(subject)).toEqual(done);
    expect(await monthCost()).toBe(COST);
    // Its answer is saved once, also from another home of the tenant.
    for (const again of [home, homeOf(tenant)]) {
      expect(await again.finish(held, written(words()), at)).toBeNull();
    }
    expect(await rowOf(subject)).toEqual(done);
    expect(await monthCost()).toBe(COST);
  });

  it('beside an unanswered one is `taken`, and no dollar goes for it', async () => {
    const subject = newSubject();
    await begun(subject);
    expect(await home.begin(of(subject), newId(), t0)).toBe('taken');
    await rowOf(subject);
    expect(await monthCost()).toBe(DOLLAR);
    // The same subject of another tenant is another one.
    const theirs = homeOf(other);
    const holder = newId();
    expect(await theirs.begin(of(subject), holder, t0)).toMatchObject({ holder });
    expect((await rowOf(subject, theirs)).id).not.toBe((await rowOf(subject)).id);
  });

  it('two at once about one subject: one is asked', async () => {
    const subject = newSubject();
    const answers = await Promise.all([1, 2].map(() => home.begin(of(subject), newId(), t0)));
    expect(answers.filter((a) => a === 'taken')).toHaveLength(1);
    await rowOf(subject);
    expect(await monthCost()).toBe(DOLLAR);
  });

  it.each([
    ['off', { on: false }],
    ['amount_used', { monthMostMicroUsd: DOLLAR }],
  ] as const)('%s: no row is written at all', async (code, settings) => {
    const subject = newSubject();
    // Half of a month of one dollar is no dollar.
    const answer = await withSettings(settings, () => home.begin(of(subject), newId(), t0));
    expect(answer).toBe(code);
    expect(await home.of(TENANT_KIND, subject)).toEqual([]);
    expect(await monthCost()).toBe(0);
  });

  it('that was proposed before is `tried_before` and settled once', async () => {
    const subject = newSubject();
    const content = words();
    const first = await saved(written(content), subject);
    await home.move(first.id, first.rev, { state: 'declined' }, t0);
    const again = await saved(written(content), subject);
    expect(again).toMatchObject({
      state: 'refused',
      codes: ['tried_before'],
      sha256: null,
      versions: [{ key: 'a' }, { key: 'b', content }],
      costMicroUsd: COST,
      holder: null,
    });
    expect((await monthUse(t0)).kinds).toMatchObject([
      { calls: 2, costMicroUsd: 2 * COST, inputTokens: 2_000, outputTokens: 200 },
    ]);
  });

  it('whose answer the database cannot store is settled once and may be given up', async () => {
    const held = await begun();
    const error = await errorOf(home.finish(held, written({ words: 'nul \u0000' }), t0));
    expect(error).toMatchObject(refusal('invalid'));
    expect(await monthCost()).toBe(COST);
    const failed: Saved = { state: 'refused', codes: ['failed'], spent: SPENT };
    expect(await home.finish(held, failed, t0)).toMatchObject({
      state: 'refused',
      versions: null,
      costMicroUsd: COST,
    });
    expect(await monthCost()).toBe(COST);
  });

  it('two `finish` of one holder: one is saved and the money is settled once', async () => {
    const held = await begun();
    const answers = await Promise.all([1, 2].map(() => home.finish(held, written(words()), t0)));
    expect(answers.filter((a) => a === null)).toHaveLength(1);
    expect(await rowOf(held.proposal.subject)).toEqual(answers.find((a) => a !== null));
    expect(await monthCost()).toBe(COST);
  });

  it('of a tenant that was deleted meanwhile: its money is settled, nothing is written', async () => {
    const gone = await newTenant(TESTS);
    const there = homeOf(gone);
    const held = await begun(newSubject(), t0, there);
    await remove(gone.tenantId);
    expect(await there.finish(held, written(words()), t0)).toBeNull();
    expect(await there.finish(held, written(words()), t0)).toBeNull();
    expect(await monthCost()).toBe(COST);
    expect(
      await asTenantOwner(gone, 'select id from tenant.audit_log where tenant_id = $1::uuid', [
        gone.tenantId,
      ]),
    ).toEqual([]);
    expect(await proposalsOf(gone)).toEqual([]);
  });
});

describe('a holder that lost its lease', () => {
  it.each([
    ['is over', (held: Held) => held, PROPOSAL_LEASE_MS],
    ['is of another', (held: Held) => ({ ...held, holder: newId() }), 1],
  ])('because it %s: `finish` changes neither database', async (_why, by, after) => {
    const held = await begun();
    const month = await monthUse(t0);
    expect(await home.finish(by(held), written(words()), later(after))).toBeNull();
    expect(await rowOf(held.proposal.subject)).toEqual(held.proposal);
    expect(await monthUse(t0)).toEqual(month);
    // Closed as lost it stays so, whatever the time of the late answer says.
    const end = later(PROPOSAL_LEASE_MS);
    expect(await home.closeLost(later(PROPOSAL_LEASE_MS - 1))).toBe(0);
    expect(await home.closeLost(end)).toBe(1);
    const lost = await rowOf(held.proposal.subject);
    expect(lost).toEqual({
      ...held.proposal,
      state: 'refused',
      codes: ['lost'],
      holder: null,
      leaseUntil: null,
      rev: 2,
      updatedAt: end,
    });
    expect(await home.finish(held, written(words()), t0)).toBeNull();
    expect(await rowOf(held.proposal.subject)).toEqual(lost);
    expect(await monthUse(t0)).toEqual(month);
  });
});

describe('a process that is killed between the two databases', () => {
  /** It is closed as lost, rests, and the month stays as it is. */
  async function isLostFor(subject: string, cost: number): Promise<void> {
    expect(await rowOf(subject)).toMatchObject({ state: 'asking', askedAt: t0 });
    expect(await monthCost()).toBe(cost);
    const end = later(PROPOSAL_LEASE_MS);
    expect(await home.closeLost(end)).toBe(1);
    expect(await rowOf(subject)).toMatchObject({ state: 'refused', codes: ['lost'] });
    expect(mayAsk(await factsOf(home, TENANT_KIND, subject), end)).toBe('rests');
    expect(await home.lastAsked()).toEqual(t0);
    expect(await monthCost()).toBe(cost);
  }
  const input = (subject: string, more: object) => ({
    subject,
    holder: newId(),
    now: t0,
    tenantId: tenant.tenantId,
    ...more,
  });

  it('after `asking`, before the dollar: nothing is counted', async () => {
    const subject = newSubject();
    await killWhileItWaits(
      'store-child.ts',
      input(subject, { do: 'begin' }),
      (work) => db.transaction(work),
      [`platform.experiment_ai_settings where id = $1`, ['one']],
    );
    await isLostFor(subject, 0);
  }, 120_000);

  it('after `reserve`: one dollar is counted', async () => {
    const subject = newSubject();
    const child = startChild('store-child.ts', `tab4-${newId()}`, input(subject, { do: 'begin' }));
    await child.saved;
    await child.kill();
    await isLostFor(subject, DOLLAR);
  }, 120_000);

  it('after `settle`: the true cost is counted, and the answer is gone', async () => {
    const subject = newSubject();
    const held = await begun(subject);
    await killWhileItWaits(
      'store-child.ts',
      input(subject, { do: 'finish', held }),
      holdingAsOwner(tenant),
      [
        'tenant.experiment_proposals where tenant_id = $1::uuid and id = $2::uuid',
        [tenant.tenantId, held.proposal.id],
      ],
    );
    expect(await rowOf(subject)).toEqual(held.proposal);
    await isLostFor(subject, COST);
  }, 120_000);
});

describe('every write', () => {
  it('is one change with codes, ids and numbers only, by the system', async () => {
    const subject = newSubject();
    const row = await saved(written(words()), subject);
    const put = await home.move(row.id, row.rev, { codes: ['price_floor:EUR'] }, t0);
    const declined = await home.move(row.id, put?.rev ?? 0, { state: 'declined' }, t0);
    expect(declined).toMatchObject({ state: 'declined', rev: 4 });
    const steps = [
      ['asking', 'asking', []],
      ['written', 'written', []],
      ['changed', 'written', ['price_floor:EUR']],
      ['declined', 'declined', ['price_floor:EUR']],
    ] as const;
    expect(await trailOf(row.id)).toEqual({
      audit: steps.map(([what, state, codes], i) => ({
        action: `experiments.proposal_${what}`,
        object_kind: 'experiment_proposal',
        detail: { kind: TENANT_KIND, state, codes, testId: null, rev: i + 1 },
        actor_user_id: null,
        actor_staff_id: null,
        request_id: 'experiments.propose',
      })),
      events: steps.map(([what, state], i) => ({
        topic: `experiments.proposal_${what}`,
        payload: { proposalId: row.id, state, rev: i + 1 },
      })),
    });
  });

  it('is of the actor who was handed on, and never of a person of the tenant', async () => {
    const row = await saved(written(words()));
    const tenantDb = getTenantDb(tenant.tenantId, 'admin');
    const staff: Actor = { userId: null, staffId: newId(), requestId: 'a-request' };
    const person: Actor = { userId: newId(), staffId: null, requestId: 'a-request' };
    const refused = tenantHome(tenantDb, person).move(row.id, row.rev, { state: 'declined' }, t0);
    expect(await errorOf(refused)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await home.get(row.id)).toEqual(row);
    await tenantHome(tenantDb, staff).move(row.id, row.rev, { state: 'declined' }, t0);
    expect((await trailOf(row.id)).audit.at(-1)).toMatchObject({
      actor_user_id: null,
      actor_staff_id: staff.staffId,
      request_id: 'a-request',
    });
  });

  it('that changes nothing leaves no trace', async () => {
    const row = await saved(written(words()));
    const trail = await trailOf(row.id);
    for (const [id, rev] of [
      [row.id, row.rev + 1],
      [newId(), row.rev],
      ['no id', row.rev],
    ] as const) {
      expect(await home.move(id, rev, { state: 'declined' }, t0)).toBeNull();
    }
    expect(await homeOf(other).move(row.id, row.rev, { state: 'declined' }, t0)).toBeNull();
    const wrong = home.move(row.id, row.rev, { state: 'asking' }, t0);
    expect(await errorOf(wrong)).toMatchObject(refusal('wrong_state'));
    expect(await home.get(row.id)).toEqual(row);
    expect(await trailOf(row.id)).toEqual(trail);
  });
});

describe('what a tenant does not have', () => {
  it('a kind of the platform is refused', async () => {
    const platform = { kind: KIND, subject: newSubject() };
    expect(await errorOf(home.begin(platform, newId(), t0))).toMatchObject(refusal('wrong_home'));
    const held = await begun();
    const swapped = { ...held, proposal: { ...held.proposal, kind: KIND } };
    const finish = home.finish(swapped, written(words()), t0);
    expect(await errorOf(finish)).toMatchObject(refusal('wrong_home'));
    expect(await monthCost()).toBe(DOLLAR);
  });

  it('no `due` rows, and no transaction of a caller', async () => {
    expect(await home.nextDue()).toBeNull();
    expect(await home.chosenOn('2005-01-03')).toBe(0);
    const row = await saved(written(words()));
    const calls = [
      home.addDue([of(newSubject())], t0),
      home.dropDue(row.id),
      db.transaction((tx) => home.move(row.id, row.rev, { state: 'declined' }, t0, tx)),
    ];
    for (const call of calls) expect(await errorOf(call)).toBeInstanceOf(ExperimentError);
    expect(await home.get(row.id)).toEqual(row);
  });
});

describe('what is read', () => {
  it('is of this tenant only', async () => {
    const nobody = homeOf(await newTenant(TESTS));
    const subject = newSubject();
    const row = await saved(written(words()), subject);
    const end = later(30 * DAY_MS);
    await plantTest(tenant, {
      kind: TENANT_KIND,
      subject,
      ...endedAt(t0.toISOString()),
      outcome: 'returned',
    });
    const inUse = { words: 'in use' };
    const read = async (at: typeof home) => ({
      get: (await at.get(row.id)) !== null,
      toEnter: (await at.toEnter(end, 100)).some((r) => r.id === row.id),
      expired: (await at.expired(end, 100)).some((r) => r.id === row.id),
      of: (await at.of(TENANT_KIND, subject)).length,
      lastAsked: await at.lastAsked(),
      testsOf: await at.testsOf(TENANT_KIND, subject),
      // The version in use, version b of the test and the one that was proposed.
      tried: (await at.versionsTried(TENANT_KIND, subject, inUse)).length,
    });
    expect(await read(home)).toEqual({
      get: true,
      toEnter: true,
      expired: true,
      of: 1,
      lastAsked: t0,
      testsOf: { open: false, returnedAt: t0 },
      tried: 3,
    });
    expect(await read(nobody)).toEqual({
      get: false,
      toEnter: false,
      expired: false,
      of: 0,
      lastAsked: null,
      testsOf: { open: false, returnedAt: null },
      tried: 1,
    });
    await begun(subject + 1);
    expect(await nobody.closeLost(end)).toBe(0);
  });
});

describe('a tenant that may not be asked anything new', () => {
  it('has its lost question closed and what was written handed on', async () => {
    const asleep = await newTenant(TESTS);
    const there = homeOf(asleep);
    const key = tenantKind();
    try {
      const yesterday = later(-DAY_MS);
      const held = await there.begin({ kind: key, subject: 'lost' }, newId(), yesterday);
      expect(held).toMatchObject({ proposal: { state: 'asking' } });
      const next = (await there.begin({ kind: key, subject: 'done' }, newId(), yesterday)) as Held;
      const done = await there.finish(next, written(words()), yesterday);
      const month = await monthUse(yesterday);
      const entered = vi.fn(async () => {});
      vi.spyOn(console, 'log').mockImplementation(() => {});
      for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL']) vi.stubEnv(name, '');
      expect(modelHooks.languageModel).toBeNull();
      const cursorPrefix = `tab4-tenant-store-${newId()}`;
      const result = await withSettings({ monthMostMicroUsd: 0 }, () =>
        runProposalTick({
          clock: async () => t0,
          cursorPrefix,
          tenantIds: [asleep.tenantId],
          afterWritten: entered,
        }),
      );
      expect(result).toMatchObject({ lost: 1, entered: 1, failed: 0, asked: null });
      expect(entered.mock.calls).toEqual([
        [expect.objectContaining({ scope: 'tenant' }), done?.id, t0],
      ]);
      expect(await there.of(key, 'lost')).toMatchObject([{ state: 'refused', codes: ['lost'] }]);
      expect(await there.of(key, 's')).toEqual([]);
      expect(await monthUse(yesterday)).toEqual(month);
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.job_cursors where name like $1', [`${cursorPrefix}%`]),
      );
    } finally {
      removeKinds();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });
});

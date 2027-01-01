// TS9BS10: stored totals on the real request path (docs/design/part-32.md 2.4, 2.12, track TS9B),
// with signed-in members. `records.totals` of a tenant with `totals.rollups` answers from stored
// totals with `computedAt`, a preview of a holder of a `config.*` grant says why it did not, and a
// job's store never does. A publish and a new role assignment change the next answer at once: what
// decides is the policy of the request, never what a stored row was built with.
//
// The live answer of a member is that of the store `accessFor` builds for them without
// `fromRequest`, as a job does. The totals memory is this file's own, to see what it keeps.
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createTotalsMemory, type RecordTypeDef, type TotalsResult } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rollupsOf } from '../../../records/src/store/rollup/directory.ts';
import { setRollupState } from '../../../records/src/store/rollup/index.ts';
import {
  buildAll,
  definition,
  horizonPast,
  inChange,
  runPass,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { accessFor, setTotalsMemoryForTests } from '../../src/context.ts';
import { convertedTotals } from '../../src/money/convert-totals.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const actor = { userId: null, staffId: null, requestId: 'totals-request-test' };
const DAY = '2026-03-04';
const PREVIEW = { 'x-config-preview': '1' };
const LIVE_PREVIEW = { 'x-config-preview': 'live' };
const FEATURES = ['core', 'builder', 'changes.feed', 'money.currencies', 'totals.rollups'];

/** Stored: by stage, with both measured fields. */
const COUNT_SUM = {
  typeId: DEAL,
  measures: [{ fn: 'count' }, { fn: 'sum', field: PROBABILITY }],
};
/** Not stored: the owner is no dimension, so the advice is `group`. */
const BY_OWNER = { ...COUNT_SUM, groupBy: { field: 'ownerId' } };

// ---------- roles of the tenant, each for one test ----------

const roleObject = (id: string, key: string, deal: unknown, grants: object = {}) => ({
  id,
  kind: 'role' as const,
  key,
  rev: 1,
  body: { name: { en: key }, grants, rules: { [DEAL]: deal } },
});
const READ_ALL = { read: { allow: true } };
const READ_LEADS = {
  read: {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
  },
};
const READER = newId();
const NARROW = newId();
const PUBLISHED = newId();
const HIDER = newId();
const EDITOR = newId();
const EXTRA = [
  roleObject(READER, 'x_reader', READ_ALL),
  roleObject(NARROW, 'x_narrow', READ_LEADS),
  roleObject(PUBLISHED, 'x_published', READ_ALL),
  roleObject(HIDER, 'x_hider', READ_ALL),
  roleObject(EDITOR, 'x_editor', READ_ALL, { 'config.edit.pages': true }),
];

// ---------- the tenants ----------

/** How often the totals memory was asked and computed, for `field-hidden-published`. */
let asked = 0;
let computed = 0;
const inner = createTotalsMemory();

let w: Workspace;
let plain: Workspace;
let app: ReturnType<typeof testApp>;

async function call(
  ws: Workspace,
  m: Member,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: unknown }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}

async function ok<T>(res: Promise<{ status: number; data: unknown }>): Promise<T> {
  const r = await res;
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data as T;
}

const totalsAs = (
  m: Member,
  input: unknown,
  headers: Record<string, string> = {},
  ws: Workspace = w,
) => ok<TotalsResult>(call(ws, m, 'records.totals', input, headers));

/** The store of `m` as a job builds it: the same access, never a stored total. */
const jobStoreOf = async (ws: Workspace, m: Member) =>
  (
    await accessFor({
      tenantId: ws.tenantId,
      user: { id: m.userId },
      features: FEATURES,
      db: ws.db,
      actor: { userId: m.userId, staffId: null, requestId: 'totals-request-job' },
    })
  ).store;

/** What `m` reads live. */
const liveAs = async (m: Member, input: typeof COUNT_SUM): Promise<TotalsResult> =>
  (await jobStoreOf(w, m)).totals(input as never);

const countIn = (result: TotalsResult): number => result.groups[0]?.values[0] as number;

async function createDeal(ws: Workspace, stage: string, probability: number, currency = 'EUR') {
  await ok(
    call(ws, ws.members.admin, 'records.create', {
      typeId: DEAL,
      values: {
        [NAME]: `stored ${newId()}`,
        [STAGE]: stage,
        [PROBABILITY]: probability,
        [AMOUNT]: { amount: probability * 1000, currency },
      },
    }),
  );
}

async function dealType(ws: Workspace): Promise<RecordTypeDef> {
  const access = await accessFor({
    tenantId: ws.tenantId,
    user: { id: ws.members.admin.userId },
    features: FEATURES,
    db: ws.db,
    actor,
  });
  const type = access.schema.types.find((t) => t.id === DEAL);
  if (!type) throw new Error('no deal type');
  return type;
}

/** The one rollup of the deals of `ws`, by its id. */
const rollups = new Map<string, { id: string; type: RecordTypeDef }>();

async function buildRollup(ws: Workspace): Promise<void> {
  const type = await dealType(ws);
  const id = await startRollup(
    ws.db,
    definition(type, { dims: [STAGE], measures: [AMOUNT, PROBABILITY] }),
  );
  await buildAll(ws.db, id, type);
  rollups.set(ws.tenantId, { id, type });
  await synced(ws);
}

/**
 * A pass that leaves nothing pending: it begins once the transactions of the other test files that
 * were open at the last change have ended, for changes above the horizon are read again by the next
 * pass. A stored total is then at most 120 s old, so it answers.
 */
async function synced(ws: Workspace): Promise<void> {
  const rollup = rollups.get(ws.tenantId);
  if (!rollup) throw new Error('no rollup');
  await horizonPast(ws.db);
  await runPass(ws.db, rollup.id, rollup.type);
  const known = await ws.db.read((tx) => rollupsOf(tx, rollup.type.id));
  expect(known.rollups[0]?.pending).toBe(false);
}

/** The mover holds exactly this role. */
const hold = (role: string) => setUserRoles(w.db, actor, w.mover.userId, [role]);

/** The admin changes one of the tenant's roles in a draft and publishes it. */
async function publishRole(id: string, deal: unknown): Promise<void> {
  const admin = w.members.admin;
  const role = EXTRA.find((r) => r.id === id);
  if (!role) throw new Error('no such role');
  const before = await ok<{ configVersion: number }>(call(w, admin, 'me.get'));
  const opened = await ok<{ draft: { rev: number } | null }>(call(w, admin, 'builder.draftGet'));
  const view = await ok<{ baseVersion: number; rev: number }>(
    call(w, admin, 'builder.draftApply', {
      expectedRev: opened.draft?.rev ?? 0,
      ops: [{ op: 'update', id, body: { ...role.body, rules: { [DEAL]: deal } } }],
    }),
  );
  await ok(
    call(w, admin, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev }),
  );
  const after = await ok<{ configVersion: number }>(call(w, admin, 'me.get'));
  expect(after.configVersion).toBeGreaterThan(before.configVersion);
}

async function workspace(features: Record<string, boolean>): Promise<Workspace> {
  // The role `limited` of the seeded workspace stays; the extra roles stand beside it.
  const ws = await crmWorkspace('standard', EXTRA);
  await overrideFeatures(ws.tenantId, features);
  return ws;
}

beforeAll(async () => {
  setTotalsMemoryForTests({
    read: (key, head) => inner.read(key, head),
    write: (key, head, result) => inner.write(key, head, result),
    run: (key, head, compute) => {
      asked += 1;
      return inner.run(key, head, () => {
        computed += 1;
        return compute();
      });
    },
    forget: (prefix) => inner.forget(prefix),
    clear: () => inner.clear(),
    get size() {
      return inner.size;
    },
  });
  const on = {
    builder: true,
    'builder.role_preview': true,
    'changes.feed': true,
    'money.currencies': true,
  };
  w = await workspace({ ...on, 'totals.rollups': true });
  plain = await workspace(on);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  for (const ws of [w, plain]) {
    await createDeal(ws, 'lead', 10);
    await createDeal(ws, 'lead', 20, 'USD');
    await createDeal(ws, 'won', 30);
    await createDeal(ws, 'won', 40, 'USD');
    await createDeal(ws, 'lost', 50);
    await buildRollup(ws);
  }
}, 240_000);

afterAll(() => {
  setTotalsMemoryForTests(null);
});

describe('records.totals and stored totals, through sessions', () => {
  it('served: a signed-in member of a tenant with the key gets the stored total and its time', async () => {
    await synced(w);
    const began = Date.now();
    const got = await totalsAs(w.members.admin, COUNT_SUM);
    expect(got.computedAt).toBeDefined();
    expect(Date.parse(got.computedAt as string)).toBeGreaterThan(began - 120_000);
    expect(got).not.toHaveProperty('advice');
    const live = await liveAs(w.members.admin, COUNT_SUM);
    expect(got.groups).toEqual(live.groups);
    expect(countIn(got)).toBe(5);
  }, 90_000);

  it('key-off: a tenant without the key has built rollups and gets the live answer, without computedAt or advice', async () => {
    const admin = plain.members.admin;
    const known = await plain.db.read((tx) => rollupsOf(tx, DEAL));
    expect(known.rollups).toHaveLength(1);
    // A deal the stored rows do not hold yet: a stored answer would still say 5.
    await createDeal(plain, 'lead', 60);
    for (const headers of [{}, PREVIEW]) {
      for (const query of [COUNT_SUM, BY_OWNER]) {
        const got = await totalsAs(admin, query, headers, plain);
        expect(got).not.toHaveProperty('computedAt');
        expect(got).not.toHaveProperty('advice');
      }
      expect(countIn(await totalsAs(admin, COUNT_SUM, headers, plain))).toBe(6);
    }
  });

  it('preview-advice: a preview by a holder of a config grant says why a total is computed on the records', async () => {
    await synced(w);
    await hold(EDITOR);
    for (const m of [w.members.admin, w.mover]) {
      for (const headers of [PREVIEW, LIVE_PREVIEW]) {
        const got = await totalsAs(m, BY_OWNER, headers);
        expect(got.advice).toEqual({ reason: 'group' });
        expect(got).not.toHaveProperty('computedAt');
        // What the stored rows answer is answered from them in the preview too, without advice.
        const stored = await totalsAs(m, COUNT_SUM, headers);
        expect(stored.computedAt).toBeDefined();
        expect(stored).not.toHaveProperty('advice');
      }
    }
  }, 90_000);

  it('preview-as-roles: a stored total in a preview as a role holds only what that role may read', async () => {
    const admin = w.members.admin;
    await synced(w);
    const asRole = (role: string) => ({ ...PREVIEW, 'x-config-preview-roles': role });
    const all = await totalsAs(admin, COUNT_SUM, asRole(READER));
    expect(all.computedAt).toBeDefined();
    expect(countIn(all)).toBe(5);
    const narrow = await totalsAs(admin, COUNT_SUM, asRole(NARROW));
    expect(narrow.computedAt).toBeDefined();
    expect(narrow.groups).toEqual([{ key: null, values: [2, 30] }]);
    // What is not stored is computed on the records, under the same narrowed rule.
    const byOwner = await totalsAs(admin, BY_OWNER, asRole(NARROW));
    expect(byOwner.advice).toEqual({ reason: 'group' });
    expect(byOwner.groups.map((g) => g.values)).toEqual([[2, 30]]);
  }, 90_000);

  it('no-advice: the preview header of a member without a grant, and a normal request of a grant holder, get none', async () => {
    await synced(w);
    for (const headers of [PREVIEW, LIVE_PREVIEW]) {
      for (const m of [w.members.sales, w.members.viewer]) {
        const got = await totalsAs(m, { typeId: DEAL, measures: [{ fn: 'count' }] }, headers);
        expect(got).not.toHaveProperty('advice');
        const grouped = await totalsAs(
          m,
          { typeId: DEAL, measures: [{ fn: 'count' }], groupBy: { field: 'ownerId' } },
          headers,
        );
        expect(grouped).not.toHaveProperty('advice');
        expect(grouped).not.toHaveProperty('computedAt');
      }
    }
    const normal = await totalsAs(w.members.admin, BY_OWNER);
    expect(normal).not.toHaveProperty('advice');
    expect(normal).not.toHaveProperty('computedAt');
  }, 90_000);

  it("role-published: after a publish that narrows a role's read rule, and after another role is assigned, the next answer is the live one under the new rule", async () => {
    const mover = w.mover;
    const stored = async () => {
      const got = await totalsAs(mover, COUNT_SUM);
      expect(got.computedAt).toBeDefined();
      return got;
    };
    // The assignment changes.
    await synced(w);
    await hold(READER);
    expect(countIn(await stored())).toBe(5);
    await hold(NARROW);
    const assigned = await totalsAs(mover, COUNT_SUM);
    expect(assigned.groups).toEqual((await liveAs(mover, COUNT_SUM)).groups);
    expect(countIn(assigned)).toBe(2);
    // The role itself changes: published, the rollup is as it was built before.
    await hold(PUBLISHED);
    expect(countIn(await stored())).toBe(5);
    await publishRole(PUBLISHED, READ_LEADS);
    const published = await totalsAs(mover, COUNT_SUM);
    expect(published.groups).toEqual((await liveAs(mover, COUNT_SUM)).groups);
    expect(countIn(published)).toBe(2);
  }, 90_000);

  it('field-hidden-published: after a publish that hides the measured field the same request is refused, also for a total kept in the totals memory', async () => {
    const mover = w.mover;
    await synced(w);
    await hold(HIDER);
    expect((await totalsAs(mover, COUNT_SUM)).computedAt).toBeDefined();
    // Not stored, so computed on the records and kept: the second request computes nothing.
    await totalsAs(mover, BY_OWNER);
    const [askedBefore, computedBefore] = [asked, computed];
    const kept = await totalsAs(mover, BY_OWNER);
    expect([asked, computed]).toEqual([askedBefore + 1, computedBefore]);
    expect(kept).not.toHaveProperty('computedAt');

    await publishRole(HIDER, { ...READ_ALL, fields: { [PROBABILITY]: 'hidden' } });
    for (const query of [COUNT_SUM, BY_OWNER]) {
      const refused = await call(w, mover, 'records.totals', query);
      expect(refused.status, JSON.stringify(refused.data)).toBe(422);
      expect(JSON.stringify(refused.data)).toContain('unknown_field');
    }
  }, 90_000);

  it('convert-passes: a converted total keeps computedAt and equals the converted live total, and keeps advice', async () => {
    const admin = w.members.admin;
    await setRate(
      { db: w.db, actor, tenant: { id: w.tenantId, name: 'totals' }, limits: {} },
      { rateType: 'mid', base: 'USD', quote: 'EUR', day: DAY, rate: '0.5' },
    );
    const convert = { currency: 'EUR', day: DAY, rateType: 'mid' };
    const query = {
      typeId: DEAL,
      groupBy: { field: STAGE },
      measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }, { fn: 'avg', field: AMOUNT }],
    };
    await synced(w);
    const stored = await ok<TotalsResult & { conversion: unknown }>(
      call(w, admin, 'records.totals', { ...query, convert }),
    );
    expect(stored.computedAt).toBeDefined();
    const live = await convertedTotals(
      {
        tenant: { id: w.tenantId },
        db: w.db,
        features: FEATURES,
        store: await jobStoreOf(w, admin),
      },
      { ...query, convert } as never,
    );
    expect(live).not.toHaveProperty('computedAt');
    expect(stored.groups).toEqual(live.groups);
    expect(stored.conversion).toEqual(live.conversion);
    // 10 and 20 (USD, at 0.5) thousand minor units of the two leads, as one amount.
    const lead = stored.groups.find((g) => g.key === 'lead');
    expect(lead?.values[1]).toEqual([{ currency: 'EUR', amount: 20_000 }]);

    const advised = await totalsAs(
      admin,
      { ...query, groupBy: { field: 'ownerId' }, convert },
      PREVIEW,
    );
    expect(advised.advice).toEqual({ reason: 'group' });
    expect(advised).not.toHaveProperty('computedAt');
  }, 90_000);

  it('convert-two-keys: a converted total by two keys is stored and equals the converted live answer', async () => {
    const admin = w.members.admin;
    await setRate(
      { db: w.db, actor, tenant: { id: w.tenantId, name: 'totals' }, limits: {} },
      { rateType: 'mid', base: 'USD', quote: 'EUR', day: DAY, rate: '0.5' },
    );
    const query = {
      typeId: DEAL,
      groupBy: { field: STAGE },
      thenBy: { field: 'createdAt', period: 'year' },
      measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }, { fn: 'avg', field: AMOUNT }],
      convert: { currency: 'EUR', day: DAY, rateType: 'mid' },
    };
    // Only a rollup by the time of creation holds both keys; it is this test's own.
    const type = await dealType(w);
    const byTime = definition(type, {
      dateField: 'createdAt',
      grain: 'hour',
      dims: [STAGE],
      measures: [AMOUNT],
    });
    const id = await startRollup(w.db, byTime);
    try {
      await buildAll(w.db, id, type);
      await runPass(w.db, id, type);
      const stored = await ok<TotalsResult & { conversion: unknown }>(
        call(w, admin, 'records.totals', query),
      );
      expect(stored.computedAt).toBeDefined();
      const live = await convertedTotals(
        {
          tenant: { id: w.tenantId },
          db: w.db,
          features: FEATURES,
          store: await jobStoreOf(w, admin),
        },
        query as never,
      );
      expect(live).not.toHaveProperty('computedAt');
      expect(stored.groups).toEqual(live.groups);
      expect(stored.conversion).toEqual(live.conversion);
      expect(stored.groups.map((g) => g.key).sort()).toEqual(['lead', 'lost', 'won']);
      for (const g of stored.groups) expect(g.key2).toMatch(/^\d{4}-01-01$/);
      // 10 and 20 (USD, at 0.5) thousand minor units of the two leads, as one amount.
      expect(stored.groups.find((g) => g.key === 'lead')?.values).toEqual([
        2,
        [{ currency: 'EUR', amount: 20_000 }],
        [{ currency: 'EUR', amount: 10_000 }],
      ]);
    } finally {
      await inChange(w.db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    }
  }, 60_000);

  it("jobs-live: the store a job builds for a member answers live, where the member's request is stored", async () => {
    const admin = w.members.admin;
    await synced(w);
    const recipient = await recipientAccess(w.db, w.tenantId, admin.userId, 'totals-request-job');
    expect(recipient).not.toBeNull();
    const job = await recipient?.store.totals(COUNT_SUM as never);
    expect(job).not.toHaveProperty('computedAt');
    expect(job).not.toHaveProperty('advice');
    const request = await totalsAs(admin, COUNT_SUM);
    expect(request.computedAt).toBeDefined();
    expect(job?.groups).toEqual(request.groups);
  }, 90_000);
});

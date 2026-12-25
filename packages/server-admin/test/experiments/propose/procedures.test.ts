// `experiments.proposals.*` and `experiments.ai.*` of the staff API (TAB4S07a), as the staff process
// serves them: the role `admin` for every connection that names none. The rows are shared by the
// whole database, so the file holds the lock of track TAB4; its proposals are of 2012.
import { type AdminMeta, adminContract, contractToJson } from '@erp/api-contract-admin';
import { AUDIT_LOG_SOURCE, authDb, getTenantDb, setDbRole, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { asTenantOwner } from '../../../../server/test/experiments/planted-tests.ts';
import {
  type Change,
  type Proposal,
  type ProposalHome,
  type ProposalState,
  proposalClock,
} from '../../../src/experiments/propose/home.ts';
import { monthOf } from '../../../src/experiments/propose/money.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { createPlatformTest, readPlatformTest } from '../../../src/experiments/store.ts';
import { adminTestApp, staffApp } from '../../../src/testing.ts';
import { deleteTests } from '../platform-home.ts';
import { testInput } from '../stories/input.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { COST, IN_USE, KIND, SPENT, TENANT_KIND, useStoreKinds, written } from './store-kinds.ts';
import { homeOf, newTenant, removeTenants, TESTS } from './tenant-support.ts';

/** The record of a look: what is done just before it is written; a throw stands for its failure. */
const look = vi.hoisted(() => ({ calls: 0, before: async () => {} }));
vi.mock('../../../src/experiments/staff-read.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/experiments/staff-read.ts')>();
  return {
    ...real,
    noteStaffRead: async (...args: Parameters<typeof real.noteStaffRead>) => {
      look.calls += 1;
      await look.before();
      return real.noteStaffRead(...args);
    },
  };
});

type Json = Record<string, unknown>;
type Page = { rows: Json[]; nextCursor: string | null };
type Where = 'platform' | 'tenant';
const RUN = newId().replaceAll('-', '');
/** Stands in every version and every reason. */
const MARK = `mark${RUN}`;
const T0 = new Date('2012-02-03T12:00:00.000Z');
const LIST = 'proposals.list';
const DECIDE = 'proposals.decide';

const sessionOf = (roleKey: string, staffId = newId()) => ({
  staffId,
  roleKey,
  secondFactor: true as const,
});
const staffId = newId();
const owner = adminTestApp({ session: sessionOf('owner', staffId), reportError: () => {} });
type App = typeof owner;

async function ok<T = Json>(procedure: string, input?: unknown, app: App = owner): Promise<T> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
/** What a refusal says: its code, then its reason or its issues as `path code`. */
async function refused(procedure: string, input?: unknown, app: App = owner): Promise<string[]> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure} was not refused`).toBeGreaterThanOrEqual(400);
  const { code, data: more } = data as {
    code: string;
    data?: { reason?: string; issues?: { path: string; code: string }[] };
  };
  return [
    code,
    ...(more?.reason ? [more.reason] : []),
    ...(more?.issues ?? []).map((i) => `${i.path} ${i.code}`),
  ];
}

const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));
const staffAudit = (id: string) =>
  sql<{ action: string; target: string; detail: Json }>(
    `select action, target, detail from platform.staff_audit
      where staff_id = $1::uuid and action <> 'experiments.staff_read' order by id`,
    [id],
  );
/** What the tenant's own log says of a staff member, in the order it was written. */
const tenantLog = (tenantId: string, id: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<Json>(
      `select action, object_id, detail from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and actor_staff_id = $2::uuid order by at, id`,
      [tenantId, id],
    ),
  );
const settingsRow = async () =>
  (await sql(`select * from platform.experiment_ai_settings where id = 'one'`))[0];

let release: (() => Promise<void>) | undefined;
let undoKinds: (() => void) | undefined;
let mine: TestTenant;
let other: TestTenant;
/** The owner of a workspace, signed in there. */
let person: { tenantId: string; host: string; cookie: string };
const tests: string[] = [];
beforeAll(async () => {
  undoKinds = useStoreKinds();
  release = await holdAiSettings();
  mine = await newTenant(TESTS);
  // A tenant without the feature: what was proposed to it is still read and declined.
  other = await newTenant();
  const name = `prop${RUN.slice(-10)}`;
  const email = `${name}@example.test`;
  const seeded = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
  const { cookie } = await signInAs(email, seeded.host);
  person = { tenantId: seeded.tenantId, host: seeded.host, cookie };
  setDbRole('admin');
}, 600_000);
afterEach(() => {
  look.calls = 0;
  look.before = async () => {};
});
afterAll(async () => {
  setDbRole('client');
  await deleteTests(tests);
  await removeTenants();
  await release?.();
  undoKinds?.();
});

const kindOf = (where: Where) => (where === 'platform' ? KIND : TENANT_KIND);
const homeAt = (where: Where): ProposalHome =>
  where === 'platform' ? platformHome() : homeOf(mine);
/** What names the home in every input. */
const at = (where: Where) => (where === 'platform' ? {} : { tenantId: mine.tenantId });

/** An answered proposal in `state`, with the mark in its version and its reason. */
async function proposal(
  where: Where,
  state: ProposalState = 'written',
  over: Change = {},
  now = T0,
): Promise<Proposal> {
  const home = homeAt(where);
  const subject = { kind: kindOf(where), subject: `s-${newId()}` };
  if (where === 'platform') await home.addDue([subject], now);
  const held = await home.begin(subject, newId(), now);
  if (typeof held === 'string') throw new Error(held);
  if (state === 'asking') return held.proposal;
  const saved = written({ words: `${MARK} ${newId()}` }, { reason: `Because ${MARK}` });
  const row = await home.finish(held, saved, now);
  if (!row || state === 'written') return row as Proposal;
  const draft = state === 'waits' || state === 'started' ? { testId: newId(), testRev: 1 } : {};
  return (await home.move(row.id, row.rev, { state, ...draft, ...over }, now)) as Proposal;
}
const stored = (where: Where, id: string) => homeAt(where).get(id) as Promise<Proposal>;
const decline = (where: Where, { id, rev }: { id: string; rev: number }) => ({
  proposalId: id,
  ...at(where),
  rev,
  decision: 'decline',
});

describe.each(['platform', 'tenant'] as const)('the proposals of the home %s', (where) => {
  it('are listed whole, by kind and state, and never those of another home', async () => {
    const row = await proposal(where, 'waits', {
      codes: ['price_floor:EUR'],
      forecast: { days: 12 },
      amounts: { priceMinor: 900 },
    });
    const elsewhere = await proposal(where === 'platform' ? 'tenant' : 'platform');
    const page = await ok<Page>(LIST, { ...at(where), state: 'waits', kind: kindOf(where) });
    expect(page.rows.find((r) => r.id === row.id)).toEqual({
      scope: where,
      id: row.id,
      kind: kindOf(where),
      subject: row.subject,
      state: 'waits',
      versions: [
        { key: 'a', ...IN_USE, droppedAt: null, dropCode: null },
        {
          key: 'b',
          ref: null,
          content: { words: expect.stringContaining(MARK) },
          droppedAt: null,
          dropCode: null,
        },
      ],
      reason: `Because ${MARK}`,
      codes: ['price_floor:EUR'],
      forecast: { days: 12 },
      amounts: { priceMinor: 900 },
      testId: row.testId,
      testRev: 1,
      waitsSince: T0.toISOString(),
      model: SPENT.model,
      costMicroUsd: COST,
      at: T0.toISOString(),
      rev: row.rev,
    });
    expect(new Set(page.rows.map((r) => r.state))).toEqual(new Set(['waits']));
    const all = await ok<Page>(LIST, at(where));
    expect(all.rows.map((r) => r.id)).toContain(row.id);
    expect(all.rows.map((r) => r.id)).not.toContain(elsewhere.id);
    expect(new Set(all.rows.map((r) => r.scope))).toEqual(new Set([where]));
    expect(await ok(LIST, { ...at(where), kind: 'nobody' })).toEqual({
      rows: [],
      nextCursor: null,
    });
    // One that is still asked has nothing to show yet.
    const asked = await proposal(where, 'asking');
    const [open] = (await ok<Page>(LIST, { ...at(where), state: 'asking', limit: 1 })).rows;
    expect(open).toMatchObject({ id: asked.id, versions: null, reason: null, model: null });
  });

  it('are paged by id: 120 rows, some of one millisecond, some changed in between, each once', async () => {
    const kind = `page.k${RUN}.${where}`;
    const ids = Array.from({ length: 120 }, () => newId());
    // The first 12 hex digits of an id are its millisecond.
    expect(new Set(ids.map((id) => id.slice(0, 13))).size).toBeLessThan(120);
    const version = { ...IN_USE, droppedAt: null, dropCode: null };
    const versions = JSON.stringify([
      { key: 'a', ...version },
      { key: 'b', ...version },
    ]);
    // By their place in `ids`, after each page: one already shown and two or one still to come.
    const changes = [[110, 60, 10], [100, 20], []];
    const values = `kind, subject, state, asked_at, sha256, versions)
       select ID, $2, 's-' || n, case when n % 10 = 0 then 'written' else 'refused' end, now(),
              encode(sha256(id::text::bytea), 'hex'), $3::text::jsonb
         from unnest($1::uuid[]) with ordinality as new (id, n)`;
    const params = [ids, kind, versions];
    if (where === 'platform') {
      await sql(
        `insert into platform.experiment_proposals (id, ${values.replace('ID', 'id')}`,
        params,
      );
    } else {
      await asTenantOwner(
        mine,
        `insert into tenant.experiment_proposals (tenant_id, id, ${values.replace('ID', '$4::uuid, id')}`,
        [...params, mine.tenantId],
      );
    }
    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await ok(LIST, { ...at(where), kind, ...(cursor ? { cursor } : {}) });
      seen.push(...page.rows.map((r) => r.id as string));
      sizes.push(page.rows.length);
      cursor = page.nextCursor;
      for (const n of changes[sizes.length - 1] ?? []) {
        const { id, rev, state } = await stored(where, ids[n - 1] as string);
        expect(state).toBe('written');
        await ok(DECIDE, decline(where, { id, rev }));
      }
    } while (cursor !== null);
    expect(sizes).toEqual([50, 50, 20]);
    expect(seen).toEqual([...ids].sort().reverse());
    const page = await ok<Page>(LIST, { ...at(where), kind, state: 'declined' });
    expect(page.rows.map((r) => r.id)).toEqual([110, 100, 60, 20, 10].map((n) => ids[n - 1]));

    // At most 50 a page, and a cursor is good for its own list alone.
    expect((await owner.call(`experiments.${LIST}`, { ...at(where), limit: 51 })).status).toBe(400);
    const { nextCursor } = await ok<Page>(LIST, { ...at(where), kind, limit: 1 });
    const strange = where === 'platform' ? { tenantId: mine.tenantId } : {};
    look.calls = 0;
    const wrong = ['VALIDATION', 'cursor invalid_cursor'];
    expect(await refused(LIST, { ...strange, cursor: nextCursor })).toEqual(wrong);
    expect(await refused('list', { ...at(where), cursor: nextCursor })).toEqual(wrong);
    for (const bad of ['', 'x', Buffer.from('{"i":"x"}').toString('base64url')]) {
      expect(await refused(LIST, { ...at(where), cursor: bad })).toEqual(wrong);
    }
    expect(look.calls).toBe(0);
  }, 30_000);

  it('are declined while written, too few or waiting, by the staff member', async () => {
    const me = newId();
    const app = adminTestApp({ session: sessionOf('owner', me) });
    const rows = [
      await proposal(where),
      await proposal(where, 'too_few', { codes: ['too_few'] }),
      await proposal(where, 'waits'),
    ];
    for (const row of rows) {
      const upper = { ...row, id: row.id.toUpperCase() };
      expect(await ok(DECIDE, decline(where, upper), app)).toEqual({ rev: row.rev + 1 });
      expect(await stored(where, row.id)).toMatchObject({
        state: 'declined',
        decidedBy: me,
        codes: row.codes,
        testId: row.testId,
        waitsSince: null,
        rev: row.rev + 1,
      });
    }
    const audited = await staffAudit(me);
    expect(audited).toEqual(
      rows.map(({ id, rev }) => ({
        action: 'experiments.proposals.decide',
        target: where === 'platform' ? `experiment_proposal:${id}` : `tenant:${mine.tenantId}`,
        detail: {
          input: { ...decline(where, { id: id.toUpperCase(), rev }) },
          requestId: expect.any(String),
          ...(where === 'tenant' ? { proposalId: id } : {}),
        },
      })),
    );
    if (where === 'tenant') {
      const log = await tenantLog(mine.tenantId, me);
      expect(log.map((r) => [r.action, r.object_id])).toEqual(
        rows.flatMap(({ id }) => [
          ['staff_access.tests_write', mine.tenantId],
          ['experiments.proposal_declined', id],
        ]),
      );
      expect(JSON.stringify(log)).not.toContain(MARK);
    }
  });

  it('are not declined in another state, on another rev or under another home', async () => {
    for (const state of ['asking', 'refused', 'started', 'declined'] as const) {
      const row = await proposal(where, state);
      expect(await refused(DECIDE, decline(where, row)), state).toEqual([
        'CONFLICT',
        'wrong_state',
      ]);
      expect(await stored(where, row.id)).toEqual(row);
    }
    const row = await proposal(where, 'waits');
    for (const rev of [row.rev - 1, row.rev + 1]) {
      expect(await refused(DECIDE, decline(where, { ...row, rev }))).toEqual([
        'CONFLICT',
        'changed_since',
      ]);
    }
    const missing = ['NOT_FOUND'];
    expect(await refused(DECIDE, decline(where, { ...row, id: newId() }))).toEqual(missing);
    const elsewhere = where === 'platform' ? [mine.tenantId, other.tenantId] : [other.tenantId];
    for (const tenantId of [...elsewhere, newId()]) {
      expect(await refused(DECIDE, { ...decline(where, row), tenantId })).toEqual(missing);
    }
    if (where === 'tenant') {
      expect(await refused(DECIDE, { ...decline(where, row), tenantId: undefined })).toEqual(
        missing,
      );
    }
    const bad = { ...decline(where, row), proposalId: 'x', tenantId: 'x' };
    expect(await refused(DECIDE, bad)).toEqual([
      'VALIDATION',
      'proposalId invalid_id',
      'tenantId invalid_id',
    ]);
    const start = { ...decline(where, row), decision: 'start' };
    expect((await owner.call(`experiments.${DECIDE}`, start)).status).toBe(400);
    expect(await stored(where, row.id)).toEqual(row);
  });

  // The platform pool has 4 connections: a call that asked for a second one inside its transaction
  // would hang here for ever, with the other seven.
  it('are declined once by eight calls at the same time', async () => {
    const row = await proposal(where, 'waits');
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => owner.call(`experiments.${DECIDE}`, decline(where, row))),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, ...Array(7).fill(409)]);
    for (const { status, data } of answers) {
      if (status === 409) expect(data).toMatchObject({ data: { reason: 'changed_since' } });
    }
    expect(await stored(where, row.id)).toMatchObject({ state: 'declined', rev: row.rev + 1 });
  }, 30_000);
});

describe('a list', () => {
  it('refuses a tenant that is none, before a look, and malformed input', async () => {
    expect(await refused(LIST, { tenantId: newId() })).toEqual(['NOT_FOUND']);
    expect(await refused(LIST, { tenantId: 'x', kind: 'a\u0000', cursor: 'x' })).toEqual([
      'VALIDATION',
      'tenantId invalid_id',
      'kind format',
      'cursor invalid_cursor',
    ]);
    expect((await owner.call(`experiments.${LIST}`, { state: 'open' })).status).toBe(400);
    expect(look.calls).toBe(0);
  });

  it('reads one tenant a call, also one without the feature', async () => {
    const row = await proposal('tenant');
    const page = await ok<Page>(LIST, { tenantId: mine.tenantId.toUpperCase() });
    expect(page.rows.map((r) => r.id)).toContain(row.id);
    expect(await ok(LIST, { tenantId: other.tenantId })).toEqual({ rows: [], nextCursor: null });
  });
});

describe('a decline of a platform proposal', () => {
  it('and its audit row stand or fall together, with a test and without one', async () => {
    const reported: unknown[] = [];
    const app = adminTestApp({
      session: sessionOf('owner'),
      audit: async () => {
        throw new Error('the audit row cannot be written');
      },
      reportError: (error) => void reported.push(error),
    });
    for (const state of ['written', 'waits'] as const) {
      const row = await proposal('platform', state);
      const { status } = await app.call(`experiments.${DECIDE}`, decline('platform', row));
      expect(status, state).toBe(500);
      expect(await stored('platform', row.id), state).toEqual(row);
    }
    expect(reported).toHaveLength(2);
  });

  it('leaves its draft as it is', async () => {
    const { testId } = await authDb('admin').transaction((tx) =>
      createPlatformTest(tx, testInput(KIND), { origin: 'ai' }),
    );
    tests.push(testId);
    const draft = await readPlatformTest(authDb('admin'), testId);
    expect(draft).toMatchObject({ state: 'draft' });
    const row = await proposal('platform', 'waits', { testId, testRev: draft?.rev as number });
    await ok(DECIDE, decline('platform', row));
    expect(await readPlatformTest(authDb('admin'), testId)).toEqual(draft);
  });
});

describe('the AI’s settings', () => {
  it('are read with what the month cost per kind, and set with their rev', async () => {
    const now = await proposalClock();
    await proposal('platform', 'written', {}, now);
    await proposal('tenant', 'written', {}, now);
    const before = await ok<Json & { use: Json & { kinds: Json[] } }>('ai.get');
    expect(before).toMatchObject({
      on: true,
      monthMostMicroUsd: 50_000_000,
      rev: expect.any(Number),
      use: { month: monthOf(now), costMicroUsd: 2 * COST, tenantsMicroUsd: COST },
    });
    const use = { calls: 1, inputTokens: 1_000, outputTokens: 100, costMicroUsd: COST };
    expect(before.use.kinds).toEqual([
      { kind: KIND, scope: 'platform', ...use },
      { kind: TENANT_KIND, scope: 'tenant', ...use },
    ]);

    const me = newId();
    const app = adminTestApp({ session: sessionOf('owner', me) });
    let rev = before.rev as number;
    for (const [on, monthMostMicroUsd] of [
      [false, 0],
      [true, 10_000_000_000],
      [true, 12_340_000],
    ] as const) {
      const input = { rev, on, monthMostMicroUsd };
      expect(await ok('ai.set', input, app)).toEqual({ ...input, rev: rev + 1 });
      expect(await refused('ai.set', input, app)).toEqual(['CONFLICT', 'changed_since']);
      rev += 1;
      expect(await ok('ai.get')).toMatchObject({ on, monthMostMicroUsd, rev, use: before.use });
    }
    const rows = await staffAudit(me);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      action: 'experiments.ai.set',
      target: 'experiment_ai_settings',
      detail: {
        input: { rev: before.rev, on: false, monthMostMicroUsd: 0 },
        requestId: expect.any(String),
      },
    });
  });

  it('take whole cents up to 10,000 dollars, and are not saved without their audit row', async () => {
    const was = await settingsRow();
    const { rev } = await ok('ai.get');
    const set = (monthMostMicroUsd: number) =>
      refused('ai.set', { rev, on: false, monthMostMicroUsd });
    for (const amount of [-10_000, 10_000_010_000]) {
      expect(await set(amount)).toEqual(['VALIDATION', 'monthMostMicroUsd range']);
    }
    for (const amount of [1, 9_999, 10_001, 0.5, 49_999_999]) {
      expect(await set(amount)).toEqual(['VALIDATION', 'monthMostMicroUsd whole_cents']);
    }
    const app = adminTestApp({
      session: sessionOf('owner'),
      audit: async () => {
        throw new Error('the audit row cannot be written');
      },
      reportError: () => {},
    });
    const good = { rev, on: false, monthMostMicroUsd: 10_000 };
    expect((await app.call('experiments.ai.set', good)).status).toBe(500);
    expect(await settingsRow()).toEqual(was);
  });

  it('stay as they are under the generated input of the suites that call every procedure', async () => {
    // As `sample` of coverage.test.ts, gate/gate.test.ts and staff-roles/matrix.test.ts makes it.
    const found = contractToJson(adminContract).procedures.find(
      (p) => p.path === 'experiments.ai.set',
    );
    const { properties = {}, required = [] } = (found?.input ?? {}) as {
      properties?: Record<string, { type: string }>;
      required?: string[];
    };
    const input = Object.fromEntries(
      required.map((name) => [name, properties[name]?.type === 'boolean' ? true : 1]),
    );
    expect(input).toEqual({ rev: 1, on: true, monthMostMicroUsd: 1 });
    expect(found?.meta as unknown as AdminMeta).toMatchObject({ permission: 'experiments.manage' });
    // Also when `rev` 1 is the stored one.
    await sql('update platform.experiment_ai_settings set rev = 1');
    const was = await settingsRow();
    expect(await refused('ai.set', input)).toEqual(['VALIDATION', 'monthMostMicroUsd whole_cents']);
    expect(await settingsRow()).toEqual(was);
  });
});

describe('who may', () => {
  const SET = { rev: 1, on: false, monthMostMicroUsd: 0 };

  it('TAB4 attack 17: support reads, and can neither decline nor set', async () => {
    const me = newId();
    const support = adminTestApp({ session: sessionOf('support', me) });
    const was = await settingsRow();
    for (const where of ['platform', 'tenant'] as const) {
      const row = await proposal(where, 'waits');
      const page = await ok<Page>(LIST, at(where), support);
      expect(page.rows.map((r) => r.id)).toContain(row.id);
      expect(await refused(DECIDE, decline(where, row), support)).toEqual(['FORBIDDEN']);
      expect(await stored(where, row.id)).toEqual(row);
    }
    await ok('ai.get', undefined, support);
    expect(await refused('ai.set', { ...SET, rev: was?.rev }, support)).toEqual(['FORBIDDEN']);
    expect(await settingsRow()).toEqual(was);
    // A read leaves no row of its own on the staff side but the record of the look.
    expect(await staffAudit(me)).toEqual([]);
    expect((await tenantLog(mine.tenantId, me)).map((r) => r.action)).toEqual([
      'staff_access.tests_read',
      'experiments.staff_read',
    ]);
  });

  it('TAB4 attack 17: a role without experiments.read gets neither the list nor the settings', async () => {
    const calls: [string, unknown][] = [
      [LIST, {}],
      [LIST, { tenantId: mine.tenantId }],
      ['ai.get', undefined],
    ];
    for (const held of [['tenants.read', 'fleet.read'], ['experiments.manage']] as const) {
      const me = newId();
      const app = adminTestApp({
        session: sessionOf('some', me),
        rolePermissions: () => [...held],
      });
      for (const [name, input] of calls) {
        expect(await refused(name, input, app), `${held} ${name}`).toEqual(['FORBIDDEN']);
      }
      expect(await tenantLog(mine.tenantId, me)).toEqual([]);
    }
    expect(look.calls).toBe(0);
  });

  it('TAB4 attack 17: a list of a tenant is read after its log row and the record of the look', async () => {
    const me = newId();
    const app = adminTestApp({ session: sessionOf('support', me), reportError: () => {} });
    const early = await proposal('tenant');
    const input = { tenantId: mine.tenantId };
    const LOGGED = 'staff_access.tests_read';
    const actions = async () => (await tenantLog(mine.tenantId, me)).map((r) => r.action);

    // The record cannot be written: the request is in the log, and nothing of the tenant comes out.
    look.before = async () => {
      expect(await actions()).toEqual([LOGGED]);
      throw new Error('the record cannot be written');
    };
    const { status, data } = await app.call(`experiments.${LIST}`, input);
    expect(status).toBe(500);
    for (const part of [MARK, early.id, early.subject, TENANT_KIND]) {
      expect(JSON.stringify(data)).not.toContain(part);
    }
    expect(await actions()).toEqual([LOGGED]);

    // A proposal made while the record is being written is in the answer: it was read after that.
    let late: Proposal | undefined;
    look.before = async () => {
      late = await proposal('tenant');
    };
    const page = await ok<Page>(LIST, input, app);
    expect(page.rows[0]?.id).toBe((late as unknown as Proposal).id);
    expect(await actions()).toEqual([LOGGED, LOGGED, 'experiments.staff_read']);
    expect(
      await sql(
        `select target from platform.staff_audit
          where staff_id = $1::uuid and action = 'experiments.staff_read'`,
        [me],
      ),
    ).toEqual([{ target: `tenant:${mine.tenantId}` }]);
  });

  it('TAB4 attack 17: the session of a tenant’s owner reaches none of the four', async () => {
    const { tenantId, host, cookie } = person;
    const row = await proposal('tenant');
    const was = await settingsRow();
    const calls: [string, unknown][] = [
      [LIST, {}],
      [LIST, { tenantId }],
      [DECIDE, { proposalId: row.id, tenantId, rev: row.rev, decision: 'decline' }],
      ['ai.get', undefined],
      ['ai.set', { ...SET, rev: was?.rev }],
    ];
    const staff = staffApp();
    setDbRole('client');
    try {
      const workspace = testApp().as({ cookie }, host);
      expect((await workspace.call('me.get')).status).toBe(200);
      for (const [name, input] of calls) {
        const res = await staff.call(`experiments.${name}`, input, cookie);
        expect(res.status, name).toBe(401);
        // Nor does their own API serve them.
        expect((await workspace.call(`experiments.${name}`, input)).status, name).toBe(404);
      }
    } finally {
      setDbRole('admin');
    }
    expect(await stored('tenant', row.id)).toEqual(row);
    expect(await settingsRow()).toEqual(was);
  });
});

it('no content and no reason stands in a staff audit row or in the log of a tenant', async () => {
  // Every case above had the mark in the version and in the reason.
  const like = `%${MARK}%`;
  expect(await sql('select 1 from platform.staff_audit x where x::text like $1', [like])).toEqual(
    [],
  );
  expect(
    await getTenantDb(mine.tenantId, 'admin').read((tx) =>
      tx.query(
        `select 1 from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and detail::text like $2`,
        [mine.tenantId, like],
      ),
    ),
  ).toEqual([]);
});

// The job `invoicing.tax_retry` (T15US08, Q15.134) on the real database: a draft that waits for its tax
// provider is posted by whoever asked, with the rights they have at that moment, or it ends with one
// event, or it waits on. The clock is given, so nothing sleeps. The provider is the fake behind a
// counter; its `answer` does what somebody else does while the job asks. A wait a test leaves open is
// ended after it, so each case has the due waits of its own alone.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import {
  type Actor,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  TenantBusyError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, scratchQueue, withConn } from '@erp/db/testing';
import { defineJob, registeredSchedules, runJob, runSchedules, syncSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { lockDocument, writeSystemColumns } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { lockPeriod } from '../../../src/finance/periods.ts';
import type { InvoicingContext } from '../../../src/invoicing/context.ts';
import { rowEvents } from '../../../src/invoicing/events.ts';
import { registerInvoicingJobs } from '../../../src/invoicing/jobs.ts';
import {
  POST_ACTION,
  type PostInput,
  usePostingFaultForTests,
} from '../../../src/invoicing/post.ts';
import { openWait, openWaitOf, type TaxWait } from '../../../src/invoicing/tax-waits.ts';
import {
  CONFLICT_PATIENCE_MS,
  INVOICING_TAX_RETRY_JOB,
  retryTaxWaits,
} from '../../../src/jobs/invoicing-tax-retry.ts';
import { type PrincipalRef, principalOf } from '../../../src/workflows/principal.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { ROLE_IDS } from '../../procedures/support.ts';
import {
  adminWithout,
  expectEventPerVersion,
  fieldId,
  type Stored,
  sql,
  storedInvoice,
  TYPES,
  vies,
} from '../support.ts';
import {
  ADDRESS,
  expectStoredBalance,
  NOON,
  postUs,
  USD,
  type UsWorkspace,
  usWorkspace,
  waitsOf,
} from './support.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const after = (ms: number, from = NOON): Date => new Date(from.getTime() + ms);
/** The first moment a wait of these tests is due: they are all asked for at noon. */
const DUE = after(5 * MINUTE);

// ---------- roles of the tenant ----------

const DRAFTS_ONLY = adminWithout({});
(DRAFTS_ONLY.rules[TYPES.invoice] as RoleDef['rules'][string]).read = {
  allow: true,
  when: {
    v: 1,
    root: { op: 'eq', left: { field: fieldId('invoice', 'status') }, right: { value: 'draft' } },
  },
} as never;
const REMOVED = adminWithout({});
const NARROWED = adminWithout({});
const roleObject = ({ id, grants, rules }: RoleDef, key: string) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants, rules },
  }) as ConfigObject;

let us: UsWorkspace;
/** One whose jobs run. */
let quiet: UsWorkspace;
let tenantId = '';

beforeAll(async () => {
  quiet = await usWorkspace();
  us = await usWorkspace([
    roleObject(DRAFTS_ONLY, 'x_drafts_only'),
    roleObject(REMOVED, 'x_removed'),
    roleObject(NARROWED, 'x_narrowed'),
  ]);
  tenantId = us.w.ws.tenantId;
}, 120_000);
beforeEach(() => us.use());
afterEach(async () => {
  usePostingFaultForTests(null);
  for (const { provider, w } of [quiet, us]) {
    provider.answer = null;
    provider.calls.length = 0;
    await sql(
      w.ws.tenantId,
      `update tenant.invoicing_tax_waits set state = 'done' where state = 'waiting' returning id`,
      [],
      true,
    );
  }
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await quiet.close();
  await us.close();
});

const down = async (): Promise<TaxCalcAnswer> => ({
  ok: false,
  kind: 'unavailable',
  detail: 'http_503',
});
const invoice = (id: string) => storedInvoice(tenantId, id);
const waitOf = async (id: string, of = us) => (await waitsOf(of.w.ws.tenantId, id))[0] as Stored;

const byRole = (roleId: string): PrincipalRef => ({ kind: 'role', userId: null, roleId });
/** The admin's rights with another actor: what somebody could do when they asked. */
function actingAs(userId: string | null, of = us): InvoicingContext {
  const { db, schema, policy } = of.admin;
  const actor: Actor = { userId, staffId: null, requestId: 'test.us-tax.retry' };
  return { ...of.admin, actor, store: createRecordStore({ db, schema, policy, actor }) };
}

interface Asked {
  by?: PrincipalRef;
  /** Header values of the draft. */
  header?: Record<string, never> | { legal_entity: string };
  more?: Partial<PostInput>;
  of?: UsWorkspace;
}
/** A draft whose posting was asked at noon while the provider was down. */
async function asked({ by, header = {}, more = {}, of = us }: Asked = {}) {
  const { id, lines, customer } = await of.draft(ADDRESS.CA, [{}], header);
  const was = of.provider.answer;
  of.provider.answer = down;
  const client = by === undefined ? of.admin : actingAs(by.userId, of);
  const { refused } = await postUs(
    client,
    { id, ...more },
    by?.kind === 'role' ? { principal: by } : {},
  );
  expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
  of.provider.answer = was;
  of.provider.calls.length = 0;
  const wait = (await openWaitOf(of.w.ws.db, id)) as TaxWait;
  return { id, lines, customer, wait };
}

/** One run of the job at `at`; what it answers, or the error it fails with. */
async function run(at: Date = DUE, { of = us, signal = new AbortController().signal } = {}) {
  const { db, tenantId: tenant } = of.w.ws;
  return retryTaxWaits({ db, tenantId: tenant, signal }, { adapter: null, now: () => at }).then(
    (result) => ({ result }),
    (error: unknown) => ({ error }),
  );
}
const FINE = { result: undefined };

const eventsOf = async (id: string, topic: string, tenant = tenantId) =>
  (
    await sql<{ payload: unknown }>(
      tenant,
      `select payload from tenant.outbox where topic = $2 and payload ->> 'id' = $1
       union all
       select payload from tenant.outbox_v2 where topic = $2 and payload ->> 'id' = $1`,
      [id, topic],
    )
  ).map(({ payload }) => payload);
const auditOf = (id: string, action: string) =>
  sql(
    tenantId,
    `select actor_user_id, actor_staff_id, request_id from tenant.audit_log where object_id = $1 and action = $2
     union all
     select actor_user_id, actor_staff_id, request_id from tenant.audit_log_v2 where object_id = $1 and action = $2`,
    [id, action],
  );

/** Posted once, by whom, at which attempt; and nothing says that it failed. */
async function expectPosted(id: string, wait: TaxWait, attempt = 1): Promise<void> {
  expect(await invoice(id)).toMatchObject({
    status: 'posted',
    number: expect.stringMatching(/^INV-\d{4}-\d{6}$/),
    total: 10_775,
    tax_state: 'none',
  });
  await expectStoredBalance(tenantId, id);
  expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done', last_issue: '' }]);
  expect(await auditOf(id, POST_ACTION)).toEqual([
    {
      actor_user_id: wait.principal.userId,
      actor_staff_id: null,
      request_id: `invoicing.tax_retry:${wait.id}:${attempt}`,
    },
  ]);
  expect(await eventsOf(id, 'invoicing.document.posted')).toHaveLength(1);
  expect(await eventsOf(id, 'invoicing.tax.posted')).toHaveLength(1);
  expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([]);
}
/** Not posted: the wait and the draft say so, and one event with the code alone. */
async function expectFailed(id: string, code: string): Promise<void> {
  expect(await invoice(id)).toMatchObject({ status: 'draft', number: null, tax_state: 'failed' });
  const waits = await waitsOf(tenantId, id);
  expect(waits).toMatchObject([{ state: 'failed', last_issue: code }]);
  const { legal_entity_id: legalEntityId } = waits[0] as Stored;
  const told = { typeId: TYPES.invoice, id, legalEntityId, issue: code };
  expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([told]);
}

/** Runs at the time of each next attempt, `n` times, with the provider down. */
async function failTimes(id: string, n: number): Promise<void> {
  us.provider.answer = down;
  for (let i = 1; i <= n; i += 1) {
    const { next_attempt_at } = await waitOf(id);
    expect(await run(new Date(next_attempt_at as string))).toEqual(FINE);
    expect(us.provider.calls).toHaveLength(i);
  }
  us.provider.answer = null;
}

// ---------- posted ----------

describe('when the provider answers again', () => {
  const user = () =>
    ({ kind: 'user', userId: us.admin.actor.userId, roleId: null }) as PrincipalRef;
  it.each([
    [1, 'the user', user],
    [3, 'the role', () => byRole(ROLE_IDS.admin)],
    [47, 'the user', user],
    [47, 'the role', () => byRole(ROLE_IDS.admin)],
  ])(
    'after %i failures: posted once, by %s that asked',
    async (failures, _who, by) => {
      const { id, wait } = await asked({ by: by(), more: { expectedTotal: USD(10_775) } });
      await failTimes(id, failures);
      const row = await waitOf(id);
      expect(row).toMatchObject({
        state: 'waiting',
        attempts: failures,
        last_issue: 'provider_unavailable',
      });
      expect(await invoice(id)).toMatchObject({ status: 'draft', tax_state: 'waiting' });
      // Not before its time.
      const next = new Date(row.next_attempt_at as string);
      expect(await run(after(-1, next))).toEqual(FINE);
      expect(us.provider.calls).toHaveLength(failures);
      expect(await run(next)).toEqual(FINE);
      await expectPosted(id, wait, failures + 1);
      await expectEventPerVersion(tenantId, id);
      // A run that comes again finds nothing.
      expect(await run(after(DAY, next))).toEqual(FINE);
      expect(us.provider.calls).toHaveLength(failures + 1);
    },
    60_000,
  );

  it('the rate that was sent is the rate it is posted with', async () => {
    const header = { currency: 'EUR' } as never;
    const { id } = await us.draft(
      ADDRESS.CA,
      [{ unit_price: { amount: 10_001, currency: 'EUR' } }],
      header,
    );
    us.provider.answer = down;
    await postUs(us.admin, { id, exchangeRate: '1.1' });
    us.provider.answer = null;
    expect(await run()).toEqual(FINE);
    expect(await invoice(id)).toMatchObject({ status: 'posted', exchange_rate: 1.1 });
  });

  it('a role that may no more read what it posted has posted it', async () => {
    const { id, wait } = await asked({ by: byRole(DRAFTS_ONLY.id) });
    expect(await run()).toEqual(FINE);
    await expectPosted(id, wait);
  });
});

// ---------- the end without a posting ----------

describe('a wait that ends without a posting', () => {
  it('the 48th failure: failed, one event, and no run asks again', async () => {
    const { id } = await asked();
    await failTimes(id, 48);
    await expectFailed(id, 'exhausted');
    expect(await run(after(60 * DAY))).toEqual(FINE);
    expect(us.provider.calls).toHaveLength(48);
    await expectEventPerVersion(tenantId, id);
  }, 60_000);

  it('14 days: failed after the one try that is due then', async () => {
    const { id } = await asked();
    us.provider.answer = down;
    expect(await run(after(14 * DAY))).toEqual(FINE);
    expect(us.provider.calls).toHaveLength(1);
    expect(await waitOf(id)).toMatchObject({ attempts: 1 });
    await expectFailed(id, 'exhausted');
  });

  it('the draft is gone, or edited: done, and nobody is asked', async () => {
    const gone = await asked();
    await us.to.remove('invoice', gone.id);
    const edited = await asked();
    await us.to.change('line', edited.lines[0] as string, { quantity: 2 });
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
    expect(await waitsOf(tenantId, gone.id)).toMatchObject([
      { state: 'done', last_issue: 'deleted' },
    ]);
    expect(await waitsOf(tenantId, edited.id)).toMatchObject([
      { state: 'done', last_issue: 'changed' },
    ]);
    expect(await invoice(edited.id)).toMatchObject({ status: 'draft', tax_state: 'none' });
    for (const { id } of [gone, edited]) {
      expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([]);
    }
  });

  it('it is no draft any more though its wait is open: done, and never failed', async () => {
    const { id, wait } = await asked();
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    us.provider.calls.length = 0;
    // As a restore of the waits alone would leave it.
    await sql(
      tenantId,
      `update tenant.invoicing_tax_waits set state = 'waiting' where id = $1::uuid returning id`,
      [wait.id],
      true,
    );
    const before = await invoice(id);
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
    expect(await waitOf(id)).toMatchObject({ state: 'done', last_issue: '' });
    expect(await invoice(id)).toEqual(before);
    expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([]);
  });

  it('the total is not the one the poster was shown: nothing is posted', async () => {
    const { id } = await asked({ more: { expectedTotal: USD(10_774) } });
    expect(await run()).toEqual(FINE);
    await expectFailed(id, 'total_changed');
  });

  it('a period closed meanwhile, and what the provider refuses: failed with that code', async () => {
    const closed = await us.american(['CA']);
    const late = await asked({ header: { legal_entity: closed } });
    const books = { db: us.w.ws.db, actor: us.w.ctx.actor };
    await lockPeriod(books, { legalEntityId: closed, area: 'sales', through: '2026-06-30' });
    expect(await run()).toEqual(FINE);
    await expectFailed(late.id, 'period_locked');

    const { id } = await asked();
    us.provider.answer = async () => ({ ok: false, kind: 'rejected', detail: 'http_400' });
    expect(await run()).toEqual(FINE);
    await expectFailed(id, 'provider_rejected');
  });

  it('the command was used and the document is a draft again: failed, and a new command posts', async () => {
    const { id, wait } = await asked();
    // What a restore of the workspace leaves: the command log is kept, the document is not.
    const { actor } = us.admin;
    const object = { kind: 'record', id };
    await commitChange(us.w.ws.db, {
      actor,
      action: 'test.used',
      object,
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const { commandId } = wait;
        await claimCommand(tx, { commandId, actor, action: POST_ACTION, object });
        await completeCommand(tx, commandId, { typeId: TYPES.invoice, id, version: 3 });
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.used', payload: {} }],
    });
    expect(await run()).toEqual(FINE);
    await expectFailed(id, 'command_used');
    expect((await postUs(us.admin, { id })).header).toMatchObject({ status: 'posted' });
  });
});

// ---------- the rights of now ----------

describe('a principal without the right is not posted for, and nobody is asked', () => {
  const byUser = (userId: string): PrincipalRef => ({ kind: 'user', userId, roleId: null });
  const refusedFor = async (id: string) => {
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
    await expectFailed(id, 'not_allowed');
  };
  const publish = async (change: (objects: ConfigObject[]) => ConfigObject[]) => {
    const { db } = us.w.ws;
    const published = await getPublished(db);
    if (!published) throw new Error('nothing is published');
    const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
    await commitVersion(
      db,
      { userId: null, staffId: null, requestId: 'test.us-tax.retry' },
      {
        source: 'upgrade',
        expectedVersion: published.version,
        pins: published.pins,
        doc: { ...doc, objects: change(structuredClone(doc.objects)) },
      },
    );
  };

  it('a member who lost the role', async () => {
    const { db, mover } = us.w.ws;
    const seed = { userId: null, staffId: null, requestId: 'test.us-tax.retry' };
    await setUserRoles(db, seed, mover.userId, [ROLE_IDS.admin]);
    const { id } = await asked({ by: byUser(mover.userId) });
    await setUserRoles(db, seed, mover.userId, [ROLE_IDS.viewer]);
    await refusedFor(id);
  });

  it('a member who lost the role a moment after this process read their roles', async () => {
    const { db, members } = us.w.ws;
    const { userId } = members.sales;
    const seed = { userId: null, staffId: null, requestId: 'test.us-tax.retry' };
    await setUserRoles(db, seed, userId, [ROLE_IDS.admin]);
    const { id } = await asked({ by: byUser(userId) });
    // A request of theirs in this process: its role cache holds the admin for 30 seconds from here.
    const ref = { kind: 'user', userId, roleId: null } as const;
    const cached = await principalOf(db, ref, 'test.us-tax.retry');
    expect(await cached.store.allows(TYPES.invoice, 'post', id)).toBe(true);
    await setUserRoles(db, seed, userId, [ROLE_IDS.viewer]);
    await refusedFor(id);
  });

  it('a member who left, and a user who never was one', async () => {
    const { limited } = us.w.ws.members;
    const seed = { userId: null, staffId: null, requestId: 'test.us-tax.retry' };
    await setUserRoles(us.w.ws.db, seed, limited.userId, [ROLE_IDS.admin]);
    const left = await asked({ by: byUser(limited.userId) });
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        tenantId,
        limited.userId,
      ]),
    );
    await refusedFor(left.id);
    const never = await asked({ by: byUser(newId()) });
    await refusedFor(never.id);
  });

  it('a role removed, and one that lost the action', async () => {
    const removed = await asked({ by: byRole(REMOVED.id) });
    const narrowed = await asked({ by: byRole(NARROWED.id) });
    await publish((objects) =>
      objects
        .filter(({ id }) => id !== REMOVED.id)
        .map((o) => {
          if (o.id !== NARROWED.id) return o;
          const { rules } = o.body as unknown as RoleDef;
          delete rules[TYPES.invoice]?.actions?.post;
          return o;
        }),
    );
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
    await expectFailed(removed.id, 'not_allowed');
    await expectFailed(narrowed.id, 'not_allowed');
  });
});

// ---------- at the same time ----------

describe('what happens while the retry asks the provider', () => {
  /** Does `act` once, after the provider was asked and before the job has the answer. */
  const meanwhile = (act: () => Promise<unknown>, then?: typeof down) => {
    us.provider.answer = async (real) => {
      us.provider.answer = then ?? null;
      const answer = await real();
      await act();
      return then === undefined ? answer : then();
    };
  };
  /** The next version after the retry of `id` ended as somebody else's. */
  const untouched = async (id: string, commandId: string) => {
    expect(await waitsOf(tenantId, id)).toMatchObject([
      { state: 'waiting', attempts: 0, command_id: commandId, last_issue: 'provider_unavailable' },
    ]);
    expect(await invoice(id)).toMatchObject({ status: 'draft', tax_state: 'waiting' });
    expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([]);
    expect(await eventsOf(id, 'invoicing.tax.postponed')).toEqual([]);
  };

  it.each([
    ['answers', undefined],
    ['does not', down],
  ])('a user posts it, and the provider %s: posted once, by them', async (_name, then) => {
    const { id } = await asked();
    meanwhile(async () => {
      us.provider.answer = null;
      expect((await postUs(us.admin, { id })).refused).toBeNull();
    }, then);
    expect(await run()).toEqual(FINE);
    expect(await invoice(id)).toMatchObject({ status: 'posted', tax_state: 'none' });
    expect(await auditOf(id, POST_ACTION)).toMatchObject([{ request_id: 'test.invoicing' }]);
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done', last_issue: '' }]);
    expect(await eventsOf(id, 'invoicing.document.posted')).toHaveLength(1);
    expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual([]);
    expect(await eventsOf(id, 'invoicing.tax.postponed')).toEqual([]);
  });

  it.each([
    ['answers', undefined],
    ['does not', down],
    ['refuses', async () => ({ ok: false, kind: 'rejected', detail: 'http_400' }) as TaxCalcAnswer],
  ])(
    'a user asks again with a new command, and the provider %s: theirs waits on',
    async (_name, then) => {
      const { id, wait } = await asked();
      const commandId = newId();
      meanwhile(async () => {
        us.provider.answer = down;
        const again = await postUs(us.admin, { id, commandId }, { now: () => after(MINUTE) });
        expect(again.refused).toMatchObject({ status: 'waiting_tax_provider' });
      }, then);
      expect(await run()).toEqual(FINE);
      await untouched(id, commandId);
      expect((await waitOf(id)).id).toBe(wait.id);
    },
  );

  it('the principal loses the right: nothing is posted, though the provider was asked', async () => {
    const { db, members } = us.w.ws;
    const { userId } = members.viewer;
    const seed = { userId: null, staffId: null, requestId: 'test.us-tax.retry' };
    await setUserRoles(db, seed, userId, [ROLE_IDS.admin]);
    const { id } = await asked({ by: { kind: 'user', userId, roleId: null } });
    meanwhile(() => setUserRoles(db, seed, userId, [ROLE_IDS.viewer]));
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toHaveLength(1);
    await expectFailed(id, 'not_allowed');
  });

  it('two runs at once: posted once; with the provider down one attempt is counted', async () => {
    /** Neither run gets its answer before both have asked. */
    const together = (then?: typeof down) => {
      let release = () => {};
      const both = new Promise<void>((resolve) => {
        release = resolve;
      });
      us.provider.answer = async (real) => {
        if (us.provider.calls.length === 2) release();
        await both;
        return then === undefined ? real() : then();
      };
    };
    const { id, wait } = await asked();
    together(down);
    expect(await Promise.all([run(), run()])).toEqual([FINE, FINE]);
    expect(await waitOf(id)).toMatchObject({ state: 'waiting', attempts: 1 });
    expect(await eventsOf(id, 'invoicing.tax.postponed')).toHaveLength(1);
    us.provider.calls.length = 0;
    together();
    const at = after(DAY);
    expect(await Promise.all([run(at), run(at)])).toEqual([FINE, FINE]);
    expect(us.provider.calls).toHaveLength(2);
    await expectPosted(id, wait, 2);
  });

  it('an edit, or a customer who moved: left as it is, and the next run judges it anew', async () => {
    const edited = await asked();
    const before = await waitOf(edited.id);
    meanwhile(() => us.to.change('line', edited.lines[0] as string, { quantity: 3 }));
    expect(await run()).toEqual(FINE);
    expect(await waitOf(edited.id)).toEqual(before);
    expect(await run()).toEqual(FINE);
    expect(await waitOf(edited.id)).toMatchObject({ state: 'done', last_issue: 'changed' });

    const moved = await asked();
    meanwhile(() => us.to.change('company', moved.customer, ADDRESS.NY));
    expect(await run()).toEqual(FINE);
    expect(await waitOf(moved.id)).toMatchObject({ state: 'waiting', attempts: 0 });
    expect(await run()).toEqual(FINE);
    expect(await invoice(moved.id)).toMatchObject({ status: 'posted', total: 10_888 });
  });

  it('a conflict that comes back at every run is postponed, and does not stand before the others', async () => {
    const { id, customer } = await asked();
    let street = 10;
    const restless = async (real: () => Promise<TaxCalcAnswer>) => {
      const answer = await real();
      street += 1;
      await us.to.change('company', customer, { address_line1: `${street} Pier` });
      return answer;
    };
    us.provider.answer = restless;
    expect(await run(after(CONFLICT_PATIENCE_MS - 1, DUE))).toEqual(FINE);
    expect(await waitOf(id)).toMatchObject({ state: 'waiting', attempts: 0 });
    const late = after(CONFLICT_PATIENCE_MS, DUE);
    expect(await run(late)).toEqual(FINE);
    const row = await waitOf(id);
    expect(row).toMatchObject({ state: 'waiting', attempts: 1, last_issue: 'stale_version' });
    expect(new Date(row.next_attempt_at as string).getTime()).toBeGreaterThan(late.getTime());
    us.provider.calls.length = 0;
    expect(await run(late)).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
  });
});

// ---------- one run, several waits ----------

describe('one run over several waits', () => {
  it('an account that is down costs one call; the company with another one posts', async () => {
    const same = await us.american(['CA']);
    const other = await us.american(['CA'], 'acct_engineTest0002');
    const waits = [
      await asked(),
      await asked(),
      await asked({ header: { legal_entity: same } }),
      await asked({ header: { legal_entity: other } }),
    ] as const;
    const [first, second, third, posts] = waits;
    us.provider.answer = async (real) =>
      us.provider.calls.at(-1)?.account === 'acct_engineTest0002' ? real() : down();
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toHaveLength(2);
    await expectPosted(posts.id, posts.wait);
    expect(await waitOf(first.id)).toMatchObject({ state: 'waiting', attempts: 1 });
    for (const { id, wait } of [second, third]) {
      expect(await openWaitOf(us.w.ws.db, id)).toEqual(wait);
    }
    // What was passed over keeps its time, so it comes first in the next run.
    us.provider.answer = null;
    expect(await run()).toEqual(FINE);
    await expectPosted(second.id, second.wait);
    await expectPosted(third.id, third.wait);
    expect(await waitOf(first.id)).toMatchObject({ state: 'waiting', attempts: 1 });
  });

  it('an attempt that throws is postponed, its text is kept nowhere, and the next one posts', async () => {
    const [broken, fine] = [await asked(), await asked()];
    us.provider.answer = async (real) => {
      if (us.provider.calls.length === 1) throw new TypeError('Kim Berg, 1 Pier');
      return real();
    };
    const { error } = (await run()) as { error: Error };
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('invoicing.tax_retry: an attempt failed (TypeError)');
    expect(error.cause).toBeUndefined();
    expect(await waitOf(broken.id)).toMatchObject({
      state: 'waiting',
      attempts: 1,
      last_issue: 'internal_error',
    });
    expect(await invoice(broken.id)).toMatchObject({ status: 'draft', tax_state: 'waiting' });
    await expectPosted(fine.id, fine.wait);
  });

  it('a busy workspace ends the run at once, and nothing is written', async () => {
    const waits = [await asked(), await asked()];
    const busy = new TenantBusyError();
    us.provider.answer = async () => {
      throw busy;
    };
    const { error } = (await run()) as { error: unknown };
    expect(error).toBe(busy);
    expect(us.provider.calls).toHaveLength(1);
    for (const { id, wait } of waits) expect(await openWaitOf(us.w.ws.db, id)).toEqual(wait);
  });

  it('a run cut off after the provider`s answer wrote nothing; the next one posts once', async () => {
    const { id, wait } = await asked();
    const stop = new AbortController();
    usePostingFaultForTests(() => {
      stop.abort();
      throw new Error('the worker is gone');
    });
    expect(await run(DUE, { signal: stop.signal })).toHaveProperty('error');
    expect(await openWaitOf(us.w.ws.db, id)).toEqual(wait);
    expect(await invoice(id)).toMatchObject({ status: 'draft', number: null });
    usePostingFaultForTests(null);
    expect(await run()).toEqual(FINE);
    await expectPosted(id, wait);
  });

  it('a feature switched off, also after the runner looked, leaves the waits; on again they go on', async () => {
    const [one, two] = [await asked(), await asked()];
    const still = async () => {
      for (const { id, wait } of [one, two]) {
        expect(await openWaitOf(us.w.ws.db, id)).toEqual(wait);
      }
    };
    try {
      await overrideFeatures(tenantId, { 'invoicing.core': false });
      expect(await run()).toEqual(FINE);
      expect(us.provider.calls).toEqual([]);
      await still();
      await overrideFeatures(tenantId, { 'invoicing.core': true, 'finance.tax_provider': false });
      expect(await run()).toEqual(FINE);
      expect(us.provider.calls).toEqual([]);
      await still();
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true, 'finance.tax_provider': true });
    }
    expect(await run()).toEqual(FINE);
    await expectPosted(one.id, one.wait);
    await expectPosted(two.id, two.wait);
  });

  it('the end after the last attempt cannot be written, with the provider down: the next run ends it', async () => {
    const { id } = await asked();
    const signal = new AbortController().signal;
    const late = after(15 * DAY);
    /** The end cannot be written: the clock fails where it is read for it, the fourth time after the answer. */
    const broken = async () => {
      let answered = false;
      let read = 0;
      us.provider.answer = async () => {
        answered = true;
        return down();
      };
      const now = () => {
        if (answered) read += 1;
        if (read === 4) throw new TypeError('the end cannot be written');
        return late;
      };
      const { db } = us.w.ws;
      return retryTaxWaits({ db, tenantId, signal }, { adapter: null, now }).then(
        () => 'fine',
        (error: Error) => error.message,
      );
    };
    expect(await broken()).toBe('invoicing.tax_retry: an attempt failed (TypeError)');
    expect(await waitOf(id)).toMatchObject({ state: 'waiting', last_issue: 'internal_error' });
    expect(await broken()).toBe('fine');
    expect(await waitOf(id)).toMatchObject({ state: 'failed', last_issue: 'exhausted' });
    expect(us.provider.calls).toHaveLength(2);
  });

  it('where invoicing is not installed: counted as an error, and it ends all the same', async () => {
    const { tenantId: bare } = await createTestTenant();
    try {
      await overrideFeatures(bare, { 'invoicing.core': true, 'finance.tax_provider': true });
      const db = getTenantDb(bare);
      const documentId = newId();
      await commitChange(db, {
        actor: us.admin.actor,
        action: 'test.wait',
        object: { kind: 'record', id: documentId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          openWait(tx, {
            documentId,
            legalEntityId: newId(),
            principal: { kind: 'user', userId: newId(), roleId: null },
            commandId: newId(),
            exchangeRate: null,
            expectedTotal: null,
            contentHash: 'a1'.repeat(32),
            issue: 'provider_unavailable',
            now: NOON,
          }),
        audit: () => ({}),
        events: () => [{ topic: 'test.wait', payload: {} }],
      });
      const signal = new AbortController().signal;
      const at = (now: Date) =>
        retryTaxWaits({ db, tenantId: bare, signal }, { now: () => now }).then(
          () => 'fine',
          (error: Error) => error.message,
        );
      const failed = 'invoicing.tax_retry: an attempt failed (InvoicingNotFound)';
      const state = async () => (await waitsOf(bare, documentId))[0];
      // Its last attempt; the end needs the document, and is tried by one run more.
      expect(await at(after(15 * DAY))).toBe(failed);
      expect(await state()).toMatchObject({ state: 'waiting', last_issue: 'internal_error' });
      expect(await at(after(15 * DAY))).toBe(failed);
      expect(await state()).toMatchObject({ state: 'failed', last_issue: 'exhausted' });
      expect(await at(after(16 * DAY))).toBe('fine');
    } finally {
      await purgeTenant(bare);
    }
  });
});

// ---------- the registered job ----------

describe('the job as it is registered', () => {
  let at = DUE;
  const options = { adapter: vies(), now: () => at };
  const tenant = () => quiet.w.ws.tenantId;
  let scratch: Awaited<ReturnType<typeof scratchQueue>>;
  beforeAll(async () => {
    resetJobs();
    registerInvoicingJobs(options);
    scratch = await scratchQueue({ retryDelay: 0 });
  }, 60_000);
  beforeEach(() => {
    at = DUE;
    quiet.use();
  });
  afterAll(() => scratch.drop());

  /** The schedule comes due once for this workspace: how many jobs it sent, and how they ended. */
  async function tick(): Promise<string[]> {
    const { queue } = scratch;
    const scheduleNames = [INVOICING_TAX_RETRY_JOB];
    await syncSchedules(queue, { scheduleNames });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [INVOICING_TAX_RETRY_JOB],
      ),
    );
    const { sent } = await runSchedules(queue, { tenantIds: [tenant()], scheduleNames });
    const jobs = await queue.fetch('automation', { batchSize: 5 });
    expect(jobs).toHaveLength(sent);
    const outcomes: string[] = [];
    for (const job of jobs) outcomes.push(await runJob(job, { queue }));
    return outcomes;
  }
  const overdue = (since: Date | null) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since, updated_at = now()`,
        [tenant(), since],
      ),
    );

  it('every five minutes; a second registration changes nothing, a first one never leaves it out', () => {
    const mine = () => registeredSchedules().filter(({ name }) => name === INVOICING_TAX_RETRY_JOB);
    expect(mine()).toMatchObject([{ everySeconds: 300, job: { account: 'waits' } }]);
    const before = mine();
    registerInvoicingJobs();
    expect(mine()).toEqual(before);
    // The other job of invoicing is known already.
    resetJobs();
    try {
      const recalc = { name: 'invoicing.recalc', queue: 'automation', feature: 'invoicing.core' };
      defineJob({ ...recalc, account: 'records', handler: async () => {} } as never);
      registerInvoicingJobs();
      expect(mine()).toHaveLength(1);
    } finally {
      resetJobs();
      registerInvoicingJobs(options);
    }
  });

  it('a draft whose version only `invoicing.recalc` moved is posted', async () => {
    const { db } = quiet.w.ws;
    const { id } = await quiet.draft(ADDRESS.CA);
    // Figures of before, as a draft moved from another company has them: the job empties them.
    const actor: Actor = { userId: null, staffId: null, requestId: 'test.us-tax.retry' };
    await commitChange(db, {
      actor,
      action: 'test.figures',
      object: { kind: 'record', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const system = { tx, schema: quiet.admin.schema, actor };
        const locked = await lockDocument(system, TYPES.invoice, id);
        if (locked === null) throw new Error('no draft');
        const { status: _status, ...before } = locked;
        const values = { [fieldId('invoice', 'total')]: USD(1) };
        return { before, after: await writeSystemColumns(system, TYPES.invoice, id, values) };
      },
      audit: () => ({}),
      events: ({ before, after: now }) => rowEvents([before], [now]),
    });
    const { version } = await storedInvoice(tenant(), id);
    quiet.provider.answer = down;
    await postUs(quiet.admin, { id });
    const ran = await runJobsUntilIdle({ tenantIds: [tenant()] });
    expect(ran.filter(({ outcome }) => outcome !== 'done')).toEqual([]);
    // One for the wait, one for the job.
    expect(await storedInvoice(tenant(), id)).toMatchObject({ total: null, version: version + 2 });
    quiet.provider.answer = null;
    expect(await tick()).toEqual(['done']);
    expect(await storedInvoice(tenant(), id)).toMatchObject({ status: 'posted', total: 10_775 });
  }, 60_000);

  it.each([
    ['posted when the provider answers', true],
    ['failed after one try when it does not', false],
  ])(
    'an account that is restricted for more than 14 days is passed by; open again: %s',
    async (_name, answers) => {
      const { id, wait } = await asked({ of: quiet });
      await overdue(new Date(Date.now() - 20 * DAY));
      try {
        for (const day of [1, 13, 15]) {
          at = after(day * DAY);
          expect(await tick()).toEqual([]);
        }
      } finally {
        await overdue(null);
      }
      expect(quiet.provider.calls).toEqual([]);
      expect(await openWaitOf(quiet.w.ws.db, id)).toEqual(wait);
      expect(await storedInvoice(tenant(), id)).toMatchObject({ tax_state: 'waiting' });
      quiet.provider.answer = answers ? null : down;
      expect(await tick()).toEqual(['done']);
      expect(quiet.provider.calls).toHaveLength(1);
      expect(await waitOf(id, quiet)).toMatchObject(
        answers ? { state: 'done', last_issue: '' } : { state: 'failed', last_issue: 'exhausted' },
      );
      expect(await storedInvoice(tenant(), id)).toMatchObject(
        answers ? { status: 'posted' } : { status: 'draft', tax_state: 'failed' },
      );
      expect(await eventsOf(id, 'invoicing.tax.failed', tenant())).toHaveLength(answers ? 0 : 1);
    },
    60_000,
  );

  it('the feature off: the schedule passes the workspace by', async () => {
    const { id, wait } = await asked({ of: quiet });
    await overrideFeatures(tenant(), { 'finance.tax_provider': false });
    try {
      expect(await tick()).toEqual([]);
    } finally {
      await overrideFeatures(tenant(), { 'finance.tax_provider': true });
    }
    expect(await openWaitOf(quiet.w.ws.db, id)).toEqual(wait);
    expect(await tick()).toEqual(['done']);
    expect(await storedInvoice(tenant(), id)).toMatchObject({ status: 'posted' });
  });
});

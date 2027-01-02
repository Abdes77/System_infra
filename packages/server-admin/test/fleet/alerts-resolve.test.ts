// `alerts.resolve` (TUI08S12d): staff close an alert that only a person can settle, with a note. The
// alerts are written by the functions the payment events call (migrations 5980 and 5981), about this
// file's own tenants and signups, and the audit rows by the real writer. Proven here: which alerts
// close and which are refused; the note and the audit row of the same transaction, and neither
// after a refusal or a failure; the state judged under the lock that writes it; and when the same
// condition opens an alert again (migration 5982).
import { readFileSync } from 'node:fs';
import { contract } from '@erp/api-contract';
import { ALERT_NOTE_MAX, type AlertEntry } from '@erp/api-contract-admin';
import {
  type BillingUnattachedReason,
  type EndWishFailure,
  type PriceDiffersReason,
  platformApi,
  type SqlRunner,
  type UnmatchedPayment,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { sendEmail } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { staffAudit } from '../../src/audit.ts';
import { ensureStaffUser } from '../../src/auth/users.ts';
import { FLEET_RULES, rulesPart } from '../../src/fleet/alert-rules.ts';
import {
  type Alert,
  closedByPerson,
  defineAlertRule,
  evaluateRules,
  getAlert,
  raiseAlert,
  resolveAlert,
  resolveAlertByHand,
} from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { type AdminCallResult, adminTestApp, staffTestAuth } from '../../src/testing.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const CODE = `tui08_close${SUFFIX}`;
const NOTE = 'Refunded invoice in Stripe, customer told';

const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const tenants: string[] = [];
const signups: string[] = [];
const sessions: string[] = [];
const prices: string[] = [];
const pricedPlans: string[] = [];
const staffIds: string[] = [];
const stripeId = () => `sub_close_${newId().replaceAll('-', '')}`;

const appOf = (staffId: string) =>
  adminTestApp({ session: { staffId, roleKey: 'support', secondFactor: true } });
const STAFF_ID = newId();
const app = appOf(STAFF_ID);

const close = (id: string, note = NOTE): Promise<AdminCallResult> =>
  app.call('alerts.resolve', { id, note });

/** A tenant with its organization and, unless `free`, a current subscription. */
async function tenant(free = false): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Close', $2, now()) on conflict (id) do nothing`,
    [tenantId, `close-${tenantId}`],
  );
  if (!free) await subscribe(tenantId, 'active');
  return tenantId;
}
async function subscribe(tenantId: string, status: string): Promise<string> {
  const id = stripeId();
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, 1)`,
    [newId(), tenantId, id, status],
  );
  return id;
}
async function paidSignup(): Promise<string> {
  const id = newId();
  signups.push(id);
  await sql(`insert into platform.plans (key, name) values ('standard', 'Standard')
             on conflict do nothing`);
  await api().signup_create({
    id,
    email: `close.${id}@example.test`,
    userId: newId(),
    companyName: 'Close',
    subdomain: `close${id.replaceAll('-', '').slice(-12)}`,
    planKey: 'standard',
    seats: 1,
  });
  await api().signup_mark_paid(id);
  return id;
}

/** The alerts of a key, the first opened first. */
const alertsOf = (key: string) =>
  sql(
    `select id::text as id, params, resolved_at is not null as resolved
       from platform.alerts where key = $1 order by first_seen_at`,
    [key],
  ) as Promise<{ id: string; params: Record<string, unknown>; resolved: boolean }[]>;
const newest = async (key: string): Promise<string> => {
  const id = (await alertsOf(key)).at(-1)?.id;
  if (!id) throw new Error(`no alert of ${key}`);
  return id;
};
const auditOf = (alertId: string) =>
  sql(
    `select staff_id::text as staff, action, detail from platform.staff_audit
      where target = $1 or detail -> 'input' ->> 'id' = $2 order by at`,
    [`alert:${alertId}`, alertId],
  ) as Promise<{ staff: string; action: string; detail: Record<string, unknown> }[]>;

const duplicateKey = (sub: string) => `billing_duplicate:${sub}`;
const unattachedKey = (sub: string) => `billing_unattached:${sub}`;
const unprovisionedKey = (id: string) => `billing_unprovisioned:${id}`;

/** The trace of a second paid subscription; `late`: of an old one of the tenant that was paid. */
async function duplicate(state: 'not_cancelled_yet' | 'cancelled' | 'kept', late = false) {
  const t = await tenant();
  const sub = late ? await subscribe(t, 'unpaid') : stripeId();
  const fire = () => api().billing_duplicate_open(t, sub, 'in_1');
  await fire();
  if (state !== 'not_cancelled_yet') await api().billing_duplicate_settle(sub, state);
  return { sub, key: duplicateKey(sub), id: await newest(duplicateKey(sub)), fire };
}
async function unattached(reason: BillingUnattachedReason = 'workspace_closed') {
  const [t, sub] = [await tenant(true), stripeId()];
  const fire = (again: BillingUnattachedReason = reason, about = t) =>
    api().billing_unattached_open(about, sub, 'in_1', again);
  expect(await fire()).toBe(true);
  return { sub, key: unattachedKey(sub), id: await newest(unattachedKey(sub)), fire };
}
async function unprovisioned(reason: 'address_taken' | 'failed' = 'address_taken') {
  const signupId = await paidSignup();
  const fire = (again: 'address_taken' | 'failed' = reason, subscriptionId = 'sub_1') =>
    api().billing_unprovisioned(signupId, {
      subscriptionId,
      invoiceId: 'in_1',
      reason: again,
    });
  expect(await fire()).toBe(true);
  const key = unprovisionedKey(signupId);
  return { signupId, key, id: await newest(key), fire };
}

/** The end of an older subscription with a debt that Stripe did not set (migration 5994). */
async function endRefused(reason: EndWishFailure) {
  const t = await tenant(true);
  const sub = await subscribe(t, 'unpaid');
  await sql(
    `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now())
     on conflict (tenant_id) do update set past_due_since = now()`,
    [t],
  );
  expect(await api().billing_end_wish(t, sub, new Date())).toBe(true);
  const fire = (again: EndWishFailure = reason) =>
    api().billing_end_wish_failed(sub, again, 'invalid_request_error');
  expect(await fire()).toBe(true);
  const key = `billing_end_refused:${sub}`;
  return { sub, key, id: await newest(key), fire };
}

/** A payment that is not what a signup bought; there may be no such signup. */
async function unmatched(reason: UnmatchedPayment['reason'] = 'other_reference', known = true) {
  const sessionId = `cs_close_${newId().replaceAll('-', '')}`;
  sessions.push(`billing_unmatched:${sessionId}`);
  const signupId = known ? newId() : null;
  const fire = (again: UnmatchedPayment['reason'] = reason) =>
    api().billing_unmatched_open({
      sessionId,
      signupId,
      subscriptionId: 'sub_1',
      invoiceId: 'in_1',
      reason: again,
    });
  expect(await fire()).toBe(true);
  const key = `billing_unmatched:${sessionId}`;
  return { key, id: await newest(key), fire };
}

/** A price of a plan of its own that is not what the line says at Stripe (migration 4220). */
async function priceDiffers(reason: PriceDiffersReason) {
  const [id, planKey] = [newId(), `close-${newId().replaceAll('-', '').slice(-12)}`];
  await sql('insert into platform.plans (key, name, public) values ($1, $1, false)', [planKey]);
  pricedPlans.push(planKey);
  await sql(
    `select platform_api.plan_price_add($1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
    [id, planKey],
  );
  prices.push(id);
  const fire = (again: PriceDiffersReason = reason) => api().billing_price_differs(id, again);
  await fire();
  const key = `billing_price_differs:${id}`;
  return { key, id: await newest(key), planKey, fire };
}

/** A price of a plan of its own, given to a company, that did not come to pass (migration 4246). */
async function priceMissed(code: string) {
  const t = await tenant(true);
  const { planKey } = await priceDiffers('archived');
  const line = newId();
  await sql(
    `select platform_api.plan_price_add($1::uuid, $2, 'us', false, 'EUR', 700, 'month', 'exclusive', null)`,
    [line, planKey],
  );
  await sql('select platform_api.plan_price_ready($1::uuid, $2)', [line, `price_${line}`]);
  await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [t, planKey]);
  const id = newId();
  await sql(
    `insert into platform.tenant_prices (id, tenant_id, price_id, reason, given_by)
     values ($1::uuid, $2::uuid, $3::uuid, 'x', $1::uuid)`,
    [id, t, line],
  );
  const fire = (again = code) => api().tenant_price_missed(t, id, again);
  expect(await fire()).toBe(true);
  const untold = code === 'nobody' || code === 'mail_failed';
  // (That a bill came at the price of before has a key of its own.)
  const own = code === 'billed_before' ? `${code}:` : '';
  const key = `billing_price_${untold ? 'untold' : 'refused'}:${own}${id}`;
  return { t, row: id, key, id: await newest(key), fire };
}

const ruleOf = (name: string) =>
  defineAlertRule({
    code: `${CODE}_${name}`,
    severity: 'info',
    subjectKind: 'platform',
    everySeconds: 60,
    params: {},
    evaluate: async () => [],
  });
async function engineAlert(name: string): Promise<Alert> {
  const rule = ruleOf(name);
  const condition = { key: `${rule.code}:${newId()}`, subjectId: null, params: {} };
  return (await raiseAlert(rule, condition, { now: new Date() })).alert;
}

/** The refusal of a call, as a page reads it. */
const refusalOf = ({ status, data }: AdminCallResult) => {
  const body = data as { code?: string; data?: { reason?: string; issues?: unknown[] } };
  return { status, code: body.code, ...(body.data ?? {}) };
};
/** The call is refused, the alert is as it was and no audit row was written. */
async function expectRefused(id: string, refusal: Record<string, unknown>, note = NOTE) {
  const before = await getAlert(id);
  expect(refusalOf(await close(id, note))).toEqual(refusal);
  expect(await getAlert(id)).toEqual(before);
  expect(await auditOf(id)).toEqual([]);
}
const NOT_ALLOWED = { status: 409, code: 'CONFLICT', reason: 'not_allowed' };
const ALREADY = { status: 409, code: 'CONFLICT', reason: 'already_resolved' };
const noteIssue = (code: string) => ({
  status: 422,
  code: 'VALIDATION',
  issues: [{ path: 'note', code }],
});

/** Waits until a statement waits for the transaction of the backend `pid`. */
const untilBlocked = (pid: number) =>
  withConn('migrator', 'platform', (watcher) =>
    expect
      .poll(
        async () =>
          (
            await watcher.query<{ n: number }>(
              `select count(*)::int as n from pg_stat_activity a
                where a.datname = current_database() and $1::int = any(pg_blocking_pids(a.pid))`,
              [pid],
            )
          )[0]?.n,
        { timeout: 4_000, interval: 20 },
      )
      .toBe(1),
  );
const pidOf = async (conn: SqlRunner): Promise<number> =>
  (await conn.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid ?? 0;

/** Runs `change` in an open transaction, starts `call`, and commits once the call waits for it. */
async function meanwhile<T>(
  change: (conn: SqlRunner) => Promise<unknown>,
  call: () => Promise<T>,
): Promise<T> {
  return withConn('migrator', 'platform', async (holder) => {
    const pid = await pidOf(holder);
    await holder.query('begin');
    await change(holder);
    const running = call();
    try {
      await untilBlocked(pid);
    } finally {
      await holder.query('commit');
    }
    return running;
  });
}

afterAll(async () => {
  await sql('delete from platform.alerts where subject_id = any($1::text[]) or rule like $2', [
    [...tenants, ...signups],
    `${CODE}\\_%`,
  ]);
  await sql('delete from platform.alerts where key = any($1::text[])', [sessions]);
  await sql('delete from platform.alerts where subject_id = any($1::text[])', [prices]);
  // A plan with a price stays (migration 4220): off sale.
  await sql(`update platform.plans set status = 'retired' where key = any($1::text[])`, [
    pricedPlans,
  ]);
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [tenants]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [tenants]);
  await sql('delete from platform.signups where id = any($1::uuid[])', [signups]);
  await sql('delete from staff."user" where id = any($1::uuid[])', [staffIds]);
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

describe('closes an alert that only a person can settle', () => {
  const kinds: [string, () => Promise<{ id: string }>][] = [
    ['billing_duplicate, cancelled', () => duplicate('cancelled')],
    ['billing_duplicate_late, cancelled', () => duplicate('cancelled', true)],
    ['billing_unattached, workspace_closed', () => unattached('workspace_closed')],
    ['billing_unattached, other_customer', () => unattached('other_customer')],
    [
      'billing_unattached, customer_of_another_workspace',
      () => unattached('customer_of_another_workspace'),
    ],
    ['billing_unprovisioned, address_taken', () => unprovisioned('address_taken')],
    ['billing_unmatched, other_reference', () => unmatched('other_reference')],
    ['billing_unmatched, unknown_signup', () => unmatched('unknown_signup', false)],
    ['billing_unmatched, other_subscription', () => unmatched('other_subscription')],
    ['billing_unmatched, other_purchase', () => unmatched('other_purchase')],
    ['billing_end_refused, refused', () => endRefused('refused')],
    ['billing_end_refused, no_answer', () => endRefused('no_answer')],
    ['billing_price_differs, archived', () => priceDiffers('archived')],
    ['billing_price_differs, differs', () => priceDiffers('differs')],
    ['billing_price_differs, missing', () => priceDiffers('missing')],
    ['billing_price_untold, nobody', () => priceMissed('nobody')],
    ['billing_price_untold, mail_failed', () => priceMissed('mail_failed')],
    ['billing_price_refused, resource_missing', () => priceMissed('resource_missing')],
    ['billing_price_refused, taken_back_late', () => priceMissed('taken_back_late')],
  ];
  for (const [name, open] of kinds) {
    it(name, async () => {
      const { id } = await open();
      const before = await getAlert(id);
      expect(before).toMatchObject({ resolvable: true, resolvedAt: null });
      expect(name).toContain(before?.code);
      const res = await close(id);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const closed = res.data as Alert;
      expect(closed).toEqual({
        ...before,
        params: { ...before?.params, resolvedBy: 'staff' },
        resolvedAt: expect.any(String),
        resolvable: false,
      });
      expect(await getAlert(id)).toEqual(closed);
      expect(JSON.stringify(closed)).not.toContain(NOTE);
      expect(await auditOf(id)).toEqual([
        {
          staff: STAFF_ID,
          action: 'alerts.resolve',
          detail: {
            input: { id, note: NOTE },
            requestId: expect.any(String),
            note: NOTE,
          },
        },
      ]);
    });
  }

  it('alerts.list says which open alert a person closes', async () => {
    const t = await tenant();
    const [waiting, done] = [stripeId(), stripeId()];
    for (const sub of [waiting, done]) await api().billing_duplicate_open(t, sub, null);
    await api().billing_duplicate_settle(done, 'cancelled');
    const listed = async (state: string) =>
      Object.fromEntries(
        (
          (await app.call('alerts.list', { tenantId: t, state })).data as { items: Alert[] }
        ).items.map((a) => [a.key, a.resolvable]),
      );
    expect(await listed('open')).toEqual({
      [duplicateKey(waiting)]: false,
      [duplicateKey(done)]: true,
    });
    expect((await close(await newest(duplicateKey(done)))).status).toBe(200);
    expect(await listed('open')).toEqual({ [duplicateKey(waiting)]: false });
    expect(await listed('resolved')).toEqual({ [duplicateKey(done)]: false });
  });

  it('keeps the whole note, trimmed, from 3 to 500 characters', async () => {
    const longest = `${'n'.repeat(ALERT_NOTE_MAX - 3)}end`;
    for (const [given, kept] of [
      ['  abc \n', 'abc'],
      [`\t${longest} `, longest],
    ] as const) {
      const { id } = await unattached();
      expect((await close(id, given)).status).toBe(200);
      const rows = await auditOf(id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.detail.note).toBe(kept);
    }
  });
});

describe('refuses', () => {
  it('billing_duplicate, not_cancelled_yet: not_allowed', async () => {
    await expectRefused((await duplicate('not_cancelled_yet')).id, NOT_ALLOWED);
  });
  it('billing_duplicate_late, not_cancelled_yet: not_allowed', async () => {
    await expectRefused((await duplicate('not_cancelled_yet', true)).id, NOT_ALLOWED);
  });
  it('billing_unprovisioned, failed: not_allowed', async () => {
    await expectRefused((await unprovisioned('failed')).id, NOT_ALLOWED);
  });
  it('an alert of the engine, with a code nobody listed: not_allowed', async () => {
    await expectRefused((await engineAlert('engine')).id, NOT_ALLOWED);
  });
  it('every rule of the fleet, and a listed code under another rule or in no state', () => {
    const params = { state: 'cancelled', reason: 'address_taken' };
    for (const { code } of FLEET_RULES) {
      expect(closedByPerson({ rule: code, code, params }), code).toBe(false);
      expect(closedByPerson({ rule: code, code: 'billing_unattached', params }), code).toBe(false);
    }
    for (const code of ['constructor', '__proto__', 'unknown', '']) {
      expect(closedByPerson({ rule: code, code, params }), code).toBe(false);
    }
    const rule = 'billing_duplicate';
    expect(closedByPerson({ rule, code: rule, params })).toBe(true);
    expect(closedByPerson({ rule, code: rule, params: {} })).toBe(false);
    expect(closedByPerson({ rule, code: rule, params: { state: 'kept' } })).toBe(false);
  });

  it('a note that is empty or only blanks: required', async () => {
    const { id } = await unattached();
    for (const note of ['', '   ', ' \t\n\u00a0 ', '\u0000\u0000\u0000']) {
      await expectRefused(id, noteIssue('required'), note);
    }
  });
  it('a note of one or two characters: too_short', async () => {
    const { id } = await unattached();
    for (const note of ['a', '  ab  ']) await expectRefused(id, noteIssue('too_short'), note);
  });
  it('a note of more than 500 characters: too_long', async () => {
    const { id } = await unattached();
    await expectRefused(id, noteIssue('too_long'), 'n'.repeat(ALERT_NOTE_MAX + 1));
  });
  it('a call without a note', async () => {
    const { id } = await unattached();
    const res = await app.call('alerts.resolve', { id });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect((await getAlert(id))?.resolvedAt).toBeNull();
    expect(await auditOf(id)).toEqual([]);
  });

  it('an alert closed by hand already: already_resolved, and the first audit row stands alone', async () => {
    const { id } = await unattached();
    expect((await close(id)).status).toBe(200);
    const [closed, rows] = [await getAlert(id), await auditOf(id)];
    expect(refusalOf(await close(id, 'Another note'))).toEqual(ALREADY);
    expect(await getAlert(id)).toEqual(closed);
    expect(await auditOf(id)).toEqual(rows);
    expect(rows).toHaveLength(1);
  });
  it('an alert the system resolved, whatever its kind: already_resolved', async () => {
    const attached = await unattached();
    await api().billing_duplicate_settle(attached.sub, 'kept');
    await expectRefused(attached.id, ALREADY);
    await expectRefused((await duplicate('kept')).id, ALREADY);
    const engine = await engineAlert('over');
    expect(await resolveAlert(engine.key, { now: new Date() })).toBe(true);
    await expectRefused(engine.id, ALREADY);
  });

  it('an unknown id: NOT_FOUND, as alerts.acknowledge', async () => {
    const id = newId();
    const refused = await close(id);
    expect(refusalOf(refused)).toEqual({ status: 404, code: 'NOT_FOUND' });
    expect(refused).toEqual(await app.call('alerts.acknowledge', { id }));
    expect(await auditOf(id)).toEqual([]);
  });
  it('a malformed id: VALIDATION, together with the issue of the note', async () => {
    const issue = { path: 'id', code: 'invalid_id' };
    const invalid = { status: 422, code: 'VALIDATION' };
    expect(refusalOf(await close('x'))).toEqual({ ...invalid, issues: [issue] });
    expect(refusalOf(await close('x', ''))).toEqual({
      ...invalid,
      issues: [issue, { path: 'note', code: 'required' }],
    });
  });

  it('a role without alerts.manage: FORBIDDEN; nobody signed in: UNAUTHENTICATED', async () => {
    const { id } = await unattached();
    const reader = adminTestApp({
      session: { staffId: newId(), roleKey: 'reader', secondFactor: true },
      rolePermissions: () => ['fleet.read'],
    });
    for (const [who, status, code] of [
      [reader, 403, 'FORBIDDEN'],
      [adminTestApp({ session: null }), 401, 'UNAUTHENTICATED'],
    ] as const) {
      const res = await who.call('alerts.resolve', { id, note: NOTE });
      expect(res).toMatchObject({ status, data: { code } });
    }
    expect((await getAlert(id))?.resolvedAt).toBeNull();
    expect(await auditOf(id)).toEqual([]);
  });
});

describe('the lock and the transaction', () => {
  it('two staff at once: one wins and one audit row stands', async () => {
    const { id } = await unattached();
    const people = [newId(), newId()];
    const answers = await Promise.all(
      people.map((staffId) => appOf(staffId).call('alerts.resolve', { id, note: NOTE })),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const lost = answers.find((a) => a.status === 409) as AdminCallResult;
    expect(refusalOf(lost)).toEqual(ALREADY);
    const rows = await auditOf(id);
    expect(rows.map((r) => r.staff)).toEqual([people[answers.findIndex((a) => a.status === 200)]]);
  });

  it('the second of two waits for the first and finds the alert closed', async () => {
    const { id } = await unattached();
    const second = await meanwhile(
      (conn) =>
        conn.query('update platform.alerts set resolved_at = now() where id = $1::uuid', [id]),
      () => close(id),
    );
    expect(refusalOf(second)).toEqual(ALREADY);
    expect(await auditOf(id)).toEqual([]);
  });

  it('a state that changes meanwhile is judged as it is then', async () => {
    const trace = await duplicate('not_cancelled_yet');
    const allowed = await meanwhile(
      (conn) =>
        conn.query(`select platform_api.billing_duplicate_settle($1, 'cancelled')`, [trace.sub]),
      () => close(trace.id),
    );
    expect(allowed.status, JSON.stringify(allowed.data)).toBe(200);
    expect((allowed.data as Alert).params).toMatchObject({ state: 'cancelled' });

    const paid = await unprovisioned('address_taken');
    const refused = await meanwhile(
      (conn) =>
        conn.query(
          `select platform_api.billing_unprovisioned($1::uuid, 'sub_1', 'in_1', 'failed')`,
          [paid.signupId],
        ),
      () => close(paid.id),
    );
    expect(refusalOf(refused)).toEqual(NOT_ALLOWED);
    expect(await getAlert(paid.id)).toMatchObject({ resolvedAt: null, resolvable: false });
    expect(await auditOf(paid.id)).toEqual([]);
  });

  describe('when the audit row cannot be written', () => {
    const logged: unknown[][] = [];
    beforeAll(() => {
      for (const method of ['log', 'info', 'warn', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
      }
    });
    afterAll(() => {
      vi.restoreAllMocks();
    });

    it('the alert stays open, nothing is kept, and the note stands in no log', async () => {
      const { id, key } = await unattached();
      const before = await getAlert(id);
      const reported: unknown[] = [];
      const failing = adminTestApp({
        session: { staffId: STAFF_ID, roleKey: 'support', secondFactor: true },
        // The row is written and the transaction then fails: both must be gone.
        audit: async (entry, conn) => {
          await staffAudit(entry, conn);
          throw new Error('forced: no audit row');
        },
        reportError: (error) => void reported.push(error),
      });
      const res = await failing.call('alerts.resolve', { id, note: NOTE });
      expect(res.status).toBe(500);
      expect(reported).toHaveLength(1);
      expect(await getAlert(id)).toEqual(before);
      expect(await auditOf(id)).toEqual([]);
      // Nothing is left behind that stops the next one, or a new alert of the same condition.
      expect((await close(id)).status).toBe(200);
      expect(await alertsOf(key)).toHaveLength(1);
      const text = [...logged.flat(), ...reported].map((v) =>
        v instanceof Error ? `${v.message} ${v.stack}` : JSON.stringify(v),
      );
      expect(text.join('\n')).not.toContain(NOTE);
    });
  });
});

describe('the same condition again', () => {
  const states = async (key: string) =>
    (await alertsOf(key)).map((a) => [a.params.state ?? a.params.reason, a.resolved]);

  it('billing_duplicate: closed by hand, the event again opens nothing and writes nothing', async () => {
    const trace = await duplicate('cancelled');
    expect((await close(trace.id)).status).toBe(200);
    // Every column, and `xmin`, which any write of the row changes. The event itself, with the
    // workspace's audit log, is in packages/server/test/billing/events-again.test.ts.
    const written = async () => ({
      alerts: await sql(
        'select xmin::text as version, a.* from platform.alerts a where a.key = $1',
        [trace.key],
      ),
      audit: await auditOf(trace.id),
    });
    const before = await written();
    expect(before.alerts).toHaveLength(1);
    expect(before.audit).toHaveLength(1);
    expect(await trace.fire()).toMatchObject({ state: 'cancelled' });
    for (const state of ['cancelled', 'kept'] as const) {
      expect(await api().billing_duplicate_settle(trace.sub, state)).toBe(false);
    }
    expect(await written()).toEqual(before);
  });

  it('billing_unmatched: closed by hand, the event again opens nothing; another reason does', async () => {
    const paid = await unmatched('other_reference');
    expect((await close(paid.id)).status).toBe(200);
    expect(await paid.fire()).toBe(false);
    expect(await states(paid.key)).toEqual([['other_reference', true]]);
    expect(await paid.fire('other_purchase')).toBe(true);
    expect(await states(paid.key)).toEqual([
      ['other_reference', true],
      ['other_purchase', false],
    ]);
  });

  it('billing_end_refused: closed by hand it is not opened again for the same reason; it also ends by itself', async () => {
    const wish = await endRefused('refused');
    expect((await close(wish.id)).status).toBe(200);
    expect(await wish.fire()).toBe(false);
    expect(await states(wish.key)).toEqual([['refused', true]]);
    expect(await wish.fire('no_answer')).toBe(true);
    // The other one does not come back either because another reason stood between.
    expect((await close(await newest(wish.key))).status).toBe(200);
    expect(await wish.fire()).toBe(false);
    const other = await endRefused('refused');
    expect(await api().billing_end_wish_settled(other.sub, true)).toBe(true);
    expect(await states(other.key)).toEqual([['refused', true]]);
    expect((await alertsOf(other.key))[0]?.params).not.toHaveProperty('resolvedBy');
  });

  it('billing_price_differs: closed by hand, the next try to buy opens it again while the price is wrong', async () => {
    const price = await priceDiffers('archived');
    expect((await close(price.id)).status).toBe(200);
    await price.fire();
    expect(await states(price.key)).toEqual([
      ['archived', true],
      ['archived', false],
    ]);
    await price.fire('missing');
    expect(await states(price.key)).toEqual([
      ['archived', true],
      ['missing', false],
    ]);
  });

  it('billing_price_untold and billing_price_refused: closed by hand not opened again for the same code; they also end by themselves', async () => {
    const codes = async (key: string) =>
      (await alertsOf(key)).map((a) => [a.params.code, a.resolved]);
    for (const [code, other] of [
      ['nobody', 'mail_failed'],
      ['other_terms', 'resource_missing'],
    ] as const) {
      const price = await priceMissed(code);
      expect((await close(price.id)).status).toBe(200);
      expect(await price.fire()).toBe(false);
      expect(await price.fire(other)).toBe(true);
      expect(await codes(price.key)).toEqual([
        [code, true],
        [other, false],
      ]);
      // Staff take the price back: nothing is left to be said.
      await sql(
        `update platform.tenant_prices set ended_at = now(), ended_why = 'taken_back' where id = $1::uuid`,
        [price.row],
      );
      expect(await codes(price.key)).toEqual([
        [code, true],
        [other, true],
      ]);
      expect((await alertsOf(price.key)).at(-1)?.params).not.toHaveProperty('resolvedBy');
    }
  });

  it('billing_duplicate: after `kept` a new not_cancelled_yet opens anew, and only it is closed', async () => {
    const trace = await duplicate('kept');
    expect(await trace.fire()).toMatchObject({ state: 'not_cancelled_yet' });
    expect(await states(trace.key)).toEqual([
      ['kept', true],
      ['not_cancelled_yet', false],
    ]);
    const again = await newest(trace.key);
    await expectRefused(again, NOT_ALLOWED);
    await api().billing_duplicate_settle(trace.sub, 'cancelled');
    expect((await close(again)).status).toBe(200);
    expect((await getAlert(trace.id))?.params.resolvedBy).toBeUndefined();
  });

  it('billing_unattached: the same reason stays closed, another one opens anew', async () => {
    const paid = await unattached('workspace_closed');
    expect((await close(paid.id)).status).toBe(200);
    for (let i = 0; i < 2; i += 1) expect(await paid.fire()).toBe(false);
    expect(await states(paid.key)).toEqual([['workspace_closed', true]]);
    expect(await paid.fire('other_customer')).toBe(true);
    // The open one is brought up to date, also with the reason that was closed before.
    expect(await paid.fire('workspace_closed')).toBe(true);
    expect(await states(paid.key)).toEqual([
      ['workspace_closed', true],
      ['workspace_closed', false],
    ]);
    expect((await alertsOf(paid.key)).at(-1)?.params).not.toHaveProperty('resolvedBy');
  });

  it('billing_unattached: about another workspace it is another alert', async () => {
    const paid = await unattached();
    expect((await close(paid.id)).status).toBe(200);
    expect(await paid.fire('workspace_closed', await tenant(true))).toBe(true);
    expect(await alertsOf(paid.key)).toHaveLength(2);
  });

  it('billing_unprovisioned: address_taken stays closed, failed opens anew', async () => {
    const paid = await unprovisioned('address_taken');
    expect((await close(paid.id)).status).toBe(200);
    expect(await paid.fire()).toBe(false);
    expect(await states(paid.key)).toEqual([['address_taken', true]]);
    expect(await paid.fire('failed')).toBe(true);
    expect(await states(paid.key)).toEqual([
      ['address_taken', true],
      ['failed', false],
    ]);
    await expectRefused(await newest(paid.key), NOT_ALLOWED);
  });

  it('billing_unprovisioned: another paid subscription of the signup opens anew', async () => {
    const paid = await unprovisioned('address_taken');
    expect((await close(paid.id)).status).toBe(200);
    // Only the first one was refunded: the customer pays for the second and has nothing.
    expect(await paid.fire('address_taken', 'sub_2')).toBe(true);
    const second = await newest(paid.key);
    expect((await getAlert(second))?.params).toMatchObject({ subscriptionId: 'sub_2' });
    expect((await close(second)).status).toBe(200);
    // Stripe delivers both events again for three days: each was settled.
    for (const sub of ['sub_1', 'sub_2']) expect(await paid.fire('address_taken', sub)).toBe(false);
    expect(await states(paid.key)).toEqual([
      ['address_taken', true],
      ['address_taken', true],
    ]);
  });

  it('an open alert is brought up to date, also beside a later one that was closed by hand', async () => {
    const paid = await unattached('workspace_closed');
    expect((await close(paid.id)).status).toBe(200);
    expect(await paid.fire('other_customer')).toBe(true);
    const open = await newest(paid.key);
    // `first_seen_at` is when a transaction began, so it can stand before that of the closed one.
    await sql(
      `update platform.alerts set first_seen_at = first_seen_at - interval '1 hour'
        where id = $1::uuid`,
      [open],
    );
    expect(await paid.fire('workspace_closed')).toBe(true);
    expect(await getAlert(open)).toMatchObject({
      resolvedAt: null,
      params: { reason: 'workspace_closed' },
    });
    expect(await alertsOf(paid.key)).toHaveLength(2);
  });

  it('two events of one payment at the same moment open one alert', async () => {
    const [t, sub] = [await tenant(true), stripeId()];
    const second = await meanwhile(
      (conn) =>
        conn.query(
          `select platform_api.billing_unattached_open($1::uuid, $2, 'in_1', 'workspace_closed')`,
          [t, sub],
        ),
      () => api().billing_unattached_open(t, sub, 'in_1', 'other_customer'),
    );
    expect(second).toBe(true);
    expect(await states(unattachedKey(sub))).toEqual([['other_customer', false]]);
  });

  it('one the system resolved opens again with the same reason, as before', async () => {
    const sold = await unattached();
    await api().billing_duplicate_settle(sold.sub, 'cancelled');
    expect(await sold.fire()).toBe(true);
    expect(await states(sold.key)).toEqual([
      ['workspace_closed', true],
      ['workspace_closed', false],
    ]);
    const made = await unprovisioned();
    expect(await api().billing_unprovisioned(made.signupId, null)).toBe(true);
    expect(await made.fire()).toBe(true);
    expect(await states(made.key)).toEqual([
      ['address_taken', true],
      ['address_taken', false],
    ]);
  });

  it('fired at the moment it is closed by hand, it waits and stays closed', async () => {
    const paid = await unattached();
    let fired: Promise<boolean> | undefined;
    const closed = await resolveAlertByHand(paid.id, {
      now: new Date(),
      audit: async (tx) => {
        const pid = await pidOf(tx);
        fired = paid.fire();
        await untilBlocked(pid);
      },
    });
    expect(closed.outcome).toBe('resolved');
    expect(await fired).toBe(false);
    expect(await states(paid.key)).toEqual([['workspace_closed', true]]);
  });

  it('a rule of the engine opens, resolves and opens again as before', async () => {
    const base = ruleOf('reconcile');
    const condition = { key: `${base.code}:x`, subjectId: null, params: {} };
    let found = [condition];
    const rule = defineAlertRule({ ...base, evaluate: async () => found });
    const run = () => evaluateRules({ rules: [rule], now: new Date() });
    expect(await run()).toMatchObject({ opened: 1, updated: 0, resolved: 0 });
    await expectRefused(await newest(condition.key), NOT_ALLOWED);
    expect(await run()).toMatchObject({ opened: 0, updated: 1, resolved: 0 });
    found = [];
    expect(await run()).toMatchObject({ opened: 0, updated: 0, resolved: 1 });
    found = [condition];
    expect(await run()).toMatchObject({ opened: 1, updated: 0, resolved: 0 });
    expect((await alertsOf(condition.key)).map((a) => a.resolved)).toEqual([true, false]);
  });

  it('an alert of another rule opens again, even when its last one bears the mark', async () => {
    const rule = ruleOf('marked');
    const condition = { key: `${rule.code}:x`, subjectId: null, params: {} };
    const { alert } = await raiseAlert(rule, condition, { now: new Date() });
    await sql(
      `update platform.alerts set resolved_at = now(),
              params = params || '{"resolvedBy": "staff"}'::jsonb where id = $1::uuid`,
      [alert.id],
    );
    expect(await raiseAlert(rule, condition, { now: new Date() })).toMatchObject({ opened: true });
    expect((await alertsOf(condition.key)).map((a) => a.resolved)).toEqual([true, false]);
  });
});

describe('alerts.list says who closed an alert by hand, and the note', () => {
  const listOf = async (who: typeof app, tenantId: string | undefined) =>
    ((await who.call('alerts.list', { tenantId, state: 'all' })).data as { items: AlertEntry[] })
      .items;
  /** An alert of a tenant of its own, closed by a staff member who exists. */
  async function closedByAda() {
    const staffId = await ensureStaffUser(
      { email: `ada.${newId()}@example.test`, name: 'Ada', roleKey: 'support', totpSecret: null },
      staffTestAuth(),
    );
    staffIds.push(staffId);
    const { id } = await unattached();
    expect((await appOf(staffId).call('alerts.resolve', { id, note: NOTE })).status).toBe(200);
    return { id, staffId, tenantId: (await getAlert(id))?.subjectId ?? undefined };
  }

  it('the staff member, their name and the whole note; a name that is gone is null', async () => {
    const { id, staffId, tenantId } = await closedByAda();
    const [item] = await listOf(app, tenantId);
    expect(item).toEqual({
      ...(await getAlert(id)),
      closedBy: { staffId, name: 'Ada', note: NOTE },
    });
    await sql('delete from staff."user" where id = $1::uuid', [staffId]);
    expect((await listOf(app, tenantId))[0]?.closedBy).toEqual({ staffId, name: null, note: NOTE });
  });

  it('nothing for one that is open, or that ended by itself', async () => {
    const t = await tenant();
    const [open, ended] = [stripeId(), stripeId()];
    for (const sub of [open, ended]) await api().billing_duplicate_open(t, sub, null);
    // Seen by a person first, which leaves an audit row of the same target.
    const seen = await app.call('alerts.acknowledge', { id: await newest(duplicateKey(ended)) });
    expect(seen.status).toBe(200);
    await sql('update platform.alerts set resolved_at = now() where key = $1', [
      duplicateKey(ended),
    ]);
    const items = await listOf(app, t);
    expect(items).toHaveLength(2);
    for (const item of items) expect(item).not.toHaveProperty('closedBy');
  });

  it('nothing for a caller who may not read the audit log', async () => {
    const { id, tenantId } = await closedByAda();
    const reader = adminTestApp({
      session: { staffId: newId(), roleKey: 'watcher', secondFactor: true },
      rolePermissions: async () => ['fleet.read'],
    });
    const [item] = await listOf(reader, tenantId);
    expect(item).toEqual(await getAlert(id));
    expect(JSON.stringify(item)).not.toContain(NOTE);
  });

  it('never for a customer: no such call in their API, no right in their database role', async () => {
    expect(Object.keys(contract)).not.toContain('alerts');
    for (const table of ['staff_audit', 'alerts'])
      await expect(
        withConn('client', 'platform', (c) => c.query(`select 1 from platform.${table} limit 1`)),
      ).rejects.toThrow('permission denied');
  });
});

// Until the staff app has its page of alerts, this query is how staff learn of a payment to settle.
describe('the daily list of docs/RUNBOOK.md', () => {
  const runbook = readFileSync(new URL('../../../../docs/RUNBOOK.md', import.meta.url), 'utf8');
  const [, query = ''] =
    /look at the open payment alerts\.\*\*[\s\S]*?```sql\n([\s\S]*?)```/.exec(runbook) ?? [];

  it('shows every rule and reason, each with its ids and what to do', async () => {
    const [twice, late, pending, latePending] = [
      await duplicate('cancelled'),
      await duplicate('cancelled', true),
      await duplicate('not_cancelled_yet'),
      await duplicate('not_cancelled_yet', true),
    ];
    // Typed as a whole: a reason that is added or renamed in the code does not compile here.
    const attach: Record<BillingUnattachedReason, RegExp> = {
      workspace_closed: /closed workspace.*refund/,
      other_customer: /another Stripe customer.*refund/,
      customer_of_another_workspace: /another workspace.*refund/,
    };
    const match: Record<UnmatchedPayment['reason'], RegExp> = {
      other_reference: /other_reference means/,
      unknown_signup: /unknown_signup means/,
      other_subscription: /other_subscription means/,
      other_purchase: /other_purchase means/,
    };
    const expected: [key: string, why: string, todo: RegExp][] = [
      [twice.key, 'cancelled', /^refund the invoice.*write to him/],
      [late.key, 'cancelled', /which period/],
      [pending.key, 'not_cancelled_yet', /^wait a day.*refund/],
      [latePending.key, 'not_cancelled_yet', /^wait a day; then cancel/],
      [(await unprovisioned('address_taken')).key, 'address_taken', /refund every paid invoice/],
      [(await unprovisioned('failed')).key, 'failed', /no refund before that/],
    ];
    for (const [why, todo] of Object.entries(attach))
      expected.push([(await unattached(why as BillingUnattachedReason)).key, why, todo]);
    for (const [why, todo] of Object.entries(match))
      expected.push([(await unmatched(why as UnmatchedPayment['reason'])).key, why, todo]);
    const older: Record<EndWishFailure, RegExp> = {
      refused: /set it to cancel on a day after the last paid day/,
      no_answer: /set it to cancel on a day after the last paid day/,
    };
    const ends = [];
    for (const [why, todo] of Object.entries(older))
      ends.push([(await endRefused(why as EndWishFailure)).key, why, todo] as const);
    const priced: Record<PriceDiffersReason, RegExp> = {
      archived: /not sold: activate its price at Stripe again/,
      differs: /not sold: take away at Stripe what was added/,
      missing: /not sold: see first whether STRIPE_SECRET_KEY/,
    };
    const unsold = [];
    for (const [why, todo] of Object.entries(priced))
      unsold.push({ why, todo, plan: (await priceDiffers(why as PriceDiffersReason)).planKey });
    const given: Record<string, RegExp> = {
      nobody: /name a person responsible for payment/,
      mail_failed: /the log of the server and the mail service/,
      other_terms: /give a price that fits, or take it back/,
      other_plan: /put the plan right/,
      price_moved: /give the price again/,
      other_mode: /give one of this mode/,
      taken_back_late: /give the price of before/,
      billed_before: /give back the difference at Stripe/,
      free_now: /end that subscription at Stripe, then give the price again/,
      resource_missing: /look at the price and the subscription at Stripe/,
    };
    const notCome = [];
    for (const [why, todo] of Object.entries(given))
      notCome.push({ why, todo, t: (await priceMissed(why)).t });
    const closed = await unattached();
    expect((await close(closed.id)).status).toBe(200);

    const rows = (await sql(query)) as Record<string, string | null>[];
    // The list names no key: a row is found by the id at the end of it.
    const rowsOf = (key: string) => {
      const id = key.slice(key.indexOf(':') + 1);
      return rows.filter((r) => [r.subscription, r.signup, r.payment_page].includes(id));
    };
    for (const [key, why, todo] of expected) {
      const found = rowsOf(key);
      expect(found, key).toHaveLength(1);
      expect(found[0]).toMatchObject({ why, invoice: 'in_1' });
      expect(found[0]?.subscription, key).toMatch(/^sub_/);
      expect(found[0]?.what_to_do, key).toMatch(todo);
    }
    // No payment, so no invoice.
    for (const [key, why, todo] of ends) {
      expect(rowsOf(key), key).toMatchObject([{ why, invoice: null }]);
      expect(rowsOf(key)[0]?.what_to_do, key).toMatch(todo);
    }
    for (const { why, todo, plan } of unsold) {
      const found = rows.filter((r) => r.plan === plan);
      expect(found, why).toMatchObject([{ code: 'billing_price_differs', why, invoice: null }]);
      expect(found[0]?.what_to_do, why).toMatch(todo);
    }
    for (const { why, todo, t } of notCome) {
      const found = rows.filter((r) => r.workspace === t);
      expect(found, why).toMatchObject([{ why, invoice: null }]);
      expect(found[0]?.code).toMatch(/^billing_price_(untold|refused)$/);
      expect(found[0]?.what_to_do, why).toMatch(todo);
    }
    for (const key of [twice.key, late.key, pending.key, latePending.key])
      expect(rowsOf(key)[0]?.keep_this_one).toMatch(/^sub_/);
    expect(rowsOf(closed.key)).toEqual([]);
  });
});

describe('billing_price_differs in the mail', () => {
  const TO = `close-${SUFFIX}@example.test`;
  const env = { ALERT_EMAILS: TO };
  type Mail = Parameters<typeof sendEmail>[0];
  /** The mails are looked for once a minute: each tick here is a minute after the one before. */
  let minute = 0;
  const nextMinute = () => new Date(Date.now() + ++minute * 60_000);
  afterAll(() =>
    withConn('admin', 'platform', (c) =>
      c.query('delete from platform.job_cursors where name like $1', [`${CODE}.%`]),
    ),
  );
  /** A tick of the rules, without a rule; what it sent about the alert `id`. Others' go the same way. */
  async function tick(
    id: string,
    send: (mail: Mail) => Promise<void> = async () => {},
    at: { now?: Date; budgetMs?: number; rules?: Parameters<typeof rulesPart>[0] } = {},
  ) {
    const mails: Mail[] = [];
    const part = rulesPart(at.rules ?? [], {
      alert: {
        env,
        send: (async (mail: Mail) => {
          if (!mail.idempotencyKey?.startsWith(`alert:${id}:`)) return;
          await send(mail);
          mails.push(mail);
        }) as unknown as typeof sendEmail,
      },
    });
    const summary = await runFleetTick({
      budgetMs: at.budgetMs ?? 60_000,
      now: at.now ?? nextMinute(),
      cursorPrefix: CODE,
      parts: [part],
    });
    expect(summary.errors).toEqual([]);
    return mails;
  }

  it('is mailed once, with the plan, the reason and what to do, and leads to the plan', async () => {
    const { id, planKey } = await priceDiffers('archived');
    const [mail, ...more] = await tick(id);
    expect(more).toEqual([]);
    const { title, body } = alertText('billing_price_differs', { planKey, reason: 'archived' });
    expect(mail).toMatchObject({ to: TO, subject: title, platform: true });
    expect(mail?.text).toContain(body);
    for (const text of [mail?.html, mail?.text]) {
      expect(text).toContain(`/plans/${planKey}`);
      expect(text).toContain('Open the plan');
      expect(text).not.toContain('/alerts?id=');
    }
    expect((await getAlert(id))?.notifiedAt).not.toBeNull();
    expect(await tick(id)).toEqual([]);
  });

  it.each([
    ['billing_price_untold', 'nobody'],
    ['billing_price_refused', 'other_terms'],
  ])('so is %s, once: a price promised to a company', async (rule, code) => {
    const { id, t, fire } = await priceMissed(code);
    const [mail, ...more] = await tick(id);
    expect(more).toEqual([]);
    const { title, body } = alertText(rule, { tenantId: t, code });
    expect(mail).toMatchObject({ to: TO, subject: title, platform: true });
    expect(mail?.text).toContain(body);
    expect(mail?.text).toContain(`/alerts?id=${id}`);
    // Tried again an hour later with the same end: it was said.
    expect(await fire()).toBe(true);
    expect(await tick(id)).toEqual([]);
  });

  it('a mail that could not be sent is sent by the next tick; a closed alert is not mailed', async () => {
    const { id } = await priceDiffers('missing');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failed = await tick(id, async () => {
      throw new Error('no mail today');
    });
    log.mockRestore();
    expect(failed).toEqual([]);
    expect((await getAlert(id))?.notifiedAt).toBeNull();
    expect(await tick(id)).toHaveLength(1);
    const closed = await priceDiffers('differs');
    expect((await close(closed.id)).status).toBe(200);
    expect(await tick(closed.id)).toEqual([]);
  });

  it('two ticks at once: one of them mails it', async () => {
    const { id } = await priceDiffers('archived');
    const now = nextMinute();
    const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 200));
    const both = await Promise.all([tick(id, slow, { now }), tick(id, slow, { now })]);
    expect(both.map((mails) => mails.length).sort()).toEqual([0, 1]);
  });

  it('one that is closed, or gets another reason, while an earlier one is mailed: as it is then', async () => {
    const [closed, changed] = [await priceDiffers('differs'), await priceDiffers('archived')];
    // The newest is mailed first.
    const first = await priceDiffers('missing');
    const mails: Mail[] = [];
    const part = rulesPart([], {
      alert: {
        env,
        send: (async (mail: Mail) => {
          mails.push(mail);
          if (!mail.idempotencyKey?.startsWith(`alert:${first.id}:`)) return;
          expect((await close(closed.id)).status).toBe(200);
          await changed.fire('missing');
        }) as unknown as typeof sendEmail,
      },
    });
    await runFleetTick({
      budgetMs: 60_000,
      now: nextMinute(),
      cursorPrefix: CODE,
      parts: [part],
    });
    const about = (id: string) => mails.filter((m) => m.idempotencyKey?.startsWith(`alert:${id}:`));
    expect(about(first.id)).toHaveLength(1);
    expect(about(closed.id)).toEqual([]);
    expect(about(changed.id).map((m) => m.text)).toEqual([expect.stringContaining('(missing)')]);
  });

  it('a mail that hangs: every rule was evaluated before it, and it is given up in time', async () => {
    const { id } = await priceDiffers('archived');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const order: string[] = [];
    const rule = defineAlertRule({
      code: `${CODE}_first`,
      severity: 'info',
      subjectKind: 'platform',
      everySeconds: 60,
      params: {},
      evaluate: async () => {
        order.push('rule');
        return [];
      },
    });
    const hangs = (mail: Mail) => {
      order.push('mail');
      return new Promise<void>((_, reject) =>
        mail.signal?.addEventListener('abort', () => reject(new Error('given up'))),
      );
    };
    const began = Date.now();
    expect(await tick(id, hangs, { rules: [rule], budgetMs: 3_000 })).toEqual([]);
    expect(Date.now() - began).toBeLessThan(10_000);
    log.mockRestore();
    expect(order).toEqual(['rule', 'mail']);
    expect((await getAlert(id))?.notifiedAt).toBeNull();
    expect(await tick(id)).toHaveLength(1);
  }, 20_000);

  it('the other payment alerts are not mailed, and a tick about some tenants mails none', async () => {
    const other = await unattached();
    expect(await tick(other.id)).toEqual([]);
    const { id } = await priceDiffers('archived');
    const part = rulesPart([], { alert: { env } });
    const summary = await runFleetTick({
      budgetMs: 60_000,
      cursorPrefix: CODE,
      tenantIds: [tenants[0] as string],
      parts: [part],
    });
    expect(summary.parts.rules).toEqual({ ran: false, units: 0 });
    expect((await getAlert(id))?.notifiedAt).toBeNull();
  });
});

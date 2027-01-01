// TUI26S03: a workspace whose cancelled subscription ended yesterday (autobuild/SPEC.md D2, D11, D13). Every
// procedure in every stage is the matrix (matrix.test.ts); here are the doors that are no procedure: an API
// key, the portal, jobs and a schedule, an incoming workflow call, the website chat, a payment page of its
// customers, an invitation, a share that is sent, and a directory (SCIM). The same doors are tried a moment
// before the last day, after the end, and after a new purchase. Then what stays open: signing in, `me.get`,
// `/billing`. One workspace, bought, cancelled and bought again through the app; Stripe is the stand-in.
import { type ConfigObject, FEATURE_KEYS } from '@erp/config';
import { commitChange, type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import {
  defineJob,
  defineSchedule,
  enqueueJob,
  type JobDef,
  runJob,
  runSchedules,
  syncSchedules,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth, inviteMember } from '../../src/auth/index.ts';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { registerServerJobs } from '../../src/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { createShare, readShare } from '../../src/share/store.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { portalApp, portalSignIn, seedPortalUser, signInAs, testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { createHook } from '../../src/workflows/hooks.ts';
import { setHookRuntime } from '../../src/workflows/testing.ts';
import { v1 } from '../api-keys/support.ts';
import { codeBox, post } from '../auth/support.ts';
import { platformSql } from '../billing/advance-support.ts';
import { DAY, daysPass, endOf, stateOf } from '../billing/ended-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  subscriptionsOf,
  testPlan,
} from '../billing/support.ts';
import type { InboxTenant } from '../inbox/support.ts';
import {
  postMessages,
  postSession,
  releaseWidgetRoutes,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from '../inbox/widget/http-support.ts';
import { errorOf, portalCall } from '../portal/limits-support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { newShare, personActor } from '../share/support.ts';
import { verifyDomain } from '../sso/support.ts';
import {
  clearPaymentsEnv,
  giveAccount,
  type PaymentsRig,
  paymentInput,
  prepared,
  startRig,
  tokenOf,
} from '../tenant-payments/support.ts';

const SEATS = 20;
const PURPOSE = 'test.ended';
const actor = { userId: null, staffId: null, requestId: 'ended-test' };
const jobName = (what: string) => `endedtest.${what}${newId().replaceAll('-', '').slice(-12)}`;

const start = newId();
const WORKFLOW: ConfigObject = {
  id: newId(),
  kind: 'workflow',
  key: 'x_wf_ended',
  rev: 1,
  body: {
    name: { en: 'Incoming' },
    enabled: true,
    start,
    trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [{ id: start, type: 'condition', when: { formula: '1 = 1' } }],
  },
} as ConfigObject;

let rig: BillingRig;
let pays: PaymentsRig;
let scratch: ScratchQueue;
let ws: Workspace;
let plan = '';
let subscriptionId = '';
/** Made while the workspace was open, and used at every try. */
let key = '';
let portal = { host: '', cookie: '', email: '' };
let hook = { id: '', secret: '' };
let chat: WidgetChannel;
let visitor = '';
let directory = { token: '', domain: '' };
const started: string[] = [];
let accountId = '';
let waits: JobDef;
let records: JobDef;
let scheduled: JobDef;
/** The jobs that ran, by their event, or by their name for a schedule. */
const ran: string[] = [];

const box = codeBox();
/** Made once the stand-in is set: it makes the process's Stripe client. */
let auth: ReturnType<typeof createAuth>;

/** A call of a member through an app that reads the workspace anew. */
const call = (procedure: string, input?: unknown, who = ws.members.admin.session) =>
  testApp().as(who, ws.host).call(procedure, input);
async function ok<T = Record<string, unknown>>(procedure: string, input?: unknown): Promise<T> {
  const res = await call(procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
const codeOf = (data: unknown) => (data as { code?: string } | undefined)?.code;

/** The billing stand-in is what the process talks to, but for the payments of the workspace itself. */
function billingEnv(): void {
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
}
async function withPayments<T>(work: () => Promise<T>): Promise<T> {
  pays.use();
  try {
    return await work();
  } finally {
    clearPaymentsEnv();
    billingEnv();
  }
}

/** Buys the plan through `billing.checkout` and the stand-in's page; the paid event attaches it. */
async function buy(): Promise<string> {
  const { url } = await ok<{ url: string }>('billing.checkout', { planKey: plan, seats: SEATS });
  const session = url.slice(url.lastIndexOf('/') + 1);
  const res = await fetch(`${rig.mock.url}/checkout/${session}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  expect(res.status).toBe(303);
  return rig.mock.state.sessions.get(session)?.subscription as string;
}

const inWrite = <T>(apply: Parameters<typeof commitChange<T>>[1]['apply']) =>
  commitChange<T>(ws.db, {
    actor,
    action: 'test.ended',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.ended', payload: {} }],
  });

/** A new payment page of the workspace for one of its customers: its token, or why there is none. */
const newPayment = () =>
  withPayments(() => inWrite((tx) => preparePayment(tx, paymentInput(PURPOSE))));

/** Queues `job` with an event; its id. */
const queued = (job: JobDef) => inWrite((tx) => enqueueJob(tx, job.name, {} as Json));
/** The worker takes the job of that event: what became of it. */
async function worked(job: JobDef, ref: string): Promise<string> {
  const { queue } = scratch;
  const data = { v: 1 as const, job: job.name, tenantId: ws.tenantId, ref, n: 0 };
  const id = await queue.send('bulk', data);
  for (let n = 0; n < 60; n += 1) {
    const found = (await queue.fetch('bulk', { tenantIds: [ws.tenantId] })).find(
      (j) => j.id === id,
    );
    if (found) return runJob(found, { queue, role: 'client' });
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the job was not fetched');
}

async function invited() {
  const email = `${unique('guest')}@example.test`;
  const headers = new Headers({ cookie: ws.members.admin.session.cookie });
  const { id } = await inviteMember(headers, ws.tenantId, email, [], auth);
  return { id, email };
}
type Invited = Awaited<ReturnType<typeof invited>>;
const invitations: Invited[] = [];

/** The directory (SCIM) makes or changes a person. */
const scim = (method: string, path: string, body: unknown) =>
  testApp().fetch(
    new Request(`https://${ws.host}/api/scim/v2${path}`, {
      method,
      headers: {
        authorization: `Bearer ${directory.token}`,
        'content-type': 'application/scim+json',
      },
      body: JSON.stringify(body),
    }),
  );
const activeOp = (value: boolean) => ({
  schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
  Operations: [{ op: 'replace', path: 'active', value }],
});
const person = () => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
  userName: `${unique('u')}@${directory.domain}`,
  active: true,
});
const people: string[] = [];

/** Every door, tried once, by what it answers. */
async function doors() {
  const out: Record<string, unknown> = {};

  const read = await v1(testApp(), ws.host, key, 'records/list', { typeId: DEAL });
  out.apiKey = [read.status, codeOf(read.body) ?? null];

  const page = await portalApp().fetch(portalCall(portal.host, 'portal.me', portal.cookie));
  out.portal = [page.status, page.status === 200 ? null : (await errorOf(page)).code];

  setHookRuntime(runtimeReader());
  const body = JSON.stringify({ title: newId() });
  const hooked = await testApp().fetch(
    new Request(`https://${ws.host}/api/hooks/${hook.id}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signWebhookBody(hook.secret, body, new Date()),
      },
      body,
    }),
  );
  out.workflowCall = hooked.status;

  const app = widgetApp();
  out.chatNewVisitor = (await postSession(app, ws.host, { key: chat.key })).status;
  out.chatWithToken = (await postMessages(app, ws.host, visitor, { text: 'Hello?' })).status;

  const payment = await newPayment();
  out.paymentNew = payment.ok ? 'ok' : payment.code;
  const token = started.pop() as string;
  out.paymentStarted = await withPayments(
    async () => (await testApp().fetch(new Request(`https://${ws.host}/api/pay/${token}`))).status,
  );

  const { id, email } = invitations.pop() as Invited;
  const guest = await signInAs(email, ws.host);
  const accepted = await authRouter(auth).fetch(
    post(ws.host, '/organization/accept-invitation', { invitationId: id }, guest.cookie),
  );
  out.invitation = accepted.status;

  const share = await createShare(
    ws.db,
    personActor(ws.members.admin.userId),
    newShare({ addresses: [`${unique('reader')}@mail.test`] }),
  );
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  out.share = (await readShare(ws.db, share.id))?.recipients.map((r) => r.state);

  const [waiting, recording] = [await queued(waits), await queued(records)];
  out.jobThatWaits = [await worked(waits, waiting), ran.includes(waiting)];
  out.jobThatRecords = [await worked(records, recording), ran.includes(recording)];
  if (!ran.includes(waiting)) leftWaiting.push(waiting);

  await withConn('dispatch', 'tenant', (c) =>
    c.query(`update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`, [
      scheduled.name,
    ]),
  );
  const { sent } = await runSchedules(scratch.queue, {
    tenantIds: [ws.tenantId],
    scheduleNames: [scheduled.name],
  });
  out.schedule = sent;
  const { queue } = scratch;
  for (const found of await queue.fetch('bulk', { batchSize: 20, tenantIds: [ws.tenantId] })) {
    expect(await runJob(found, { queue, role: 'client' })).toBe('done');
  }

  const gone = people.pop() as string;
  out.directory = {
    removes: (await scim('PATCH', `/Users/${gone}`, activeOp(false))).status,
    adds: (await scim('POST', '/Users', person())).status,
  };
  return out;
}
/** Events whose job was not run while the workspace was shut. */
const leftWaiting: string[] = [];

const OPEN = {
  apiKey: [200, null],
  portal: [200, null],
  workflowCall: 202,
  chatNewVisitor: 200,
  chatWithToken: 200,
  paymentNew: 'ok',
  paymentStarted: 303,
  invitation: 200,
  share: ['sent'],
  jobThatWaits: ['done', true],
  jobThatRecords: ['done', true],
  schedule: 1,
  directory: { removes: 200, adds: 201 },
};

let lastDay = '';
let dealId = '';

beforeAll(async () => {
  rig = await billingRig();
  pays = await startRig('gate');
  billingEnv();
  auth = createAuth({
    sendCode: box.sendCode,
    sendInvitation: async () => {},
    seatLimit: async () => 100,
  });
  await ensureStandardPlan();
  plan = await testPlan(rig, 'ended', { unitAmount: 1000 });
  scratch = await scratchQueue({ retryDelay: 0 });
  registerServerJobs();
  definePaymentPurpose({
    key: PURPOSE,
    ...{ paid: async () => {}, waiting: async () => {}, expired: async () => {} },
    ...{ refunded: async () => {}, disputed: async () => {}, differs: async () => {} },
  });
  const job = (what: string, account: 'waits' | 'records') =>
    defineJob({
      name: jobName(what),
      queue: 'bulk',
      feature: 'core',
      account,
      handler: async (ctx) => void ran.push(ctx.event?.id ?? ctx.job),
    });
  waits = job('waits', 'waits');
  records = job('records', 'records');
  scheduled = job('schedule', 'waits');
  defineSchedule({ name: scheduled.name, job: scheduled, everySeconds: 3600 });
  await syncSchedules(scratch.queue, { scheduleNames: [scheduled.name] });

  ws = await crmWorkspace('standard', [WORKFLOW]);
  const { tenantId, host } = ws;
  const on = FEATURE_KEYS.filter((k) => k !== 'admin.core');
  for (const feature of on) {
    await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
      feature,
    ]);
  }
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set features = $2::jsonb`,
    [tenantId, JSON.stringify(Object.fromEntries(on.map((k) => [k, true])))],
  );
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
     on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
    [tenantId, ws.members.admin.userId],
  );
  subscriptionId = await buy();

  const values = {
    [NAME]: 'Kept deal',
    [STAGE]: 'lead',
    [AMOUNT]: { amount: 1000, currency: 'EUR' },
  };
  dealId = (await ok<{ id: string }>('records.create', { typeId: DEAL, values })).id;
  const made = await ok<{ key: string }>('apiKeys.create', {
    id: newId(),
    name: 'Export',
    roleId: ROLE_IDS.viewer,
  });
  key = made.key;
  const email = `${unique('visitor')}@portal.test`;
  await seedPortalUser({ tenantId, email, name: 'Visitor' });
  const portalHost = portalHostFor(host.split('.')[0] as string);
  portal = { host: portalHost, email, cookie: (await portalSignIn(email, portalHost)).cookie };
  const { id, secret } = await createHook(
    ws.db,
    actor,
    { id: newId(), workflowId: WORKFLOW.id },
    // Who may have a secret is asked by the procedures (workflows/hook-rights.test.ts), not here.
    async () => {},
  );
  hook = { id, secret };
  await bindInbox(ws.db, actor, await publishedSchema(tenantId));
  chat = await widgetChannel(ws as unknown as InboxTenant);
  const session = await postSession(widgetApp(), host, { key: chat.key });
  visitor = ((await session.json()) as { token: string }).token;
  accountId = await withPayments(() => giveAccount(pays, tenantId));
  expect(accountId).toMatch(/^acct_/);
  for (let n = 0; n < 3; n += 1) {
    started.push(tokenOf(prepared(await newPayment()).payUrl));
    invitations.push(await invited());
  }
  const domain = `${unique('d')}.example`;
  await verifyDomain({ tenantId, host }, domain);
  directory = { domain, token: (await createScimToken(ws.db, actor, 'directory')).token };
  for (let n = 0; n < 3; n += 1) {
    const res = await scim('POST', '/Users', person());
    expect(res.status).toBe(201);
    people.push(((await res.json()) as { id: string }).id);
  }
}, 180_000);

afterAll(async () => {
  setHookRuntime(null);
  await releaseWidgetRoutes();
  if (scheduled) {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.schedules where name = $1', [scheduled.name]),
    );
  }
  await scratch?.drop();
  await closeJobsHarness();
  resetJobs();
  await pays?.close();
  vi.unstubAllEnvs();
  await rig?.close();
}, 60_000);

const passes = (days: number) => daysPass(rig, ws.tenantId, [subscriptionId], days);

describe('cancelled, before the last day', () => {
  it('every door is open, and a member works on', async () => {
    const { cancelEndsAt } = await ok<{ cancelEndsAt: string }>('billing.status');
    expect(await ok('billing.cancel', { endsAt: cancelEndsAt })).toMatchObject({
      endsAt: cancelEndsAt,
    });
    // An hour before.
    await passes((Date.parse(cancelEndsAt) - Date.now()) / DAY - 1 / 24);
    lastDay = (await ok<{ endsAt: string }>('billing.status')).endsAt;
    expect((Date.parse(lastDay) - Date.now()) / 60_000).toBeGreaterThan(50);
    expect(await doors()).toEqual(OPEN);
    await ok('records.create', { typeId: DEAL, values: { [NAME]: 'Late', [STAGE]: 'lead' } });
    expect(await ok('me.get')).toMatchObject({ stage: 'ok', subscriptionEndsAt: lastDay });
  }, 120_000);
});

describe('it ended yesterday', () => {
  beforeAll(async () => {
    await passes(1 / 24);
    await rig.mock.endPeriod(subscriptionId);
    await passes(1);
    // `daysPass` writes the clock of a debt, which stamps it with now; nothing was heard of one since.
    await platformSql(
      `update platform.tenant_billing set clock_event_at = now() - interval '30 days'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    );
    expect(await stateOf(ws.tenantId)).toMatchObject({ state: 'shut', stage: 'shut' });
    const end = await endOf(ws.tenantId);
    expect(end.cancelled).toBe(true);
    expect((Date.now() - (end.endedAt?.getTime() ?? 0)) / DAY).toBeCloseTo(1, 1);
  });

  it('every door is shut; a payment under way may finish, and a directory takes people away as in a debt', async () => {
    expect(await doors()).toEqual({
      apiKey: [402, 'TENANT_LOCKED'],
      portal: [402, 'TENANT_LOCKED'],
      workflowCall: 404,
      chatNewVisitor: 401,
      chatWithToken: 401,
      paymentNew: 'tenant_restricted',
      paymentStarted: 303,
      invitation: 402,
      share: ['cancelled'],
      jobThatWaits: ['again', false],
      jobThatRecords: ['done', true],
      schedule: 0,
      directory: { removes: 200, adds: 403 },
    });
    expect(leftWaiting).toHaveLength(1);
  }, 120_000);

  it('signing in works, `me.get` says until when the data is kept, and reading a record is refused', async () => {
    const { members, host } = ws;
    const { keptUntil } = await ok<{ keptUntil: string }>('billing.status');
    for (const who of [members.admin, members.sales]) {
      const session = await signInAs(who.email, host);
      const me = await call('me.get', undefined, session);
      expect(me.status).toBe(200);
      expect(me.data).toMatchObject({
        stage: 'shut',
        locked: true,
        ended: { keptUntil },
        // No debt: no day it became read-only, no alert that counts to one.
        ...{ readOnlyAt: null, billingAlert: null },
      });
      expect(me.data).not.toHaveProperty('subscriptionEndsAt');
      const list = await call('records.list', { typeId: DEAL }, session);
      expect([list.status, codeOf(list.data)]).toEqual([402, 'TENANT_LOCKED']);
    }
    expect((Date.parse(keptUntil) - Date.now()) / DAY).toBeCloseTo(89, 1);
  });

  it('every `billing.*` answers; there is nothing to take back', async () => {
    const status = await ok('billing.status');
    const ended = (await endOf(ws.tenantId)).endedAt?.toISOString();
    expect(status).toMatchObject({
      ...{ state: 'shut', stage: 'shut', locked: true, subscribed: false, billingUser: true },
      ...{ endedAt: ended, keepDays: 90, pastDueSince: null },
    });
    for (const field of [
      'endsAt',
      'cancelEndsAt',
      'openUntil',
      'endedDayUnknown',
      'payOpensDays',
    ]) {
      expect(status).not.toHaveProperty(field);
    }
    const member = await call('billing.status', undefined, ws.members.sales.session);
    expect(member.data).toMatchObject({ endedAt: ended, billingUser: false });
    const answers: Record<string, unknown> = {};
    const change = { planKey: plan, seats: SEATS };
    for (const [name, input] of [
      ['billing.plans', undefined],
      ['billing.portal', undefined],
      ['billing.preview', change],
      ['billing.change', { ...change, prorationDate: Math.floor(Date.now() / 1000) }],
      ['billing.cancel', { endsAt: ended }],
      ['billing.resume', undefined],
    ] as const) {
      const { status: http, data } = await call(name, input);
      const issue = (data as { data?: { issues?: { code: string }[] } })?.data?.issues?.[0];
      answers[name] = issue?.code ?? http;
    }
    expect(answers).toEqual({
      'billing.plans': 200,
      'billing.portal': 200,
      'billing.preview': 'no_subscription',
      'billing.change': 'no_subscription',
      'billing.cancel': 200,
      'billing.resume': 'already_ended',
    });
  });

  it('a debt that starts after the end opens nothing, and `billing.status` still names it', async () => {
    const since = new Date(Date.now() - 60_000);
    await platformApi('migrator').billing_set_past_due(ws.tenantId, since);
    try {
      expect(await stateOf(ws.tenantId)).toMatchObject({ state: 'shut', stage: 'shut' });
      expect(await ok('billing.status')).toMatchObject({
        stage: 'shut',
        pastDueSince: since.toISOString(),
        endedAt: expect.any(String),
      });
      expect(await ok('me.get')).toMatchObject({ locked: true, billingAlert: null });
      expect(codeOf((await call('records.list', { typeId: DEAL })).data)).toBe('TENANT_LOCKED');
    } finally {
      await platformApi('migrator').billing_set_past_due(ws.tenantId, null);
    }
  });
});

describe('bought again', () => {
  it('`billing.checkout` sells, the paid event opens every door at once, and what was there is there', async () => {
    const was = subscriptionId;
    subscriptionId = await buy();
    expect(subscriptionId).not.toBe(was);
    expect((await subscriptionsOf(ws.tenantId)).map((s) => s.status).sort()).toEqual([
      'active',
      'canceled',
    ]);
    expect(await stateOf(ws.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    const status = await ok('billing.status');
    expect(status).toMatchObject({ subscribed: true, cancelEndsAt: expect.any(String) });
    for (const field of ['endsAt', 'endedAt', 'openUntil'])
      expect(status).not.toHaveProperty(field);
    const me = await ok('me.get');
    expect(me).toMatchObject({ stage: 'ok', locked: false });
    for (const field of ['ended', 'subscriptionEndsAt']) expect(me).not.toHaveProperty(field);

    const { rows } = await ok<{ rows: { id: string }[] }>('records.list', { typeId: DEAL });
    expect(rows.map((r) => r.id)).toContain(dealId);
    expect(await doors()).toEqual(OPEN);
    // The job that waited while it was shut was done now, once.
    expect(ran.filter((event) => leftWaiting.includes(event))).toEqual(leftWaiting);
  }, 120_000);
});

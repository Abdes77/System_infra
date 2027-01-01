// A company on an offer that names two kinds of record (TOF1S07a; Q42.108; docs/design/part-42.md 4.4,
// 4.5): it adds and changes records of these two, whoever or whatever writes; everything it has of
// another kind is read, listed, searched, exported and deleted; comments and saved views work; and
// after a payment every kind is open again. The offers are the test's own.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore, ForbiddenError, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { explainAccess } from '../../src/access-explain.ts';
import { performAction, runProposalTool } from '../../src/ai/actions.ts';
import { createTenantCheckout } from '../../src/billing/index.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, sweepInbox } from '../../src/inbox/sweep.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { OFFER_KINDS_TTL_MS, offerKinds } from '../../src/limits/offer-kinds.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { PORTAL_LINK_HEADER } from '../../src/portal/rate.ts';
import { newPortalToken } from '../../src/portal/session.ts';
import {
  applyCalendlyDelivery,
  parseCalendlyDelivery,
} from '../../src/schedule/calendly-events.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { portalApp, portalSignIn, seedPortalUser, signInAs, testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  trialTenant,
} from '../billing/support.ts';
import {
  addChannel,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { portalCall } from '../portal/limits-support.ts';
import { seedLink } from '../portal/link-rows.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { calendlyInviteeDelivery } from '../schedule/calendly-fixtures.ts';
import { holdsOf, scheduleTenant } from '../schedule/support.ts';
import { offerOf, onKinds, putOn } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
});

const KINDS = ['contact', 'task'];
const CONTACT = objectOf('record_type', 'contact').id;
const LAST_NAME = objectOf('field', 'last_name', CONTACT).id;
const TASK = objectOf('record_type', 'task').id;
const TASK_TITLE = objectOf('field', 'title', TASK).id;
const en = (text: string) => ({ en: text });
const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };

/** A portal role and a page for a link that could do everything with deals and contacts. */
const [VISITOR, LINK_PAGE, BOT, ADDS_DEAL, ADDS_CONTACT] = Array.from({ length: 5 }, newId) as [
  string,
  string,
  string,
  string,
  string,
];
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const STEP = { deal: newId(), contact: newId() };
const workflow = (id: string, key: string, stepId: string, typeId: string, values: object) =>
  object(id, 'workflow', key, {
    name: en(key),
    enabled: true,
    start: stepId,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'role', roleId: BOT },
    steps: [{ id: stepId, type: 'createRecord', typeId, values }],
  });
const objects = [
  object(VISITOR, 'role', 'x_kinds_visitor', {
    name: en('Visitor'),
    audience: 'portal',
    grants: {},
    rules: { [DEAL]: everything, [CONTACT]: everything },
  }),
  object(LINK_PAGE, 'page', 'x_kinds_page', {
    title: en('Deal'),
    params: [{ name: 'deal', type: 'id', required: true }],
    vars: [],
    roles: [VISITOR],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en('Deal') } },
  }),
  object(BOT, 'role', 'x_kinds_bot', {
    name: en('Bot'),
    grants: {},
    rules: { [DEAL]: everything, [CONTACT]: everything },
  }),
  workflow(ADDS_DEAL, 'x_kinds_deal', STEP.deal, DEAL, {
    [NAME]: { formula: '"Copy of " & name' },
    [STAGE]: { formula: 'stage' },
  }),
  workflow(ADDS_CONTACT, 'x_kinds_contact', STEP.contact, CONTACT, {
    [LAST_NAME]: { formula: '"Copy of " & name' },
  }),
];

let ws: Workspace;
/** A record of each kind, made before the offer. */
let deal: { id: string; version: number };
let contact: { id: string; version: number };
const tenants: string[] = [];

/** A store that asks no rule, for what a test prepares and looks at. */
async function systemStore(db: TenantDb): Promise<RecordStore> {
  const schema = await publishedSchema(db.tenantId);
  const actor = { userId: null, staffId: null, requestId: 'offer-kinds-test' };
  return createRecordStore({ db, schema, policy: systemPolicy(), actor });
}
const countOf = async (typeId: string): Promise<number> =>
  (await (await systemStore(ws.db)).list({ typeId, limit: 200 })).rows.length;

const as = (m: Member, app = testApp()) => app.as(m.session, ws.host);
const dealValues = (name: string) => ({ [NAME]: name, [STAGE]: 'lead' });

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  tenants.push(ws.tenantId);
  await overrideFeatures(ws.tenantId, {
    'records.csv': true,
    'records.search': true,
    'api.keys': true,
    'workflows.core': true,
    'records.comments': true,
    'views.core': true,
    portal: true,
    'portal.links': true,
  });
  const store = await systemStore(ws.db);
  deal = await store.create(DEAL, { values: dealValues('Kept deal') as never });
  contact = await store.create(CONTACT, { values: { [LAST_NAME]: 'Kept' } });
  await onKinds(ws.tenantId, KINDS);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  resetJobs();
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

describe('a record of a third kind is refused', () => {
  /** Runs `write` and expects that no deal was added and the kept one is as it was. */
  async function addsNoDeal(write: () => Promise<void>): Promise<void> {
    const store = await systemStore(ws.db);
    const before = [await countOf(DEAL), await store.get(DEAL, deal.id)];
    await write();
    expect([await countOf(DEAL), await store.get(DEAL, deal.id)]).toEqual(before);
  }

  it.each(['sales', 'admin'] as const)('for a member with the role %s', async (role) => {
    const api = as(ws.members[role]);
    await addsNoDeal(async () => {
      const made = await api.call('records.create', { typeId: DEAL, values: dealValues('New') });
      expect([made.status, (made.data as { code?: string }).code]).toEqual([403, 'FORBIDDEN']);
      const changed = await api.call('records.update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: deal.version,
        values: { [NAME]: 'Changed' },
      });
      expect(changed.status).toBe(403);
    });
    const ok = await api.call('records.create', {
      typeId: CONTACT,
      values: { [LAST_NAME]: `By ${role}` },
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
  });

  it('for an API key', async () => {
    const { key } = await keyFor(ws, ROLE_IDS.admin);
    const app = testApp();
    await addsNoDeal(async () => {
      const made = await v1(app, ws.host, key, 'records/create', {
        typeId: DEAL,
        values: dealValues('By a key'),
      });
      expect(made.status).toBe(403);
    });
    const ok = await v1(app, ws.host, key, 'records/create', {
      typeId: CONTACT,
      values: { [LAST_NAME]: 'By a key' },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it('for an import, direct and started', async () => {
    const api = as(ws.members.admin);
    const csv = 'name,stage\r\nImported,lead\r\n';
    const upsert = `id,name,stage\r\n${deal.id},Imported,lead\r\n`;
    await addsNoDeal(async () => {
      for (const dryRun of [true, false]) {
        const input = { typeId: DEAL, mode: 'create', dryRun, csv };
        expect((await api.call('records.importCsv', input)).status, `dryRun ${dryRun}`).toBe(403);
      }
      const over = { typeId: DEAL, mode: 'upsert', dryRun: false, csv: upsert };
      expect((await api.call('records.importCsv', over)).status).toBe(403);
      const started = { typeId: DEAL, mode: 'create', csv };
      expect((await api.call('records.importStart', started)).status).toBe(403);
      await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    });
    const ok = await answer<{ created: number }>(
      api.call('records.importCsv', {
        typeId: CONTACT,
        mode: 'create',
        dryRun: false,
        csv: 'last_name\r\nImported\r\n',
      }),
    );
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(ok.data.created).toBe(1);
  });

  it('for an import that was started before the offer, when its job runs', async () => {
    const api = as(ws.members.admin);
    await putOn(ws.tenantId, null);
    const res = await answer<{ importId: string }>(
      api.call('records.importStart', {
        typeId: DEAL,
        mode: 'create',
        csv: 'name,stage\r\nStarted before,lead\r\n',
      }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await onKinds(ws.tenantId, KINDS);
    await addsNoDeal(async () => {
      await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    });
    const state = await answer<{ status: string; created: number }>(
      api.call('records.importStatus', { importId: res.data.importId }),
    );
    expect(state.data.created).toBe(0);
    expect(['queued', 'running']).not.toContain(state.data.status);
  });

  it('for a workflow that runs as the person who started it', async () => {
    const acting = { kind: 'user', userId: ws.members.admin.userId, roleId: null } as const;
    const { store } = await principalOf(ws.db, acting, 'offer-kinds-test');
    await addsNoDeal(async () => {
      const made = store.create(DEAL, { values: dealValues('As a person') as never });
      await expect(made).rejects.toBeInstanceOf(ForbiddenError);
    });
    expect((await store.create(CONTACT, { values: { [LAST_NAME]: 'As a person' } })).version).toBe(
      1,
    );
  });

  it('for a workflow: the run ends with the reason, and is not tried again', async () => {
    const run = async (workflowId: string) => {
      const started = await startRun(
        ws.db,
        null,
        {
          workflowId,
          trigger: { kind: 'button', recordId: deal.id, commandId: newId() },
          startedBy: ws.members.admin.userId,
          depth: 1,
        },
        { runtime: runtimeReader() },
      );
      if (!('runId' in started)) throw new Error(JSON.stringify(started));
      await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
      const [row] = await ws.db.read((tx) =>
        tx.query<{ status: string; step: string | null; attempts: number }>(
          `select r.status, s.error_code as step,
                  (select count(*)::int from tenant.workflow_step_runs x
                    where x.tenant_id = r.tenant_id and x.run_id = r.id) as attempts
             from tenant.workflow_runs r
             join tenant.workflow_step_runs s on s.tenant_id = r.tenant_id and s.run_id = r.id
            where r.tenant_id = $1::uuid and r.id = $2::uuid`,
          [tx.tenantId, started.runId],
        ),
      );
      return row;
    };
    await addsNoDeal(async () => {
      expect(await run(ADDS_DEAL)).toEqual({ status: 'failed', step: 'forbidden', attempts: 1 });
    });
    const before = await countOf(CONTACT);
    expect(await run(ADDS_CONTACT)).toMatchObject({ status: 'done', step: null });
    expect(await countOf(CONTACT)).toBe(before + 1);
  });

  it('for the assistant: it proposes none, and one proposed before is not performed', async () => {
    const ctx = await contextOf(ws, ws.members.admin, ['core', 'ai.chat', 'ai.actions']);
    const propose = (typeId: string, values: Record<string, unknown>) =>
      runProposalTool(
        ctx,
        { id: newId(), name: 'propose_create', input: { typeId, values } } as never,
        { made: [], max: 3, workflows: false },
      );
    const perform = (typeId: string, values: Record<string, string>) =>
      performAction(ctx, newId(), { kind: 'create', typeId, recordId: newId(), values });
    await addsNoDeal(async () => {
      const { result, draft } = await propose(DEAL, dealValues('Proposed'));
      expect(result.output).toMatchObject({ error: 'forbidden' });
      expect(draft).toBeUndefined();
      await expect(perform(DEAL, dealValues('Old'))).rejects.toMatchObject({
        name: 'ProposalRefusal',
        code: 'forbidden',
      });
    });
    expect(await perform(CONTACT, { [LAST_NAME]: 'Old' })).toMatchObject({ version: 1 });
    expect((await propose(CONTACT, { [LAST_NAME]: 'Proposed' })).draft).toBeDefined();
  });

  it('for a person of the portal, and for a public link', async () => {
    const email = `visitor-${newId().slice(-12)}@offer-kinds.test`;
    await seedPortalUser({ tenantId: ws.tenantId, email, roleIds: [VISITOR] });
    const portalHost = portalHostFor(ws.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, portalHost);
    const token = newPortalToken();
    await seedLink(ws.tenantId, ws.members.admin.userId, {
      token,
      typeId: DEAL,
      recordId: deal.id,
      roleId: VISITOR,
      pageId: LINK_PAGE,
      paramName: 'deal',
    });
    const app = portalApp();
    const create = (typeId: string, values: object) =>
      app.fetch(portalCall(portalHost, 'portal.records.create', cookie, { typeId, values }));
    const asLink = (procedure: string, input: object) => {
      const request = portalCall(portalHost, procedure, undefined, input);
      request.headers.set(PORTAL_LINK_HEADER, token);
      return app.fetch(request);
    };
    await addsNoDeal(async () => {
      expect((await create(DEAL, dealValues('By the portal'))).status).toBe(403);
      const changed = await app.fetch(
        portalCall(portalHost, 'portal.records.update', cookie, {
          typeId: DEAL,
          id: deal.id,
          expectedVersion: deal.version,
          values: { [NAME]: 'Changed' },
        }),
      );
      expect(changed.status).toBe(403);
      const linked = await asLink('portal.records.create', {
        typeId: DEAL,
        values: dealValues('By a link'),
      });
      // A link is nobody for a procedure that writes, whatever the offer says.
      expect(linked.status).toBe(401);
    });
    // What is there is still shown to both.
    const read = { typeId: DEAL, id: deal.id };
    expect(
      (await app.fetch(portalCall(portalHost, 'portal.records.get', cookie, read))).status,
    ).toBe(200);
    expect((await asLink('portal.records.get', read)).status).toBe(200);
    const made = await create(CONTACT, { [LAST_NAME]: 'By the portal' });
    expect(made.status, await made.clone().text()).toBe(200);
  });
});

describe('what the company has stays', () => {
  it('a deal is read, listed, searched, exported and, in the end, deleted', async () => {
    const api = as(ws.members.admin);
    const store = await systemStore(ws.db);
    const own = await store.create(DEAL, { values: dealValues('Zebra crossing') as never });
    const get = await api.call('records.get', { typeId: DEAL, id: own.id });
    expect(get.status).toBe(200);
    const list = await answer<{ rows: { id: string }[] }>(
      api.call('records.list', { typeId: DEAL, limit: 200 }),
    );
    expect(list.data.rows.map((r) => r.id)).toContain(own.id);
    const found = await api.call('records.search', { query: 'Zebra' });
    expect(found.status, JSON.stringify(found.data)).toBe(200);
    expect(JSON.stringify(found.data)).toContain(own.id);
    const csv = await answer<{ csv: string }>(api.call('records.exportCsv', { typeId: DEAL }));
    expect(csv.data.csv).toContain('Zebra crossing');
    const gone = await api.call('records.remove', {
      typeId: DEAL,
      id: own.id,
      expectedVersion: own.version,
    });
    expect(gone.status, JSON.stringify(gone.data)).toBe(200);
    expect(await store.get(DEAL, own.id)).toBeNull();
  });

  it('the configuration offers no "New" and no "Edit" for deals, and both for the two kinds', async () => {
    type Type = { id: string; access: Record<string, { allow: boolean }> };
    const res = await answer<{ config: { recordTypes: Type[] } }>(
      as(ws.members.admin).call('config.resolved'),
    );
    const access = (id: string) => {
      const type = res.data.config.recordTypes.find((t) => t.id === id);
      return ['create', 'update', 'read', 'delete'].map((a) => type?.access[a]?.allow);
    };
    expect(access(DEAL)).toEqual([false, false, true, true]);
    for (const id of [CONTACT, TASK]) expect(access(id)).toEqual([true, true, true, true]);
  });

  it('a task is added and changed, a deal is commented on, and a view of deals is saved', async () => {
    const api = as(ws.members.admin);
    const made = await answer<{ id: string; version: number }>(
      api.call('records.create', { typeId: TASK, values: { [TASK_TITLE]: 'Call back' } }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const changed = await api.call('records.update', {
      typeId: TASK,
      id: made.data.id,
      expectedVersion: made.data.version,
      values: { [TASK_TITLE]: 'Call back today' },
    });
    expect(changed.status).toBe(200);
    const comment = await api.call('comments.create', {
      typeId: DEAL,
      recordId: deal.id,
      body: 'Ask again in spring',
    });
    expect(comment.status, JSON.stringify(comment.data)).toBe(200);

    const draft = await answer<{ draft: { rev: number } }>(api.call('builder.draftGet'));
    expect(draft.status, JSON.stringify(draft.data)).toBe(200);
    const view = {
      id: newId(),
      kind: 'view',
      key: 'x_kinds_deals',
      body: { name: en('Deals'), typeId: DEAL, columns: [NAME] },
    };
    const saved = await answer<{ rev: number; baseVersion: number }>(
      api.call('builder.draftApply', {
        expectedRev: draft.data.draft.rev,
        ops: [{ op: 'add', object: view }],
      }),
    );
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    const published = await api.call('builder.publish', {
      baseVersion: saved.data.baseVersion,
      expectedRev: saved.data.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
  });

  it('a link rule that asks for the right to change a quote admits nothing; the plain right stays', async () => {
    // The CRM role "Sales" removes its own lines of a quote it may change, "Admin" every line.
    const { sales, admin } = ws.members;
    const quoteType = objectOf('record_type', 'quote').id;
    const lineType = objectOf('record_type', 'quote_line').id;
    const lineField = (key: string) => objectOf('field', key, lineType).id;
    await putOn(ws.tenantId, null);
    const quote = await (await contextOf(ws, sales)).store.create(quoteType, { values: {} });
    const line = await (await contextOf(ws, sales)).store.create(lineType, {
      values: {
        [lineField('quote')]: quote.id,
        [lineField('product')]: 'Engine',
        [lineField('quantity')]: 1,
        [lineField('unit_price')]: { amount: 100, currency: 'EUR' },
      },
    });
    const removes = async (member: Member) =>
      (await contextOf(ws, member)).store.allows(lineType, 'delete', line.id);
    expect([await removes(sales), await removes(admin)]).toEqual([true, true]);
    await onKinds(ws.tenantId, KINDS);
    expect([await removes(sales), await removes(admin)]).toEqual([false, true]);
  });

  it('the explanation of a right shows the narrowed one and names no refused role', async () => {
    const member = ws.members.sales;
    const asker = await contextOf(ws, ws.members.admin, ['core']);
    const explain = async (typeId: string) => {
      const found = await explainAccess({
        db: ws.db,
        tenantId: ws.tenantId,
        features: ['core'],
        requestId: 'offer-kinds-test',
        asker: asker as never,
        userId: member.userId,
        typeId,
      });
      if (!found) throw new Error('no explanation');
      return found;
    };
    const deals = await explain(DEAL);
    const allowed = Object.fromEntries(deals.total.actions.map((a) => [a.action, a.allow]));
    expect(allowed).toMatchObject({ read: true, create: false, update: false, delete: true });
    expect(deals.total.refusals).toEqual([]);
    for (const role of deals.roles) expect(role.refusals).toEqual([]);
    const contacts = await explain(CONTACT);
    expect(contacts.total.actions.find((a) => a.action === 'create')?.allow).toBe(true);
  });
});

describe('the two stores that write as the system', () => {
  it('a received message waits as it arrived, is not tried again, and becomes records once the kinds are there', async () => {
    const t = await inboxTenant('ofkinds');
    tenants.push(t.tenantId);
    await onKinds(t.tenantId, KINDS);
    const channel = await addChannel(t, 'test');
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'Anyone there?' }));
    const sweepContext = (): JobContext => ({
      job: INBOX_SWEEP_JOB,
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      idempotencyKey: `${INBOX_SWEEP_JOB}:${newId()}`,
      commit: (change) => commitChange(t.db, change),
    });
    const sweepLater = async () => {
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_messages set updated_at = now() - interval '1 hour'
            where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      await sweepInbox(sweepContext());
      const [found] = await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.outbox
          where tenant_id = $1::uuid and topic = 'inbox.message.staged'
            and payload->>'messageId' = $2`,
        [messageId],
      );
      return found?.n;
    };

    expect((await inboxRecords(t.tenantId)).offered).toBe(false);
    const arrived = await messageRow(t, messageId);
    expect(arrived).toMatchObject({ state: 'staged' });
    await ingestStaged(jobContext(t, messageId));
    expect(await messageRow(t, messageId)).toEqual(arrived);
    for (const key of ['lead', 'inbox_conversation', 'inbox_message'] as const) {
      expect(await recordsOf(t, key), key).toEqual([]);
    }
    // Its own event alone: a later sweep adds none.
    expect(await sweepLater()).toBe(1);
    expect(await sweepLater()).toBe(1);

    await putOn(t.tenantId, null);
    expect(await sweepLater()).toBe(2);
    await ingestStaged(jobContext(t, messageId));
    expect(await messageRow(t, messageId)).toMatchObject({ state: 'stored' });
    expect(await recordsOf(t, 'inbox_message')).toHaveLength(1);
  });

  it('a booking is refused and what is booked is still read and removed; with the kind it is made', async () => {
    const t = await scheduleTenant('ofkinds');
    tenants.push(t.tenantId);
    const book = async () => {
      const { store, bindings } = await scheduleRecords(t.tenantId);
      const f = bindings.schedule_booking.fields;
      return store.create(bindings.schedule_booking.typeId, {
        values: {
          [f.title]: 'Intro call',
          [f.starts_at]: '2031-01-02T09:00:00.000Z',
          [f.ends_at]: '2031-01-02T09:30:00.000Z',
          [f.status]: 'confirmed',
          [f.customer_email]: 'ada@example.test',
          [f.source]: 'calendly',
        },
      });
    };
    const kept = await book();
    await onKinds(t.tenantId, KINDS);
    await expect(book()).rejects.toBeInstanceOf(ForbiddenError);
    // A delivery of Calendly is refused before a hold takes the time, each time it is sent.
    const delivery = parseCalendlyDelivery(
      calendlyInviteeDelivery({
        event: 'invitee.created',
        inviteeUuid: newId(),
        eventUuid: newId(),
        start: '2031-04-01T15:00:00.000000Z',
        end: '2031-04-01T15:30:00.000000Z',
      }),
    );
    if (!delivery) throw new Error('the delivery does not parse');
    for (let sent = 0; sent < 2; sent++) {
      await expect(applyCalendlyDelivery(t.tenantId, delivery)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(await holdsOf(t.tenantId)).toEqual([]);
    }
    const { store, bindings, offered } = await scheduleRecords(t.tenantId);
    expect(offered).toBe(false);
    const { typeId } = bindings.schedule_booking;
    expect((await store.get(typeId, kept.id))?.id).toBe(kept.id);
    await store.remove(typeId, kept.id, { expectedVersion: kept.version });
    await onKinds(t.tenantId, [...KINDS, 'schedule_booking']);
    expect((await book()).typeId).toBe(typeId);
    expect(await applyCalendlyDelivery(t.tenantId, delivery)).toBe('booked');
  });
});

describe('after the payment', () => {
  let rig: BillingRig;
  beforeAll(async () => {
    await ensureStandardPlan();
    rig = await billingRig();
  }, 60_000);
  afterAll(async () => {
    await rig.close();
  });

  it('the third kind is open at the first request that reads the kinds anew, 30 seconds later at the latest', async () => {
    const t = await trialTenant(rig, await offerOf({ kinds: ['x_kept'] }), 5);
    tenants.push(t.tenantId);
    const [KEPT, KEPT_NAME, THIRD, THIRD_NAME, OWNER] = Array.from({ length: 5 }, newId) as [
      string,
      string,
      string,
      string,
      string,
    ];
    const type = (id: string, key: string, labelFieldId: string) =>
      object(id, 'record_type', key, {
        name: en(key),
        pluralName: en(key),
        storage: 'json',
        labelFieldId,
      });
    const text = (id: string, typeId: string) =>
      object(id, 'field', 'x_name', { typeId, name: en('Name'), order: 1, type: 'text' });
    const db = getTenantDb(t.tenantId);
    const actor = { userId: null, staffId: null, requestId: 'offer-kinds-paid' };
    const [state] = await db.read((tx) =>
      tx.query<{ v: string }>('select published_version::text as v from tenant.config_state'),
    );
    await commitVersion(db, actor, {
      source: 'upgrade',
      expectedVersion: Number(state?.v),
      pins: [],
      doc: {
        schemaVersion: 1,
        objects: [
          type(KEPT, 'x_kept', KEPT_NAME),
          text(KEPT_NAME, KEPT),
          type(THIRD, 'x_third', THIRD_NAME),
          text(THIRD_NAME, THIRD),
          object(OWNER, 'role', 'x_owner', {
            name: en('Owner'),
            grants: {},
            rules: { [KEPT]: everything, [THIRD]: everything },
          }),
        ],
      },
    } as never);
    await setUserRoles(db, actor, t.ownerId, [OWNER]);

    vi.useFakeTimers({ toFake: ['Date'] });
    const session = await signInAs(t.ownerEmail, t.host, rig.app);
    const api = rig.app.as(session, t.host);
    const add = (typeId: string, field: string) =>
      api.call('records.create', { typeId, values: { [field]: 'One' } });
    expect((await add(KEPT, KEPT_NAME)).status).toBe(200);
    expect((await add(THIRD, THIRD_NAME)).status).toBe(403);

    await createTenantCheckout(
      {
        tenantId: t.tenantId,
        planKey: 'standard',
        seats: 1,
        email: t.ownerEmail,
        successUrl: `https://${t.host}/billing?checkout=done`,
        cancelUrl: `https://${t.host}/billing`,
        seatsInUse: async () => 1,
      },
      { stripe: rig.stripe },
    );
    const open = [...rig.mock.state.sessions.values()].find(
      (s) => (s as { metadata?: { tenantId?: string } }).metadata?.tenantId === t.tenantId,
    );
    await rig.mock.pay((open as { id: string }).id);
    const [paid] = await withConn('migrator', 'platform', (c) =>
      c.query('select status from auth.subscription where reference_id = $1::uuid', [t.tenantId]),
    );
    expect(paid).toMatchObject({ status: 'active' });

    vi.setSystemTime(Date.now() + OFFER_KINDS_TTL_MS);
    const made = await add(THIRD, THIRD_NAME);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(await offerKinds(t.tenantId)).toBeNull();
  }, 60_000);
});

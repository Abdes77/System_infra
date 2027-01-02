// The stage matrix (KE, docs/design/part-01.md 2.5 and section 5, item 1.8): every procedure of the
// tenant contract that runs on a tenant host, in each of the four non-payment stages, is allowed or
// refused as its `effect` and `lockExempt` say; app-scope procedures do not follow any tenant's
// stage; accepting an invitation is refused in `restricted`; reads, search and CSV export answer
// there. Then the date formula of `platform_api.billing_stage` (migration 0103) against
// `stageOf`, and K1: the function with tenant B's id reveals nothing but the stage and the dates.
// A procedure without `effect` is proven refused in unclassified.test.ts (it mocks the contract).
import { contract, contractToJson, EFFECTS, type ProcedureMeta } from '@erp/api-contract';
import { FEATURE_KEYS } from '@erp/config';
import { BILLING_STAGES, type BillingStageName, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { MODULE_PARTS } from '@erp/module-registry';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  authRouter,
  createAuth,
  inviteMember,
  provisionOrganization,
} from '../../src/auth/index.ts';
import { stageOf } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { codeBox, cookieOf, post, sql } from '../auth/support.ts';
import { AMOUNT, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

const DAY = 86_400_000;
const STAGE_CODES = ['TENANT_LOCKED', 'TENANT_READ_ONLY'];

/** Every procedure of the contract with its meta, from the JSON form other tools read. */
const all = contractToJson(contract).procedures.map((p) => ({
  name: p.path,
  meta: p.meta as unknown as ProcedureMeta,
}));
/** The procedures a tenant host answers: scope `tenant`, and scope `public` on a tenant host. */
const onTenantHost = all.filter((p) => p.meta.scope === 'tenant' || p.meta.scope === 'public');
const appScope = all.filter((p) => p.meta.scope === 'app');

/** What the stage must answer, written from the rule (design 2.5), not from the code under test. */
function expected(meta: ProcedureMeta, stage: BillingStageName): string | null {
  if (meta.lockExempt) return null;
  if (stage === 'shut') return 'TENANT_LOCKED';
  if (stage === 'restricted' && meta.effect !== 'read') return 'TENANT_READ_ONLY';
  return null;
}

/** Days back the overdue payment starts for each stage, with the default 14 and 30 days. */
const DAYS_BACK: Record<BillingStageName, number | null> = {
  ok: null,
  past_due: 1,
  restricted: 15,
  shut: 31,
};

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

async function setOverdue(tenantId: string, since: Date | null): Promise<void> {
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [tenantId, since],
  );
}

async function setStage(tenantId: string, stage: BillingStageName): Promise<void> {
  const back = DAYS_BACK[stage];
  await setOverdue(tenantId, back === null ? null : new Date(Date.now() - back * DAY));
  expect((await platformApi().billing_stage(tenantId)).stage).toBe(stage);
}

interface Overrides {
  graceDays?: number;
  graceUntil?: Date | null;
  shutDays?: number;
  shutUntil?: Date | null;
}
async function setOverrides(tenantId: string, o: Overrides): Promise<void> {
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, grace_days, grace_until, shut_days, shut_until)
     values ($1::uuid, $2, $3, $4, $5)
     on conflict (tenant_id) do update
       set grace_days = $2, grace_until = $3, shut_days = $4, shut_until = $5`,
    [tenantId, o.graceDays ?? 14, o.graceUntil ?? null, o.shutDays ?? 30, o.shutUntil ?? null],
  );
}

/** Every feature a tenant may have on, so no procedure answers 404 for a missing feature. */
async function allFeaturesOn(tenantId: string): Promise<void> {
  const keys = FEATURE_KEYS.filter((k) => k !== 'admin.core');
  const on = Object.fromEntries(keys.map((k) => [k, true]));
  for (const key of keys) {
    await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
      key,
    ]);
  }
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set features = $2::jsonb`,
    [tenantId, JSON.stringify(on)],
  );
}

const deal = (name: string) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: { amount: 1000, currency: 'EUR' },
});

const codeOf = (data: unknown): string | undefined =>
  data && typeof data === 'object' ? (data as { code?: string }).code : undefined;

let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace();
  await allFeaturesOn(ws.tenantId);
}, 120_000);

describe('the classification of the contract', () => {
  it('every procedure of the contract sets an explicit effect', () => {
    expect(all.length).toBeGreaterThan(30);
    const missing = all.filter((p) => !EFFECTS.includes(p.meta.effect as never)).map((p) => p.name);
    expect(missing).toEqual([]);
  });

  it('of tenant payments only giving money back goes on in every stage (Q45.909)', () => {
    const of = all.filter((p) => p.name.startsWith('payments.'));
    const answers = Object.fromEntries(
      of.map((p) => [p.name, (['restricted', 'shut'] as const).map((s) => expected(p.meta, s))]),
    );
    expect(answers).toEqual({
      'payments.account.get': [null, 'TENANT_LOCKED'],
      'payments.account.connect': ['TENANT_READ_ONLY', 'TENANT_LOCKED'],
      'payments.account.disconnect': ['TENANT_READ_ONLY', 'TENANT_LOCKED'],
      'payments.refund': [null, null],
    });
  });

  it('of the websites only looking at one and what ends something goes on in every stage (TWS1S09)', () => {
    const of = all.filter((p) => /^(sites|siteImages|siteDomains)\./.test(p.name));
    const answers = Object.fromEntries(
      of.map((p) => [p.name, (['restricted', 'shut'] as const).map((s) => expected(p.meta, s))]),
    );
    const read = [null, 'TENANT_LOCKED'];
    const change = ['TENANT_READ_ONLY', 'TENANT_LOCKED'];
    const always = [null, null];
    expect(answers).toEqual({
      'sites.list': read,
      'sites.get': always,
      'sites.versions': read,
      'sites.create': change,
      'sites.rename': change,
      'sites.previewLink': change,
      'sites.endPreviewLinks': always,
      'sites.approve': change,
      'sites.withdraw': always,
      'sites.feedback': change,
      'sites.pause': always,
      'sites.resume': change,
      'sites.back': change,
      'sites.saveVersion': change,
      // What strangers sent: no enquiry is lost over a bill (TWS8S04n).
      'sites.entries.list': read,
      'sites.entries.get': read,
      'sites.entries.forRecord': read,
      'sites.entries.accept': always,
      'sites.entries.discard': always,
      'siteImages.add': change,
      'siteDomains.list': read,
      'siteDomains.request': change,
      'siteDomains.verify': change,
      'siteDomains.remove': change,
    });
  });

  it('classifies the procedures the design names', () => {
    const effectOf = Object.fromEntries(all.map((p) => [p.name, p.meta.effect]));
    const reads = `records.list records.get records.totals records.labels records.exportCsv
      records.search config.resolved builder.draftGet builder.versions members.list domains.list
      branding.get signup.regions signup.status signup.terms tenants.mine me.get billing.status staffAccess.list
      org.unitsList org.groupsList org.membershipGet connections.types connections.list
      connections.calls connections.oauth.status dataSources.rows importSchedules.list emailDomains.list emailSenders.list emailSettings.get emailLog.list
      emailSuppressions.check device.open device.settingsGet assistant.settingsGet assistant.turn offline.settingsGet people.list notifications.list
      notifications.prefsGet notifications.defaultsGet workflows.check records.history
      records.uniqueStatus files.pending files.info files.download approvals.list
      approvals.get workflowHooks.list workflows.list workflows.runs workflows.runGet
      comments.list print.templates print.preview print.emailPreview print.outputGet
      print.outputList print.outputDownload inbox.settings.get
      inbox.channels.list inbox.conversations.list inbox.conversations.get inbox.messages.list
      inbox.conversations.replyOptions
      inbox.leads.list inbox.leads.timeline inbox.whatsapp.templates.list
      records.importStatus limits.status shell.module billing.plans
      billing.preview records.computed formulas.check formulas.functions formulas.plans
      formulas.status offline.policy offline.devices offline.devicesAll offline.check settings.module.get
      settings.module.list
      design.settingsGet schedule.settings.get schedule.slots schedule.bookings.upcoming
      schedule.calendars.list
      inbox.ai.settings.get inbox.leads.settings.get inbox.leads.assessment.get
      inbox.leads.suggestions.list knowledge.sources.list knowledge.items.list knowledge.search
      knowledge.profile.get
      changes.since portalSettings.get portalUsers.list portalLinks.options portalLinks.list portalDomains.list
      sites.list sites.get sites.versions siteDomains.list
      sites.entries.list sites.entries.get sites.entries.forRecord
      signin.policyGet signin.account
      signin.devices signin.networkGet signin.ssoList signin.scimTokens signin.directoryGroups
      signin.directoryMapGet money.context money.entities.list money.currencies.list
      money.rates.list money.rates.table access.explain access.viewers audit.list ai.conversationList
      ai.conversationGet money.packs.list money.numbering.list
      money.packs.status money.packs.defaults knowledge.playbook.get
      publicApi.self publicApi.schema apiKeys.list apiKeys.usage
      screens.check webhooks.events webhooks.list webhooks.deliveries
      intake.projects.list intake.projects.get intake.runs.get intake.tables.get
      intake.plan.get intake.preview.get intake.report.get intake.report.skipped
      intake.setup.get
      intake.setup.ops
      finance.tax.codes.list finance.tax.settings.get finance.tax.registrations.list
      finance.vat.history
      finance.periods.list
      invoicing.documents.calculate invoicing.payments.list invoicing.settings.get
      voice.recordingList
      payments.account.get
      screens.sharedGet screens.sharedList
      personal.pages.list personal.pages.get`.split(/\s+/);
    // Every declared view, a retired one too: by its name, never by the meta judged here.
    for (const { views } of MODULE_PARTS) {
      for (const view of views) reads.push(`views.${view.fullName}`);
    }
    // What costs money: the AI, a plan or seat change and a workspace's Checkout (design part 6,
    // 4.3), taking a cancellation back (it renews), a crawl of a website (it reads pages and asks the model), and speech.
    const spends = [
      'ai.ask',
      'aiBuilder.propose',
      'ai.converse',
      'assistant.send',
      'assistant.continue',
      'billing.change',
      'billing.checkout',
      'billing.resume',
      'inbox.leads.assessNow',
      'knowledge.sources.add',
      'knowledge.sources.crawl',
      'voice.speak',
      'voice.transcribe',
    ];
    for (const name of reads) expect(effectOf[name], name).toBe('read');
    for (const name of spends) expect(effectOf[name], name).toBe('spend');
    for (const p of all) {
      if (!reads.includes(p.name) && !spends.includes(p.name))
        expect(p.meta.effect, p.name).toBe('change');
    }
  });
});

describe('the stage matrix on a tenant host', () => {
  const checked = new Set<string>();

  for (const stage of BILLING_STAGES) {
    it(`${stage}: every tenant-host procedure is allowed or refused as its effect and lockExempt say`, async () => {
      await setStage(ws.tenantId, stage);
      const app = testApp();
      const admin = ws.members.admin.session;
      for (const p of onTenantHost) {
        const res = await app.as(p.meta.scope === 'public' ? null : admin, ws.host).call(p.name);
        const want = expected(p.meta, stage);
        if (want) {
          expect(res.status, `${stage} ${p.name}`).toBe(402);
          expect(codeOf(res.data), `${stage} ${p.name}`).toBe(want);
        } else {
          expect(STAGE_CODES, `${stage} ${p.name} answered ${res.status}`).not.toContain(
            codeOf(res.data),
          );
          expect(res.status, `${stage} ${p.name}`).toBeLessThan(500);
        }
        checked.add(`${p.name}@${stage}`);
      }
    }, 120_000);
  }

  it('covered every tenant-host procedure in every stage', () => {
    const want = onTenantHost.flatMap((p) => BILLING_STAGES.map((s) => `${p.name}@${s}`));
    expect(onTenantHost.length).toBeGreaterThan(25);
    expect([...checked].sort()).toEqual(want.sort());
  });
});

describe("the workspace's address in inbox.settings.get", () => {
  for (const stage of BILLING_STAGES) {
    it(`${stage}: a member without customize gets nothing; an administrator gets it unless shut`, async () => {
      await setStage(ws.tenantId, stage);
      const shut = stage === 'shut';
      for (const role of ['sales', 'viewer', 'limited'] as const) {
        const res = await testApp()
          .as(ws.members[role].session, ws.host)
          .call('inbox.settings.get');
        expect(res.status, role).toBe(shut ? 402 : 403);
        expect(codeOf(res.data), role).toBe(shut ? 'TENANT_LOCKED' : 'FORBIDDEN');
        expect(JSON.stringify(res.data), role).not.toContain('origin');
        expect(JSON.stringify(res.data), role).not.toContain(ws.host);
      }
      const admin = await testApp()
        .as(ws.members.admin.session, ws.host)
        .call('inbox.settings.get');
      expect(admin.status).toBe(shut ? 402 : 200);
      if (!shut) expect(admin.data).toMatchObject({ origin: `https://${ws.host}` });
    });
  }
});

describe('the read-only stage', () => {
  it('reads, search and CSV export answer; a change is refused and writes nothing', async () => {
    await setStage(ws.tenantId, 'ok');
    const admin = ws.members.admin.session;
    const created = await testApp()
      .as(admin, ws.host)
      .call('records.create', { typeId: DEAL, values: deal('Stage matrix deal') });
    expect(created.status).toBe(200);

    await setStage(ws.tenantId, 'restricted');
    const client = testApp().as(admin, ws.host);
    const list = await client.call('records.list', { typeId: DEAL });
    expect(list.status).toBe(200);
    const rows = (list.data as { rows: { id: string }[] }).rows;
    expect(rows.map((r) => r.id)).toContain((created.data as { id: string }).id);
    expect((await client.call('records.search', { query: 'Stage matrix' })).status).toBe(200);
    const csv = await client.call('records.exportCsv', { typeId: DEAL });
    expect(csv.status).toBe(200);
    expect((csv.data as { csv: string }).csv).toContain('Stage matrix deal');
    expect((await client.call('config.resolved')).status).toBe(200);

    const refused = await client.call('records.create', {
      typeId: DEAL,
      values: deal('Refused deal'),
    });
    expect(refused.status).toBe(402);
    expect(codeOf(refused.data)).toBe('TENANT_READ_ONLY');
    const after = await client.call('records.list', { typeId: DEAL });
    expect((after.data as { rows: unknown[] }).rows).toHaveLength(rows.length);
    const ai = await client.call('ai.ask', { messages: [{ role: 'user', content: 'hi' }] });
    expect(codeOf(ai.data)).toBe('TENANT_READ_ONLY');
    await setStage(ws.tenantId, 'ok');
  });

  it('me.get and billing.status give the stage and its two dates', async () => {
    await setStage(ws.tenantId, 'restricted');
    const client = testApp().as(ws.members.admin.session, ws.host);
    const me = (await client.call('me.get')).data as Record<string, unknown>;
    const [row] = await platformSql(
      'select past_due_since from platform.tenant_billing where tenant_id = $1::uuid',
      [ws.tenantId],
    );
    const since = new Date(row?.past_due_since as Date).getTime();
    expect(me).toMatchObject({
      stage: 'restricted',
      locked: false,
      readOnlyAt: new Date(since + 14 * DAY).toISOString(),
      shutAt: new Date(since + 30 * DAY).toISOString(),
    });
    const status = (await client.call('billing.status')).data as Record<string, unknown>;
    expect(status).toMatchObject({
      stage: 'restricted',
      locked: false,
      readOnlyAt: me.readOnlyAt,
      shutAt: me.shutAt,
      lockAt: me.shutAt,
    });
    await setStage(ws.tenantId, 'shut');
    const shut = (await testApp().as(ws.members.admin.session, ws.host).call('me.get'))
      .data as Record<string, unknown>;
    expect(shut).toMatchObject({ stage: 'shut', locked: true });
    await setStage(ws.tenantId, 'ok');
    const ok = (await testApp().as(ws.members.admin.session, ws.host).call('me.get'))
      .data as Record<string, unknown>;
    expect(ok).toMatchObject({ stage: 'ok', locked: false, readOnlyAt: null, shutAt: null });
  });
});

describe('app-scope procedures', () => {
  it("signup.*, tenants.mine, tenants.handoff and the account and devices procedures follow no tenant's stage", async () => {
    expect(appScope.map((p) => p.name).sort()).toEqual(
      [
        'signup.regions',
        'signup.start',
        'signup.status',
        'signup.terms',
        'signup.verify',
        'tenants.handoff',
        'tenants.mine',
        'signin.account',
        'signin.devices',
        'signin.deviceEnd',
        'signin.devicesEndOthers',
      ].sort(),
    );
    // The mover, whom no other case here uses: `signin.devicesEndOthers` ends their other sessions.
    const session = await signInAs(ws.mover.email, APP_HOST);
    const inputs: Record<string, unknown> = {
      'tenants.handoff': { tenantId: ws.tenantId },
      'signin.deviceEnd': { sessionId: newId() },
    };
    for (const stage of BILLING_STAGES) {
      await setStage(ws.tenantId, stage);
      const app = testApp();
      for (const p of appScope) {
        const input = inputs[p.name];
        const res = await app.as(session, APP_HOST).call(p.name, input);
        expect(STAGE_CODES, `${stage} ${p.name}`).not.toContain(codeOf(res.data));
        expect(res.status, `${stage} ${p.name}`).not.toBe(402);
      }
      const mine = await app.as(session, APP_HOST).call('tenants.mine');
      expect(mine.status).toBe(200);
      const ids = (mine.data as { tenants: { id: string }[] }).tenants.map((t) => t.id);
      expect(ids).toContain(ws.tenantId);
    }
    await setStage(ws.tenantId, 'ok');
  }, 120_000);
});

describe('accepting an invitation', () => {
  const box = codeBox();
  const auth = createAuth({
    sendCode: box.sendCode,
    sendInvitation: async () => {},
    seatLimit: async () => 100,
  });
  const router = authRouter(auth);

  async function signIn(host: string, email: string) {
    await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
    const res = await router.fetch(
      post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    expect(res.status).toBe(200);
    const { user } = (await res.json()) as { user: { id: string } };
    const cookie = cookieOf(res);
    return { cookie, userId: user.id, headers: new Headers({ cookie }) };
  }

  it('is refused in restricted and shut, writes no member, and works again once paid', async () => {
    const tenant = await createTestTenant();
    const owner = await signIn(tenant.host, `${unique('stowner')}@example.test`);
    await provisionOrganization(tenant.tenantId, 'Stages', owner.userId, auth);
    const recipient = `${unique('strecipient')}@example.test`;
    const invitation = await inviteMember(owner.headers, tenant.tenantId, recipient, [], auth);
    const invited = await signIn(tenant.host, recipient);
    const accept = () =>
      router.fetch(
        post(
          tenant.host,
          '/organization/accept-invitation',
          { invitationId: invitation.id },
          invited.cookie,
        ),
      );
    const membersOf = () =>
      sql('select id from auth.member where organization_id = $1 and user_id = $2', [
        tenant.tenantId,
        invited.userId,
      ]);

    for (const stage of ['restricted', 'shut'] as const) {
      await setStage(tenant.tenantId, stage);
      const refused = await accept();
      expect(refused.status, stage).toBe(402);
      expect(await membersOf()).toEqual([]);
      const [open] = await sql('select status from auth.invitation where id = $1', [invitation.id]);
      expect(open?.status).toBe('pending');
    }

    await setStage(tenant.tenantId, 'past_due');
    expect((await accept()).status).toBe(200);
    expect(await membersOf()).toHaveLength(1);
  }, 60_000);
});

describe('the date formula of billing_stage', () => {
  let tenantId = '';
  beforeAll(async () => {
    tenantId = (await createTestTenant()).tenantId;
  });

  /** The function's answer, and `stageOf` for the same inputs agrees with it. */
  async function check(since: Date | null, o: Overrides) {
    await setOverrides(tenantId, o);
    await setOverdue(tenantId, since);
    const got = await platformApi().billing_stage(tenantId);
    expect(got).toEqual(stageOf({ pastDueSince: since, ...o }));
    return got;
  }
  const ago = (days: number) => new Date(Date.now() - days * DAY);
  const ahead = (days: number) => new Date(Date.now() + days * DAY);

  it('ok without an overdue payment: no dates', async () => {
    expect(await check(null, {})).toEqual({ stage: 'ok', restrictedAt: null, shutAt: null });
  });

  it('defaults: read-only from day 14, shut from day 30', async () => {
    const since = ago(10);
    expect(await check(since, {})).toEqual({
      stage: 'past_due',
      restrictedAt: new Date(since.getTime() + 14 * DAY),
      shutAt: new Date(since.getTime() + 30 * DAY),
    });
    expect((await check(ago(14.01), {})).stage).toBe('restricted');
    expect((await check(ago(29.99), {})).stage).toBe('restricted');
    expect((await check(ago(30.01), {})).stage).toBe('shut');
  });

  it('a grace extension (grace_until) moves the shut date with it', async () => {
    const until = ahead(5);
    expect(await check(ago(40), { graceUntil: until })).toEqual({
      stage: 'past_due',
      restrictedAt: until,
      shutAt: new Date(until.getTime() + 16 * DAY),
    });
    const passed = ago(2);
    expect(await check(ago(40), { graceUntil: passed })).toEqual({
      stage: 'restricted',
      restrictedAt: passed,
      shutAt: new Date(passed.getTime() + 16 * DAY),
    });
  });

  it('grace_days and shut_days move both dates', async () => {
    const since = ago(25);
    expect(await check(since, { graceDays: 20, shutDays: 40 })).toEqual({
      stage: 'restricted',
      restrictedAt: new Date(since.getTime() + 20 * DAY),
      shutAt: new Date(since.getTime() + 40 * DAY),
    });
  });

  it('shut_until sets the shut date directly', async () => {
    const until = ahead(1);
    expect(await check(ago(40), { shutUntil: until })).toMatchObject({
      stage: 'restricted',
      shutAt: until,
    });
    const passed = ago(1);
    expect(await check(ago(20), { shutUntil: passed })).toMatchObject({
      stage: 'shut',
      shutAt: passed,
    });
  });

  it('shut_days below grace_days: the shut comes with the read-only date', async () => {
    const since = ago(20);
    const at = new Date(since.getTime() + 14 * DAY);
    expect(await check(since, { shutDays: 10 })).toEqual({
      stage: 'shut',
      restrictedAt: at,
      shutAt: at,
    });
    expect((await check(ago(13), { shutDays: 10 })).stage).toBe('past_due');
  });

  it('TENANT_NOT_FOUND for an unknown tenant', async () => {
    const error = await platformApi()
      .billing_stage(newId())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlatformApiError);
    expect((error as PlatformApiError).code).toBe('TENANT_NOT_FOUND');
  });
});

describe('K1: billing_stage of another tenant', () => {
  it("with tenant B's id, erp_client learns the stage and the two dates, nothing else", async () => {
    const b = await createTestTenant();
    await setOverdue(b.tenantId, new Date(Date.now() - 20 * DAY));
    const rows = await withConn('client', 'platform', (c) =>
      c.query('select * from platform_api.billing_stage($1::uuid)', [b.tenantId]),
    );
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['restricted_at', 'shut_at', 'stage']);
    expect(rows[0]?.stage).toBe('restricted');
    const text = JSON.stringify(rows);
    expect(text).not.toContain(b.tenantId);
    expect(text).not.toContain(b.subdomain);
    // An id that names no tenant (a user id of B, a fresh id) answers nothing but the refusal.
    const refused = await withConn('client', 'platform', (c) =>
      c.query('select * from platform_api.billing_stage($1::uuid)', [newId()]).then(
        () => 'answered',
        (e: { message?: string }) => e.message,
      ),
    );
    expect(refused).toBe('TENANT_NOT_FOUND');
  });
});

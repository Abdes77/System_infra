// WhatsApp message templates (step TINB2S07; autobuild/SPEC.md QINB.25; design part 36 4.3): the job
// `inbox.whatsapp.templates.sync` mirrors each WhatsApp channel's templates through the connector
// (`templates_list`, source `inbox`) into `tenant.inbox_wa_templates`, Meta's states mapped; a
// failing channel is recorded and the others go on; a template must be approved for that very
// channel and its parameters must fit before it is sent; its body is rendered with positional or
// named parameters.
//
// The cases of the source's `packages/channels/whatsapp/src/server/server.db.test.ts` (ported):
//   - "templates": "creates templates with named parameters from the fixed list, and syncs them":
//     the sync and the states (`sync upserts…`), and "a template deleted in WhatsApp Manager is
//     disabled at the next sync" (the same case). Creating and removing templates at Meta is not
//     ported (TINB2S10 and later).
//   - "window fallback": "fills the follow-up template from the conversation" → the rendering
//     cases (the member gives the values); "refuses a template that is not approved, missing, or
//     has parameters it cannot fill" → `an unapproved template is refused…`. "has nothing to offer
//     until the business names a template" and "uses the staff template for a person's reply" are
//     not ported: the automatic fallback is not used (docs/DECISIONS.md, TINB2S07).
import {
  commitChange,
  type Json,
  registerPreCommitCheck,
  TenantMovingError,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { registerInboxJobs } from '../../../src/inbox/jobs.ts';
import {
  checkTemplateParams,
  INBOX_WA_TEMPLATES_SYNC_JOB,
  MAX_SYNC_PAGES,
  renderTemplateBody,
  resolveTemplateSend,
  storedTemplateMessage,
  syncWhatsAppTemplates,
  TEMPLATES_SYNC_EVERY_SECONDS,
  templateMessage,
  templateStatusOf,
  templateVariables,
} from '../../../src/inbox/whatsapp/templates.ts';
import {
  type InboxTenant,
  inboxTenant,
  inChange,
  type MetaChannel,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  uniqueGraphId,
} from '../support.ts';
import { type FakeGraphServer, type FakeTemplate, startFakeGraph } from './fake-graph.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let fake: FakeGraphServer;
let t: InboxTenant;
let one: MetaChannel;
let two: MetaChannel;
const wabaOne = uniqueGraphId();
const wabaTwo = uniqueGraphId();

const body = (text: string) => [{ type: 'BODY', text }];
const TEMPLATES: FakeTemplate[] = [
  {
    id: '1001',
    name: 'follow_up_check_in',
    language: 'en_US',
    status: 'APPROVED',
    category: 'UTILITY',
    components: body(
      "Hi {{first_name}}, it's {{bot_name}} from {{business_name}}. Still interested?",
    ),
  },
  {
    id: '1002',
    name: 'appointment_reminder',
    language: 'en_US',
    status: 'PENDING',
    category: 'UTILITY',
    components: body('Hi {{1}}, a reminder of your appointment on {{2}}.'),
  },
  {
    id: '1003',
    name: 'spring_offer',
    language: 'en_US',
    status: 'REJECTED',
    category: 'MARKETING',
    components: body('Spring offer!'),
  },
  {
    id: '1004',
    name: 'quality_watch',
    language: 'pt_BR',
    status: 'FLAGGED',
    category: 'UTILITY',
    components: body('Olá {{1}}'),
  },
  {
    id: '1005',
    name: 'paused_one',
    language: 'en_US',
    status: 'PAUSED',
    category: 'UTILITY',
    components: body('Paused'),
  },
];

/** A job context of the sync with `payload`, as the runner builds it. */
function syncContext(payload: Json = {}): JobContext {
  const eventId = newId();
  return {
    job: INBOX_WA_TEMPLATES_SYNC_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: `job.${INBOX_WA_TEMPLATES_SYNC_JOB}`,
      payload,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_WA_TEMPLATES_SYNC_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const templateRows = (channelId: string) =>
  rows<{
    name: string;
    language: string;
    status: string;
    category: string | null;
    external_id: string | null;
    rejection_reason: string | null;
    synced_at: Date;
  }>(
    t,
    `select name, language, status, category, external_id, rejection_reason, synced_at
       from tenant.inbox_wa_templates
      where tenant_id = $1::uuid and channel_id = $2::uuid order by name, language`,
    [channelId],
  );

/** The tenant's audit rows of `action` (the migrator reads the audit log). */
const auditOf = (action: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ object_id: string; data: Record<string, unknown> }>(
      `select object_id::text as object_id, to_jsonb(a) - 'tenant_id' as data
         from tenant.audit_log a where tenant_id = $1::uuid and action = $2`,
      [t.tenantId, action],
    );
    await c.query('commit');
    return found;
  });

beforeAll(async () => {
  fake = await startFakeGraph();
  setEgressForTests(fake.gate);
  t = await inboxTenant('inwat');
  one = await metaChannel(t, 'whatsapp', {
    externalId: uniqueGraphId(),
    businessAccountId: wabaOne,
  });
  two = await metaChannel(t, 'whatsapp', {
    externalId: uniqueGraphId(),
    businessAccountId: wabaTwo,
  });
  fake.graph.templates.push(...structuredClone(TEMPLATES));
}, 60_000);

afterAll(async () => {
  setEgressForTests(null);
  await fake.close();
  await releaseFixtureRoutes();
}, 30_000);

describe('templates: states, variables and rendering', () => {
  it("maps Meta's states to the table's; an unknown state is left as is", () => {
    const cases: [string, string | null][] = [
      ['APPROVED', 'approved'],
      ['REINSTATED', 'approved'],
      ['UNARCHIVED', 'approved'],
      ['FLAGGED', 'approved'],
      ['PENDING', 'pending'],
      ['IN_APPEAL', 'pending'],
      ['REJECTED', 'rejected'],
      ['PAUSED', 'paused'],
      ['DISABLED', 'disabled'],
      ['DELETED', 'disabled'],
      ['PENDING_DELETION', 'disabled'],
      ['ARCHIVED', 'disabled'],
      ['LOCKED', 'disabled'],
      ['LIMIT_EXCEEDED', 'disabled'],
      ['approved', 'approved'],
      ['SOMETHING_NEW', null],
    ];
    for (const [meta, ours] of cases) expect(templateStatusOf(meta), meta).toBe(ours);
  });

  it('fills the follow-up template from the values given (source "window fallback")', () => {
    const text = "Hi {{first_name}}, it's {{bot_name}} from {{business_name}}. Still interested?";
    expect(templateVariables(text)).toEqual(['first_name', 'bot_name', 'business_name']);
    const check = checkTemplateParams(text, {
      first_name: 'Maria',
      bot_name: 'Sam',
      business_name: 'Summit  Roofing\n',
    });
    expect(check).toEqual({
      ok: true,
      positional: false,
      values: { first_name: 'Maria', bot_name: 'Sam', business_name: 'Summit Roofing' },
    });
    if (!check.ok) return;
    expect(renderTemplateBody(text, check.values)).toBe(
      "Hi Maria, it's Sam from Summit Roofing. Still interested?",
    );
    expect(templateMessage('follow_up_check_in', 'en_US', check)).toEqual({
      kind: 'template',
      templateName: 'follow_up_check_in',
      languageCode: 'en_US',
      variables: [],
      namedVariables: { first_name: 'Maria', bot_name: 'Sam', business_name: 'Summit Roofing' },
    });
  });

  it('renders positional parameters in their order', () => {
    const text = 'Hi {{1}}, your visit is on {{2}}. See you, {{1}}!';
    const check = checkTemplateParams(text, ['Pat', 'Tuesday']);
    expect(check).toMatchObject({ ok: true, positional: true });
    if (!check.ok) return;
    expect(renderTemplateBody(text, check.values)).toBe(
      'Hi Pat, your visit is on Tuesday. See you, Pat!',
    );
    expect(templateMessage('visit', 'en_US', check)).toEqual({
      kind: 'template',
      templateName: 'visit',
      languageCode: 'en_US',
      variables: ['Pat', 'Tuesday'],
    });
    // A template without parameters takes none.
    expect(checkTemplateParams('Thanks!', undefined)).toMatchObject({ ok: true });
    expect(checkTemplateParams('Thanks!', [])).toMatchObject({ ok: true });
    // What the form sends for a template without place holders.
    expect(checkTemplateParams('Thanks!', {})).toMatchObject({ ok: true });
  });

  it('refuses parameters that do not fit: a count, a kind, a name or an empty value', () => {
    const named = 'Hi {{first_name}} from {{business_name}}';
    const positional = 'Hi {{1}}, still interested?';
    expect(checkTemplateParams(named, { first_name: 'Pat' })).toEqual({
      ok: false,
      expected: 2,
      given: 1,
    });
    expect(checkTemplateParams(named, ['Pat', 'Summit'])).toMatchObject({ ok: false });
    expect(checkTemplateParams(named, { first_name: 'Pat', other: 'x' })).toMatchObject({
      ok: false,
    });
    expect(checkTemplateParams(named, { first_name: 'Pat', business_name: ' \n ' })).toMatchObject({
      ok: false,
    });
    expect(checkTemplateParams(positional, { first_name: 'Pat' })).toMatchObject({ ok: false });
    expect(checkTemplateParams(positional, ['Pat', 'more'])).toEqual({
      ok: false,
      expected: 1,
      given: 2,
    });
    expect(checkTemplateParams(positional, undefined)).toEqual({
      ok: false,
      expected: 1,
      given: 0,
    });
    expect(checkTemplateParams('Thanks!', ['extra'])).toMatchObject({ ok: false });
    expect(checkTemplateParams(positional, ['x'.repeat(1025)])).toMatchObject({ ok: false });
  });

  it('reads a stored template message back from the record fields', () => {
    const f = t.bindings.inbox_message.fields;
    const values = {
      [f.template_name as string]: 'visit',
      [f.template_language as string]: 'en_US',
      [f.template_params as string]: JSON.stringify(['Pat', 'Tuesday']),
    };
    expect(storedTemplateMessage(t.bindings, values)).toEqual({
      kind: 'template',
      templateName: 'visit',
      languageCode: 'en_US',
      variables: ['Pat', 'Tuesday'],
    });
    expect(
      storedTemplateMessage(t.bindings, {
        ...values,
        [f.template_params as string]: JSON.stringify([{ name: 'first_name', value: 'Pat' }]),
      }),
    ).toMatchObject({ variables: [], namedVariables: { first_name: 'Pat' } });
    expect(
      storedTemplateMessage(t.bindings, { ...values, [f.template_params as string]: '{bad' }),
    ).toBe('invalid');
    expect(storedTemplateMessage(t.bindings, {})).toBeNull();
  });
});

describe('inbox.whatsapp.templates.sync', () => {
  it('is registered on the queue automation with the feature inbox.whatsapp, and daily', () => {
    registerInboxJobs();
    const job = jobByName(INBOX_WA_TEMPLATES_SYNC_JOB);
    expect(job).toMatchObject({ queue: 'automation', feature: 'inbox.whatsapp' });
    const schedule = registeredSchedules().find((s) => s.name === INBOX_WA_TEMPLATES_SYNC_JOB);
    expect(schedule?.everySeconds).toBe(TEMPLATES_SYNC_EVERY_SECONDS);
    expect(TEMPLATES_SYNC_EVERY_SECONDS).toBe(86_400);
  });

  it("upserts every channel's templates with Meta's states mapped, through the connector", async () => {
    const summary = await syncWhatsAppTemplates(syncContext());
    expect(summary.failed).toEqual([]);
    expect(new Set(summary.synced.map((s) => s.channelId))).toEqual(new Set([one.id, two.id]));
    for (const channel of [one, two]) {
      const stored = await templateRows(channel.id);
      expect(stored.map((r) => [r.name, r.language, r.status, r.external_id])).toEqual([
        ['appointment_reminder', 'en_US', 'pending', '1002'],
        ['follow_up_check_in', 'en_US', 'approved', '1001'],
        ['paused_one', 'en_US', 'paused', '1005'],
        ['quality_watch', 'pt_BR', 'approved', '1004'],
        ['spring_offer', 'en_US', 'rejected', '1003'],
      ]);
    }
    // One call per channel, each a `tenant.connector_calls` row with the source inbox.
    const calls = await rows<{ source: string; path: string; connection_id: string }>(
      t,
      `select source, path, connection_id::text as connection_id from tenant.connector_calls
        where tenant_id = $1::uuid and path like '%message_templates%'`,
    );
    expect(calls.every((c) => c.source === 'inbox')).toBe(true);
    expect(new Set(calls.map((c) => c.connection_id))).toEqual(
      new Set([one.connectionId, two.connectionId]),
    );
    expect(fake.graph.calls.some((c) => c.path === `/${wabaOne}/message_templates`)).toBe(true);
    expect(fake.graph.calls.some((c) => c.path === `/${wabaTwo}/message_templates`)).toBe(true);
  });

  it('updates a changed state and disables a template deleted at Meta at the next sync (source "templates")', async () => {
    const graph = fake.graph;
    (graph.templates.find((x) => x.name === 'appointment_reminder') as FakeTemplate).status =
      'APPROVED';
    graph.templates.splice(
      graph.templates.findIndex((x) => x.name === 'spring_offer'),
      1,
    );
    await syncWhatsAppTemplates(syncContext());
    const stored = await templateRows(one.id);
    expect(stored.find((r) => r.name === 'appointment_reminder')?.status).toBe('approved');
    expect(stored.find((r) => r.name === 'spring_offer')).toMatchObject({
      status: 'disabled',
      rejection_reason: 'DELETED',
    });
    // A draft never submitted (no external id) is left alone.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_wa_templates (tenant_id, channel_id, name, language, status)
         values ($1::uuid, $2::uuid, 'my_draft', 'en_US', 'draft')`,
        [tx.tenantId, one.id],
      ),
    );
    await syncWhatsAppTemplates(syncContext({ channelId: one.id }));
    expect((await templateRows(one.id)).find((r) => r.name === 'my_draft')?.status).toBe('draft');
  });

  it('a failing channel is recorded and does not stop the others', async () => {
    const before = await templateRows(two.id);
    fake.graph.failNext(new RegExp(`^/${wabaOne}/message_templates$`), { code: 100 });
    const summary = await syncWhatsAppTemplates(syncContext());
    expect(summary.failed).toEqual([{ channelId: one.id, code: expect.any(String) }]);
    expect(summary.synced.map((s) => s.channelId)).toEqual([two.id]);
    const after = await templateRows(two.id);
    expect(after.every((r, i) => r.synced_at >= (before[i]?.synced_at as Date))).toBe(true);
    const recorded = await auditOf('inbox.whatsapp.templates.sync_failed');
    expect(recorded.map((r) => r.object_id)).toContain(one.id);
  });

  it('ends at once when the database refuses the workspace because it moves, and records no failure', async () => {
    const recorded = (await auditOf('inbox.whatsapp.templates.sync_failed')).length;
    const asked = fake.graph.calls.length;
    let refusals = 0;
    const stop = registerPreCommitCheck((_change, tx) => {
      if (tx.tenantId !== t.tenantId || refusals > 0) return;
      refusals += 1;
      throw new TenantMovingError(t.tenantId, 'main');
    });
    try {
      await expect(syncWhatsAppTemplates(syncContext())).rejects.toBeInstanceOf(TenantMovingError);
    } finally {
      stop();
    }
    expect(refusals).toBe(1);
    // The other channel was not asked for either.
    expect(fake.graph.calls.length - asked).toBeLessThanOrEqual(1);
    expect(await auditOf('inbox.whatsapp.templates.sync_failed')).toHaveLength(recorded);
    expect((await syncWhatsAppTemplates(syncContext())).failed).toEqual([]);
  });

  it('on its event syncs the named channel only; an id of no WhatsApp channel of the tenant syncs nothing', async () => {
    const callsBefore = fake.graph.calls.length;
    const summary = await syncWhatsAppTemplates(syncContext({ channelId: two.id }));
    expect(summary.synced.map((s) => s.channelId)).toEqual([two.id]);
    expect(fake.graph.calls.slice(callsBefore).map((c) => c.path)).toEqual([
      `/${wabaTwo}/message_templates`,
    ]);
    const none = fake.graph.calls.length;
    expect(await syncWhatsAppTemplates(syncContext({ channelId: newId() }))).toEqual({
      synced: [],
      failed: [],
    });
    expect(await syncWhatsAppTemplates(syncContext({ channelId: 'not-an-id' }))).toEqual({
      synced: [],
      failed: [],
    });
    expect(fake.graph.calls.length).toBe(none);
  });

  it('a listing cut at the page limit disables no template it did not read', async () => {
    // Meta names a next page every time: the sync stops at MAX_SYNC_PAGES, and the templates
    // stored before and not on those pages may be on a later page, so they keep their state.
    const before = await templateRows(one.id);
    expect(before.find((r) => r.name === 'follow_up_check_in')?.status).toBe('approved');
    const graph = fake.graph as { handle: (typeof fake.graph)['handle'] };
    const original = graph.handle;
    let pages = 0;
    graph.handle = (req) => {
      if (!/\/message_templates$/.test(req.path)) return original(req);
      pages += 1;
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          data: [
            {
              id: `77${pages}`,
              name: `page_${pages}`,
              language: 'en_US',
              status: 'APPROVED',
              category: 'UTILITY',
              components: body('Page'),
            },
          ],
          paging: { cursors: { after: `cursor${pages}` }, next: 'https://graph.example/next' },
        }),
      };
    };
    try {
      const summary = await syncWhatsAppTemplates(syncContext({ channelId: one.id }));
      expect(summary.synced).toEqual([{ channelId: one.id, templates: MAX_SYNC_PAGES }]);
    } finally {
      graph.handle = original;
    }
    expect(pages).toBe(MAX_SYNC_PAGES);
    const after = await templateRows(one.id);
    expect(after.filter((r) => r.name.startsWith('page_')).length).toBe(MAX_SYNC_PAGES);
    for (const row of before) {
      expect(after.find((r) => r.name === row.name && r.language === row.language)?.status).toBe(
        row.status,
      );
    }
  });
});

describe('a template send', () => {
  const refusal = async (promise: Promise<unknown>) => {
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).issues;
  };

  it('renders an approved template of the channel', async () => {
    const resolved = await resolveTemplateSend(t.db, one.id, {
      name: 'follow_up_check_in',
      language: 'en-US',
      params: { first_name: 'Maria', bot_name: 'Sam', business_name: 'Summit Roofing' },
    });
    expect(resolved).toEqual({
      name: 'follow_up_check_in',
      language: 'en_US',
      text: "Hi Maria, it's Sam from Summit Roofing. Still interested?",
      params: JSON.stringify([
        { name: 'first_name', value: 'Maria' },
        { name: 'bot_name', value: 'Sam' },
        { name: 'business_name', value: 'Summit Roofing' },
      ]),
    });
  });

  it('an unapproved, missing or other channel\'s template is refused, and so are parameters that do not fit (source "window fallback")', async () => {
    // Paused, rejected (now disabled) and pending are not approved.
    for (const name of ['paused_one', 'spring_offer']) {
      expect(
        await refusal(resolveTemplateSend(t.db, one.id, { name, language: 'en_US' })),
      ).toMatchObject([{ path: 'template', code: 'inbox_template_not_approved' }]);
    }
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_wa_templates set status = 'pending'
          where tenant_id = $1::uuid and channel_id = $2::uuid and name = 'appointment_reminder'`,
        [tx.tenantId, one.id],
      ),
    );
    expect(
      await refusal(
        resolveTemplateSend(t.db, one.id, {
          name: 'appointment_reminder',
          language: 'en_US',
          params: ['Pat', 'Tuesday'],
        }),
      ),
    ).toMatchObject([{ code: 'inbox_template_not_approved' }]);
    // Missing.
    expect(
      await refusal(resolveTemplateSend(t.db, one.id, { name: 'no_such', language: 'en_US' })),
    ).toMatchObject([{ code: 'inbox_template_not_approved' }]);
    // Approved for that very channel only: a template only another channel has is refused.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_wa_templates
           (tenant_id, channel_id, name, language, status, components, external_id)
         values ($1::uuid, $2::uuid, 'only_two', 'en_US', 'approved', $3::jsonb, '2001')`,
        [tx.tenantId, two.id, JSON.stringify(body('Only on two'))],
      ),
    );
    expect(
      await resolveTemplateSend(t.db, two.id, { name: 'only_two', language: 'en_US' }),
    ).toMatchObject({ text: 'Only on two' });
    expect(
      await refusal(resolveTemplateSend(t.db, one.id, { name: 'only_two', language: 'en_US' })),
    ).toMatchObject([{ code: 'inbox_template_not_approved' }]);
    // Parameters that cannot fill it, with the catalog's text.
    const issues = await refusal(
      resolveTemplateSend(t.db, one.id, {
        name: 'follow_up_check_in',
        language: 'en_US',
        params: { first_name: 'Maria' },
      }),
    );
    expect(issues).toEqual([
      {
        path: 'template',
        code: 'inbox_template_params',
        message: 'The message template needs 3 values, and 1 were given.',
      },
    ]);
    expect(
      await refusal(
        resolveTemplateSend(t.db, one.id, {
          name: 'quality_watch',
          language: 'pt_BR',
          params: { first_name: 'Ana' },
        }),
      ),
    ).toMatchObject([{ code: 'inbox_template_params' }]);
  });
});

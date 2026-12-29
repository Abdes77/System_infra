// `inbox.conversations.replyOptions` (TUI17S01; autobuild/SPEC.md QU17.1): what a member can answer
// with in one conversation. The messaging window per channel kind (the times around 24 hours and
// seven days), the AI's state from the threads' holds (ended, with and without an end, on another
// conversation of the lead, on a website chat that only typed the lead's address), the approved
// templates of the conversation's own channel with their parameters, 201 of them, a binding without
// the template fields, no thread, a channel that is gone, an unbound inbox, and the feature keys
// off. The call writes nothing. Who gets what is in
// `packages/permissions/test/matrix/part-36-reply-options.test.ts`, another tenant's ids and
// templates in `../isolation/inbox.test.ts`.
//
// `ws` has every key; `plain` has `inbox.core` alone; `unbound` has `inbox.core` and never bound its
// inbox. Conversations arrive as the product receives them (staged, then the ingest) on channel
// rows of the kind under test; the times and holds of a thread are then set on its row.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { ChannelKind } from '../../src/inbox/channels/contract.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import type { ReplyOptions } from '../../src/inbox/reply-options.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
  unique,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const NOTHING: ReplyOptions = {
  maySend: false,
  window: { state: 'none', closesAt: null },
  ai: null,
  templates: [],
  templatesCut: false,
  templatesUnbound: false,
};

const app = testApp();
let ws: Workspace;
let plain: Workspace;
let unbound: Workspace;
let t: InboxTenant;
let p: InboxTenant;
let whatsapp: StageChannel;
let testChannel: StageChannel;

const call = (id: string, w: Workspace = ws) =>
  answer<ReplyOptions>(
    app.as(w.members.admin.session, w.host).call('inbox.conversations.replyOptions', { id }),
  );
async function optionsOf(id: string, w: Workspace = ws): Promise<ReplyOptions> {
  const res = await call(id, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

async function bound(w: Workspace): Promise<InboxTenant> {
  const res = await answer(app.as(w.members.admin.session, w.host).call('inbox.settings.bind'));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const schema = await publishedSchema(w.tenantId);
  const bindings = (await readBinding(w.db, schema)).bindings as InboxBindings;
  return { tenantId: w.tenantId, db: w.db, schema, bindings };
}

/** A customer writes on `channel`; the conversation the ingest made of it. */
async function receive(
  tenant: InboxTenant,
  channel: StageChannel,
  from: { email?: string; phone?: string } = {},
): Promise<string> {
  const { messageId } = await stageInbound(tenant.db, channel, {
    ...testMessage(from),
    channel: channel.kind,
  });
  await ingestStaged(jobContext(tenant, messageId));
  return (await messageRow(tenant, messageId))?.conversation_id as string;
}

/** Sets when the customer last wrote. */
const lastInbound = (conversationId: string, at: Date) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set last_inbound_at = $3::timestamptz
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId, at.toISOString()],
    ),
  );

/** Holds one thread, and no other of its lead; `until` null clears it. */
const hold = (conversationId: string, until: string | null, reason: 'member' | 'ai' = 'member') =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set ai_paused_until = $3::timestamptz, ai_paused_reason = $4
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId, until, until === null ? null : reason],
    ),
  );

const aiMode = (tenant: InboxTenant, channelId: string, mode: 'off' | 'draft' | 'auto') =>
  inChange(tenant.db, (tx) =>
    tx.query(
      'update tenant.inbox_channels set ai_mode = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, channelId, mode],
    ),
  );

const setAiEnabled = (enabled: boolean) =>
  inChange(t.db, (tx) =>
    tx.query(`update tenant.inbox_settings set ai = $2::text::jsonb where tenant_id = $1::uuid`, [
      tx.tenantId,
      JSON.stringify({ enabled, business: TEST_BUSINESS }),
    ]),
  );

interface Seeded {
  name: string;
  language?: string;
  status?: string;
  body?: string | null;
  /** What stands beside the body; without it a plain header. */
  beside?: Record<string, unknown>[];
}
const HEADER = { type: 'HEADER', format: 'TEXT', text: 'Your shop' };
/** Templates of a channel, as the sync mirrors them from Meta. */
const addTemplates = (tenant: InboxTenant, channelId: string, templates: readonly Seeded[]) =>
  inChange(tenant.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_wa_templates
         (tenant_id, channel_id, name, language, status, category, components, external_id,
          rejection_reason)
       select $1::uuid, $2::uuid, x.name, x.language, x.status, 'SECRET-CATEGORY', x.components,
              'SECRET-META-ID', 'SECRET-REASON'
         from jsonb_to_recordset($3::text::jsonb)
           as x(name text, language text, status text, components jsonb)`,
      [
        tx.tenantId,
        channelId,
        JSON.stringify(
          templates.map(
            ({ name, language = 'en_US', status = 'approved', body = 'Hello', beside }) => ({
              name,
              language,
              status,
              components: [
                ...(beside ?? [HEADER]),
                ...(body === null ? [] : [{ type: 'BODY', text: body }]),
              ],
            }),
          ),
        ),
      ],
    ),
  );

beforeAll(async () => {
  [ws, plain, unbound] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.whatsapp', 'inbox.ai.reply']);
  await grantFeatures(plain.tenantId, ['inbox.core']);
  await grantFeatures(unbound.tenantId, ['inbox.core']);
  t = await bound(ws);
  p = await bound(plain);
  whatsapp = await addChannel(t, 'whatsapp');
  testChannel = await addChannel(t, 'test');
  await setAiEnabled(true);
}, 180_000);

describe('the messaging window', () => {
  const cases: [ChannelKind, number, 'open' | 'closed', number | null][] = [
    ['whatsapp', 1, 'open', 24],
    ['whatsapp', 25, 'closed', null],
    ['messenger', 1, 'open', 24],
    // A member's own message is still taken up to seven days.
    ['messenger', 25, 'open', 168],
    ['messenger', 169, 'closed', null],
    ['instagram', 1, 'open', 24],
    ['instagram', 25, 'closed', null],
  ];
  it.each(cases)(
    'on %s, %d hours after the customer wrote, is %s',
    async (kind, hours, state, closes) => {
      const id = await receive(t, await addChannel(t, kind));
      const at = new Date(Date.now() - hours * HOUR);
      await lastInbound(id, at);
      const { maySend, window } = await optionsOf(id);
      expect(maySend).toBe(true);
      expect(window).toEqual({
        state,
        closesAt: closes === null ? null : new Date(at.getTime() + closes * HOUR).toISOString(),
      });
    },
  );

  it.each(['email', 'widget', 'test'] as const)(
    'is none on %s, which has no window',
    async (kind) => {
      const id = await receive(t, await addChannel(t, kind), {
        email: `${unique('w')}@example.test`,
      });
      await lastInbound(id, new Date(Date.now() - 9_000 * HOUR));
      const options = await optionsOf(id);
      expect(options.window).toEqual({ state: 'none', closesAt: null });
      expect(options).toMatchObject({ maySend: true, templates: [], templatesUnbound: false });
    },
  );
});

describe('the AI', () => {
  it('is on in draft and auto, off with the channel or the workspace off', async () => {
    const channel = await addChannel(t, 'test');
    const id = await receive(t, channel);
    const states = async () => (await optionsOf(id)).ai;
    expect(await states()).toEqual({ state: 'off', pausedUntil: null });
    for (const mode of ['draft', 'auto'] as const) {
      await aiMode(t, channel.id, mode);
      expect(await states(), mode).toEqual({ state: 'on', pausedUntil: null, mode });
    }
    await setAiEnabled(false);
    try {
      expect(await states()).toEqual({ state: 'off', pausedUntil: null });
    } finally {
      await setAiEnabled(true);
    }
  });

  it('is paused by a live hold of a member or of the AI itself, not by one that ended', async () => {
    await aiMode(t, testChannel.id, 'auto');
    const id = await receive(t, testChannel);
    const later = new Date(Date.now() + 5 * HOUR).toISOString();
    for (const reason of ['member', 'ai'] as const) {
      await hold(id, later, reason);
      expect((await optionsOf(id)).ai, reason).toEqual({ state: 'paused', pausedUntil: later });
    }
    await hold(id, 'infinity');
    expect((await optionsOf(id)).ai).toEqual({ state: 'paused', pausedUntil: null });
    await hold(id, new Date(Date.now() - 1000).toISOString());
    expect((await optionsOf(id)).ai).toEqual({ state: 'on', pausedUntil: null, mode: 'auto' });
  });

  it('reads the threads, never the ai_state of the record', async () => {
    await aiMode(t, testChannel.id, 'auto');
    const id = await receive(t, testChannel);
    const { store, bindings: b } = await inboxRecords(t.tenantId);
    const row = await store.get(b.inbox_conversation.typeId, id);
    await store.update(b.inbox_conversation.typeId, id, {
      expectedVersion: row.version,
      values: { [b.inbox_conversation.fields.ai_state as string]: 'paused' },
    });
    expect((await optionsOf(id)).ai).toEqual({ state: 'on', pausedUntil: null, mode: 'auto' });
  });

  it('is paused by a hold of another conversation of the lead, until the latest end; null when one has none', async () => {
    await aiMode(t, testChannel.id, 'auto');
    const email = `${unique('lead')}@example.test`;
    const id = await receive(t, testChannel, { email });
    const second = await receive(t, await addChannel(t, 'test'), { email });
    const third = await receive(t, await addChannel(t, 'test'), { email });
    const soon = new Date(Date.now() + 2 * HOUR).toISOString();
    const later = new Date(Date.now() + 7 * HOUR).toISOString();
    await hold(second, soon);
    expect((await optionsOf(id)).ai).toEqual({ state: 'paused', pausedUntil: soon });
    await hold(third, later);
    expect((await optionsOf(id)).ai).toEqual({ state: 'paused', pausedUntil: later });
    await hold(second, 'infinity');
    expect((await optionsOf(id)).ai).toEqual({ state: 'paused', pausedUntil: null });
    await hold(second, null);
    await hold(third, null);
    expect((await optionsOf(id)).ai).toEqual({ state: 'on', pausedUntil: null, mode: 'auto' });
  });

  it("counts a hold of a website chat that only typed the lead's address as leadPaused does: a person's with an end", async () => {
    await aiMode(t, testChannel.id, 'auto');
    const email = `${unique('typed')}@example.test`;
    const id = await receive(t, testChannel, { email });
    const chat = await receive(t, await addChannel(t, 'widget'), { email });
    const later = new Date(Date.now() + 3 * HOUR).toISOString();
    await hold(chat, later);
    expect((await optionsOf(id)).ai).toEqual({ state: 'paused', pausedUntil: later });
    // Neither of these holds the lead, so neither may move the end of a hold that does.
    for (const [until, reason] of [
      ['infinity', 'member'],
      [new Date(Date.now() + 9 * HOUR).toISOString(), 'ai'],
    ] as const) {
      await hold(chat, until, reason);
      await hold(id, null);
      expect((await optionsOf(id)).ai, reason).toEqual({
        state: 'on',
        pausedUntil: null,
        mode: 'auto',
      });
      await hold(id, later);
      expect((await optionsOf(id)).ai, reason).toEqual({ state: 'paused', pausedUntil: later });
    }
  });
});

describe('the WhatsApp templates', () => {
  it("are the approved ones of the conversation's own channel, by name and language, with their parameters", async () => {
    const id = await receive(t, whatsapp);
    await lastInbound(id, new Date(Date.now() - 30 * HOUR));
    const other = await addChannel(t, 'whatsapp');
    await addTemplates(t, other.id, [{ name: 'other_channel' }]);
    await addTemplates(t, whatsapp.id, [
      { name: 'swapped', body: 'For {{2}}, dear {{1}} ({{2}})' },
      { name: 'gap', body: 'From {{1}} to {{3}}' },
      { name: 'named', body: 'Hi {{ first_name }}, see you {{day}}' },
      { name: 'mixed', body: 'Hi {{name}}, number {{1}}' },
      { name: 'no_body', body: null },
      { name: 'plain', language: 'sv', body: 'Hej' },
      { name: 'plain', language: 'en_US', body: 'Hello' },
      {
        name: 'eleven',
        body: Array.from({ length: 11 }, (_, i) => `{{${11 - i}}}`).join(' '),
      },
      ...['draft', 'pending', 'rejected', 'paused', 'disabled'].map((status) => ({
        name: `is_${status}`,
        status,
      })),
    ]);
    const options = await optionsOf(id);
    expect(options.window.state).toBe('closed');
    const keys = (...names: string[]) => names.map((key) => ({ key }));
    const en = { language: 'en_US', header: 'Your shop' };
    expect(options.templates).toEqual([
      {
        ...en,
        name: 'eleven',
        body: '{{11}} {{10}} {{9}} {{8}} {{7}} {{6}} {{5}} {{4}} {{3}} {{2}} {{1}}',
        positional: true,
        params: keys('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'),
      },
      {
        ...en,
        name: 'mixed',
        body: 'Hi {{name}}, number {{1}}',
        positional: false,
        params: keys('name', '1'),
      },
      {
        ...en,
        name: 'named',
        body: 'Hi {{ first_name }}, see you {{day}}',
        positional: false,
        params: keys('first_name', 'day'),
      },
      { ...en, name: 'no_body', body: null, positional: false, params: [] },
      { ...en, name: 'plain', body: 'Hello', positional: false, params: [] },
      { ...en, language: 'sv', name: 'plain', body: 'Hej', positional: false, params: [] },
      {
        ...en,
        name: 'swapped',
        body: 'For {{2}}, dear {{1}} ({{2}})',
        positional: true,
        params: keys('1', '2'),
      },
    ]);
    expect(options).toMatchObject({ templatesCut: false, templatesUnbound: false });
    // Nothing else of the rows or of the channel.
    const text = JSON.stringify(options);
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain(whatsapp.id);
    expect(text).not.toContain((whatsapp as { externalId?: string }).externalId as string);
  });

  it('come with the header, the footer and the words of the buttons their reader sees', async () => {
    const channel = await addChannel(t, 'whatsapp');
    const id = await receive(t, channel);
    await addTemplates(t, channel.id, [
      {
        name: 'framed',
        beside: [
          HEADER,
          { type: 'FOOTER', text: 'Write STOP to end this' },
          {
            type: 'BUTTONS',
            buttons: [
              { type: 'QUICK_REPLY', text: 'Yes' },
              { type: 'URL', text: 'See it', url: 'https://example.test/SECRET' },
              { type: 'PHONE_NUMBER', text: 'Call us', phone_number: '+43SECRET' },
            ],
          },
        ],
      },
      { name: 'only_body', beside: [] },
    ]);
    const { templates } = await optionsOf(id);
    const same = { language: 'en_US', body: 'Hello', positional: false, params: [] };
    expect(templates).toEqual([
      {
        ...same,
        name: 'framed',
        header: 'Your shop',
        footer: 'Write STOP to end this',
        buttons: ['Yes', 'See it', 'Call us'],
      },
      { ...same, name: 'only_body' },
    ]);
    // Where a button leads is not said.
    expect(JSON.stringify(templates)).not.toContain('SECRET');
  });

  it('leave out one that needs a value outside its body, which no send of a member carries', async () => {
    const channel = await addChannel(t, 'whatsapp');
    const id = await receive(t, channel);
    const button = (over: Record<string, unknown>) => [
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Yes' }, over] },
    ];
    const needing: Record<string, Record<string, unknown>[]> = {
      header_value: [{ type: 'HEADER', format: 'TEXT', text: 'Order {{1}}' }],
      ...Object.fromEntries(
        ['IMAGE', 'VIDEO', 'DOCUMENT', 'LOCATION'].map((format) => [
          `header_${format.toLowerCase()}`,
          [{ type: 'HEADER', format }],
        ]),
      ),
      button_address: button({ type: 'URL', text: 'Track', url: 'https://example.test/{{1}}' }),
      button_code: button({ type: 'COPY_CODE', text: 'Copy the code' }),
      button_otp: button({ type: 'OTP', text: 'Copy' }),
      button_flow: button({ type: 'FLOW', text: 'Fill in' }),
      carousel: [{ type: 'CAROUSEL', cards: [] }],
    };
    await addTemplates(t, channel.id, [
      ...Object.entries(needing).map(([name, beside]) => ({ name, beside })),
      { name: 'sendable' },
    ]);
    const options = await optionsOf(id);
    expect(options.templates.map((x) => x.name)).toEqual(['sendable']);
    expect(options).toMatchObject({ templatesCut: false, templatesUnbound: false });
  });

  it('are at most 200: exactly 200 are not cut, 201 are', async () => {
    const channel = await addChannel(t, 'whatsapp');
    const id = await receive(t, channel);
    const names = Array.from({ length: 201 }, (_, i) => `t_${String(i).padStart(3, '0')}`);
    await addTemplates(
      t,
      channel.id,
      names.slice(0, 200).map((name) => ({ name })),
    );
    const whole = await optionsOf(id);
    expect(whole.templates.map((x) => x.name)).toEqual(names.slice(0, 200));
    expect(whole.templatesCut).toBe(false);
    await addTemplates(t, channel.id, [{ name: names[200] as string }]);
    const cut = await optionsOf(id);
    expect(cut.templates.map((x) => x.name)).toEqual(names.slice(0, 200));
    expect(cut.templatesCut).toBe(true);
  });

  it.each(['template_name', 'template_language', 'template_params'])(
    'are none, and templatesUnbound says so, when the binding has no %s',
    async (field) => {
      const channel = await addChannel(t, 'whatsapp');
      const id = await receive(t, channel);
      const elsewhere = await receive(t, testChannel);
      await addTemplates(t, channel.id, [{ name: 'hello' }]);
      const [stored] = await rows<{ bindings: unknown }>(
        t,
        'select bindings from tenant.inbox_settings where tenant_id = $1::uuid',
      );
      try {
        await inChange(t.db, (tx) =>
          tx.query(
            `update tenant.inbox_settings
                set bindings = bindings #- array['inbox_message', 'fields', $2::text]
              where tenant_id = $1::uuid`,
            [tx.tenantId, field],
          ),
        );
        expect(await optionsOf(id)).toMatchObject({
          maySend: true,
          window: { state: 'open' },
          templates: [],
          templatesCut: false,
          templatesUnbound: true,
        });
        // Not on a conversation that takes no template anyway.
        expect((await optionsOf(elsewhere)).templatesUnbound).toBe(false);
      } finally {
        await inChange(t.db, (tx) =>
          tx.query(
            'update tenant.inbox_settings set bindings = $2::text::jsonb where tenant_id = $1::uuid',
            [tx.tenantId, JSON.stringify(stored?.bindings)],
          ),
        );
      }
      expect((await optionsOf(id)).templates.map((x) => x.name)).toEqual(['hello']);
    },
  );
});

describe('what cannot be answered', () => {
  it('a conversation without a thread, or whose channel is gone, has nothing', async () => {
    const channel = await addChannel(t, 'whatsapp');
    await addTemplates(t, channel.id, [{ name: 'hello' }]);
    const id = await receive(t, channel);
    await hold(id, 'infinity');
    expect(await optionsOf(id)).toMatchObject({ maySend: true, ai: { state: 'paused' } });
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query('delete from tenant.inbox_channels where id = $1::uuid', [channel.id]);
      await c.query('commit');
    });
    expect(await optionsOf(id)).toEqual(NOTHING);

    const { store, bindings: b } = await inboxRecords(t.tenantId);
    const lead = (await recordsOf(t, 'lead'))[0]?.id as string;
    const f = b.inbox_conversation.fields;
    const bare = await store.create(b.inbox_conversation.typeId, {
      values: {
        [f.subject]: 'No thread',
        [f.channel]: 'whatsapp',
        [f.status]: 'open',
        [f.lead]: lead,
      },
    });
    expect(await optionsOf(bare.id)).toEqual(NOTHING);
  });

  it('an id that is no conversation is NOT_FOUND; an unbound inbox answers as its neighbours do', async () => {
    const lead = (await recordsOf(t, 'lead'))[0]?.id as string;
    for (const id of [newId(), lead]) expect((await call(id)).status, id).toBe(404);
    const res = await call(newId(), unbound);
    const neighbour = await answer(
      app
        .as(unbound.members.admin.session, unbound.host)
        .call('inbox.conversations.get', { id: newId() }),
    );
    expect(res.status).toBe(422);
    expect(neighbour.status).toBe(422);
    const issues = (data: unknown) => (data as { data: { issues: unknown } }).data.issues;
    expect(issues(res.data)).toEqual([{ path: 'inbox', code: 'inbox_not_bound' }]);
    expect(issues(res.data)).toEqual(issues(neighbour.data));
  });
});

describe('the feature keys', () => {
  it('without inbox.ai.reply and inbox.whatsapp there is no AI state and no template; the rest is answered', async () => {
    const channel = await addChannel(p, 'whatsapp');
    await addTemplates(p, channel.id, [{ name: 'hello' }]);
    await aiMode(p, channel.id, 'auto');
    const id = await receive(p, channel);
    expect(await optionsOf(id, plain)).toEqual({
      maySend: true,
      window: { state: 'open', closesAt: expect.any(String) },
      ai: null,
      templates: [],
      templatesCut: false,
      templatesUnbound: false,
    });
  });

  it('without inbox.core it is NOT_FOUND', async () => {
    const off = await crmWorkspace();
    const res = await call(newId(), off);
    expect(res.status).toBe(404);
  }, 60_000);
});

it('writes nothing', async () => {
  const id = await receive(t, whatsapp);
  const counts = () =>
    rows(
      t,
      `select (select count(*) from tenant.outbox where tenant_id = $1::uuid)::int as events,
              (select count(*) from tenant.audit_log where tenant_id = $1::uuid)::int as audit,
              (select count(*) from tenant.connector_calls where tenant_id = $1::uuid)::int as calls,
              (select to_jsonb(th) from tenant.inbox_threads th
                where tenant_id = $1::uuid and conversation_id = $2::uuid) as thread`,
      [id],
    );
  const before = await counts();
  await optionsOf(id);
  expect(await counts()).toEqual(before);
});

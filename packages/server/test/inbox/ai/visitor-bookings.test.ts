// What the AI books for website visitors (TINB4S08f): every new chat session is a new lead, so one
// meeting ahead per lead stops nobody who opens a session after the other. Each visitor comes through
// the public routes of the chat widget, each turn is `runReply` with a scripted model that offers the
// time the visitor wants and books it, with what they wrote of themselves. Who is known by nothing but
// a chat gives a name and an address or number, and the AI books three such meetings a day in all, one
// per address or number; past that it says that the team will confirm, and staff hear of it.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { bindSchedule } from '../../../src/schedule/binding.ts';
import { bookOffered, newVisitorToken, offerTimes } from '../../../src/schedule/booking-callers.ts';
import { AI_VISITOR_MEETINGS_PER_DAY } from '../../../src/schedule/holds.ts';
import { scheduleRecords } from '../../../src/schedule/records.ts';
import { type ScheduleSlot, scheduleSlots } from '../../../src/schedule/slots.ts';
import type { TestApp } from '../../../src/testing.ts';
import { asMigrator, type HoldRowOfTest, setRules, testRules } from '../../schedule/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
  unique,
} from '../support.ts';
import {
  hostOf,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from '../widget/http-support.ts';
import { callTools, say } from './conversations.ts';
import { TEST_BUSINESS } from './fixtures.ts';

vi.mock('../../../src/binding/by-keys.ts', async (original) =>
  (await import('../published-once.ts')).publishedOnce(await original(), { bindings: true }),
);

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
/** What a visitor gives of themselves, in the start form or in the chat. */
interface Details {
  name?: string;
  email?: string;
  phone?: string;
}

/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const actor = { userId: null, staffId: null, requestId: 'visitor-test' };
const FEATURES = ['schedule.core', 'inbox.core', 'inbox.ai.reply', 'inbox.widget'];
let t: InboxTenant;
let widget: WidgetChannel;
let channel: StageChannel;
let host: string;
let app: TestApp;
/** Free times, in order; each visitor wants the next one. */
let free: ScheduleSlot[];
/** What the model does for the visitor whose mark is in the prompt, and what its tools answered. */
const wishes = new Map<string, { slot: ScheduleSlot; typed: Details; results: string[] }>();

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
const resultsIn = (options: CallOptions): { name: string; text: string }[] =>
  options.prompt.flatMap((message) =>
    message.role === 'tool'
      ? message.content.flatMap((part) =>
          part.type === 'tool-result'
            ? [{ name: part.toolName, text: String((part.output as { value?: unknown }).value) }]
            : [],
        )
      : [],
  );

beforeAll(async () => {
  t = await inboxTenant('invisitor');
  const { tenantId, db, schema } = t;
  await grantFeatures(tenantId, [...FEATURES, 'notifications.inbox']);
  // The one member who may answer, and so is told.
  const admin = await findOrCreateUser(`${unique('m')}@inbox-visitor.test`);
  await addOrganizationMember(tenantId, admin);
  await setUserRoles(db, actor, admin, [ADMIN_ROLE]);
  const bindings = await bindSchedule(db, actor, schema);
  const settings = await setRules(
    { tenantId, db, schema, bindings },
    testRules({ timeZone: 'UTC', maxDaysAhead: 8 }, { open: '08:00', close: '17:00' }),
  );
  const { store } = await scheduleRecords(tenantId);
  const now = new Date(Date.now() + 86_400_000);
  free = await scheduleSlots({ store, bindings, settings, now, calendarBusy: [] });
  widget = await widgetChannel(t);
  channel = await addChannel(t, 'test');
  host = await hostOf(tenantId);
  app = widgetApp();
  await inChange(db, async (tx) => {
    const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  replyHooks.now = () => new Date(Date.now() + 6_000); // past the debounce
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      const wish = [...wishes].find(([mark]) => prompt.includes(mark))?.[1];
      if (!wish) throw new Error('nobody known');
      const results = resultsIn(options);
      if (!(options.tools ?? []).some((tool) => tool.name === 'offer_times')) {
        return say('The team will get back to you.');
      }
      if (!results.some((r) => r.name === 'offer_times')) {
        const at = new Date(wish.slot.startsAt);
        const preference = `${DAY.format(at)} from ${TIME.format(at)}`;
        return callTools({ name: 'offer_times', input: { preference, count: 1 } });
      }
      if (!results.some((r) => r.name === 'book_meeting')) {
        const input = { slot_id: wish.slot.id, ...wish.typed };
        return callTools({ name: 'book_meeting', input });
      }
      wish.results.push(...results.map((r) => r.text));
      const booked = /^Booked: (.*)\.$/m.exec(results.at(-1)?.text ?? '')?.[1];
      return say(booked ? `Booked for ${booked}.` : 'The team will confirm it.');
    },
  });
}, 60_000);
/** Every case begins on a day of its own: what was booked before was made yesterday. */
const nextDay = () =>
  asMigrator(
    t.tenantId,
    `update tenant.schedule_holds set created_at = created_at - interval '1 day'
      where tenant_id = $1::uuid`,
    [t.tenantId],
  );
beforeEach(nextDay);
const defaultRuntime = inboxModelHooks.runtime;
afterAll(async () => {
  modelHooks.languageModel = null;
  inboxModelHooks.runtime = defaultRuntime;
  replyHooks.now = () => new Date();
  await releaseWidgetRoutes();
});

// ---------- a visitor, and what the AI does for them ----------

interface Visitor {
  mark: string;
  token: string;
  conversationId: string;
}

/** One attempt of `inbox.reply`. */
async function reply(conversationId: string): Promise<void> {
  const id = newId();
  const context: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId: newId(), direction: 'in', author: 'customer' } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
  await runReply(context);
}

const wants = (mark: string, typed: Details) => {
  const slot = free.shift();
  if (!slot) throw new Error('no free time left');
  wishes.set(mark, { slot, typed, results: [] });
};
/** The visitor writes in the session of `token`; the conversation it is in. */
async function writes(mark: string, token: string): Promise<string> {
  const text = `Can we meet? (${mark})`;
  const res = await postMessages(app, host, token, { text });
  expect(res.status, await res.clone().text()).toBe(200);
  const { messageId: id } = (await res.json()) as { messageId: string };
  await ingestStaged(jobContext(t, id), { schemaOf: async () => t.schema });
  return (await messageRow(t, id))?.conversation_id as string;
}
/** A new session of the website, with `form` in its start form, and a first message. */
async function visitor(form: Details = {}, typed: Details = {}): Promise<Visitor> {
  const mark = `v-${newId()}`;
  wants(mark, typed);
  const res = await postSession(app, host, { key: widget.key, ...form });
  expect(res.status).toBe(200);
  const { token } = (await res.json()) as { token: string };
  return { mark, token, conversationId: await writes(mark, token) };
}
/** Visitors, one session each, whose turns run at the same time. */
async function atOnce(details: Details[], how: 'form' | 'chat' = 'form'): Promise<Visitor[]> {
  const all = await Promise.all(details.map((d) => (how === 'form' ? visitor(d) : visitor({}, d))));
  await Promise.all(all.map((v) => reply(v.conversationId)));
  return all;
}

/** The workspace's holds, over the open connection: `holdsOf` makes a new one for each look. */
const holdsNow = () =>
  rows<Pick<HoldRowOfTest, 'booking_id' | 'starts_at' | 'state' | 'caller_key'>>(
    t,
    `select booking_id, starts_at, state, caller_key from tenant.schedule_holds
      where tenant_id = $1::uuid order by starts_at, booking_id`,
  );
/** The meetings the AI made for these visitors that are not cancelled. */
async function meetings(...visitors: Visitor[]) {
  const leads = await rows<{ id: string }>(
    t,
    `select distinct i.lead_id::text as id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = any($2::uuid[])`,
    [visitors.map((v) => v.conversationId)],
  );
  return (await holdsNow()).filter(
    (h) => leads.some(({ id }) => id === h.caller_key) && h.state !== 'cancelled',
  );
}
/** Whether staff were told that the conversation waits for a person. */
async function handedOver({ conversationId }: Visitor): Promise<boolean> {
  const told = await rows(
    t,
    `select 1 from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and kind = 'inbox.handoff'`,
    [conversationId],
  );
  return told.length > 0;
}
const answerTo = ({ mark }: Visitor) => wishes.get(mark)?.results.at(-1) ?? '';
const person = (n: number): Details => ({ name: `Pat ${n}`, email: `p${n}-${newId()}@web.test` });
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8];

describe('who only opened a chat', () => {
  it('gives no name or address: times are offered, nothing is booked, and they are asked for both', async () => {
    // Nothing at all, or one of the two, or what is no address and no number.
    const said: Details[] = [
      {},
      { name: 'Ada' },
      { email: 'ada@web.test' },
      { name: 'Ada', email: 'not an address', phone: '12' },
    ];
    const all = await atOnce([...said, {}, {}, {}, {}], 'chat');
    expect(await meetings(...all)).toEqual([]);
    for (const v of all) {
      expect(wishes.get(v.mark)?.results[0]).toMatch(
        /^status: applied\n.*name and an email address/,
      );
      expect(answerTo(v)).toMatch(/^status: rejected\nNothing was booked\..*name and an email/);
      expect(await handedOver(v)).toBe(false);
    }

    // With both, as they wrote them, it is booked.
    const [first] = all as [Visitor];
    wants(first.mark, { name: 'Ada', phone: '+1 (512) 555-0142' });
    await writes(first.mark, first.token);
    await reply(first.conversationId);
    const { store, bindings } = await scheduleRecords(t.tenantId);
    const { typeId, fields } = bindings.schedule_booking;
    const [hold] = await meetings(first);
    const record = await store.get(typeId, hold?.booking_id as string);
    expect(record?.values[fields.customer_name]).toBe('Ada');
    expect(record?.values[fields.customer_phone]).toBe('+15125550142');
  });

  it(`eight at once with names and addresses of their own: ${AI_VISITOR_MEETINGS_PER_DAY} are booked, staff hear of the others`, async () => {
    const all = await atOnce(EIGHT.map(person));
    expect(await meetings(...all)).toHaveLength(AI_VISITOR_MEETINGS_PER_DAY);
    for (const v of all) {
      const booked = (await meetings(v)).length === 1;
      expect(await handedOver(v)).toBe(!booked);
      if (!booked) expect(answerTo(v)).toMatch(/^status: rejected\nNothing was booked\. The team/);
    }
    // A meeting that was cancelled was made all the same. The next visitor is offered times, for the
    // team to confirm.
    await asMigrator(
      t.tenantId,
      `update tenant.schedule_holds set state = 'cancelled'
        where tenant_id = $1::uuid and booking_id = any($2::uuid[])`,
      [t.tenantId, (await meetings(...all)).map((h) => h.booking_id)],
    );
    const [late] = (await atOnce([person(9)])) as [Visitor];
    expect(wishes.get(late.mark)?.results[0]).toMatch(/^status: applied\n.*You cannot book now/);
    expect(await meetings(late)).toEqual([]);

    // Somebody the server knows is not held back by it, nor is the public booking page.
    const from = `v-${newId()}`;
    wants(from, {});
    const { messageId } = await stageInbound(
      t.db,
      channel,
      testMessage({ from, text: `Can we meet? (${from})` }),
    );
    await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
    const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
    await reply(conversationId);
    const known = { mark: from, token: '', conversationId };
    expect(await meetings(known)).toHaveLength(1);
    const caller = {
      kind: 'website_visitor',
      db: t.db,
      features: FEATURES,
      visitorToken: newVisitorToken(),
    } as const;
    const offered = await offerTimes(caller, { count: 1 }, new Date());
    if (offered.status !== 'offered') throw new Error(offered.code);
    const slotId = offered.slots[0]?.id as string;
    const input = { slotId, customer: { name: 'Pat' }, title: 'Visit' };
    expect((await bookOffered(caller, input, new Date())).status).toBe('booked');
  });

  it('one address or number, however it is written, has one meeting ahead in all sessions, on any day', async () => {
    const id = newId().slice(-12);
    const written: Details[] = [
      { email: `vera${id}@web.test` },
      { email: ` VERA${id}@Web.Test ` },
      { email: `vera${id}+2@web.test` },
      { email: `ve\u200bra${id}@web.test.` },
    ].map((d) => ({ name: 'Vera', ...d }));
    const chat = await atOnce([...written, ...written], 'chat');
    expect(await meetings(...chat)).toHaveLength(1);
    await nextDay();
    expect(await meetings(...(await atOnce(written.slice(0, 2))))).toHaveLength(0);

    // A new day has meetings of its own.
    await nextDay();
    const n = String(1_000_000 + Math.floor(Math.random() * 8_999_999));
    const local = `${n.slice(0, 3)}-${n.slice(3)}`;
    const numbers = [`+1512${n}`, `(512) ${local}`, `001 512 ${local}`, `512.${local} ext. 7`].map(
      (phone) => ({ name: 'Vera', phone }),
    );
    expect(await meetings(...(await atOnce(numbers, 'chat')))).toHaveLength(1);
  });

  it('an address with what people paste around it is that address, for the limit and in the booking', async () => {
    const email = `mail${newId().slice(-12)}@web.test`;
    const around = [`<${email}>`, `mailto:${email}`, `${email},;`, `<mailto:${email}>:`];
    const [first, ...others] = around.map((typed) => ({ name: 'Mail', email: typed }));
    const [own] = await meetings(...(await atOnce([first as Details], 'chat')));
    const { store, bindings } = await scheduleRecords(t.tenantId);
    const { typeId, fields } = bindings.schedule_booking;
    const record = await store.get(typeId, own?.booking_id as string);
    expect(record?.values[fields.customer_email]).toBe(email);
    // On another day, so that the limit of the day is not what holds these three back.
    await nextDay();
    expect(await meetings(...(await atOnce(others, 'chat')))).toEqual([]);
  });
});

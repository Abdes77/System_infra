// What staff hear of a conversation the AI leaves alone because a message marked `automated` waits in
// it (a From its receiving server calls forged): the notice of bundle 4 under the rules of TINB4's
// notices (`ai/reply/handoff.ts`): once an hour and conversation, never beside another notice of the
// same messages, and within the cap of all channels but the website chat. Through the real ingest and
// reply job; a model that is asked fails the test, except where a case scripts it.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { MESSAGE_NOTICES_PER_HOUR } from '../../src/inbox/ai/reply/handoff.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { callTools } from './ai/conversations.ts';
import { sameHoursOn, TEST_BUSINESS } from './ai/fixtures.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  unique,
} from './support.ts';

/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const EVERY_DAY = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
const FORGED = { automated: 'dmarc_fail', senderProven: false };
const OVER = 3;

let t: InboxTenant;
let mail: StageChannel;
let ann: string;
let asked = 0;

/** An email of `from`, staged and stored; a second one of the same address is in the same conversation. */
async function write(from: string, metadata: Record<string, Json>, text = 'Hello?') {
  const message = { ...emailMessage({ from: `${from}@mail.test`, thread: from, text }), metadata };
  const { messageId } = await stageInbound(t.db, mail, message);
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const row = await messageRow(t, messageId);
  return { messageId, conversationId: row?.conversation_id as string };
}
type Mail = Awaited<ReturnType<typeof write>>;

async function run({ messageId, conversationId }: Mail, lastAttempt = false): Promise<void> {
  const id = newId();
  const ctx: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId, direction: 'in', author: 'customer' },
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
  await runReply(ctx);
}

interface Told extends Record<string, unknown> {
  kind: string;
  record_id: string | null;
  subject: Record<string, unknown>;
  inbox: boolean;
  email_state: string;
}
/** What the AI's notices told the member, oldest first. */
const told = () =>
  rows<Told>(
    t,
    `select kind, record_id, subject, inbox, email_state from tenant.notifications
      where tenant_id = $1::uuid and user_id = $2::uuid and kind <> 'inbox.message.received'
      order by created_at, id`,
    [ann],
  );
const toldOf = async ({ conversationId }: Mail) =>
  (await told())
    .filter((n) => n.record_id === conversationId)
    .map(({ kind, subject }) => [kind, subject.cause ?? null]);

const moveBack = (interval: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.notifications set created_at = created_at - $2::interval
        where tenant_id = $1::uuid`,
      [tx.tenantId, interval],
    ),
  );
/** A member answered: nothing of the conversation waits any more. */
const answered = ({ conversationId }: Mail) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set handled_through_seq = message_seq
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );

beforeAll(async () => {
  t = await inboxTenant('inmarked');
  await grantFeatures(t.tenantId, [
    'inbox.core',
    'inbox.ai.reply',
    'notifications.inbox',
    'notifications.email',
  ]);
  mail = await addChannel(t, 'email');
  ann = await findOrCreateUser(`${unique('m')}@inbox-marked.test`);
  await addOrganizationMember(t.tenantId, ann);
  const by = { userId: null, staffId: null, requestId: 'marked-notice-test' };
  await setUserRoles(t.db, by, ann, [ADMIN_ROLE]);
  await inChange(t.db, async (tx) => {
    const ai = {
      enabled: true,
      business: { ...TEST_BUSINESS, timeZone: 'UTC' },
      hours: {
        weekly: sameHoursOn(EVERY_DAY, '00:00', '23:59'),
        usFederalHolidays: false,
        afterHoursMode: 'normal',
      },
    };
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  replyHooks.now = () => new Date(Date.now() + 6_000); // past the debounce
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
}, 60_000);

beforeEach(async () => {
  asked = 0;
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      asked += 1;
      throw new Error('nobody asks the model of a forged mail');
    },
  });
  // The cases share the tenant's cap: each begins in an hour of its own.
  await moveBack('3 hours');
});

const defaultRuntime = inboxModelHooks.runtime;
afterAll(async () => {
  modelHooks.languageModel = null;
  inboxModelHooks.runtime = defaultRuntime;
  replyHooks.now = () => new Date();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
});

const MARKED = ['inbox.handoff', 'marked'];

describe('a forged message that waits', () => {
  it('is told once an hour, and again when one comes after a member answered, on the same day too', async () => {
    const v = unique('vera');
    const first = await write(v, FORGED);
    await run(first);
    await run(first);
    await run(await write(v, FORGED, 'And another.'));
    expect(await toldOf(first)).toEqual([MARKED]);

    await answered(first);
    await moveBack('61 minutes');
    // Nothing waits: nothing is told.
    await run(first);
    expect(await toldOf(first)).toEqual([MARKED]);
    await run(await write(v, FORGED, 'I smell gas.'));
    expect(await toldOf(first)).toEqual([MARKED, MARKED]);
    expect(asked).toBe(0);
  });

  it('is told once by runs at the same moment', async () => {
    const forged = await write(unique('vera'), FORGED);
    await Promise.all([run(forged), run(forged), run(forged)]);
    expect(await toldOf(forged)).toEqual([MARKED]);
  });

  it('gives no second notice beside one of an emergency that still waits in the conversation', async () => {
    const v = unique('vera');
    const urgent = await write(v, { senderProven: true }, 'I smell gas in my house!');
    let calls = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        calls += 1;
        if (calls > 1) throw new Error('the provider is down');
        return callTools({
          name: 'handoff_to_human',
          input: { reason: 'Gas smell.', urgency: 'high' },
        });
      },
    });
    await expect(run(urgent)).rejects.toThrow('the provider is down');
    expect(await toldOf(urgent)).toEqual([['inbox.handoff', null]]);
    await write(v, FORGED);
    await run(urgent);
    expect(calls).toBe(2);
    expect(await toldOf(urgent)).toEqual([['inbox.handoff', null]]);
  });

  it('of a writer who opted out is told as theirs, since the AI would not answer them anyway', async () => {
    const v = unique('vera');
    const mine = await write(v, { senderProven: true }, 'STOP');
    await answered(mine);
    const forged = await write(v, FORGED, 'Please call me.');
    await run(await write(v, { senderProven: true }, 'My roof leaks.'));
    await run(forged);
    expect(await toldOf(forged)).toEqual([['inbox.unanswered', 'opted_out']]);
    expect(asked).toBe(0);
  });

  it(`counts under the cap: ${MESSAGE_NOTICES_PER_HOUR} an hour, and one that says how many more`, async () => {
    const flood = await Promise.all(
      Array.from({ length: MESSAGE_NOTICES_PER_HOUR + OVER }, () => write(unique('any'), FORGED)),
    );
    await Promise.all(flood.map((m) => run(m)));
    const ids = new Set(flood.map((m) => m.conversationId));
    const each = (await told()).filter((n) => n.record_id !== null && ids.has(n.record_id));
    const shown = each.filter((n) => n.inbox);
    const held = each.filter((n) => !n.inbox);
    expect(shown).toHaveLength(MESSAGE_NOTICES_PER_HOUR);
    expect(shown.every((n) => n.kind === 'inbox.handoff' && n.email_state === 'queued')).toBe(true);
    expect(held).toHaveLength(OVER);
    expect(held.every((n) => n.email_state === 'none')).toBe(true);
    const closing = (await told()).filter((n) => n.record_id === null);
    expect(closing.map((n) => [n.kind, n.subject])).toEqual([
      ['inbox.unanswered', { cause: 'more_messages', window: expect.any(String), count: OVER }],
    ]);
    // One held back stands for the hour: no run tells of it after all.
    await Promise.all(flood.map((m) => run(m)));
    expect((await told()).filter((n) => n.record_id && ids.has(n.record_id))).toHaveLength(
      flood.length,
    );
    expect(asked).toBe(0);
  });

  it('a flood of forged mails keeps no notice of another customer back, nor the other way round', async () => {
    const flood = await Promise.all(
      Array.from({ length: MESSAGE_NOTICES_PER_HOUR + 1 }, () => write(unique('any'), FORGED)),
    );
    await Promise.all(flood.map((m) => run(m)));
    const v = unique('vera');
    const stop = await write(v, { senderProven: true }, 'STOP');
    await answered(stop);
    await run(await write(v, { senderProven: true }, 'My roof leaks.'));
    const mine = (await told()).filter((n) => n.record_id === stop.conversationId);
    expect(mine.map((n) => [n.kind, n.subject.cause, n.inbox, n.email_state])).toEqual([
      ['inbox.unanswered', 'opted_out', true, 'queued'],
    ]);

    // Other causes have their thirty; a forged mail's notice is not held back for theirs.
    await moveBack('3 hours');
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.notifications (tenant_id, id, user_id, kind, type_id, record_id, subject)
         select $1::uuid, gen_random_uuid(), $2::uuid, 'inbox.unanswered', n.type_id, n.record_id,
                jsonb_build_object('conversationId', n.record_id, 'cause', 'limit')
           from (select distinct type_id, record_id from tenant.notifications
                  where tenant_id = $1::uuid and record_id = any($3::uuid[])) n`,
        [tx.tenantId, ann, flood.map((m) => m.conversationId)],
      ),
    );
    const forged = await write(unique('vera'), FORGED);
    await run(forged);
    expect(await toldOf(forged)).toEqual([MARKED]);
    expect(asked).toBe(0);
  });
});

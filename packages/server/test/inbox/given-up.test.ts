// A last attempt of a reply run that cannot write that it failed (TINB4S09, F-TINB4-13): the connection is
// lost as staff are being told. It gave its lease back first, so nothing was left to say that the
// customer's message stands unanswered, and nobody was ever told. Now the lease stays, and the sweep
// finds it as that of a run that died (`dead-run.test.ts`).
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { sweepInbox } from '../../src/inbox/sweep.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { say } from './ai/conversations.ts';
import { TEST_BUSINESS } from './ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from './support.ts';

// The real code; while `lost.now` no notification can be written.
const lost = vi.hoisted(() => ({
  now: false,
  strangers: false,
  /** Runs once, right before the sweep takes a lease. */
  beforeHold: null as (() => Promise<void>) | null,
}));
vi.mock('../../src/notifications/notify.ts', async (original) => {
  const real = await original<typeof import('../../src/notifications/notify.ts')>();
  const notify: typeof real.notify = async (tx, input, options) => {
    if (lost.now) throw new Error('connection lost');
    return real.notify(tx, input, options);
  };
  return { ...real, notify };
});

// While `lost.strangers` it cannot be read who wrote what waits, which is asked right after the claim.
vi.mock('../../src/inbox/ai/reply/claim.ts', async (original) => {
  const real = await original<typeof import('../../src/inbox/ai/reply/claim.ts')>();
  const waitingStrangers: typeof real.waitingStrangers = async (...args) => {
    if (lost.strangers) throw new Error('connection lost');
    return real.waitingStrangers(...args);
  };
  const holdLease: typeof real.holdLease = async (...args) => {
    const before = lost.beforeHold;
    lost.beforeHold = null;
    await before?.();
    return real.holdLease(...args);
  };
  return { ...real, waitingStrangers, holdLease };
});

const actor = { userId: null, staffId: null, requestId: 'given-up-test' };
let ws: Workspace;
let t: InboxTenant;

beforeAll(async () => {
  ws = await crmWorkspace();
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, ['inbox.core', 'inbox.ai.reply', 'notifications.inbox']);
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error('no model');
    },
  });
}, 60_000);
afterAll(async () => {
  replyHooks.now = () => new Date();
  modelHooks.languageModel = null;
  await threads('reply_lease_until = null');
});

const threads = (set: string) =>
  inChange(t.db, (tx) =>
    tx.query(`update tenant.inbox_threads set ${set} where tenant_id = $1::uuid`, [tx.tenantId]),
  );
const told = (conversationId: string) =>
  rows<{ cause: string }>(
    t,
    `select subject->>'cause' as cause from tenant.notifications
      where tenant_id = $1::uuid and record_id = $2::uuid and user_id = $3::uuid and inbox
        and kind in ('inbox.unanswered', 'inbox.handoff')`,
    [conversationId, ws.members.admin.userId],
  );

/** The last attempt of a reply run for the message. */
function lastRun(conversationId: string, messageId: string) {
  const id = newId();
  return runReply({
    ...jobContext(t, newId()),
    attempt: 3,
    lastAttempt: true,
    job: INBOX_REPLY_JOB,
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { conversationId, messageId, direction: 'in', author: 'customer' },
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${id}`,
  });
}
/** Eleven minutes pass. */
const later = () =>
  threads(
    `reply_lease_until = reply_lease_until - interval '12 minutes',
     last_inbound_at = last_inbound_at - interval '13 minutes'`,
  );
const sweep = () =>
  sweepInbox(jobContext(t, newId()), { featuresOf: async () => ['inbox.ai.reply'] });

/** A conversation, and its run's last attempt, which can reach no model nor tell anybody. */
async function givenUp(): Promise<string> {
  const channel = await addChannel(t, 'test');
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    ),
  );
  const { messageId } = await stageInbound(t.db, channel, testMessage());
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  lost.now = true;
  await expect(lastRun(conversationId, messageId)).rejects.toThrow();
  Object.assign(lost, { now: false, strangers: false });
  return conversationId;
}

it.each([
  ['asked the model', false],
  ['read who wrote it', true],
])(
  'F-TINB4-13: of a message whose last run failed as it %s and could tell nobody, the sweep tells staff, once',
  async (_when, early) => {
    lost.strangers = early;
    const conversationId = await givenUp();
    expect(await told(conversationId)).toEqual([]);
    await later();
    await sweep();
    expect(await told(conversationId)).toEqual([{ cause: 'unreachable' }]);
    await sweep();
    expect(await told(conversationId)).toHaveLength(1);
  },
);

it('F-TINB4-C-1: nobody is told of a message that a run answers while the sweep turns to it', async () => {
  const conversationId = await givenUp();
  await later();
  const none = modelHooks.languageModel;
  let answered = false;
  lost.beforeHold = async () => {
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => say('Yes, somebody can.'),
    });
    await lastRun(conversationId, newId());
    modelHooks.languageModel = none;
    answered = true;
  };
  await sweep();
  expect(answered).toBe(true);
  expect(await told(conversationId)).toEqual([]);
  // The sweep gave its lease back.
  expect(
    await rows(
      t,
      `select reply_lease_until as lease, handled_through_seq = message_seq as handled
         from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [conversationId],
    ),
  ).toEqual([{ lease: null, handled: true }]);
});

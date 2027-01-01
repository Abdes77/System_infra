// What a provider delivers while the billing state takes the channel's feature away: the message is
// recorded, so that nothing a customer sent is lost, and nothing acts on it meanwhile (no AI turn, no
// automatic answer, no assessment of the lead, no cost). Once the feature is back the message is there,
// and the next one is answered with it in view. Through the signed hook of the test channel and the real
// jobs; the Meta and Calendly hooks have their cases in `meta/hooks.test.ts` and
// `../schedule/calendly-hook.test.ts`, the website chat in `widget/closed.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { channelTakenAway } from '../../src/inbox/channel-allowance.ts';
import type { ChannelKind } from '../../src/inbox/channels/contract.ts';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { signTestWebhook } from '../../src/inbox/channels/test/webhook.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../src/inbox/leads/match.ts';
import { sendHooks } from '../../src/inbox/send/job.ts';
import { registerServerJobs } from '../../src/index.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { callTools, say } from './ai/conversations.ts';
import { TEST_BUSINESS } from './ai/fixtures.ts';
import {
  endTrial,
  keepWhenReadOnly,
  removeOffers,
  startTrialWithout,
  unpaidFor,
} from './billing-support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  rows,
  unique,
} from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'inbox-billing-doors-test' };
const seams = { ...inboxModelHooks };
const clock = replyHooks.now;
const routes: { tenantId: string; account: string }[] = [];
let app: TestApp;

beforeAll(() => {
  resetJobs();
  registerServerJobs();
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as never };
  // No wait for more of the customer's messages.
  replyHooks.now = () => new Date(Date.now() + 60_000);
  app = testApp();
});

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(async () => {
  modelHooks.languageModel = null;
  sendHooks.testTransport = null;
  Object.assign(inboxModelHooks, seams);
  replyHooks.now = clock;
  await closeJobsHarness();
  resetJobs();
  configureJobs({});
  await removeOffers();
  for (const r of routes) await platformApi().inbox_route_release(r.tenantId, 'test', r.account);
  const ids = routes.map((r) => r.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 60_000);

interface Door {
  t: InboxTenant;
  /** One customer's message, signed and posted to the hook; the answer's status. */
  deliver(text: string): Promise<number>;
  /** Runs every job that is due; `<job>:<outcome>` of each. */
  work(): Promise<string[]>;
}

/** A company with a test channel whose route and secret are real, and these features. */
async function door(features: readonly string[]): Promise<Door> {
  const t = await inboxTenant('inbd');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.test', ...features]);
  const [id, account, secret] = [newId(), unique('test-account-'), `secret-${newId()}`];
  const box = sealChannelSecrets(
    t.tenantId,
    { id, kind: 'test', externalId: account, settings: {} },
    { secret },
  );
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, secret_box, secret_names, ai_mode)
       values ($1::uuid, $2::uuid, 'test', 'Test channel', $3, $4::jsonb, array['secret'], 'auto')`,
      [tx.tenantId, id, account, JSON.stringify(box)],
    );
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [
        tx.tenantId,
        JSON.stringify({
          enabled: true,
          hours: { afterHoursMode: 'normal' },
          business: TEST_BUSINESS,
        }),
      ],
    );
  });
  await platformApi().inbox_route_claim(t.tenantId, 'test', account, id);
  routes.push({ tenantId: t.tenantId, account });
  const from = { id: unique('visitor-'), name: 'Pat Doe', email: null, phone: null };
  return {
    t,
    async deliver(text) {
      const sentAt = new Date().toISOString();
      const body = JSON.stringify({
        accountId: account,
        events: [{ type: 'message', id: unique('m-'), from, text, sentAt }],
      });
      const res = await app.fetch(
        new Request(`https://app.erp.test${INBOX_TEST_HOOK_PATH}`, {
          method: 'POST',
          headers: signTestWebhook(secret, body),
          body,
        }),
      );
      return res.status;
    },
    async work() {
      const done = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      return done.map((r) => `${r.job}:${r.outcome}`);
    },
  };
}

/** What came of the messages: how many are stored, and everything that acted on them. */
async function outcome(t: InboxTenant) {
  const [row] = await rows<{ stored: number; out: number; turns: number }>(
    t,
    `select (select count(*)::int from tenant.inbox_messages
              where tenant_id = $1::uuid and direction = 'in' and state = 'stored') as stored,
            (select count(*)::int from tenant.inbox_messages
              where tenant_id = $1::uuid and direction = 'out') as out,
            (select count(*)::int from tenant.inbox_ai_turns where tenant_id = $1::uuid) as turns`,
  );
  return row;
}

const FIRST = 'My roof is leaking.';
const SECOND = 'Can you come by?';

/** Each way the billing state takes the channel away while the AI's own key stays on or off. */
const TAKEN: [string, (t: InboxTenant) => Promise<void>][] = [
  ['a trial without the channel', (t) => startTrialWithout(t.tenantId, ['inbox.test'])],
  ['a trial without the inbox', (t) => startTrialWithout(t.tenantId, ['inbox.core'])],
  [
    'read-only, the policy keeps nothing of the inbox',
    async (t) => {
      await keepWhenReadOnly(t.tenantId, ['core']);
      await unpaidFor(t.tenantId, 15);
    },
  ],
];

describe('a message a provider delivers while the channel is taken away', () => {
  it.each(TAKEN)(
    '%s: recorded, and no turn answers it; the next one after is answered with it',
    async (_state, begin) => {
      const model = new MockLanguageModelV4({
        doGenerate: async () => say('We can come by on Monday to take a look at the roof.'),
      });
      const transport = new MemoryTestTransport();
      modelHooks.languageModel = model;
      sendHooks.testTransport = transport;
      const { t, deliver, work } = await door(['inbox.ai.reply']);
      await begin(t);
      expect(await deliver(FIRST)).toBe(204);
      expect(await work()).toContain('inbox.ingest:done');
      expect(await outcome(t)).toEqual({ stored: 1, out: 0, turns: 0 });
      // A stop word is heard too, and its automatic confirmation is not sent.
      expect(await deliver('STOP')).toBe(204);
      await work();
      expect(await deliver('START')).toBe(204);
      await work();
      expect(await outcome(t)).toEqual({ stored: 3, out: 0, turns: 0 });
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(transport.deliveries).toHaveLength(0);

      await keepWhenReadOnly(t.tenantId, null);
      await endTrial(t.tenantId);
      expect(await deliver(SECOND)).toBe(204);
      expect(await work()).toContain('inbox.reply:done');
      expect(await outcome(t)).toEqual({ stored: 4, out: 1, turns: 1 });
      expect(model.doGenerateCalls).toHaveLength(1);
      const asked = JSON.stringify(model.doGenerateCalls[0]?.prompt);
      expect(asked).toContain(FIRST);
      expect(asked).toContain(SECOND);
      expect(transport.deliveries).toHaveLength(1);
    },
    60_000,
  );

  it('a trial without another channel changes nothing: the message is answered', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => say('We can come by on Monday.'),
    });
    modelHooks.languageModel = model;
    sendHooks.testTransport = new MemoryTestTransport();
    const { t, deliver, work } = await door(['inbox.ai.reply', 'inbox.email', 'inbox.widget']);
    await startTrialWithout(t.tenantId, ['inbox.email', 'inbox.widget']);
    expect(await deliver(FIRST)).toBe(204);
    await work();
    expect(await outcome(t)).toEqual({ stored: 1, out: 1, turns: 1 });
  }, 60_000);

  it('nothing is spent on an assessment of its lead; the next message after is assessed with it', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => callTools({ name: 'record_lead_facts', input: { facts: [] } }),
    });
    modelHooks.languageModel = model;
    const { t, deliver, work } = await door(['inbox.ai.leads']);
    const map = readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8');
    await bindLeads(t.db, actor, t.schema, JSON.parse(map) as LeadMap);
    await startTrialWithout(t.tenantId, ['inbox.test']);
    expect(await deliver(FIRST)).toBe(204);
    // The job's own key is on: it is the job that leaves the message alone.
    expect(await work()).toContain('inbox.leads.assess:done');
    expect(model.doGenerateCalls).toHaveLength(0);
    await endTrial(t.tenantId);
    expect(await deliver(SECOND)).toBe(204);
    expect(await work()).toContain('inbox.leads.assess:done');
    expect(model.doGenerateCalls).toHaveLength(1);
    const asked = JSON.stringify(model.doGenerateCalls[0]?.prompt);
    expect(asked).toContain(FIRST);
    expect(asked).toContain(SECOND);
  }, 60_000);
});

describe('an assessment that no message asks for, while the channel is taken away', () => {
  /** What a finished merge queues (`leads/merge.ts`), or a member (`leads/api.ts`) with `byMember`. */
  const asked = (t: InboxTenant, payload: { leadId: string; byMember?: true }) =>
    commitChange(t.db, {
      actor,
      action: 'test.assess',
      object: { kind: 'lead', id: payload.leadId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [jobEvent(INBOX_LEADS_ASSESS_JOB, payload)],
    });

  it('is not made for a merge, and its open write is finished; a member’s own request is', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => callTools({ name: 'record_lead_facts', input: { facts: [] } }),
    });
    modelHooks.languageModel = model;
    const { t, deliver, work } = await door(['inbox.ai.leads']);
    const map = readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8');
    await bindLeads(t.db, actor, t.schema, JSON.parse(map) as LeadMap);
    await startTrialWithout(t.tenantId, ['inbox.test']);
    expect(await deliver(FIRST)).toBe(204);
    await work();
    const [lead] = await rows<{ id: string }>(
      t,
      'select lead_id::text as id from tenant.inbox_identities where tenant_id = $1::uuid',
    );
    const leadId = lead?.id as string;
    // A write a run that died left open: no record was written for it, so it is dropped or made.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_lead_assessments
           (tenant_id, lead_id, type_id, writing_seq, command_id, pending_values, pending_base_version)
         values ($1::uuid, $2::uuid, $3::uuid, 1, $4::uuid, '{}'::jsonb, 1)`,
        [tx.tenantId, leadId, t.bindings.lead.typeId, newId()],
      ),
    );
    await asked(t, { leadId });
    expect(await work()).toContain('inbox.leads.assess:done');
    expect(model.doGenerateCalls).toHaveLength(0);
    const open = await rows(
      t,
      `select 1 from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid and writing_seq is not null`,
      [leadId],
    );
    expect(open).toEqual([]);
    await asked(t, { leadId, byMember: true });
    expect(await work()).toContain('inbox.leads.assess:done');
    expect(model.doGenerateCalls).toHaveLength(1);
  }, 60_000);
});

describe('channelTakenAway', () => {
  const KEYS: Record<ChannelKind, string> = {
    email: 'inbox.email',
    test: 'inbox.test',
    whatsapp: 'inbox.whatsapp',
    messenger: 'inbox.meta',
    instagram: 'inbox.meta',
    widget: 'inbox.widget',
  };

  it('asks the key of the conversation’s own channel, whatever its kind, and the inbox’s', async () => {
    const t = await inboxTenant('inbk');
    await grantFeatures(t.tenantId, Object.values(KEYS));
    const threads = new Map<ChannelKind, string>();
    for (const kind of Object.keys(KEYS) as ChannelKind[]) {
      const channel = await addChannel(t, kind);
      const conversationId = newId();
      const identityId = newId();
      await inChange(t.db, async (tx) => {
        await tx.query(
          `insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4)`,
          [tx.tenantId, identityId, channel.id, unique('person-')],
        );
        await tx.query(
          `insert into tenant.inbox_threads
             (tenant_id, conversation_id, type_id, channel_id, identity_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
          [
            tx.tenantId,
            conversationId,
            t.bindings.inbox_conversation.typeId,
            channel.id,
            identityId,
          ],
        );
      });
      threads.set(kind, conversationId);
    }
    const taken = async () => {
      const runtime = await platformApi().tenant_runtime(t.tenantId);
      if (!runtime) throw new Error('no runtime');
      const found: ChannelKind[] = [];
      for (const [kind, conversationId] of threads) {
        if (await channelTakenAway(t.db, runtime, conversationId)) found.push(kind);
      }
      return found;
    };
    expect(await taken()).toEqual([]);
    for (const key of new Set(Object.values(KEYS))) {
      await startTrialWithout(t.tenantId, [key]);
      expect(await taken(), key).toEqual([...threads.keys()].filter((kind) => KEYS[kind] === key));
    }
    await startTrialWithout(t.tenantId, ['inbox.core']);
    expect(await taken()).toEqual([...threads.keys()]);
    await startTrialWithout(t.tenantId, ['inbox.ai.reply']);
    expect(await taken()).toEqual([]);
  }, 60_000);
});

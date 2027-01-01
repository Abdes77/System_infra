// The worlds of `last-attempt-moving.test.ts` for the inbox's jobs beside its answers: the assessment
// of a lead, the merge of two leads and the files a customer sent. As there, `make` leaves one piece of
// work whose event names it, and `state` says `failed` when a run gave it up for good.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer } from '@erp/egress/testing';
import { enqueueJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { expect } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../src/inbox/leads/match.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { registerServerJobs } from '../../src/index.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { useLocalStore } from '../files/support.ts';
import { callTools } from '../inbox/ai/conversations.ts';
import * as inbox from '../inbox/support.ts';

const SYSTEM = { userId: null, staffId: null, requestId: 'last-attempt-test' };
const LEAD_MAP = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

/** Stores a message through the ingest; its lead. */
async function stored(t: inbox.InboxTenant, channel: StageChannel, message: NormalizedInbound) {
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(inbox.jobContext(t, messageId));
  const [row] = await inbox.rows<{ lead_id: string }>(
    t,
    `select i.lead_id::text as lead_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return { messageId, leadId: row.lead_id };
}

export async function leadsWorld(work: 'assess' | 'merge') {
  const t = await inbox.inboxTenant('refused');
  await inbox.grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.leads']);
  await bindLeads(t.db, SYSTEM, t.schema, LEAD_MAP);
  resetJobs();
  registerServerJobs();
  const channel = await inbox.addChannel(t, 'test');
  const defaults = { ...inboxModelHooks };
  let calls = 0;
  const fact = { key: 'service', value: 'roof repair', confidence: 1, quote: 'roof repair' };

  async function assessed() {
    const message = inbox.testMessage({ text: 'I need roof repair, please.' });
    const { leadId } = await stored(t, channel, message);
    await inbox.inChange(t.db, (tx) => enqueueJob(tx, INBOX_LEADS_ASSESS_JOB, { leadId }));
    const turns = (outcome: string) =>
      inbox.rows<{ outcome: string }>(
        t,
        `select outcome from tenant.inbox_ai_turns
          where tenant_id = $1::uuid and task = 'inbox.leads' and (outcome = 'failed') = ($3 = 'failed')
            and conversation_id in (
              select th.conversation_id from tenant.inbox_threads th
                join tenant.inbox_identities i
                  on i.tenant_id = th.tenant_id and i.id = th.identity_id
               where th.tenant_id = $1::uuid and i.lead_id = $2::uuid)`,
        [leadId, outcome],
      );
    return {
      id: leadId,
      async state() {
        if ((await turns('failed')).length > 0) return 'failed';
        return (await turns('done')).length > 0 ? 'done' : 'waits';
      },
      once: async () => expect(await turns('done')).toHaveLength(1),
    };
  }

  async function merged() {
    // One proved an address, another a number, and then the first that number too.
    calls += 1;
    const [one, other] = [inbox.unique('m'), inbox.unique('m')];
    const email = `${one}@refused.test`;
    const phone = `+1512555${String(calls).padStart(4, '0')}`;
    const said = [
      { from: one, email, text: 'Hello.' },
      { from: other, phone, text: 'Hello?' },
      { from: one, email, phone, text: 'Hello again.' },
    ];
    const leads: string[] = [];
    for (const input of said) {
      leads.push((await stored(t, channel, inbox.testMessage(input))).leadId);
    }
    const suggested = () =>
      inbox.rows<{ id: string; state: string }>(
        t,
        `select id::text as id, state from tenant.inbox_merge_suggestions
          where tenant_id = $1::uuid and lead_id = any($2::uuid[]) and other_lead_id = any($2::uuid[])`,
        [leads],
      );
    const [suggestion] = await suggested();
    if (!suggestion) throw new Error('no merge is suggested');
    return {
      id: suggestion.id,
      async state() {
        const state = (await suggested())[0]?.state ?? 'gone';
        return state === 'merged' ? 'done' : state;
      },
      async once() {
        // Both people are on the kept lead, once.
        const people = await inbox.rows<{ lead_id: string }>(
          t,
          `select lead_id::text as lead_id from tenant.inbox_identities
            where tenant_id = $1::uuid and lead_id = any($2::uuid[])`,
          [leads],
        );
        expect(people).toHaveLength(2);
        expect(new Set(people.map((p) => p.lead_id)).size).toBe(1);
      },
    };
  }

  return {
    tenantId: t.tenantId,
    each() {
      inboxModelHooks.writeUsage = async () => {};
      inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
      modelHooks.languageModel = new MockLanguageModelV4({
        doGenerate: async () =>
          callTools({ name: 'record_lead_facts', input: { facts: [fact] } as Json }),
      });
    },
    make: work === 'assess' ? assessed : merged,
    async close() {
      Object.assign(inboxModelHooks, defaults);
      modelHooks.languageModel = null;
    },
  };
}

/** The start of a PNG of one pixel. */
const PNG = new Uint8Array([
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...[0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
  ...[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
]);
const CDN_HOST = 'scontent.xx.fbcdn.net';

export async function mediaWorld() {
  useLocalStore();
  const server = await startTestServer(() => ({
    status: 200,
    headers: { 'content-type': 'image/png' },
    body: PNG,
  }));
  const egress = createTestEgress({
    resolve: { [CDN_HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [CDN_HOST]: { address: '127.0.0.1', port: server.port } },
  });
  const t = await inbox.inboxTenant('refused');
  await inbox.grantFeatures(t.tenantId, ['inbox.core', 'files.attachments']);
  // With a limit each file asks for the room there is, which reads the workspace.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"storage.bytes": 1000000000}'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    ),
  );
  resetJobs();
  registerServerJobs();
  const externalId = inbox.uniqueGraphId();
  const channel = await inbox.metaChannel(t, 'messenger', { externalId });
  const { fields, typeId } = t.bindings.inbox_message;
  return {
    tenantId: t.tenantId,
    each() {
      useLocalStore();
      setEgressForTests(egress);
    },
    async make() {
      const url = `https://${CDN_HOST}/v/${newId()}.png?oh=1`;
      const { messageId } = await stored(t, channel, {
        ...inbox.testMessage({}),
        channel: 'messenger',
        externalAccountId: externalId,
        sender: {
          externalId: inbox.uniqueGraphId(),
          displayName: 'Ada',
          phone: null,
          email: null,
        },
        kind: 'media',
        text: null,
        attachments: [
          {
            kind: 'image',
            mimeType: null,
            fileName: null,
            sizeBytes: null,
            source: { type: 'url', url },
          },
        ],
      });
      return {
        id: messageId,
        async state() {
          const { store } = await inboxRecords(t.tenantId);
          const values = (await store.get(typeId, messageId))?.values ?? {};
          const body = String(values[fields.body] ?? '');
          if (body.includes(inboxText('message.attachmentNotStored'))) return 'failed';
          const files = values[fields.attachments as string];
          return Array.isArray(files) && files.length === 1 ? 'done' : 'waits';
        },
      };
    },
    async close() {
      setEgressForTests(null);
      await server.close();
      await inbox.releaseFixtureRoutes();
    },
  };
}

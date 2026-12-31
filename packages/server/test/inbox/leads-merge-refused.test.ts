// A merge of two leads when the workspace's own rules refuse to change the kept one (review of
// TINB4S09): by then the people, bookings and conversations have moved, so the merge must end, and the
// kept record stays as it is.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import type { SchemaView } from '@erp/records';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../src/inbox/jobs.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { mergeLeads, startMerge } from '../../src/inbox/leads/merge.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import {
  addChannel,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
  unique,
} from './support.ts';

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const actor = { userId: null, staffId: null, requestId: 'merge-refused-test' };
let t: InboxTenant;
let lead: LeadBinding;

beforeAll(async () => {
  resetJobs();
  registerInboxJobs();
  t = await inboxTenant('inrefused');
  lead = await bindLeads(t.db, actor, t.schema, leadMap);
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
});

/** A person who wrote once, on a channel of their own; their lead. */
async function person(email: string): Promise<string> {
  const channel = await addChannel(t, 'test');
  const { messageId } = await stageInbound(t.db, channel, testMessage({ email }));
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const [row] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  return row?.lead_id as string;
}

/** The tenant's record types with a rule on the lead that names no field. */
const ruled = (check: string): SchemaView => ({
  ...t.schema,
  types: t.schema.types.map((type) =>
    type.id === lead.typeId
      ? {
          ...type,
          rules: [
            { id: '01900000-0000-7000-8000-0000000a0901', check, message: { en: 'Not so.' } },
          ],
        }
      : type,
  ),
});

it('F-TINB4-2: a rule that names no field refuses what the merged lead gives: the kept one stays as it is and the merge ends', async () => {
  const [keep, merge] = [
    await person(`${unique('k')}@x.test`),
    await person(`${unique('m')}@x.test`),
  ];
  const { store, bindings } = await inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
  const address = lead.fields.address as string;
  const given = await store.get(lead.typeId, merge);
  await store.update(lead.typeId, merge, {
    expectedVersion: given?.version as number,
    values: { [address]: 'Elm Street 2' },
  });
  const before = await store.get(lead.typeId, keep);
  // The merged lead may say it is merged; the kept one, which is new, may have no address.
  const schema = ruled('OR(status = "merged", ISBLANK(address))');
  await inChange(t.db, (tx) =>
    startMerge(tx, {
      keepId: keep,
      mergeId: merge,
      decidedBy: '01900000-0000-7000-8000-0000000a0902',
      strangersConfirmed: true,
    }),
  );
  const done = await mergeLeads(t.db, actor, keep, merge, { schemaOf: async () => schema });
  expect(done).toEqual({ state: 'merged' });
  expect((await store.get(lead.typeId, keep))?.values).toEqual(before?.values);
  expect((await store.get(lead.typeId, merge))?.values).toMatchObject({
    [address]: 'Elm Street 2',
    [lead.statusFieldId]: lead.values.merged,
    [lead.fields.mergedInto]: keep,
  });
  // Who reads the audit log sees which fields the merged lead kept for itself, and no value of them.
  const said = await rows<{ fields: string[] }>(
    t,
    `select detail -> 'notCarried' as fields from tenant.audit_log
      where tenant_id = $1::uuid and action = 'inbox.leads.merge' and detail ->> 'keepId' = $2
        and detail ? 'notCarried'`,
    [keep],
  );
  expect(said).toHaveLength(1);
  expect(said[0]?.fields).toEqual(
    expect.arrayContaining([address, bindings.lead.fields.last_message_at]),
  );
});

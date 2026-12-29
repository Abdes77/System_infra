// The lead work of the inbox that is under way at the restore point (TINB4; finding F-TINB4-mergemain-5).
// The restore puts back the stored write of an assessment and the cursor of a merge, but keeps the
// command log: what was finished after the point has used the command ids both hold, so the store answers
// them "done" without writing. The next run has to notice, and write under a new id. One capture (tag
// `admin-restore-leads`) and one real run of a CRM workspace with, at the point:
//   - a lead whose assessment is stored and not on the record;
//   - a merge in step 6, one in step 3 with one of its two conversations moved, and one in step 1.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { ingestStaged } from '../../../server/src/inbox/ingest.ts';
import {
  bindLeads,
  type LeadBinding,
  type LeadMap,
} from '../../../server/src/inbox/leads/binding.ts';
import { LeadAssessment } from '../../../server/src/inbox/leads/contract.ts';
import { mergeHooks, mergeLeads, startMerge } from '../../../server/src/inbox/leads/merge.ts';
import { writeAssessment, writeHooks } from '../../../server/src/inbox/leads/write.ts';
import { inboxRecords } from '../../../server/src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../server/src/inbox/stage.ts';
import {
  addChannel,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
  unique,
} from '../../../server/test/inbox/support.ts';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import { backdateTenant, type RestoreStaff, restoreKit, restoreStaffOwner } from './support.ts';

const kit = restoreKit('admin-restore-leads');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const system = { userId: null, staffId: null, requestId: 'restore-leads-test' };

class Crash extends Error {}

let t: InboxTenant;
let lead: LeadBinding;
let channel: StageChannel;
let records: Awaited<ReturnType<typeof inboxRecords>>;
let staff: RestoreStaff;
let point: Date;

/** A customer: a lead with one conversation, as the ingest makes them. */
interface Person {
  leadId: string;
  conversationId: string;
}
/** A merge of `merge` into `keep`; `phone` is what the merged lead gives the kept one. */
interface Pair {
  keep: Person;
  merge: Person;
  phone: string;
  suggestionId: string;
  /** The conversations of the merged lead. */
  conversations: string[];
}
let assessed: Person;
let inStep6: Pair;
let inStep3: Pair;
let inStep1: Pair;

const schemaOf = { schemaOf: async () => t.schema };

async function person(input: { email?: string; phone?: string }): Promise<Person> {
  const { messageId } = await stageInbound(t.db, channel, testMessage(input));
  await ingestStaged(jobContext(t, messageId), schemaOf);
  const [row] = await rows<{ lead_id: string; conversation_id: string }>(
    t,
    `select i.lead_id, m.conversation_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return { leadId: row.lead_id, conversationId: row.conversation_id };
}

let line = 0;
/** Two leads whose merge a member decided and no run has begun. */
async function decided(): Promise<Pair> {
  line += 1;
  const phone = `+1512555${String(100 + line).padStart(4, '0')}`;
  const keep = await person({ email: `${unique('p')}@restore-leads.test` });
  const merge = await person({ phone });
  const { suggestionId } = await inChange(t.db, (tx) =>
    startMerge(tx, {
      keepId: keep.leadId,
      mergeId: merge.leadId,
      decidedBy: newId(),
      strangersConfirmed: true,
    }),
  );
  return { keep, merge, phone, suggestionId, conversations: [merge.conversationId] };
}
const run = ({ keep, merge }: Pair) =>
  mergeLeads(t.db, system, keep.leadId, merge.leadId, schemaOf);

interface Cursor {
  step?: number;
  conversations?: Record<string, string>;
  fill?: string;
  mark?: string;
}
async function mergeRow({ suggestionId }: Pair) {
  const [row] = await rows<{ state: string; cursor: Cursor }>(
    t,
    `select state, merge_cursor as cursor from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and id = $2::uuid`,
    [suggestionId],
  );
  if (!row) throw new Error('the suggestion is gone');
  return row;
}

const leadOf = async (id: string) => {
  const row = await records.store.get(lead.typeId, id);
  if (!row) throw new Error('the lead is gone');
  return row;
};
const conversationType = () => records.bindings.inbox_conversation;
const leadOfConversation = async (id: string) => {
  const { typeId, fields } = conversationType();
  return (await records.store.get(typeId, id))?.values[fields.lead];
};
/** What a merge leaves on the records, from the pair's own point of view. */
async function onRecords({ keep, merge, conversations }: Pair) {
  const [kept, merged] = [await leadOf(keep.leadId), await leadOf(merge.leadId)];
  return {
    phone: kept.values[records.bindings.lead.fields.phone as string],
    status: merged.values[lead.statusFieldId],
    mergedInto: merged.values[lead.fields.mergedInto],
    moved: (await Promise.all(conversations.map(leadOfConversation))).map(
      (id) => id === keep.leadId,
    ),
  };
}
const merged = ({ keep, phone, conversations }: Pair) => ({
  phone,
  status: lead.values.merged,
  mergedInto: keep.leadId,
  moved: conversations.map(() => true),
});

const assessment = LeadAssessment.parse({
  facts: [],
  score: 80,
  qualified: true,
  status: 'qualified',
  reasons: ['Everything needed is known.'],
  missing: [],
  disqualifyCode: null,
  area: null,
});
const assess = () =>
  writeAssessment(t.db, records, lead, assessed.leadId, assessment, {
    contactFacts: true,
    actor: system,
    ...schemaOf,
  });
async function writeRow() {
  const [row] = await rows<{ command_id: string | null; assessed_seq: number }>(
    t,
    `select command_id, assessed_seq from tenant.inbox_lead_assessments
      where tenant_id = $1::uuid and lead_id = $2::uuid`,
    [assessed.leadId],
  );
  return row;
}
/** How many of the command ids the store knows as used. */
const used = async (ids: string[]) =>
  (
    await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.command_log
        where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
      [ids],
    )
  )[0]?.n;

let ahead = 0;
async function runToEnd(runId: string) {
  for (let n = 0; n < 20; n++) {
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (res.done || res.state === 'needs_command') break;
  }
  const ended = await loadRestoreRun(runId);
  expect([ended?.state, ended?.errorCode]).toEqual(['done', null]);
}

/** What stood at the point: the stored command of the assessment, and the cursors in step 6 and 3. */
const atPoint = { write: '', step6: {} as Cursor, step3: {} as Cursor };

beforeAll(async () => {
  await kit.cleanUp();
  [staff, t] = await Promise.all([restoreStaffOwner(), inboxTenant('rstleads')]);
  await backdateTenant(t.tenantId);
  lead = await bindLeads(t.db, system, t.schema, leadMap);
  channel = await addChannel(t, 'test');
  records = await inboxRecords(t.tenantId, schemaOf);

  assessed = await person({});
  writeHooks.afterStep = (step) => {
    if (step === 'stored') throw new Crash();
  };
  await expect(assess()).rejects.toBeInstanceOf(Crash);
  writeHooks.afterStep = null;
  atPoint.write = String((await writeRow())?.command_id);

  inStep6 = await decided();
  mergeHooks.afterStep = (step) => {
    if (step === 5) throw new Crash();
  };
  await expect(run(inStep6)).rejects.toBeInstanceOf(Crash);
  mergeHooks.afterStep = null;
  atPoint.step6 = (await mergeRow(inStep6)).cursor;

  inStep3 = await decided();
  const { typeId, fields } = conversationType();
  const second = await records.store.create(typeId, {
    values: {
      [fields.subject]: 'A second conversation',
      [fields.channel]: 'test',
      [fields.status]: 'open',
      [fields.lead]: inStep3.merge.leadId,
    },
  });
  inStep3.conversations.push(second.id);
  mergeHooks.afterWrite = () => {
    throw new Crash();
  };
  await expect(run(inStep3)).rejects.toBeInstanceOf(Crash);
  mergeHooks.afterWrite = null;
  atPoint.step3 = (await mergeRow(inStep3)).cursor;

  inStep1 = await decided();

  const now = Date.now();
  point = new Date(now - 150_000);
  await kit.capture(new Date(now - 180_000));

  // After the point everything is finished, under the command ids that stood there.
  expect(await assess()).toMatchObject({ state: 'written' });
  for (const pair of [inStep6, inStep3, inStep1]) {
    expect(await run(pair)).toEqual({ state: 'merged' });
    expect(await onRecords(pair)).toEqual(merged(pair));
  }
}, HOOK_MS);

afterAll(async () => {
  writeHooks.afterStep = null;
  mergeHooks.afterStep = null;
  mergeHooks.afterWrite = null;
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('lead work under way at the restore point and finished after it', () => {
  it(
    'is on the records again once the next run is done',
    async () => {
      const [tenant] = await withConn('migrator', 'platform', (c) =>
        c.query<{ subdomain: string }>(
          'select subdomain from platform.tenants where id = $1::uuid',
          [t.tenantId],
        ),
      );
      const { source } = kit;
      const dry = await requestRun(
        { tenantId: t.tenantId, at: point.toISOString(), reason: 'lead work test' },
        staff.actor(),
        { source },
      );
      await runToEnd(dry.runId);
      const { runId } = await requestRun(
        { previewRunId: dry.runId, confirmSubdomain: String(tenant?.subdomain) },
        staff.actor(),
        { source },
      );
      await runToEnd(runId);

      // The restore put the work back as it stood, and the store still knows every command of it.
      expect(await writeRow()).toEqual({ command_id: atPoint.write, assessed_seq: 0 });
      expect(await mergeRow(inStep6)).toEqual({ state: 'merging', cursor: atPoint.step6 });
      expect(await mergeRow(inStep3)).toEqual({ state: 'merging', cursor: atPoint.step3 });
      expect(await mergeRow(inStep1)).toEqual({ state: 'merging', cursor: {} });
      const commands = [
        atPoint.write,
        String(atPoint.step6.fill),
        String(atPoint.step6.mark),
        ...Object.values(atPoint.step3.conversations ?? {}),
      ];
      expect(commands).toHaveLength(5);
      expect(await used(commands)).toBe(5);
      expect((await leadOf(assessed.leadId)).values[lead.fields.score as string]).toBeUndefined();
      expect((await onRecords(inStep3)).moved.sort()).toEqual([false, true]);
      for (const pair of [inStep6, inStep3, inStep1]) {
        const now = await onRecords(pair);
        expect([now.phone, now.mergedInto]).toEqual([undefined, undefined]);
        expect(now.status).not.toBe(lead.values.merged);
      }

      expect(await assess()).toMatchObject({ state: 'written' });
      const { values } = await leadOf(assessed.leadId);
      expect(values[lead.fields.score as string]).toBe(80);
      expect(values[lead.statusFieldId]).toBe(lead.values.qualified);
      expect(await writeRow()).toEqual({ command_id: null, assessed_seq: 1 });

      for (const pair of [inStep6, inStep3, inStep1]) {
        expect(await run(pair)).toEqual({ state: 'merged' });
        expect(await onRecords(pair)).toEqual(merged(pair));
        // Nothing is left to do, and doing it again writes nothing.
        const before = await leadOf(pair.keep.leadId);
        expect(await run(pair)).toEqual({ state: 'none' });
        expect(await leadOf(pair.keep.leadId)).toEqual(before);
      }
    },
    CASE_MS,
  );
});

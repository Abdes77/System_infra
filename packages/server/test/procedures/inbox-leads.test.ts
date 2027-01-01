// The procedures of the leads' qualification and merging (TINB4S08; autobuild/SPEC.md QINB.69;
// docs/design/part-36.md 13 L5, L7): `inbox.settings.bindLeads`, `inbox.leads.settings.get` and
// `.set`, `inbox.leads.assessment.get`, `inbox.leads.assessNow`, `inbox.leads.suggestions.list`,
// `.accept`, `.dismiss` and `inbox.leads.merge`: what each answers, who may call it on which lead, and
// that a refusal writes nothing (`refused` compares the inbox's rows, the audit log and the outbox).
//
// The tenant is on the CRM template: `admin` reads and updates every lead, `sales` reads every lead
// and updates the ones they own, `viewer` only reads, `limited` has no right on leads. The mover holds
// a role of its own, `x_inbox_leads_test`: it reads and updates only leads whose latest message came
// on the test channel, and never sees their score nor when they were assessed. Messages, website
// visitors included, arrive as the product receives them (staged, then the ingest).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { ASSESS_NOW_PER_DAY } from '../../src/inbox/leads/api.ts';
import { assessLead } from '../../src/inbox/leads/assess/assess.ts';
import { type LeadBinding, readLeadBinding } from '../../src/inbox/leads/binding.ts';
import {
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  mergeSuggested,
} from '../../src/inbox/leads/jobs.ts';
import { type MergeReason, suggestMerge } from '../../src/inbox/leads/match.ts';
import { LEAD_SETTINGS_MAX_BYTES, parseLeadSettings } from '../../src/inbox/leads/settings.ts';
import { writeAssessment } from '../../src/inbox/leads/write.ts';
import { UNREAD_SCAN_MAX } from '../../src/inbox/leads.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { testApp } from '../../src/testing.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  rows,
  shareKey,
  testMessage,
  unique,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const LEAD = objectOf('record_type', 'lead').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const field = (key: string) => objectOf('field', key, LEAD).id;
const ON_TEST = {
  v: 1,
  root: { op: 'eq', left: { field: field('last_channel') }, right: { value: 'test' } },
};
const TEST_ROLE = '0190f300-0000-7000-8000-000000036921';
const testRole = {
  id: TEST_ROLE,
  kind: 'role',
  key: 'x_inbox_leads_test',
  rev: 1,
  body: {
    name: { en: 'Leads of the test channel' },
    grants: {},
    rules: {
      [LEAD]: {
        read: { allow: true, when: ON_TEST },
        update: { allow: true, when: ON_TEST },
        fields: { [field('score')]: 'hidden', [field('assessed_at')]: 'hidden' },
      },
      // Who may read no message is not told which facts are unconfirmed (TINB4S08j).
      [MESSAGE]: { read: { allow: true } },
    },
  },
} as never;

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as { fields: Record<string, string> } & Record<string, unknown>;

interface Row {
  id: string;
  values: Record<string, unknown>;
}
interface SettingsAnswer {
  settings: Record<string, unknown> & { qualifyingScore: number };
  version: number;
  issues: unknown[];
}
interface Assessment {
  leadId: string;
  values: Record<string, unknown>;
  unconfirmed: string[];
  assessedAt: string | null;
  state: string;
}
interface Suggestion {
  id: string;
  reason: string;
  keyKind: string | null;
  state: string;
  createdAt: string;
  betweenStrangers: boolean;
  peopleKey: string;
  leads: [Row, Row];
}
interface SuggestionPage {
  items: Suggestion[];
  nextCursor: string | null;
}

const app = testApp();
let ws: Workspace;
let other: Workspace;
let t: InboxTenant;
let o: InboxTenant;
let testChannel: StageChannel;
let emailChannel: StageChannel;
let widget: StageChannel;
let otherChannel: StageChannel;
let admin: Member;

const call = <T = unknown>(path: string, input: unknown, as: Member, w: Workspace = ws) =>
  answer<T>(app.as(as.session, w.host).call(path, input));
const ok = async <T>(path: string, input: unknown, as: Member = admin, w = ws): Promise<T> => {
  const res = await call<T>(path, input, as, w);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};

/** Everything of the inbox's leads, and how many audit rows and events there are, in a tenant. */
const footprint = (w: Workspace) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const all = (table: string) =>
      `(select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]')::text
          from tenant.${table} x where x.tenant_id = $1::uuid)`;
    const found = await c.query(
      `select ${all('inbox_merge_suggestions')} as suggestions,
              ${all('inbox_identity_confirmations')} as confirmations,
              ${all('inbox_lead_assessments')} as assessments,
              ${all('inbox_settings')} as settings,
              (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
              (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events`,
      [w.tenantId],
    );
    await c.query('commit');
    return found[0];
  });

const STATUS = { NOT_FOUND: 404, FORBIDDEN: 403, CONFLICT: 409 } as const;
/** The call is refused as `want` says (issues: `[path, code]`), and nothing is written. */
async function refused(
  path: string,
  input: unknown,
  want: keyof typeof STATUS | [string, string][],
  as: Member = admin,
  w: Workspace = ws,
) {
  const before = await footprint(w);
  const res = await call<{ code?: string; data?: { issues?: Record<string, string>[] } }>(
    path,
    input,
    as,
    w,
  );
  const shown = `${path}: ${JSON.stringify(res.data)}`;
  expect(res.status, shown).toBe(Array.isArray(want) ? 422 : STATUS[want]);
  if (Array.isArray(want)) {
    expect((res.data.data?.issues ?? []).map((i) => [i.path, i.code])).toEqual(want);
  }
  expect(await footprint(w), `${shown}: wrote`).toEqual(before);
  return res.data;
}

/** Stores a message as the product does; its lead, conversation and identity. */
async function receive(channel: StageChannel, message: NormalizedInbound, tenant = t) {
  const { messageId } = await stageInbound(tenant.db, channel, message);
  await ingestStaged(jobContext(tenant, messageId), { schemaOf: async () => tenant.schema });
  const [found] = await rows<{ lead_id: string; conversation_id: string }>(
    tenant,
    `select i.lead_id, th.conversation_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!found) throw new Error('the message was not stored');
  return { leadId: found.lead_id, conversationId: found.conversation_id };
}
const onTest = async (input: MessageInput = {}) =>
  (await receive(testChannel, testMessage(input))).leadId;
const byEmail = async () =>
  (
    await receive(
      emailChannel,
      emailMessage({ from: `${unique('mail')}@leads.test`, name: 'Mail', thread: null }),
    )
  ).leadId;
/** A website visitor who typed this email and phone. */
const visit = async (input: MessageInput) =>
  (await receive(widget, { ...testMessage(input), channel: 'widget' })).leadId;

/** A suggestion of the two; one of a shared key is of leads that do share one. */
async function suggest(
  x: string,
  y: string,
  reason: MergeReason = 'shared_channel_key',
  tenant = t,
): Promise<string> {
  const id = await inChange(tenant.db, (tx) =>
    suggestMerge(tx, { leadId: x, otherLeadId: y, reason, keyKind: 'email' }),
  );
  if (!id) throw new Error('no suggestion');
  if (reason === 'shared_channel_key') await shareKey(tenant, x, y);
  return id;
}
/** What a member sends who was told that the two may be strangers, and says that they are one. */
async function confirming(keepId: string, mergeId: string) {
  const { data } = await refused('inbox.leads.merge', { keepId, mergeId }, [
    ['strangersConfirmed', 'inbox_leads_strangers'],
  ]);
  const peopleKey = data?.issues?.[0]?.peopleKey;
  expect(peopleKey).toEqual(expect.any(String));
  return { strangersConfirmed: true, peopleKey };
}
const suggestionRow = async (id: string) => {
  const [row] = await rows<Record<string, unknown>>(
    t,
    `select state, reason, keep_lead_id, decided_by, decided_at is not null as decided
       from tenant.inbox_merge_suggestions where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  return row;
};
const confirmationsOf = async (id: string) =>
  (
    await rows(
      t,
      `select identity_id from tenant.inbox_identity_confirmations
        where tenant_id = $1::uuid and suggestion_id = $2::uuid`,
      [id],
    )
  ).length;
const eventsOf = async (job: string, key: string, id: string) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.outbox
          where tenant_id = $1::uuid and topic = $2 and payload ->> $3 = $4`,
        [`job.${job}`, key, id],
      )
    )[0]?.n,
  );

/** The lead records of `ids` belong to `userId` from now on (no procedure changes an owner). */
async function giveTo(userId: string, ...ids: string[]) {
  const { records } = await recordTablesOf(t.db);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(`update ${records} set owner_id = $2::uuid where id = any($1::uuid[])`, [
      ids,
      userId,
    ]);
    await c.query('commit');
  });
}

/** Runs the merge job for the suggestion, as the queue would. */
async function runMerge(suggestionId: string) {
  const eventId = newId();
  await mergeSuggested(
    {
      job: INBOX_LEADS_MERGE_JOB,
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
      event: {
        id: eventId,
        topic: `job.${INBOX_LEADS_MERGE_JOB}`,
        payload: { suggestionId } as Json,
        createdAt: new Date(),
      },
      idempotencyKey: `${INBOX_LEADS_MERGE_JOB}:${eventId}`,
      commit: (change) => commitChange(t.db, change),
    },
    { schemaOf: async () => t.schema },
  );
}

const lastAudit = (w: Workspace, action: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const [row] = await c.query<{ detail: Record<string, unknown>; actor_user_id: string }>(
      `select detail, actor_user_id from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 order by at desc, id desc limit 1`,
      [w.tenantId, action],
    );
    await c.query('commit');
    return row;
  });

/** Two leads with a suggestion, from before the lead map was bound. */
let unbound: { x: string; y: string; id: string };

beforeAll(async () => {
  [ws, other] = await Promise.all([crmWorkspace('standard', [testRole]), crmWorkspace('standard')]);
  admin = ws.members.admin;
  const features = ['inbox.core', 'inbox.test', 'inbox.email', 'inbox.ai.leads'];
  await grantFeatures(ws.tenantId, features);
  await grantFeatures(other.tenantId, features);
  const bound = async (w: Workspace): Promise<InboxTenant> => {
    const schema = await publishedSchema(w.tenantId);
    const bindings = (await readBinding(w.db, schema)).bindings as InboxBindings;
    return { tenantId: w.tenantId, db: w.db, schema, bindings };
  };
  await ok('inbox.settings.bind', undefined);
  t = await bound(ws);
  // The other tenant's inbox is bound by the first test, which needs it unbound.
  o = { tenantId: other.tenantId, db: other.db, schema: t.schema, bindings: t.bindings };
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'inbox-leads-test' },
    ws.mover.userId,
    [TEST_ROLE],
  );
  testChannel = await addChannel(t, 'test');
  emailChannel = await addChannel(t, 'email');
  widget = await addChannel(t, 'widget');
  const [x, y] = [await onTest(), await onTest()];
  unbound = { x, y, id: await suggest(x, y) };
}, 180_000);

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [ws?.tenantId, other?.tenantId].filter(Boolean);
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);

describe('inbox.settings.bindLeads', () => {
  it('without a binding nothing is assessed or merged', async () => {
    const { x, y, id } = unbound;
    const notBound: [string, string][] = [['inbox', 'inbox_leads_not_bound']];
    const shown = await refused('inbox.leads.merge', { keepId: x, mergeId: y }, notBound);
    expect(shown.data?.issues?.[0]?.message).toBe(inboxText('error.inbox_leads_not_bound'));
    await refused('inbox.leads.suggestions.accept', { id, keepId: x }, notBound);
    await refused('inbox.leads.assessNow', { leadId: x }, notBound);
    expect(await ok<Assessment>('inbox.leads.assessment.get', { leadId: x })).toEqual({
      leadId: x,
      values: {},
      unconfirmed: [],
      assessedAt: null,
      state: 'idle',
    });
  });

  it('refuses each map that does not fit, by its key, and who may not customize', async () => {
    const map = (fields: Record<string, unknown>, rest = {}) => ({
      map: { ...leadMap, ...rest, fields: { ...leadMap.fields, ...fields } },
    });
    const refuse = (input: unknown, issues: [string, string][]) =>
      refused('inbox.settings.bindLeads', input, issues);
    const { score: _, ...withoutScore } = leadMap.fields;
    await refuse({ map: { ...leadMap, fields: withoutScore } }, [
      ['score', 'inbox_leads_map_invalid'],
    ]);
    await refuse(map({ score: 'no_such_field' }), [['score', 'inbox_leads_field_missing']]);
    await refuse(map({ budget: 'last_channel' }), [['budget', 'inbox_leads_field_type']]);
    await refuse(map({}, { mergedValue: 'gone' }), [['mergedValue', 'inbox_leads_value_missing']]);
    await refused('inbox.settings.bindLeads', map({}), 'FORBIDDEN', ws.members.sales);
    // A tenant whose inbox is not bound.
    const { admin: theirs } = other.members;
    await refused(
      'inbox.settings.bindLeads',
      map({}),
      [['lead', 'inbox_not_bound']],
      theirs,
      other,
    );
  });

  it('stores the field ids of the bound lead type and queues the merges that waited', async () => {
    const { leadBinding } = await ok<{ leadBinding: LeadBinding }>('inbox.settings.bindLeads', {
      map: leadMap,
    });
    expect(leadBinding).toEqual((await readLeadBinding(ws.db)).binding);
    expect(leadBinding).toMatchObject({
      typeId: LEAD,
      fields: { score: field('score'), mergedInto: field('merged_into') },
      statusFieldId: field('status'),
      values: { merged: 'merged', closed: ['won', 'lost'] },
    });
    expect(await eventsOf(INBOX_LEADS_MERGE_JOB, 'suggestionId', unbound.id)).toBe(1);

    await ok('inbox.settings.bind', undefined, other.members.admin, other);
    await ok('inbox.settings.bindLeads', { map: leadMap }, other.members.admin, other);
    const schema = await publishedSchema(other.tenantId);
    o = { ...o, schema, bindings: (await readBinding(other.db, schema)).bindings as InboxBindings };
    otherChannel = await addChannel(o, 'test');
  });
});

describe('inbox.leads.settings', () => {
  const get = () => ok<SettingsAnswer>('inbox.leads.settings.get', undefined);

  it('answers what was set, at its version; the audit names the sections, never a value', async () => {
    const before = await get();
    expect(before.settings).toEqual(parseLeadSettings({}));
    const settings = {
      ...before.settings,
      qualifyingScore: 55,
      services: { offered: [{ label: { en: 'Roof repair Zanzibar' } }] },
    };
    const set = await ok<SettingsAnswer>('inbox.leads.settings.set', {
      expectedVersion: before.version,
      settings,
    });
    expect(set.version).toBe(before.version + 1);
    expect(set.settings).toEqual(parseLeadSettings(settings));
    expect(await get()).toEqual({ ...set, issues: [] });
    const audit = await lastAudit(ws, 'inbox.leads.settings.set');
    expect(audit?.detail).toEqual({
      sections: ['qualifyingScore', 'services'],
      version: set.version,
    });
    // The binding of the same row is as it was.
    expect((await readLeadBinding(ws.db)).binding).not.toBeNull();
  });

  it('refuses a stale version, 16,385 bytes, a value out of bounds and who may not customize', async () => {
    const { settings, version: expectedVersion } = await get();
    const set = (over: object) => ({ expectedVersion, settings, ...over });
    await refused(
      'inbox.leads.settings.set',
      set({ expectedVersion: expectedVersion - 1 }),
      'CONFLICT',
    );
    const big = { x: 'a'.repeat(LEAD_SETTINGS_MAX_BYTES + 1 - 8) };
    expect(Buffer.byteLength(JSON.stringify(big))).toBe(16_385);
    await refused('inbox.leads.settings.set', set({ settings: big }), [['settings', 'too_large']]);
    await refused(
      'inbox.leads.settings.set',
      set({ settings: { weights: { budget: 101 }, serviceArea: { mode: 'postal_codes' } } }),
      [
        ['settings.serviceArea.postalCodes', 'required'],
        ['settings.weights.budget', 'too_big'],
      ],
    );
    await refused('inbox.leads.settings.set', set({}), 'FORBIDDEN', ws.members.sales);
    await refused('inbox.leads.settings.get', undefined, 'FORBIDDEN', ws.members.viewer);
  });
});

describe('inbox.leads.assessment.get', () => {
  const get = (leadId: string, as: Member = admin) =>
    ok<Assessment>('inbox.leads.assessment.get', { leadId }, as);
  const mark = (leadId: string, set: string) =>
    inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments set ${set}
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [tx.tenantId, leadId],
      ),
    );

  it('answers the values of the lead record as the caller sees them, and the exact time', async () => {
    const leadId = await onTest();
    const { binding } = await readLeadBinding(ws.db);
    const at = new Date('2026-05-04T10:11:12.345Z');
    const assessment = assessLead({
      facts: [],
      settings: parseLeadSettings({}),
      notAFit: 'spam',
    });
    const written = await writeAssessment(
      ws.db,
      await inboxRecords(ws.tenantId),
      binding as LeadBinding,
      leadId,
      assessment,
      { contactFacts: true, now: () => at },
    );
    expect(written.state).toBe('written');
    const seen = await get(leadId, ws.members.viewer);
    expect(seen).toMatchObject({
      leadId,
      values: { qualified: false, name: 'Pat', reasons: expect.stringContaining('spam') },
      assessedAt: at.toISOString(),
      state: 'idle',
    });
    expect(typeof seen.values.score).toBe('number');
    // A repeat within the hour moves only the row's time.
    await mark(leadId, `assessed_at = '2026-05-04T10:50:00Z'`);
    expect(await get(leadId)).toMatchObject({
      values: { assessedAt: seen.values.assessedAt },
      assessedAt: '2026-05-04T10:50:00.000Z',
    });
    // The mover never sees the score, nor when: neither from the record nor from the row.
    const { score: _s, assessedAt: _a, ...visible } = seen.values;
    expect(await get(leadId, ws.mover)).toEqual({
      leadId,
      values: visible,
      unconfirmed: [],
      assessedAt: null,
      state: 'idle',
    });
  });

  it('is pending while this lead waits for an assessment, not another, nor after a failed run', async () => {
    const [leadId, beside] = [await onTest(), await onTest()];
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_lead_assessments (tenant_id, lead_id, type_id, requested_at)
         select $1::uuid, id, $3::uuid, case when id = $4::uuid then now() end
           from unnest($2::uuid[]) as l (id)`,
        [tx.tenantId, [leadId, beside], LEAD, leadId],
      ),
    );
    const stateOf = async (id: string) => (await get(id)).state;
    expect([await stateOf(leadId), await stateOf(beside)]).toEqual(['pending', 'idle']);
    const ran = `requested_at = '2026-05-04T10:00:00Z', last_run_at = '2026-05-04T10:00:00Z'`;
    await mark(leadId, `${ran}, updated_at = '2026-05-04T10:00:00Z', error_code = 'run_failed'`);
    expect(await stateOf(leadId), 'tried again').toBe('pending');
    await mark(leadId, `updated_at = '2026-05-04T10:00:09Z'`);
    expect(await stateOf(leadId), 'the last attempt failed').toBe('idle');
    await mark(leadId, `requested_at = '2026-05-04T10:00:05Z'`);
    expect(await stateOf(leadId), 'asked for again').toBe('pending');
    await mark(
      beside,
      `writing_seq = 1, command_id = '${newId()}', pending_base_version = 1, pending_values = '{}'`,
    );
    expect(await stateOf(beside), 'a write not confirmed').toBe('pending');
  });

  it('is NOT_FOUND for a lead the caller cannot read, and for one of another tenant', async () => {
    const mail = await byEmail();
    const theirs = (await receive(otherChannel, testMessage(), o)).leadId;
    for (const path of ['inbox.leads.assessment.get', 'inbox.leads.assessNow']) {
      await refused(path, { leadId: mail }, 'NOT_FOUND', ws.mover);
      await refused(path, { leadId: mail }, 'NOT_FOUND', ws.members.limited);
      await refused(path, { leadId: theirs }, 'NOT_FOUND');
      await refused(path, { leadId: 'no id' }, 'NOT_FOUND');
    }
  });
});

describe('inbox.leads.assessNow', () => {
  it('queues for who may update the lead, ten times a day per lead', async () => {
    const [leadId, beside] = [await onTest(), await onTest()];
    const queued = () => eventsOf(INBOX_LEADS_ASSESS_JOB, 'leadId', leadId);
    // Refusals do not count.
    await refused('inbox.leads.assessNow', { leadId }, 'FORBIDDEN', ws.members.viewer);
    await refused('inbox.leads.assessNow', { leadId }, 'FORBIDDEN', ws.members.sales);
    await giveTo(ws.members.sales.userId, leadId);
    for (let n = 1; n <= ASSESS_NOW_PER_DAY; n += 1) {
      const as = n % 2 === 0 ? admin : ws.members.sales;
      expect(await ok('inbox.leads.assessNow', { leadId }, as)).toEqual({ queued: true });
    }
    expect(ASSESS_NOW_PER_DAY).toBe(10);
    expect(await queued()).toBe(10);
    // The eleventh, by whoever.
    await refused('inbox.leads.assessNow', { leadId }, [['leadId', 'inbox_assess_limit']]);
    await refused(
      'inbox.leads.assessNow',
      { leadId },
      [['leadId', 'inbox_assess_limit']],
      ws.members.sales,
    );
    expect(await queued()).toBe(10);
    await ok('inbox.leads.assessNow', { leadId: beside });
  });

  it('calls at the same time do not pass the limit together', async () => {
    const leadId = await onTest();
    const answers = await Promise.all(
      Array.from({ length: ASSESS_NOW_PER_DAY + 4 }, () =>
        call('inbox.leads.assessNow', { leadId }, admin),
      ),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([
      ...Array(ASSESS_NOW_PER_DAY).fill(200),
      ...Array(4).fill(422),
    ]);
    expect(await eventsOf(INBOX_LEADS_ASSESS_JOB, 'leadId', leadId)).toBe(ASSESS_NOW_PER_DAY);
  });
});

describe('inbox.leads.suggestions.list', () => {
  const page = (input: object = {}, as: Member = admin, w = ws) =>
    ok<SuggestionPage>('inbox.leads.suggestions.list', input, as, w);
  const cursorId = (cursor: string | null) =>
    cursor === null
      ? null
      : (JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { id: string }).id;

  it('leaves out a pair with a lead the caller cannot read, without a sign', async () => {
    const [x, y, mail] = [await onTest(), await onTest(), await byEmail()];
    const mixed = await suggest(x, mail);
    const both = await suggest(x, y, 'conversation_key');
    const seen = await page();
    expect(seen.items.slice(0, 2).map((s) => s.id)).toEqual([both, mixed]);
    const { leads, createdAt, ...rest } = seen.items[0] as Suggestion;
    expect(rest).toEqual({
      id: both,
      reason: 'conversation_key',
      keyKind: 'email',
      state: 'open',
      betweenStrangers: true,
      peopleKey: expect.any(String),
    });
    expect(new Date(createdAt).toISOString()).toBe(createdAt);
    expect(leads.map((l) => l.id)).toEqual([x, y].sort());
    expect(seen.items[1]?.betweenStrangers, 'a key both sides proved').toBe(false);

    const theirs = await page({ state: 'open', limit: 50 }, ws.mover);
    expect(theirs.items.map((s) => s.id)).toContain(both);
    expect(JSON.stringify(theirs)).not.toContain(mixed);
    expect(JSON.stringify(theirs)).not.toContain(mail);
    // Hidden fields are gone, and who reads no lead at all gets an empty list, not a refusal.
    for (const lead of theirs.items.flatMap((s) => s.leads)) {
      expect(lead.values).not.toHaveProperty(field('score'));
      expect(lead.values).not.toHaveProperty(field('assessed_at'));
    }
    expect(await page({}, ws.members.limited)).toEqual({ items: [], nextCursor: null });
  });

  it('pages newest first; a cursor names a returned row, and a scan ends at the cap', async () => {
    const inOther = async () => (await receive(otherChannel, testMessage(), o)).leadId;
    const [x, y, z] = await Promise.all([inOther(), inOther(), inOther()]);
    const readable = [
      await suggest(x, y, 'shared_channel_key', o),
      await suggest(x, z, 'shared_channel_key', o),
      await suggest(y, z, 'shared_channel_key', o),
    ];
    const at = (minutes: number) => new Date(Date.UTC(2026, 0, 2) + minutes * 60_000).toISOString();
    /** Suggestions of leads that no record store returns, one per time. */
    const unreadable = (times: string[]) =>
      inChange(o.db, (tx) =>
        tx.query(
          `insert into tenant.inbox_merge_suggestions
             (tenant_id, id, type_id, lead_id, other_lead_id, reason, key_kind, created_at)
           select $1::uuid, id, $3::uuid, least(id, other), greatest(id, other),
                  'conversation_key', 'email', at
             from unnest($2::uuid[], $4::uuid[], $5::timestamptz[]) as u (id, other, at)`,
          [tx.tenantId, times.map(() => newId()), LEAD, times.map(() => newId()), times],
        ),
      );
    // Newest first: 0, two unreadable, 1, 1,000 unreadable, 2.
    await inChange(o.db, (tx) =>
      tx.query(
        `update tenant.inbox_merge_suggestions m set created_at = u.at
           from unnest($2::uuid[], $3::timestamptz[]) as u (id, at)
          where m.tenant_id = $1::uuid and m.id = u.id`,
        [tx.tenantId, readable, [at(5000), at(4000), at(0)]],
      ),
    );
    await unreadable([at(4500), at(4400)]);
    const list = (input: object) => page(input, other.members.admin, other);
    const first = await list({ limit: 1 });
    expect(first.items.map((s) => s.id)).toEqual([readable[0]]);
    expect(cursorId(first.nextCursor)).toBe(readable[0]);
    const second = await list({ limit: 1, cursor: first.nextCursor });
    expect(second.items.map((s) => s.id)).toEqual([readable[1]]);
    const third = await list({ limit: 1, cursor: second.nextCursor });
    expect(third.items.map((s) => s.id)).toEqual([readable[2]]);
    expect(third.nextCursor).toBeNull();
    expect((await list({})).items.map((s) => s.id)).toEqual(readable);

    // Only pairs the caller cannot read follow: the page says that nothing does.
    await unreadable([at(-10), at(-20), at(-30)]);
    expect(await list({ limit: 1, cursor: second.nextCursor })).toEqual(third);
    expect((await list({ limit: 3 })).nextCursor).toBeNull();

    await unreadable(Array.from({ length: UNREAD_SCAN_MAX }, (_, i) => at(3000 - i)));
    const capped = await list({ limit: 2 });
    expect(capped.items.map((s) => s.id)).toEqual(readable.slice(0, 2));
    expect(cursorId(capped.nextCursor)).toBe(readable[1]);
    // A large page: the scan reads in chunks of the page's size, so a page of 2 asks 334 times.
    expect(await list({ limit: 50, cursor: capped.nextCursor })).toEqual({
      items: [],
      nextCursor: null,
    });
    // A page that ends at the cap with a row returned names that row.
    const whole = await list({ limit: 50 });
    expect(whole.items.map((s) => s.id)).toEqual(readable.slice(0, 2));
    expect(cursorId(whole.nextCursor)).toBe(readable[1]);
  });

  it("refuses another list's cursor", async () => {
    const at = '2026-01-01T00:00:00.000000Z';
    const foreign = Buffer.from(JSON.stringify({ v: 1, u: 1, at, id: newId() }));
    for (const cursor of ['nonsense', foreign.toString('base64url')]) {
      await refused('inbox.leads.suggestions.list', { cursor }, [['cursor', 'invalid_cursor']]);
    }
  });
});

describe('who may decide on a pair', () => {
  /** Every way to decide on a pair, each refused with `want`. */
  const decisions = (id: string, keepId: string, mergeId: string) =>
    [
      ['inbox.leads.suggestions.accept', { id, keepId }],
      ['inbox.leads.suggestions.dismiss', { id }],
      ['inbox.leads.merge', { keepId, mergeId }],
      ['inbox.leads.merge', { keepId: mergeId, mergeId: keepId }],
    ] as const;
  const none = async (
    as: Member,
    want: 'NOT_FOUND' | 'FORBIDDEN',
    of: [string, string, string],
  ) => {
    for (const [path, input] of decisions(...of)) await refused(path, input, want, as);
  };

  it('both leads are readable, else NOT_FOUND', async () => {
    const [x, y, mail] = [await onTest(), await onTest(), await byEmail()];
    const pair = await suggest(x, y);
    const mixed = await suggest(x, mail);
    await none(ws.mover, 'NOT_FOUND', [mixed, x, mail]);
    await none(ws.members.limited, 'NOT_FOUND', [pair, x, y]);
  });

  it('leads of another company are NOT_FOUND, and nothing of theirs changes', async () => {
    const x = await onTest();
    const inOther = [
      (await receive(otherChannel, testMessage(), o)).leadId,
      (await receive(otherChannel, testMessage(), o)).leadId,
    ] as const;
    const foreign = await suggest(...inOther, 'shared_channel_key', o);
    const theirs = await footprint(other);
    await none(admin, 'NOT_FOUND', [foreign, ...inOther]);
    await refused('inbox.leads.merge', { keepId: x, mergeId: inOther[0] }, 'NOT_FOUND');
    await refused('inbox.leads.suggestions.dismiss', { id: 'no id' }, 'NOT_FOUND');
    expect(await footprint(other)).toEqual(theirs);
  });

  it('both may be updated, else FORBIDDEN', async () => {
    const [x, y] = [await onTest(), await onTest()];
    const pair = await suggest(x, y);
    await none(ws.members.viewer, 'FORBIDDEN', [pair, x, y]);
    await none(ws.members.sales, 'FORBIDDEN', [pair, x, y]);
  });

  it('the right on one of the two is not enough, whichever it is', async () => {
    const [x, y] = [await onTest(), await onTest()];
    const pair = await suggest(x, y);
    const { sales } = ws.members;
    await giveTo(sales.userId, x);
    await none(sales, 'FORBIDDEN', [pair, x, y]);
    await giveTo(sales.userId, y);
    await giveTo(admin.userId, x);
    await none(sales, 'FORBIDDEN', [pair, x, y]);
    await giveTo(sales.userId, x);
    expect(await ok('inbox.leads.suggestions.accept', { id: pair, keepId: y }, sales)).toEqual({
      id: pair,
      state: 'merging',
    });
    expect(await suggestionRow(pair)).toMatchObject({
      state: 'merging',
      keep_lead_id: y,
      decided_by: sales.userId,
    });
  });
});

describe('accept, dismiss and merge', () => {
  it('accept refuses another lead, merges the pair, and what is merged or being merged is refused', async () => {
    const [x, y, z] = [await onTest(), await onTest(), await onTest()];
    const id = await suggest(x, y);
    const accept = 'inbox.leads.suggestions.accept';
    await refused(accept, { id, keepId: z }, [['keepId', 'inbox_leads_keep']]);
    expect(await ok(accept, { id, keepId: x })).toEqual({ id, state: 'merging' });
    expect(await eventsOf(INBOX_LEADS_MERGE_JOB, 'suggestionId', id)).toBe(1);
    // The same decision again is no second one.
    expect(await ok(accept, { id, keepId: x })).toEqual({ id, state: 'merging' });
    expect(await eventsOf(INBOX_LEADS_MERGE_JOB, 'suggestionId', id)).toBe(1);
    await refused(accept, { id, keepId: y }, [['keepId', 'inbox_leads_keep']]);
    await refused('inbox.leads.suggestions.dismiss', { id }, [['id', 'inbox_leads_merging']]);
    const busy = await refused('inbox.leads.merge', { keepId: z, mergeId: y }, [
      ['mergeId', 'inbox_leads_merging'],
    ]);
    expect(busy.data?.issues?.[0]?.message).toBe(inboxText('error.inbox_leads_merging'));

    await runMerge(id);
    expect(await suggestionRow(id)).toMatchObject({ state: 'merged', keep_lead_id: x });
    await refused(accept, { id, keepId: x }, [['id', 'inbox_leads_merged']]);
    await refused('inbox.leads.suggestions.dismiss', { id }, [['id', 'inbox_leads_merged']]);
    await refused('inbox.leads.merge', { keepId: z, mergeId: y }, [
      ['mergeId', 'inbox_leads_merged'],
    ]);
    await refused('inbox.leads.merge', { keepId: y, mergeId: z }, [
      ['keepId', 'inbox_leads_merged'],
    ]);
  });

  it('dismiss names the member, drops what a restore left, and no key merges the pair any more', async () => {
    const [x, y] = [await onTest(), await onTest()];
    const id = await suggest(x, y, 'conversation_key');
    const listed = await ok<SuggestionPage>('inbox.leads.suggestions.list', {});
    const peopleKey = listed.items.find((s) => s.id === id)?.peopleKey;
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_identity_confirmations
           (tenant_id, suggestion_id, identity_id, from_lead_id, confirmed_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
        [tx.tenantId, id, newId(), x, newId()],
      ),
    );
    expect(await ok('inbox.leads.suggestions.dismiss', { id })).toEqual({ id, state: 'dismissed' });
    expect(await suggestionRow(id)).toMatchObject({
      state: 'dismissed',
      decided_by: admin.userId,
      decided: true,
    });
    expect(await confirmationsOf(id)).toBe(0);
    expect((await lastAudit(ws, 'inbox.leads.suggestions.dismiss'))?.actor_user_id).toBe(
      admin.userId,
    );
    const { items } = await ok<SuggestionPage>('inbox.leads.suggestions.list', {});
    expect(items.map((s) => s.id)).not.toContain(id);
    const proven = await suggest(x, y);
    await runMerge(proven);
    expect((await suggestionRow(proven))?.state).toBe('open');
    // A member may change their mind.
    const yes = { strangersConfirmed: true, peopleKey };
    await ok('inbox.leads.suggestions.accept', { id, keepId: x, ...yes });
    // While one suggestion of the pair is merging, the other is not dismissed beside it.
    await refused('inbox.leads.suggestions.dismiss', { id: proven }, [
      ['id', 'inbox_leads_merging'],
    ]);
  });

  it('merge joins a pair nobody suggested, once the job ran, and refuses one lead twice', async () => {
    const [keepId, mergeId] = [await onTest({ name: 'Keep' }), await onTest({ name: 'Merge' })];
    await refused('inbox.leads.merge', { keepId, mergeId: keepId }, [
      ['mergeId', 'inbox_leads_same'],
    ]);
    // Two proven people nothing proven links: the member says that they are one.
    const done = await ok<{ suggestionId: string; state: string }>('inbox.leads.merge', {
      keepId,
      mergeId,
      ...(await confirming(keepId, mergeId)),
    });
    expect(done.state).toBe('merging');
    expect(await suggestionRow(done.suggestionId)).toMatchObject({
      state: 'merging',
      reason: 'member',
      keep_lead_id: keepId,
      decided_by: admin.userId,
    });
    expect(await confirmationsOf(done.suggestionId)).toBe(2);
    await runMerge(done.suggestionId);
    const { store } = await inboxRecords(ws.tenantId);
    expect((await store.get(LEAD, mergeId))?.values).toMatchObject({
      [field('status')]: 'merged',
      [field('merged_into')]: keepId,
    });
    const timeline = await ok<{ items: unknown[] }>('inbox.leads.timeline', { leadId: keepId });
    expect(timeline.items).toHaveLength(2);
  });

  it("two proven people only a visitor links wait for the member's confirmation", async () => {
    const [email, phone] = [`${unique('p')}@leads.test`, '+15125550147'];
    const p = await onTest({ email });
    expect(await visit({ email, phone, text: 'BRIDGE' })).toBe(p);
    const q = await onTest({ phone });
    const { items } = await ok<SuggestionPage>('inbox.leads.suggestions.list', { limit: 1 });
    const found = items[0] as Suggestion;
    expect(found).toMatchObject({ reason: 'unverified_channel_key', betweenStrangers: true });
    expect(found.leads.map((l) => l.id)).toEqual([p, q].sort());
    const { id, peopleKey } = found;
    const strangers: [string, string][] = [['strangersConfirmed', 'inbox_leads_strangers']];
    for (const over of [{}, { strangersConfirmed: false }]) {
      await refused('inbox.leads.suggestions.accept', { id, keepId: p, ...over }, strangers);
      await refused('inbox.leads.merge', { keepId: q, mergeId: p, ...over }, strangers);
    }
    expect(
      await ok('inbox.leads.merge', {
        keepId: p,
        mergeId: q,
        strangersConfirmed: true,
        peopleKey,
      }),
    ).toEqual({ suggestionId: id, state: 'merging' });
    // Whom the member confirmed: the two people, never the visitor beside them.
    expect(await confirmationsOf(id)).toBe(2);
  });

  it('a decision on a listed pair does not reach the lead that took one of the two in since', async () => {
    const [x, y, z] = [await onTest(), await onTest(), await onTest()];
    const listed = await suggest(x, y, 'conversation_key');
    const { suggestionId } = await ok<{ suggestionId: string }>('inbox.leads.merge', {
      keepId: z,
      mergeId: y,
      ...(await confirming(z, y)),
    });
    await runMerge(suggestionId);
    // The member saw x and y: what they say of the two says nothing of x and z.
    const accept = { id: listed, keepId: x, strangersConfirmed: true };
    await refused('inbox.leads.suggestions.accept', accept, 'NOT_FOUND');
    await refused('inbox.leads.suggestions.dismiss', { id: listed }, 'NOT_FOUND');
    // The pair as it is now is a suggestion to decide on.
    const { items } = await ok<SuggestionPage>('inbox.leads.suggestions.list', {});
    const now = items.find((s) => s.leads.every((l) => [x, z].includes(l.id))) as Suggestion;
    expect(now).toMatchObject({ reason: 'conversation_key', betweenStrangers: true });
    const { id, peopleKey } = now;
    await ok('inbox.leads.suggestions.accept', { ...accept, id, peopleKey });
  });

  it('a visitor alone on a lead and the owner of the number they typed are no strangers', async () => {
    const phone = '+15125550148';
    const visitor = await visit({ phone });
    const person = await onTest({ phone });
    expect(person).not.toBe(visitor);
    const { items } = await ok<SuggestionPage>('inbox.leads.suggestions.list', { limit: 1 });
    const found = items[0] as Suggestion;
    expect(found).toMatchObject({ reason: 'unverified_channel_key', betweenStrangers: false });
    await ok('inbox.leads.suggestions.accept', { id: found.id, keepId: person });
  });
});

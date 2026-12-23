// Writing an assessment to the lead record (step TINB4S07a; docs/design/part-36.md D15; QINB.68) and
// KPI KINB11. The cases marked "ported" are adapted from the owner's repository
// (`packages/leads/src/store/store.db.test.ts`, see THIRD_PARTY.md): a scored and qualified lead
// with its facts, a second assessment when the facts change, spam turned away while another
// judgement goes to a person, and nothing written across tenants.
//   - KINB11: leads made by the ingest, each assessment preceded by a member's edit (set or clear) of
//     a random mapped field: no member value is overwritten and each person keeps one lead record. In
//     `pnpm test` 10 assessments of 2 leads; with `INBOX_KPI=1` 100 of 20;
//   - a run cut off before or after the record write is finished by the next one, which writes once.
// After every test no row holds a pending value without a write (`writing_seq`).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Actor, commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import {
  createRecordStore,
  type HistoryEntry,
  type RecordRow,
  type SchemaView,
  type TypePolicy,
  type ValuesPatch,
} from '@erp/records';
import { insertRawRecord } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import {
  bindLeads,
  type LeadAssessmentKey,
  type LeadBinding,
  type LeadMap,
} from '../../../src/inbox/leads/binding.ts';
import { LeadAssessment, type LeadFact } from '../../../src/inbox/leads/contract.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../../src/inbox/leads/match.ts';
import { parseLeadSettings } from '../../../src/inbox/leads/settings.ts';
import {
  CONFLICT_RERUNS,
  type WriteAssessmentOptions,
  writeAssessment,
  writeHooks,
} from '../../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, sweepInbox } from '../../../src/inbox/sweep.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  addChannel,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  recordsOf,
  removeKpiRows,
  rows,
  testMessage,
  unique,
} from '../support.ts';

const FULL = process.env.INBOX_KPI === '1';
/** KINB11: the assessments, and the leads they are of. */
const [ASSESSMENTS, LEADS] = FULL ? [100, 20] : [10, 2];

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const system: Actor = { userId: null, staffId: null, requestId: 'inbox-write-test' };
const all: TypePolicy = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
};

interface WriteTenant extends InboxTenant {
  lead: LeadBinding;
}
let a: WriteTenant;
let b: WriteTenant;
let kpi: WriteTenant;

async function tenant(): Promise<WriteTenant> {
  const t = await inboxTenant('inwrite');
  return { ...t, lead: await bindLeads(t.db, system, t.schema, leadMap) };
}

beforeAll(async () => {
  [a, b, kpi] = (await Promise.all([tenant(), tenant(), tenant()])) as [
    WriteTenant,
    WriteTenant,
    WriteTenant,
  ];
}, 60_000);

afterEach(async () => {
  writeHooks.afterStep = null;
  for (const t of [a, b, kpi]) {
    expect(
      await rows(
        t,
        `select lead_id from tenant.inbox_lead_assessments where tenant_id = $1::uuid
            and (writing_seq is null) <> (pending_values is null)`,
      ),
    ).toEqual([]);
  }
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [a, b, kpi].map((t) => t.tenantId);
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  if (FULL) expect(await removeKpiRows([kpi.tenantId])).toBe(0);
}, 60_000);

// ---------- assessments ----------

const fact = (key: LeadFact['key'], value: LeadFact['value']): LeadFact => ({
  key,
  value,
  confidence: 1,
  quote: 'their own words',
});

/** An assessment as `assessLead` answers it; `over` replaces parts of it. */
const assessment = (over: Partial<LeadAssessment> = {}): LeadAssessment =>
  LeadAssessment.parse({
    facts: [fact('address', '12 Main St, Austin'), fact('service', 'Roof repair')],
    score: 80,
    qualified: true,
    status: 'qualified',
    reasons: ['Everything needed is known.', 'The score is high enough.'],
    missing: ['budget'],
    disqualifyCode: null,
    area: null,
    ...over,
  });

// ---------- leads ----------

type Store = Awaited<ReturnType<typeof inboxRecords>>;
/** The inbox's own store; `schema` replaces the published types. */
const systemStore = (t: WriteTenant, schema = t.schema): Promise<Store> =>
  inboxRecords(t.tenantId, { schemaOf: async () => schema });

/** The field id of a mapped key, or of the status. */
const idOf = (t: WriteTenant, key: LeadAssessmentKey | 'status'): string =>
  key === 'status' ? t.lead.statusFieldId : (t.lead.fields[key] as string);
type Keyed = Partial<Record<LeadAssessmentKey | 'status', unknown>>;
const byId = (t: WriteTenant, values: Keyed): ValuesPatch =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [idOf(t, key as LeadAssessmentKey), value]),
  ) as ValuesPatch;

/** A lead as the ingest creates it. */
async function newLead(t: WriteTenant, values: Keyed = {}): Promise<string> {
  const { store } = await systemStore(t);
  const { id } = await store.create(t.lead.typeId, {
    values: byId(t, { name: inboxText('lead.unknown'), ...values }),
  });
  return id;
}

type Who = 'member' | 'staff';
/** The store of a person with every right. */
const personStore = (t: WriteTenant, who: Who = 'member', schema = t.schema) =>
  createRecordStore({
    db: t.db,
    schema,
    policy: { types: {}, all },
    actor: {
      userId: who === 'member' ? newId() : null,
      staffId: who === 'staff' ? newId() : null,
      requestId: 'inbox-write-person',
    },
  });

/** A person's save of the lead as it is now. */
async function edit(
  t: WriteTenant,
  leadId: string,
  values: Keyed,
  who: Who = 'member',
  schema = t.schema,
): Promise<void> {
  const store = personStore(t, who, schema);
  const row = await store.get(t.lead.typeId, leadId);
  await store.update(t.lead.typeId, leadId, {
    expectedVersion: row?.version as number,
    values: byId(t, values),
  });
}

async function leadOf(t: WriteTenant, leadId: string): Promise<RecordRow> {
  const { store } = await systemStore(t);
  return (await store.get(t.lead.typeId, leadId)) as RecordRow;
}
/** The mapped values of the lead by their keys. */
async function valuesOf(t: WriteTenant, leadId: string): Promise<Keyed> {
  const { values } = await leadOf(t, leadId);
  const keys = [...Object.keys(t.lead.fields), 'status'] as (LeadAssessmentKey | 'status')[];
  return Object.fromEntries(keys.map((key) => [key, values[idOf(t, key)]]));
}

/** The versions of the lead that set `assessedAt`: one per assessment that was written. */
async function assessedVersions(t: WriteTenant, leadId: string): Promise<HistoryEntry[]> {
  const { store } = await systemStore(t);
  const { entries } = await store.history(t.lead.typeId, leadId, { limit: 100 });
  return entries.filter((e) => idOf(t, 'assessedAt') in e.changes);
}

interface Row extends Record<string, unknown> {
  assessed_seq: number;
  writing_seq: number | null;
  command_id: string | null;
  pending_values: Record<string, unknown> | null;
  pending_base_version: number | null;
  written_values: Record<string, unknown>;
  written_version: number | null;
  assessment_hash: string | null;
  error_code: string | null;
}
async function rowOf(t: WriteTenant, leadId: string): Promise<Row | undefined> {
  const [row] = await rows<Row>(
    t,
    `select * from tenant.inbox_lead_assessments where tenant_id = $1::uuid and lead_id = $2::uuid`,
    [leadId],
  );
  return row;
}

async function assess(
  t: WriteTenant,
  leadId: string,
  given: LeadAssessment = assessment(),
  options: Partial<WriteAssessmentOptions> & { schema?: SchemaView } = {},
) {
  const { schema = t.schema, ...rest } = options;
  return writeAssessment(t.db, await systemStore(t, schema), t.lead, leadId, given, {
    contactFacts: true,
    actor: system,
    schemaOf: async () => schema,
    ...rest,
  });
}

type Step = Parameters<NonNullable<typeof writeHooks.afterStep>>[0];
/** Runs `then` once, when a write of `leadId` ended `step`. */
function once(step: Step, leadId: string, then: () => unknown): void {
  writeHooks.afterStep = (at, id) => {
    if (at !== step || id !== leadId) return;
    writeHooks.afterStep = null;
    return then();
  };
}
class Crash extends Error {}
/** An assessment whose run dies after `step`. */
async function cutOff(step: Step, t: WriteTenant, leadId: string, given = assessment()) {
  once(step, leadId, () => {
    throw new Crash();
  });
  await expect(assess(t, leadId, given)).rejects.toBeInstanceOf(Crash);
}

/** The published types with the lead type changed. */
function withLeadType(
  t: WriteTenant,
  change: (type: SchemaView['types'][number]) => void,
): SchemaView {
  const schema = structuredClone(t.schema);
  const type = schema.types.find((x) => x.id === t.lead.typeId);
  if (!type) throw new Error('no lead type');
  change(type);
  return schema;
}

const jobsFor = (t: WriteTenant, leadId: string) =>
  rows<{ payload: Json; seconds: number }>(
    t,
    `select payload, extract(epoch from available_at - now())::float8 as seconds
       from tenant.outbox where tenant_id = $1::uuid and topic = $2 and payload->>'leadId' = $3`,
    [`job.${INBOX_LEADS_ASSESS_JOB}`, leadId],
  );

/** The audit details of `action` in the tenant (read as the admin role). */
async function auditOf(t: WriteTenant, action: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ detail: Record<string, unknown> }>(
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 order by at, id`,
      [t.tenantId, action],
    );
    await c.query('rollback');
    return found.map((r) => r.detail);
  });
}

// ---------- the tests ----------

describe('what an assessment writes', () => {
  const settings = parseLeadSettings({});
  const facts = [
    fact('name', 'Pat Lee'),
    fact('email', 'Pat@Example.com'),
    fact('phone', '+15125550199'),
    fact('address', '12 Main St, Austin'),
    fact('service', 'Roof repair'),
    fact('urgency', 'high'),
    fact('budget', { amountMinor: 900_000, currency: 'USD' }),
    fact('decisionMaker', 'homeowner'),
  ];

  it('stores the score, the status and the facts, and what it wrote (ported)', async () => {
    const leadId = await newLead(a);
    const given = assessLead({ settings, facts });
    expect(given).toMatchObject({ qualified: true, status: 'qualified' });
    const now = new Date('2026-12-23T10:00:00.000Z');
    expect(await assess(a, leadId, given, { now: () => now })).toEqual({
      state: 'written',
      version: 2,
    });
    expect(await valuesOf(a, leadId)).toEqual({
      name: 'Pat Lee',
      email: 'pat@example.com',
      phone: '+15125550199',
      address: '12 Main St, Austin',
      service: 'Roof repair',
      urgency: 'high',
      budget: { amount: 900_000, currency: 'USD' },
      score: given.score,
      qualified: true,
      reasons: given.reasons.join('\n'),
      missing: undefined,
      assessedAt: now.toISOString(),
      mergedInto: undefined,
      status: 'qualified',
    });
    const row = await rowOf(a, leadId);
    expect(row).toMatchObject({
      assessed_seq: 1,
      writing_seq: null,
      command_id: null,
      pending_values: null,
      pending_base_version: null,
      written_version: 2,
      error_code: null,
    });
    expect(row?.assessment_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.written_values).toEqual(
      Object.fromEntries(
        Object.entries((await leadOf(a, leadId)).values).filter(([id]) =>
          [...Object.values(a.lead.fields), a.lead.statusFieldId].includes(id),
        ),
      ),
    );
  });

  it('follows the facts when they change, and keeps what it no longer hears of (ported)', async () => {
    const leadId = await newLead(a);
    await assess(a, leadId, assessLead({ settings, facts }));
    const later = assessLead({
      settings: parseLeadSettings({ requiredFacts: ['budget'], currency: 'EUR' }),
      facts: [fact('service', 'Gutter cleaning')],
    });
    await assess(a, leadId, later);
    expect(later.missing).toEqual(['budget']);
    expect(await valuesOf(a, leadId)).toMatchObject({
      name: 'Pat Lee',
      service: 'Gutter cleaning',
      score: later.score,
      qualified: false,
      missing: 'budget',
      // The later assessment says nothing of the status.
      status: 'qualified',
    });
    expect(await rowOf(a, leadId)).toMatchObject({ assessed_seq: 2, written_version: 3 });
    // What is missing no longer is emptied, and written again when it is missing again.
    await assess(a, leadId, assessment({ missing: [] }));
    expect((await valuesOf(a, leadId)).missing).toBeUndefined();
    await assess(a, leadId, assessment({ missing: ['address'] }));
    expect((await valuesOf(a, leadId)).missing).toBe('address');
  });

  it('turns spam away, and leaves another judgement to a person (ported)', async () => {
    const spam = await newLead(a);
    await assess(a, spam, assessLead({ settings, facts, notAFit: 'spam' }));
    expect(await valuesOf(a, spam)).toMatchObject({ status: 'not_a_fit', qualified: false });

    // The three conditions hold, and the AI still judged it not a fit: a person decides.
    const other = await newLead(a);
    const judged = assessLead({ settings, facts, notAFit: 'other' });
    expect(judged).toMatchObject({ qualified: false, status: null, missing: [] });
    expect(judged.score).toBeGreaterThanOrEqual(settings.qualifyingScore);
    await assess(a, other, judged);
    expect(await valuesOf(a, other)).toMatchObject({
      qualified: false,
      status: 'new',
      score: judged.score,
      service: 'Roof repair',
      reasons: 'The assistant judged this person not a fit; the team should review it.',
    });
    // Also when it was qualified before: the status stays, and a member's own answer too.
    const before = await newLead(a);
    await assess(a, before, assessLead({ settings, facts }));
    await assess(a, before, judged);
    expect(await valuesOf(a, before)).toMatchObject({ qualified: false, status: 'qualified' });
    const theirs = await newLead(a);
    await edit(a, theirs, { qualified: true });
    await assess(a, theirs, judged);
    expect(await valuesOf(a, theirs)).toMatchObject({ qualified: true, status: 'new' });
  });

  it('leaves the contact facts out without contactFacts, also of a write stored before', async () => {
    const contact = { name: 'Vic', email: 'vic@example.com', phone: '+15125550100' };
    const given = assessment({
      facts: [
        fact('name', 'Visitor'),
        fact('email', 'visitor@example.com'),
        fact('phone', '+15125550111'),
        fact('address', '9 Side St'),
      ],
    });
    const held = await newLead(a, contact);
    const bare = await newLead(a);
    for (const leadId of [held, bare]) await assess(a, leadId, given, { contactFacts: false });
    expect(await valuesOf(a, held)).toMatchObject({ ...contact, address: '9 Side St', score: 80 });
    expect(await valuesOf(a, bare)).toMatchObject({
      name: inboxText('lead.unknown'),
      email: undefined,
      phone: undefined,
      address: '9 Side St',
    });

    const stored = await newLead(a);
    await cutOff('stored', a, stored, given);
    expect((await rowOf(a, stored))?.pending_values).toHaveProperty([idOf(a, 'email')]);
    await assess(a, stored, given, { contactFacts: false });
    expect(await valuesOf(a, stored)).toMatchObject({
      name: inboxText('lead.unknown'),
      email: undefined,
      phone: undefined,
      address: '9 Side St',
    });
    expect(await assessedVersions(a, stored)).toHaveLength(1);
  });

  it('leaves out an urgency that is no option of the field, and writes the rest', async () => {
    const schema = withLeadType(a, (type) => {
      const urgency = type.fields.find((f) => f.id === idOf(a, 'urgency'));
      if (urgency) urgency.options = [{ id: 'high' }, { id: 'low' }];
    });
    const leadId = await newLead(a);
    const given = (urgency: string) =>
      assessment({ facts: [fact('urgency', urgency), fact('service', 'Roof repair')] });
    expect(await assess(a, leadId, given('emergency'), { schema })).toMatchObject({
      state: 'written',
    });
    expect(await valuesOf(a, leadId)).toMatchObject({
      urgency: undefined,
      service: 'Roof repair',
      score: 80,
      status: 'qualified',
    });
    await assess(a, leadId, given('low'), { schema });
    expect((await valuesOf(a, leadId)).urgency).toBe('low');
  });

  it('ends without a write when a rule of the tenant refuses it', async () => {
    const schema = withLeadType(a, (type) => {
      type.rules = [{ id: newId(), check: 'FALSE', message: { en: 'No' } }];
    });
    const leadId = await newLead(a);
    expect(await assess(a, leadId, assessment(), { schema })).toEqual({ state: 'refused' });
    expect((await leadOf(a, leadId)).version).toBe(1);
    expect(await rowOf(a, leadId)).toMatchObject({ writing_seq: null, error_code: 'refused' });
    await assess(a, leadId);
    expect(await rowOf(a, leadId)).toMatchObject({ assessed_seq: 1, error_code: null });
  });

  it('writes only the bound lead type, of its own tenant', async () => {
    const leadId = await newLead(b);
    expect(await assess(a, leadId)).toEqual({ state: 'gone' });
    expect(await rowOf(a, leadId)).toBeUndefined();
    expect((await leadOf(b, leadId)).version).toBe(1);
    const wrong = { ...a.lead, typeId: a.bindings.inbox_message.typeId };
    await expect(
      writeAssessment(a.db, await systemStore(a), wrong, newId(), assessment(), {
        contactFacts: true,
      }),
    ).rejects.toMatchObject({ code: 'inbox_type_not_bound' });
  });
});

describe('what a member decides', () => {
  const changed = (n: number) =>
    assessment({
      score: 40 + n,
      facts: [fact('service', `Service ${n}`), fact('phone', `+1512555020${n}`)],
      reasons: [`Reason ${n}`],
    });

  it.each(['member', 'staff'] as const)('keeps what a %s set or cleared, for good', async (who) => {
    const leadId = await newLead(a, { phone: '+15125550123' });
    await assess(a, leadId, changed(1));
    // Set, set to the very value the inbox wrote (after another one), and cleared; the phone the
    // ingest filled in, which no assessment ever wrote, too.
    await edit(a, leadId, { score: 5, reasons: 'x' }, who);
    await edit(a, leadId, { service: null, reasons: 'Reason 1', phone: null }, who);
    for (const n of [2, 3, 4]) {
      await assess(a, leadId, changed(n));
      const now = await valuesOf(a, leadId);
      expect(now).toMatchObject({ score: 5, reasons: 'Reason 1', qualified: true });
      expect([now.service, now.phone]).toEqual([undefined, undefined]);
    }
    expect(await assessedVersions(a, leadId)).toHaveLength(4);
  });

  it('keeps a value it never wrote, and fills an empty field', async () => {
    const leadId = await newLead(a, { name: 'Channel Name', service: 'From the ingest' });
    await assess(a, leadId, changed(1));
    expect(await valuesOf(a, leadId)).toMatchObject({
      name: 'Channel Name',
      service: 'From the ingest',
      phone: '+15125550201',
    });
  });

  it("keeps a member's status, and takes the default of a lead a member made for none", async () => {
    const moved = await newLead(a);
    await edit(a, moved, { status: 'not_a_fit' });
    const back = await newLead(a);
    await assess(a, back);
    await edit(a, back, { status: 'new' });
    for (const leadId of [moved, back, moved, back]) await assess(a, leadId);
    expect(await valuesOf(a, moved)).toMatchObject({ status: 'not_a_fit', qualified: true });
    expect(await valuesOf(a, back)).toMatchObject({ status: 'new', qualified: true });

    const make = async (values: Keyed) =>
      (await personStore(a).create(a.lead.typeId, { values: byId(a, { name: 'Made', ...values }) }))
        .id;
    const plain = await make({});
    const chosen = await make({ status: 'not_a_fit' });
    for (const leadId of [plain, chosen]) await assess(a, leadId);
    expect(await valuesOf(a, plain)).toMatchObject({ name: 'Made', status: 'qualified' });
    expect(await valuesOf(a, chosen)).toMatchObject({ name: 'Made', status: 'not_a_fit' });
  });

  it('never changes a lead that is won, lost or merged', async () => {
    for (const status of ['won', 'lost', 'merged']) {
      const fresh = await newLead(a, { status });
      expect(await assess(a, fresh)).toEqual({ state: 'closed' });
      expect((await leadOf(a, fresh)).version).toBe(1);
      expect(await rowOf(a, fresh)).toBeUndefined();

      // Between the reading of the lead and the write, or after a run died before the write.
      for (const step of ['read', 'stored'] as const) {
        const leadId = await newLead(a);
        once(step, leadId, () => edit(a, leadId, { status }));
        // The assessment itself says nothing of the status.
        expect(await assess(a, leadId, assessment({ status: null }))).toEqual({ state: 'closed' });
        expect(await assessedVersions(a, leadId)).toEqual([]);
        expect(await valuesOf(a, leadId)).toMatchObject({ status, score: undefined });
      }
      const died = await newLead(a);
      await cutOff('stored', a, died);
      await edit(a, died, { status });
      expect(await assess(a, died)).toEqual({ state: 'closed' });
      expect(await assessedVersions(a, died)).toEqual([]);
      expect(await rowOf(a, died)).toMatchObject({ writing_seq: null, assessed_seq: 0 });
      // Closed after the record write: only the row is confirmed.
      const after = await newLead(a);
      await cutOff('saved', a, after);
      await edit(a, after, { status });
      expect(await assess(a, after)).toEqual({ state: 'closed' });
      expect((await leadOf(a, after)).version).toBe(3);
      expect(await rowOf(a, after)).toMatchObject({ writing_seq: null, assessed_seq: 1 });
    }
  });

  it('reads an empty status as a new one, unless a member cleared it', async () => {
    const schema = withLeadType(a, (type) => {
      const status = type.fields.find((f) => f.id === a.lead.statusFieldId);
      if (status) status.required = false;
    });
    const old = async () =>
      (await insertRawRecord(a.db, a.lead.typeId, byId(a, { name: 'Old' }) as never, { schema }))
        .id;
    // With the published type, whose status is required, and with one where it may be empty.
    for (const options of [{}, { schema }]) {
      const leadId = await old();
      expect(await assess(a, leadId, assessment({ status: null }), options)).toMatchObject({
        state: 'written',
      });
      expect(await valuesOf(a, leadId)).toMatchObject({ status: undefined, score: 80 });
      await assess(a, leadId, assessment(), options);
      expect(await valuesOf(a, leadId)).toMatchObject({ status: 'qualified', name: 'Old' });
    }
    const cleared = await newLead(a);
    await edit(a, cleared, { status: null }, 'member', schema);
    for (let i = 0; i < 2; i++) await assess(a, cleared, assessment(), { schema });
    expect(await valuesOf(a, cleared)).toMatchObject({ status: undefined, score: 80 });
  });
});

describe('a write that is cut off, or met by another', () => {
  it.each(['stored', 'saved'] as const)('writes once when a run dies after "%s"', async (step) => {
    const leadId = await newLead(a);
    await cutOff(step, a, leadId);
    const open = await rowOf(a, leadId);
    expect(open).toMatchObject({ assessed_seq: 0, writing_seq: 1, pending_base_version: 1 });
    expect(await assessedVersions(a, leadId)).toHaveLength(step === 'saved' ? 1 : 0);
    expect(await assess(a, leadId)).toEqual({ state: 'written', version: 2 });
    expect(await assessedVersions(a, leadId)).toHaveLength(1);
    const row = await rowOf(a, leadId);
    expect(row).toMatchObject({ assessed_seq: 1, writing_seq: null, written_version: 2 });
    expect(row?.assessment_hash).toMatch(/^[0-9a-f]{64}$/);
    const [command] = await rows<{ command_id: string }>(
      a,
      `select command_id from tenant.record_versions
        where tenant_id = $1::uuid and record_id = $2::uuid and version = 2`,
      [leadId],
    );
    expect(command?.command_id).toBe(open?.command_id);
    // The next assessment still knows what is its own.
    await assess(a, leadId, assessment({ score: 11 }));
    expect((await valuesOf(a, leadId)).score).toBe(11);
  });

  it('writes the newer assessment of the finishing run after the stored one', async () => {
    const leadId = await newLead(a);
    await cutOff('saved', a, leadId);
    await assess(a, leadId, assessment({ score: 33 }));
    expect((await valuesOf(a, leadId)).score).toBe(33);
    expect(await assessedVersions(a, leadId)).toHaveLength(2);
    expect(await rowOf(a, leadId)).toMatchObject({ assessed_seq: 2, written_version: 3 });
  });

  it("keeps a member's edit made after a run died, before or after its record write", async () => {
    for (const step of ['stored', 'saved'] as const) {
      const leadId = await newLead(a);
      await cutOff(step, a, leadId);
      await edit(a, leadId, { score: 7, service: 'Set by a member' });
      await edit(a, leadId, { service: null });
      for (const score of [80, 81, 82]) {
        expect(await assess(a, leadId, assessment({ score }))).toMatchObject({ state: 'written' });
        expect(await valuesOf(a, leadId)).toMatchObject({
          score: 7,
          service: undefined,
          address: '12 Main St, Austin',
          status: 'qualified',
        });
      }
      expect((await rowOf(a, leadId))?.error_code).toBeNull();
    }
  });

  it('passes over a message the ingest stored meanwhile', async () => {
    const leadId = await newLead(a);
    const { store, bindings } = await systemStore(a);
    const f = bindings.lead.fields;
    const at = new Date().toISOString();
    once('read', leadId, () =>
      store.update(a.lead.typeId, leadId, {
        expectedVersion: 1,
        values: { [f.last_message_at]: at, [f.last_message_preview]: 'Are you there?' },
      }),
    );
    expect(await assess(a, leadId)).toEqual({ state: 'written', version: 3 });
    const { values } = await leadOf(a, leadId);
    expect(values).toMatchObject({
      [f.last_message_at]: at,
      [f.last_message_preview]: 'Are you there?',
      [idOf(a, 'score')]: 80,
    });
  });

  it('remembers a field a member cleared while a write without that field was made', async () => {
    const leadId = await newLead(a, { phone: '+15125550123' });
    once('stored', leadId, () => edit(a, leadId, { phone: null }));
    await assess(a, leadId);
    await assess(a, leadId, assessment({ facts: [fact('phone', '+15125550177')] }));
    expect((await valuesOf(a, leadId)).phone).toBeUndefined();
  });

  it('gives up after its reruns, says so and asks for another run a minute later', async () => {
    const leadId = await newLead(a);
    let edits = 0;
    // The lead changes hands at every attempt, so its status is never the one that was read.
    writeHooks.afterStep = async (step, id) => {
      if (step !== 'stored' || id !== leadId) return;
      edits += 1;
      await edit(a, leadId, { status: edits % 2 === 1 ? 'not_a_fit' : 'new' });
    };
    expect(await assess(a, leadId)).toEqual({ state: 'conflict' });
    writeHooks.afterStep = null;
    expect(edits).toBe(CONFLICT_RERUNS + 1);
    expect(await assessedVersions(a, leadId)).toEqual([]);
    expect(await rowOf(a, leadId)).toMatchObject({ writing_seq: null, error_code: 'conflict' });
    const queued = await jobsFor(a, leadId);
    expect(queued).toMatchObject([{ payload: { leadId } }]);
    expect(queued[0]?.seconds).toBeGreaterThan(30);
    expect(queued[0]?.seconds).toBeLessThanOrEqual(60);
    expect(await assess(a, leadId)).toMatchObject({ state: 'written' });
    expect(await rowOf(a, leadId)).toMatchObject({ assessed_seq: 1, error_code: null });
    expect(await valuesOf(a, leadId)).toMatchObject({ status: 'new', score: 80 });
  });

  it('two runs at once end with the lead assessed and nothing left open', async () => {
    const leadId = await newLead(a);
    const done = await Promise.all([1, 2, 3].map(() => assess(a, leadId)));
    expect(done.map((d) => d.state)).toEqual(['written', 'written', 'written']);
    expect(await valuesOf(a, leadId)).toMatchObject({ score: 80, status: 'qualified' });
    const row = await rowOf(a, leadId);
    expect(row?.writing_seq).toBeNull();
    expect(row?.assessed_seq).toBe((await assessedVersions(a, leadId)).length);
    // All of it is still known as the inbox's own.
    await assess(a, leadId, assessment({ score: 12, reasons: ['Later'] }));
    expect(await valuesOf(a, leadId)).toMatchObject({ score: 12, reasons: 'Later' });
  });

  it('is queued again by the sweeper when nobody confirmed it for five minutes', async () => {
    const [stale, young, done] = [await newLead(b), await newLead(b), await newLead(b)];
    for (const leadId of [stale, young]) await cutOff('stored', b, leadId);
    await assess(b, done);
    await inChange(b.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments set updated_at = now() - interval '301 seconds'
          where tenant_id = $1::uuid and lead_id = any($2::uuid[])`,
        [tx.tenantId, [stale, done]],
      ),
    );
    const runId = newId();
    const context: JobContext = {
      job: INBOX_SWEEP_JOB,
      tenantId: b.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: b.db,
      actor: { userId: null, staffId: null, requestId: `job:${runId}` },
      idempotencyKey: `${INBOX_SWEEP_JOB}:${runId}`,
      commit: (change) => commitChange(b.db, change),
    };
    await sweepInbox(context);
    await sweepInbox(context);
    expect((await jobsFor(b, stale)).map((j) => j.payload)).toEqual([{ leadId: stale }]);
    expect(await jobsFor(b, young)).toEqual([]);
    expect(await jobsFor(b, done)).toEqual([]);
    expect(await auditOf(b, INBOX_SWEEP_JOB)).toMatchObject([{ leadWrites: [stale] }]);
    // The audit rows of the writes themselves name the step only: no value of the lead.
    const steps = await auditOf(b, 'inbox.leads.assess');
    expect(steps).toContainEqual({ step: 'store' });
    for (const detail of steps) expect(Object.keys(detail)).toEqual(['step']);
    await assess(b, stale);
    expect(await assessedVersions(b, stale)).toHaveLength(1);
  });
});

// ---------- KINB11 ----------

describe('KINB11: what members edit is kept', () => {
  /** A repeatable sequence of numbers from 0 to 1 (mulberry32). */
  function sequence(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let n = Math.imul(state ^ (state >>> 15), 1 | state);
      n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
      return ((n ^ (n >>> 14)) >>> 0) / 4_294_967_296;
    };
  }
  const next = sequence(20_261_223);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const digits = () => String(Math.floor(next() * 10_000)).padStart(4, '0');

  /** Every mapped field a member may edit, with a value of theirs (null: cannot be cleared). */
  const EDITS: Record<string, { set: () => unknown; required?: true }> = {
    name: { set: () => `Member ${digits()}`, required: true },
    email: { set: () => `member${digits()}@example.org` },
    phone: { set: () => `+1512666${digits()}` },
    address: { set: () => `${digits()} Member St` },
    service: { set: () => `Member service ${digits()}` },
    urgency: { set: () => pick(['low', 'normal', 'high', 'emergency']) },
    budget: { set: () => ({ amount: Number(digits()) + 1, currency: 'USD' }) },
    score: { set: () => 101 + Math.floor(next() * 100) },
    qualified: { set: () => next() < 0.5 },
    reasons: { set: () => `Member reason ${digits()}` },
    missing: { set: () => `Member missing ${digits()}` },
    status: { set: () => pick(['new', 'qualified', 'not_a_fit']), required: true },
  };

  /** An assessment with some of the facts, each with a value no member gives. */
  function randomAssessment(): LeadAssessment {
    const score = Math.floor(next() * 101);
    const status = pick(['qualified', 'not_a_fit', null] as const);
    const all: LeadFact[] = [
      fact('name', `Said ${digits()}`),
      fact('email', `said${digits()}@example.com`),
      fact('phone', `+1512555${digits()}`),
      fact('address', `${digits()} Said St`),
      fact('service', `Said service ${digits()}`),
      fact('urgency', pick(['low', 'normal', 'high', 'emergency'])),
      fact('budget', { amountMinor: 100_000 + Number(digits()), currency: 'USD' }),
    ];
    return assessment({
      facts: all.filter(() => next() < 0.7),
      score,
      status,
      qualified: status === 'qualified',
      reasons: [`Assessed ${digits()}`],
      missing: next() < 0.5 ? [] : [`Missing ${digits()}`],
    });
  }

  it(`${ASSESSMENTS} assessments of ${LEADS} leads after member edits`, async () => {
    const channel: StageChannel = await addChannel(kpi, 'test');
    const people = Array.from({ length: LEADS }, () => ({
      from: unique('person-'),
      leadId: '',
      theirs: new Map<string, unknown>(),
    }));
    let [set, cleared, overwritten, notWritten] = [0, 0, 0, 0];
    for (let i = 0; i < ASSESSMENTS; i++) {
      const person = people[i % LEADS] as (typeof people)[number];
      const message = testMessage({ from: person.from, text: `Message ${i}` });
      const { messageId } = await stageInbound(kpi.db, channel, message);
      await ingestStaged(jobContext(kpi, messageId), { schemaOf: async () => kpi.schema });
      const [identity] = await rows<{ lead_id: string }>(
        kpi,
        `select lead_id from tenant.inbox_identities where tenant_id = $1::uuid and external_id = $2`,
        [person.from],
      );
      person.leadId = identity?.lead_id as string;

      // An edit changes the value: a save of what is there already is none (records.md §6.9).
      const was = (await valuesOf(kpi, person.leadId)) as Record<string, unknown>;
      let key: string;
      let value: unknown;
      do {
        key = pick(Object.keys(EDITS));
        const kind = EDITS[key] as (typeof EDITS)[string];
        value = !kind.required && next() < 0.5 ? null : kind.set();
      } while (JSON.stringify(was[key] ?? null) === JSON.stringify(value));
      await edit(kpi, person.leadId, { [key]: value } as Keyed);
      person.theirs.set(key, value);
      if (value === null) cleared += 1;
      else set += 1;

      const given = randomAssessment();
      expect(await assess(kpi, person.leadId, given)).toMatchObject({ state: 'written' });
      const now = (await valuesOf(kpi, person.leadId)) as Record<string, unknown>;
      for (const [field, wanted] of person.theirs) {
        if (JSON.stringify(now[field] ?? null) !== JSON.stringify(wanted)) overwritten += 1;
      }
      // The assessment is really written: what no member edited is its answer.
      const ours: Record<string, unknown> = {
        score: given.score,
        reasons: given.reasons[0],
        qualified: given.qualified,
      };
      for (const { key: said, value: v } of given.facts) {
        // The name is the one the channel told.
        if (said === 'name') continue;
        ours[said] = typeof v === 'object' ? { amount: v?.amountMinor, currency: v?.currency } : v;
      }
      for (const [field, wanted] of Object.entries(ours)) {
        if (person.theirs.has(field)) continue;
        if (JSON.stringify(now[field]) !== JSON.stringify(wanted)) notWritten += 1;
      }
    }
    const leads = (await recordsOf(kpi, 'lead')).length;
    const duplicates = leads - LEADS;
    console.log(
      `KINB11 assessments=${ASSESSMENTS} leads=${LEADS} edits: set=${set} cleared=${cleared}; member values overwritten=${overwritten}, duplicate leads=${duplicates}, assessed values not written=${notWritten}`,
    );
    expect(set + cleared).toBe(ASSESSMENTS);
    expect(Math.min(set, cleared)).toBeGreaterThan(0);
    expect(overwritten).toBe(0);
    expect(duplicates).toBe(0);
    expect(notWritten).toBe(0);
  }, 600_000);
});

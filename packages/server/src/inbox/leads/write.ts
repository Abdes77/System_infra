// Writing an assessment to the lead record (TINB4S07a, QINB.68; docs/design/part-36.md D3, D15).
// Ported from the owner's Customer-Support repository, `packages/leads/src/store/lead-store.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: of `assessAndSave` only what it writes to the lead is ported (score, qualified, status,
// reasons, the facts); the lead is a record of the tenant's bound type, written through the inbox's
// system store, so the row lock on the lead becomes ids stored before the write, and a value a
// member set or cleared is kept (the source has no member edits). The source's own lead tables,
// routing decisions, report versions and events are not ported.
//
// One assessment is one record write, whatever is cut off where:
//   1 the lead is read; one that is closed (won, lost) or merged is left alone;
//   2 the values: what the inbox itself wrote last, and what is empty, unless a member touched it;
//   3 one change stores the write on `tenant.inbox_lead_assessments`: number, command id, values and
//     the version of the lead it is based on;
//   4 the record write, under that command id (records.md §6.14);
//   5 one change confirms it: the number, what the inbox wrote and at which version.
// A run that finds a stored write finishes that one first, so a retry writes once. Written is what the
// history has under the command id, not what the store answers: after a restore of the tenant the
// command of a write made since the restore point is still known, so the store answers it without
// writing. Such a write counts as a conflict: it is dropped and made anew under a new id, which nobody
// has used, so this happens once for a stored write and ends. An assessment that
// would change nothing but its time writes no record when the last one is less than an hour old: else
// every message would add a version that says nothing. `assessed_at` of the row is exact either way.
//
// `written_values` holds, by field id, what the inbox wrote last. `null` marks a field a member (or
// staff) set or cleared: it is theirs from then on, also when it is empty, and also when the field is
// bound only later. A field that is not there was never written, or was emptied by the inbox itself.
// The marks are made at step 5 from every history entry since `written_version`, so no edit falls
// between two assessments.
//
// Facts of emails nobody proved (TINB4S08d; `unconfirmed.ts`). The row knows which of the facts on the
// record come from a run made with such emails: step 3 notes the fields with the write, step 5 marks
// them, and takes the mark from those a run of proven words wrote or found there, and from those a
// member changed. A run with such emails writes over no fact that has no mark; either other source
// writes over a marked one.
import { createHash } from 'node:crypto';
import { sameJson } from '@erp/config';
import {
  type Actor,
  type Change,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import {
  ConflictError,
  commandIdOf,
  type FieldChanges,
  type FieldDef,
  HISTORY_LIMIT_MAX,
  type HistoryEntry,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type ValuesPatch,
} from '@erp/records';
import { validateValues } from '@erp/records/model';
import { publishedSchema } from '../binding.ts';
import { type InboxRecords, InboxTypeNotBoundError } from '../records.ts';
import { inboxText } from '../text.ts';
import type { LeadBinding } from './binding.ts';
import type { LeadAssessment } from './contract.ts';
import { isEmpty } from './empty.ts';
import { INBOX_LEADS_ASSESS_JOB } from './match.ts';
import { factFields, type StoredMarks } from './unconfirmed.ts';

/** How often a write that met another change of the same field is worked out again. */
export const CONFLICT_RERUNS = 3;
/** When a lead whose write met a conflict every time is assessed again. */
export const CONFLICT_AGAIN_MS = 60_000;
/** How long an assessment that says nothing new leaves the record, and its `assessedAt`, as it is. */
export const SAME_AGAIN_MS = 3_600_000;
/** The store merges a save over at most this many newer versions (records.md §6.9). */
const MERGED_VERSIONS_MAX = 50;
/** The facts that say how to reach a person, and who they are. */
const CONTACT_FACTS = ['name', 'email', 'phone'] as const;

/**
 * The named test seam: called after step 1 and 2 (`read`), 3 (`stored`) and 4 (`saved`). A test
 * throws in it to cut a run off there, or lets another change happen. Null outside tests.
 */
export const writeHooks: {
  afterStep: ((step: 'read' | 'stored' | 'saved', leadId: string) => unknown) | null;
} = { afterStep: null };

export interface WriteAssessmentOptions {
  /**
   * Whether the name, email and phone of the assessment may be written: false on a lead that is not
   * the assessed person's alone, when only a website visitor gave them.
   */
  contactFacts: boolean;
  /**
   * The assessment replaces the earlier ones: a status it does not decide becomes that of a new lead, and
   * what the inbox wrote besides goes; the facts stay, with their marks. For a lead whose earlier
   * assessments were made with emails nobody proved (`job.ts`). Members' values stay, as always.
   */
  anew?: boolean;
  /**
   * The mark that gave the lead the status "not a fit" says nothing of it any more (`job.ts`): where the
   * inbox wrote that status and the assessment decides none, it becomes that of a new lead.
   */
  lifted?: boolean;
  /** The facts come from emails whose sender nobody proved: they are marked (`unconfirmed.ts`). */
  unproven?: boolean;
  /** Who the audit rows name; default the system. */
  actor?: Actor;
  /** The clock of the assessment's time; default the real time. */
  now?: () => Date;
  /** The record types of the tenant; default its published configuration. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/**
 * `written`: the assessment is on the record, `version` being the inbox's last write. `gone`,
 * `closed`: the lead does not exist, or is won, lost or merged; nothing was written. `conflict`: the
 * lead changed under every attempt; the job is queued again. `refused`: the record type refuses the
 * write (a rule of the tenant).
 */
export type AssessmentWritten =
  | { state: 'written'; version: number }
  | { state: 'gone' | 'closed' | 'conflict' | 'refused' };

type StoredValues = Record<string, unknown>;

/** A record write that is stored and not confirmed. */
interface OpenWrite {
  commandId: string;
  baseVersion: number;
  values: StoredValues;
}

interface AssessmentRow {
  assessedSeq: number;
  /** What the inbox wrote last; null: a member's (see the head of this file). */
  written: StoredValues;
  /** The version of that write; null before the first. */
  writtenVersion: number | null;
  /** The fields whose fact comes from an email nobody proved. */
  unconfirmed: ReadonlySet<string>;
  open: OpenWrite | null;
}

const NO_ROW: AssessmentRow = {
  assessedSeq: 0,
  written: {},
  writtenVersion: null,
  unconfirmed: new Set(),
  open: null,
};

interface WriteRun {
  db: TenantDb;
  store: InboxRecords['store'];
  keeping: InboxRecords['keeping'];
  binding: LeadBinding;
  leadId: string;
  actor: Actor;
  /** The values of the contact facts may not be written. */
  withoutContact: boolean;
  /** What the inbox wrote besides the facts and the assessment does not say goes (`anew`). */
  anew: boolean;
  /** A status "not a fit" the inbox wrote goes (`WriteAssessmentOptions.lifted`). */
  lifted: boolean;
  /** The facts are marked as not confirmed (`WriteAssessmentOptions.unproven`). */
  unproven: boolean;
  /** The fields of the facts. */
  facts: ReadonlySet<string>;
  /** The fields the store refused a value of; they are left out, the status stays the lead's own. */
  refused: Set<string>;
  schema: () => Promise<SchemaView>;
}

/** Writes `assessment` to the mapped fields of the lead `leadId`, once, keeping members' values. */
export async function writeAssessment(
  db: TenantDb,
  records: InboxRecords,
  binding: LeadBinding,
  leadId: string,
  assessment: LeadAssessment,
  options: WriteAssessmentOptions,
): Promise<AssessmentWritten> {
  const run = writeRun(db, records, binding, leadId, options);
  const at = (options.now ?? (() => new Date()))();
  const wanted = valuesOf(binding, assessment, at);
  const hash = createHash('sha256').update(JSON.stringify(assessment)).digest('hex');
  let conflicts = 0;
  /** Whether this run finished the write of an earlier one. */
  let finished = false;

  for (;;) {
    // The row before the lead: a write confirmed in between is seen by `storeWrite`, not missed.
    const row = await readRow(run);
    const lead = await run.store.get(binding.typeId, leadId);
    const shut = shutOf(binding, lead);
    let open = row.open;
    if (!open) {
      if (!lead || shut) return { state: shut ?? 'gone' };
      const values = await valuesFor(run, row, lead, wanted, assessment.status);
      await writeHooks.afterStep?.('read', leadId);
      // Nothing new: the write that was finished was this assessment's own, or the last one is recent.
      if (
        (finished || isRecent(lead.values[binding.fields.assessedAt], at)) &&
        !(await addsTo(run, values, lead))
      ) {
        // Proven words that say what stands there already confirm it.
        const confirmed = run.unproven ? [] : Object.keys((await asStored(run, values)) ?? {});
        await writeChange(run, 'same', (tx) =>
          tx.query(
            `update tenant.inbox_lead_assessments
                set assessment_hash = $3, assessed_at = greatest(assessed_at, $4::timestamptz),
                    unconfirmed = jsonb_set(unconfirmed, '{fields}',
                      coalesce(unconfirmed -> 'fields', '[]') - $5::text[]),
                    error_code = null, updated_at = now()
              where tenant_id = $1::uuid and lead_id = $2::uuid and writing_seq is null
              returning lead_id`,
            [tx.tenantId, leadId, hash, at.toISOString(), confirmed],
          ),
        );
        return { state: 'written', version: row.writtenVersion ?? lead.version };
      }
      open = await storeWrite(run, row, lead.version, values);
      if (open) await writeHooks.afterStep?.('stored', leadId);
    }
    const saved = open ? await save(run, open, lead, shut) : 'conflict';
    if (open && lead && typeof saved === 'number') {
      await writeHooks.afterStep?.('saved', leadId);
      await confirm(run, row, lead, open, saved, row.open ? null : hash);
      if (!row.open) return { state: 'written', version: saved };
      finished = true;
      continue;
    }
    // Nothing was written: the stored write goes, and the values are worked out again.
    if (saved === 'conflict') conflicts += 1;
    const last = conflicts > CONFLICT_RERUNS;
    const refused = saved === 'refused' && !row.open;
    await dropWrite(run, open, last ? 'conflict' : refused ? 'refused' : null);
    if (saved === 'gone' || saved === 'closed') return { state: saved };
    if (refused) return { state: 'refused' };
    if (last) return { state: 'conflict' };
  }
}

function writeRun(
  db: TenantDb,
  records: InboxRecords,
  binding: LeadBinding,
  leadId: string,
  options: WriteAssessmentOptions,
): WriteRun {
  // The store also serves conversations and messages: this writes the bound lead type only.
  if (records.bindings.lead.typeId !== binding.typeId) {
    throw new InboxTypeNotBoundError(binding.typeId);
  }
  return {
    db,
    store: records.store,
    keeping: records.keeping,
    binding,
    leadId,
    actor: options.actor ?? { userId: null, staffId: null, requestId: 'inbox' },
    withoutContact: !options.contactFacts,
    anew: options.anew === true,
    lifted: options.lifted === true,
    unproven: options.unproven === true,
    facts: new Set(Object.values(factFields(binding))),
    refused: new Set(),
    schema: () => (options.schemaOf ?? publishedSchema)(db.tenantId),
  };
}

/**
 * Ends a write an earlier run stored on the lead and did not confirm, without a new assessment;
 * nothing when there is none. `make`: the record write is made, or the stored one dropped when it
 * cannot be. Without it only a write whose record version exists already is confirmed, so that its
 * values are known as the inbox's own and not taken for a member's; any other is left as it is.
 */
export async function settleWrite(
  db: TenantDb,
  records: InboxRecords,
  binding: LeadBinding,
  leadId: string,
  options: WriteAssessmentOptions & { make: boolean },
): Promise<void> {
  const run = writeRun(db, records, binding, leadId, options);
  const row = await readRow(run);
  if (!row.open) return;
  const lead = await run.store.get(binding.typeId, leadId);
  const saved = options.make
    ? await save(run, row.open, lead, shutOf(binding, lead))
    : lead && (await versionOf(run, row.open, lead.version));
  if (lead && typeof saved === 'number') await confirm(run, row, lead, row.open, saved, null);
  else if (options.make) await dropWrite(run, row.open, null);
}

// ---------- 1, 2: what may be written ----------

/** Whether an assessment may write the lead now: it exists, and is not won, lost or merged. */
export async function isWritable(
  records: InboxRecords,
  binding: LeadBinding,
  leadId: string,
): Promise<boolean> {
  return shutOf(binding, await records.store.get(binding.typeId, leadId)) === null;
}

/** Why the lead may not be written at all: it does not exist, or is won, lost or merged. */
function shutOf(binding: LeadBinding, lead: RecordRow | null): 'gone' | 'closed' | null {
  if (!lead) return 'gone';
  return isShut(binding, lead) ? 'closed' : null;
}

/** Won, lost or merged. An empty status is that of a lead from before the field existed: open. */
function isShut({ statusFieldId, values }: LeadBinding, lead: RecordRow): boolean {
  return [...values.closed, values.merged].includes(String(lead.values[statusFieldId]));
}

/** What the assessment says for each mapped field but the status; null empties the field. */
function valuesOf(binding: LeadBinding, assessment: LeadAssessment, now: Date): StoredValues {
  const { fields } = binding;
  const list = (texts: readonly string[]) => (texts.length > 0 ? texts.join('\n') : null);
  const said: [string | undefined, unknown][] = [
    [fields.score, assessment.score],
    [fields.qualified, assessment.qualified],
    [fields.reasons, list(assessment.reasons)],
    [fields.missing, list(assessment.missing)],
    [fields.assessedAt, now.toISOString()],
  ];
  // A fact that is not known empties nothing. The decision maker has no field.
  for (const { key, value } of assessment.facts) {
    if (key === 'decisionMaker' || value === null) continue;
    const stored =
      typeof value === 'object' ? { amount: value.amountMinor, currency: value.currency } : value;
    said.push([fields[key], stored]);
  }
  return Object.fromEntries(said.filter(([fieldId]) => fieldId !== undefined));
}

/** Whether a field is never written: a contact of somebody else's lead, or a refused value. */
function isLeftOut(run: WriteRun, fieldId: string): boolean {
  // The status always goes along: it is what makes a lead won, lost or merged meanwhile a conflict.
  if (fieldId === run.binding.statusFieldId) return false;
  if (run.refused.has(fieldId)) return true;
  return run.withoutContact && CONTACT_FACTS.some((key) => run.binding.fields[key] === fieldId);
}

/**
 * The values of the write: of `wanted`, the fields that are the inbox's to write. The status is
 * always among them, as it is when the assessment does not set it: so a lead that is won, lost or
 * merged before the write arrives is a conflict in the store, never written over. An empty one (a
 * lead from before the field existed) is written as the status of a new lead; it stays empty only
 * where a member cleared it, which a required field does not allow.
 */
async function valuesFor(
  run: WriteRun,
  row: AssessmentRow,
  lead: RecordRow,
  wanted: StoredValues,
  status: LeadAssessment['status'],
): Promise<StoredValues> {
  const { fields, statusFieldId, values: options } = run.binding;
  const { touched } = await changesSince(run, row.writtenVersion, lead);
  const stands = inboxText('lead.unknown');
  const isOurs = (fieldId: string): boolean => {
    if (fieldId === fields.assessedAt) return true;
    if (touched.has(fieldId) || row.written[fieldId] === null) return false;
    const current = lead.values[fieldId];
    if (isEmpty(current)) return true;
    // The stand-in name of a sender nobody named counts as none.
    if (fieldId === fields.name && current === stands) return true;
    const marked = row.unconfirmed.has(fieldId);
    if (run.unproven && run.facts.has(fieldId) && !marked) return false;
    // What nobody confirmed gives way to proven words, whoever wrote it there: also the name the ingest
    // took from an email, and a fact that a workflow of the company wrote anew.
    if (!run.unproven && marked) return true;
    if (fieldId in row.written) return sameJson(current, row.written[fieldId]);
    // Not written and not touched since the lead was created: the status it began with.
    return fieldId === statusFieldId;
  };
  const values: StoredValues = {};
  const gone: StoredValues = {};
  if (run.anew) {
    for (const [fieldId, value] of Object.entries(row.written)) {
      if (value === null || fieldId === statusFieldId) continue;
      // A fact stays, marked, until somebody proven or a member says otherwise.
      if (run.facts.has(fieldId) || row.unconfirmed.has(fieldId)) continue;
      gone[fieldId] = null;
    }
  }
  for (const [fieldId, value] of Object.entries({ ...gone, ...wanted })) {
    if (!isLeftOut(run, fieldId) && isOurs(fieldId)) values[fieldId] = value;
  }
  const current = lead.values[statusFieldId];
  const ours = isOurs(statusFieldId);
  // One the store refused stays as it is (`save`).
  const decides = ours && !run.refused.has(statusFieldId);
  if (status && decides) {
    values[statusFieldId] = status === 'qualified' ? options.qualified : options.notAFit;
  } else if (
    decides &&
    ((run.anew && !isEmpty(row.written[statusFieldId])) ||
      (run.lifted && row.written[statusFieldId] === options.notAFit))
  ) {
    values[statusFieldId] = await newStatus(run, true);
  } else if (!isEmpty(current)) values[statusFieldId] = current;
  else values[statusFieldId] = await newStatus(run, ours);
  return values;
}

/** Whether the last assessment the record shows (`assessedAt`) is less than an hour before `at`. */
function isRecent(assessedAt: unknown, at: Date): boolean {
  const age = at.getTime() - Date.parse(String(assessedAt));
  return age >= 0 && age < SAME_AGAIN_MS;
}

/**
 * `values` as the store keeps them (an email in lower case), without those it refuses; null without the
 * published type.
 */
async function asStored(run: WriteRun, values: StoredValues): Promise<StoredValues | null> {
  const type = await leadType(run);
  return type ? validateValues(type, values, 'update').values : null;
}

/** Whether `values`, as the store keeps them, would change more of the lead than the time. */
async function addsTo(run: WriteRun, values: StoredValues, lead: RecordRow): Promise<boolean> {
  const stored = await asStored(run, values);
  // Without the type nothing can be compared; a value it refuses is never written.
  if (!stored) return true;
  return Object.entries(stored).some(
    ([fieldId, value]) =>
      fieldId !== run.binding.fields.assessedAt && !sameJson(lead.values[fieldId] ?? null, value),
  );
}

/**
 * The history of the lead after the inbox's last write (before the first one: from its creation), up
 * to the inbox's own write at version `own`. `touched`: the fields that are not the inbox's to write
 * any more, because a member or staff set or cleared them, those that are not bound now included; for
 * the status, whoever changed it, or gave another one than the default when the lead was created.
 * `theirs`: the fields a member or staff changed last. `wrote`: what the version `own` changed.
 */
async function changesSince(
  run: WriteRun,
  since: number | null,
  lead: RecordRow,
  own = Number.POSITIVE_INFINITY,
): Promise<{ touched: Set<string>; theirs: Set<string>; wrote: FieldChanges }> {
  const { typeId, statusFieldId } = run.binding;
  const touched = new Set<string>();
  const theirs = new Set<string>();
  const seen = new Set<string>();
  let wrote: FieldChanges = {};
  let created = since !== null;
  const note = async (entry: HistoryEntry) => {
    if (entry.version === own) wrote = entry.changes;
    if (entry.version >= own) return;
    const isCreate = entry.action === 'create';
    created ||= isCreate;
    for (const [fieldId, [, value]] of Object.entries(entry.changes)) {
      // Newest first: the first entry of a field is its last change.
      if (!seen.has(fieldId) && !entry.actor.system) theirs.add(fieldId);
      seen.add(fieldId);
      if (fieldId === statusFieldId) {
        const began = isCreate && (entry.actor.system || (await isDefault(run, fieldId, value)));
        if (!began) touched.add(fieldId);
      } else if (!entry.actor.system) touched.add(fieldId);
    }
  };
  let cursor: string | undefined;
  try {
    do {
      const page = await run.store.history(typeId, run.leadId, {
        limit: HISTORY_LIMIT_MAX,
        ...(cursor ? { cursor } : {}),
      });
      cursor = page.nextCursor;
      for (const entry of page.entries) {
        if (since !== null && entry.version <= since) return { touched, theirs, wrote };
        await note(entry);
      }
    } while (cursor);
  } catch (error) {
    // The lead was deleted since it was read; the next step finds it gone.
    if (!(error instanceof NotFoundError)) throw error;
  }
  // A lead from before the history existed: nobody can say who gave its status.
  if (!created && !isEmpty(lead.values[statusFieldId])) touched.add(statusFieldId);
  return { touched, theirs, wrote };
}

/** The published definition of the bound lead type. */
async function leadType(run: WriteRun): Promise<RecordTypeDef | undefined> {
  return (await run.schema()).types.find((type) => type.id === run.binding.typeId);
}

/** The definition of the field `fieldId` of the lead type. */
async function fieldOf(run: WriteRun, fieldId: string): Promise<FieldDef | undefined> {
  return (await leadType(run))?.fields.find((field) => field.id === fieldId);
}

/** Whether `value` is the default a new record gets in the choice field `fieldId`. */
async function isDefault(run: WriteRun, fieldId: string, value: unknown): Promise<boolean> {
  const formula = (await fieldOf(run, fieldId))?.defaultValue?.formula;
  return formula?.trim() === JSON.stringify(value);
}

/**
 * The status written over an empty one: the option a new lead gets, else the first one the binding
 * gives no meaning. Null where a member cleared the field (not `ours`) and it may be empty.
 */
async function newStatus(run: WriteRun, ours: boolean): Promise<string | null> {
  const { statusFieldId, values } = run.binding;
  const field = await fieldOf(run, statusFieldId);
  if (!ours && !field?.required) return null;
  const decided = [values.qualified, values.notAFit, values.merged, ...values.closed];
  const open = (field?.options ?? []).map((o) => o.id).filter((id) => !decided.includes(id));
  for (const id of open) if (await isDefault(run, statusFieldId, id)) return id;
  return open[0] ?? null;
}

// ---------- 3, 5: the row ----------

async function readRow(run: WriteRun): Promise<AssessmentRow> {
  const [row] = await run.db.read((tx) =>
    tx.query<{
      assessed_seq: number;
      command_id: string | null;
      pending_values: StoredValues | null;
      pending_base_version: number | null;
      written_values: StoredValues;
      written_version: number | null;
      unconfirmed: StoredMarks;
    }>(
      `select assessed_seq, command_id, pending_values, pending_base_version, written_values,
              written_version, unconfirmed
         from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, run.leadId],
    ),
  );
  if (!row) return NO_ROW;
  return {
    assessedSeq: row.assessed_seq,
    written: row.written_values,
    writtenVersion: row.written_version,
    unconfirmed: new Set(row.unconfirmed.fields),
    open:
      row.command_id === null || row.pending_base_version === null
        ? null
        : {
            commandId: row.command_id,
            baseVersion: row.pending_base_version,
            values: row.pending_values ?? {},
          },
  };
}

/**
 * One change of the lead's assessment row, the job's (`job.ts`) included; it answers whether `apply`
 * wrote a row. The audit row and the event name the lead and the step only.
 */
export function assessmentChange(
  about: { leadId: string; actor: Actor },
  step: 'store' | 'confirm' | 'same' | 'drop' | 'claim' | 'end' | 'fail',
  apply: (tx: TenantWriteTx) => Promise<unknown[]>,
  also: OutboxEvent[] = [],
): Change<boolean> {
  const { leadId, actor } = about;
  return {
    actor,
    action: 'inbox.leads.assess',
    object: { kind: 'inbox_lead_assessment', id: leadId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => (await apply(tx)).length > 0,
    audit: () => ({ step }),
    events: () => [{ topic: 'inbox.leads.assessment', payload: { leadId, step } }, ...also],
  };
}

const writeChange = (run: WriteRun, ...change: ChangeOf): Promise<boolean> =>
  commitChange(run.db, assessmentChange(run, ...change));
type ChangeOf = Parameters<typeof assessmentChange> extends [unknown, ...infer R] ? R : never;

/** Stores the write before it is made; null when another run stored or confirmed one since `row`. */
async function storeWrite(
  run: WriteRun,
  row: AssessmentRow,
  baseVersion: number,
  values: StoredValues,
): Promise<OpenWrite | null> {
  const open = { commandId: newId(), baseVersion, values };
  const marks = run.unproven
    ? Object.keys(values).filter((id) => run.facts.has(id) && !isEmpty(values[id]))
    : [];
  const stored = await writeChange(run, 'store', async (tx) => {
    await tx.query(
      `insert into tenant.inbox_lead_assessments (tenant_id, lead_id, type_id)
       values ($1::uuid, $2::uuid, $3::uuid) on conflict (tenant_id, lead_id) do nothing`,
      [tx.tenantId, run.leadId, run.binding.typeId],
    );
    return tx.query(
      `update tenant.inbox_lead_assessments
          set writing_seq = assessed_seq + 1, command_id = $4::uuid, pending_values = $5::jsonb,
              pending_base_version = $6, updated_at = now(),
              unconfirmed = jsonb_set(unconfirmed, '{pending}', to_jsonb($7::text[]))
        where tenant_id = $1::uuid and lead_id = $2::uuid and writing_seq is null
          and assessed_seq = $3
        returning lead_id`,
      [
        tx.tenantId,
        run.leadId,
        row.assessedSeq,
        open.commandId,
        JSON.stringify(values),
        baseVersion,
        marks,
      ],
    );
  });
  return stored ? open : null;
}

/** Confirms the write `open`, which made the version `version` of the lead. */
async function confirm(
  run: WriteRun,
  row: AssessmentRow,
  lead: RecordRow,
  open: OpenWrite,
  version: number,
  hash: string | null,
): Promise<void> {
  const { touched, theirs, wrote } = await changesSince(run, row.writtenVersion, lead, version);
  const { statusFieldId, fields } = run.binding;
  const sent = (await asStored(run, open.values)) ?? {};
  await writeChange(run, 'confirm', async (tx) => {
    // Read here and locked: the ingest marks a name, or takes the mark away, beside a run.
    const [now] = await tx.query<{ written_values: StoredValues; unconfirmed: StoredMarks }>(
      `select written_values, unconfirmed from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid and command_id = $3::uuid for update`,
      [tx.tenantId, run.leadId, open.commandId],
    );
    // Another run confirmed the same write.
    if (!now) return [];
    const written = { ...now.written_values };
    for (const fieldId of touched) written[fieldId] = null;
    // As the store keeps them, not as they were sent.
    for (const [fieldId, [, value]] of Object.entries(wrote)) {
      if (!(fieldId in open.values)) continue;
      // A status a member once cleared, filled because the type now asks for one: still the member's.
      if (fieldId === statusFieldId && written[fieldId] === null) continue;
      if (value === null) delete written[fieldId];
      else written[fieldId] = value;
    }
    const marks = new Set(now.unconfirmed.fields);
    for (const fieldId of theirs) marks.delete(fieldId);
    for (const fieldId of Object.keys(open.values)) {
      // Of a field the write left out (`save`) it says nothing; one that had the value already counts.
      const stands = fieldId in sent && sameJson(lead.values[fieldId] ?? null, sent[fieldId]);
      if (!(fieldId in wrote) && !stands) continue;
      // A member set the same value before the write arrived: it is theirs.
      if (!(fieldId in wrote) && theirs.has(fieldId)) continue;
      if (now.unconfirmed.pending?.includes(fieldId)) marks.add(fieldId);
      else marks.delete(fieldId);
    }
    return tx.query(
      `update tenant.inbox_lead_assessments
          set assessed_seq = writing_seq, writing_seq = null, command_id = null,
              pending_values = null, pending_base_version = null, written_values = $4::jsonb,
              written_version = $5, assessment_hash = $6, error_code = null, updated_at = now(),
              assessed_at = greatest(assessed_at, $7::timestamptz),
              unconfirmed = jsonb_build_object('fields', to_jsonb($8::text[]))
        where tenant_id = $1::uuid and lead_id = $2::uuid and command_id = $3::uuid
        returning lead_id`,
      [
        tx.tenantId,
        run.leadId,
        open.commandId,
        JSON.stringify(written),
        version,
        hash,
        open.values[fields.assessedAt] ?? null,
        [...marks],
      ],
    );
  });
}

/** Forgets a write that was not made; with `conflict`, the job runs again a minute later. */
async function dropWrite(
  run: WriteRun,
  open: OpenWrite | null,
  errorCode: 'conflict' | 'refused' | null,
): Promise<void> {
  if (!open && !errorCode) return;
  await writeChange(
    run,
    'drop',
    (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments
            set writing_seq = null, command_id = null, pending_values = null,
                pending_base_version = null, error_code = $4, updated_at = now()
          where tenant_id = $1::uuid and lead_id = $2::uuid
            and command_id is not distinct from $3::uuid
          returning lead_id`,
        [tx.tenantId, run.leadId, open?.commandId ?? null, errorCode],
      ),
    errorCode === 'conflict'
      ? [
          jobEvent(
            INBOX_LEADS_ASSESS_JOB,
            { leadId: run.leadId },
            { runAt: new Date(Date.now() + CONFLICT_AGAIN_MS) },
          ),
        ]
      : [],
  );
}

// ---------- 4: the record ----------

/**
 * Makes the write `open`, or finds that it was made. Answers the version it made, or why there is
 * none. A `refused` value's field is noted in `run.refused`; `again` when one was.
 */
async function save(
  run: WriteRun,
  open: OpenWrite,
  lead: RecordRow | null,
  shut: 'gone' | 'closed' | null,
): Promise<number | 'gone' | 'closed' | 'conflict' | 'refused' | 'again'> {
  if (!lead) return 'gone';
  const { typeId, statusFieldId } = run.binding;
  // The write of a run that was cut off: made already, perhaps with members' edits after it.
  const made = await versionOf(run, open, lead.version);
  if (made !== null) return made;
  if (shut) return shut;
  // A write stored while the contact facts were still allowed goes without them.
  const values = Object.fromEntries(
    Object.entries(open.values).filter(([fieldId]) => !isLeftOut(run, fieldId)),
  ) as ValuesPatch;
  // A status that is no option any more is carried all the same, unchanged.
  const status = values[statusFieldId];
  const store =
    typeof status === 'string' && status === lead.values[statusFieldId]
      ? run.keeping(typeId, statusFieldId, status)
      : run.store;
  try {
    const { version } = await store.update(typeId, run.leadId, {
      expectedVersion: open.baseVersion,
      values,
      commandId: open.commandId,
    });
    // A repeated command answers the record as it is now, which others may have changed since. With no
    // version that bears it, a restore took the write away: nothing was written now either.
    if (version === open.baseVersion + 1) return version;
    return (await versionOf(run, open, version)) ?? 'conflict';
  } catch (error) {
    if (error instanceof NotFoundError) return 'gone';
    if (error instanceof ConflictError) {
      return (await versionOf(run, open, error.current.version)) ?? 'conflict';
    }
    if (!(error instanceof ValidationError)) throw error;
    // An urgency that is no option, an email another lead holds: the other fields are written.
    const named = error.issues.map((issue) => issue.path).filter((path) => path in values);
    // The lead's own status is refused too: there is no write that would notice another one.
    if (named.includes(statusFieldId) && run.refused.has(statusFieldId)) return 'refused';
    for (const fieldId of named) run.refused.add(fieldId);
    return named.length > 0 ? 'again' : 'refused';
  }
}

/**
 * The version the write `open` made, among those after its base up to `latest`; null: none. The store
 * merges a save over at most `MERGED_VERSIONS_MAX` newer versions, so it is never a later one.
 */
async function versionOf(run: WriteRun, open: OpenWrite, latest: number): Promise<number | null> {
  const until = Math.min(latest, open.baseVersion + MERGED_VERSIONS_MAX + 1);
  for (let version = open.baseVersion + 1; version <= until; version++) {
    const by = await commandIdOf(run.db, run.binding.typeId, run.leadId, version);
    if (by === open.commandId) return version;
  }
  return null;
}

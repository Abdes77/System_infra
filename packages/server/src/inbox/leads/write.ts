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
// A run that finds a stored write finishes that one first, so a retry writes once.
//
// `written_values` holds, by field id, what the inbox wrote last. `null` marks a field a member (or
// staff) set or cleared: it is theirs from then on, also when it is empty. A field that is not there
// was never written, or was emptied by the inbox itself. The marks are made at step 5 from every
// history entry since `written_version`, so no edit falls between two assessments.
import { createHash } from 'node:crypto';
import {
  type Actor,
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
  HISTORY_LIMIT_MAX,
  type HistoryEntry,
  NotFoundError,
  type RecordRow,
  type SchemaView,
  type ValuesPatch,
} from '@erp/records';
import { publishedSchema } from '../binding.ts';
import { type InboxRecords, InboxTypeNotBoundError } from '../records.ts';
import { inboxText } from '../text.ts';
import type { LeadBinding } from './binding.ts';
import type { LeadAssessment } from './contract.ts';
import { INBOX_LEADS_ASSESS_JOB } from './match.ts';
import { isEmpty, same } from './merge.ts';

/** How often a write that met another change of the same field is worked out again. */
export const CONFLICT_RERUNS = 3;
/** When a lead whose write met a conflict every time is assessed again. */
export const CONFLICT_AGAIN_MS = 60_000;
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
  /** Who the audit rows name; default the system. */
  actor?: Actor;
  /** The clock of `assessedAt`; default the real time. */
  now?: () => Date;
  /** The record types of the tenant; default its published configuration. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/**
 * `written`: the assessment is on the record. `gone`, `closed`: the lead does not exist, or is won,
 * lost or merged; nothing was written. `conflict`: the lead changed under every attempt; the job is
 * queued again. `refused`: the record type refuses the write (a rule of the tenant).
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
  writtenVersion: number | null;
  open: OpenWrite | null;
}

const NO_ROW: AssessmentRow = { assessedSeq: 0, written: {}, writtenVersion: null, open: null };

interface WriteRun {
  db: TenantDb;
  store: InboxRecords['store'];
  binding: LeadBinding;
  leadId: string;
  actor: Actor;
  /** The values of the contact facts may not be written. */
  withoutContact: boolean;
  /** The fields the store refused a value of; they are left out. */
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
  // The store also serves conversations and messages: this writes the bound lead type only.
  if (records.bindings.lead.typeId !== binding.typeId) {
    throw new InboxTypeNotBoundError(binding.typeId);
  }
  const run: WriteRun = {
    db,
    store: records.store,
    binding,
    leadId,
    actor: options.actor ?? { userId: null, staffId: null, requestId: 'inbox' },
    withoutContact: !options.contactFacts,
    refused: new Set(),
    schema: () => (options.schemaOf ?? publishedSchema)(db.tenantId),
  };
  const wanted = valuesOf(binding, assessment, (options.now ?? (() => new Date()))());
  const hash = createHash('sha256').update(JSON.stringify(assessment)).digest('hex');
  let conflicts = 0;
  /** The write of an earlier run that this one finished. */
  let finished: { version: number; values: StoredValues } | null = null;

  for (;;) {
    // The row before the lead: a write confirmed in between is seen by `storeWrite`, not missed.
    const row = await readRow(run);
    const lead = await run.store.get(binding.typeId, leadId);
    const shut = !lead ? 'gone' : isShut(binding, lead) ? 'closed' : null;
    let open = row.open;
    if (!open) {
      if (!lead || shut) return { state: shut ?? 'gone' };
      const values = await valuesFor(run, row, lead, wanted, assessment.status);
      await writeHooks.afterStep?.('read', leadId);
      if (finished && !addsTo(values, finished.values, lead, binding.fields.assessedAt)) {
        // The write that was finished was this assessment's own.
        await writeChange(run, 'confirm', (tx) =>
          tx.query(
            `update tenant.inbox_lead_assessments set assessment_hash = $3, updated_at = now()
              where tenant_id = $1::uuid and lead_id = $2::uuid and writing_seq is null`,
            [tx.tenantId, leadId, hash],
          ),
        );
        return { state: 'written', version: finished.version };
      }
      open = await storeWrite(run, row, lead.version, values);
      if (open) await writeHooks.afterStep?.('stored', leadId);
    }
    const saved = open ? await save(run, open, lead, shut) : 'conflict';
    if (open && lead && typeof saved === 'number') {
      await writeHooks.afterStep?.('saved', leadId);
      await confirm(run, row, lead, open, saved, row.open ? null : hash);
      if (!row.open) return { state: 'written', version: saved };
      finished = { version: saved, values: open.values };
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

// ---------- 1, 2: what may be written ----------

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
  if (run.refused.has(fieldId)) return true;
  return run.withoutContact && CONTACT_FACTS.some((key) => run.binding.fields[key] === fieldId);
}

/**
 * The values of the write: of `wanted`, the fields that are the inbox's to write. The status is
 * always among them, as it is when the assessment does not set it: so a lead that is won, lost or
 * merged before the write arrives is a conflict in the store, never written over.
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
    if (fieldId in row.written) return same(current, row.written[fieldId]);
    // Not written and not touched since the lead was created: the status it began with.
    return fieldId === statusFieldId;
  };
  const values: StoredValues = {};
  for (const [fieldId, value] of Object.entries(wanted)) {
    if (!isLeftOut(run, fieldId) && isOurs(fieldId)) values[fieldId] = value;
  }
  if (!isLeftOut(run, statusFieldId)) {
    const option = status === 'qualified' ? options.qualified : options.notAFit;
    values[statusFieldId] =
      status && isOurs(statusFieldId) ? option : (lead.values[statusFieldId] ?? null);
  }
  return values;
}

/** Whether `values` would change more than the time, beyond what `before` already wrote. */
function addsTo(
  values: StoredValues,
  before: StoredValues,
  lead: RecordRow,
  assessedAt: string,
): boolean {
  return Object.entries(values).some(
    ([fieldId, value]) =>
      fieldId !== assessedAt &&
      !same(before[fieldId] ?? null, value) &&
      !same(lead.values[fieldId] ?? null, value),
  );
}

/**
 * The history of the lead after the version `since` (null: from its creation), up to the inbox's own
 * write at version `own`. `touched`: the fields that are not the inbox's to write any more, because a
 * member or staff set or cleared them; for the status, whoever changed it, or gave another one than
 * the default when the lead was created. `wrote`: what the version `own` changed.
 */
async function changesSince(
  run: WriteRun,
  since: number | null,
  lead: RecordRow,
  own = Number.POSITIVE_INFINITY,
): Promise<{ touched: Set<string>; wrote: FieldChanges }> {
  const { typeId, statusFieldId } = run.binding;
  const mapped = new Set([...Object.values(run.binding.fields), statusFieldId]);
  const touched = new Set<string>();
  let wrote: FieldChanges = {};
  let created = since !== null;
  const note = async (entry: HistoryEntry) => {
    if (entry.version === own) wrote = entry.changes;
    if (entry.version >= own) return;
    const isCreate = entry.action === 'create';
    created ||= isCreate;
    for (const [fieldId, [, value]] of Object.entries(entry.changes)) {
      if (!mapped.has(fieldId)) continue;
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
        if (since !== null && entry.version <= since) return { touched, wrote };
        await note(entry);
      }
    } while (cursor);
  } catch (error) {
    // The lead was deleted since it was read; the next step finds it gone.
    if (!(error instanceof NotFoundError)) throw error;
  }
  // A lead from before the history existed: nobody can say who gave its status.
  if (!created && !isEmpty(lead.values[statusFieldId])) touched.add(statusFieldId);
  return { touched, wrote };
}

/** Whether `value` is the default a new record gets in the choice field `fieldId`. */
async function isDefault(run: WriteRun, fieldId: string, value: unknown): Promise<boolean> {
  const type = (await run.schema()).types.find((t) => t.id === run.binding.typeId);
  const formula = type?.fields.find((f) => f.id === fieldId)?.defaultValue?.formula;
  return formula?.trim() === JSON.stringify(value);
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
    }>(
      `select assessed_seq, command_id, pending_values, pending_base_version, written_values,
              written_version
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

/** One change of the lead's assessment row. The audit row and the event name the lead only. */
async function writeChange(
  run: WriteRun,
  step: 'store' | 'confirm' | 'drop',
  apply: (tx: TenantWriteTx) => Promise<unknown[]>,
  also: OutboxEvent[] = [],
): Promise<boolean> {
  return commitChange(run.db, {
    actor: run.actor,
    action: 'inbox.leads.assess',
    object: { kind: 'inbox_lead_assessment', id: run.leadId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => (await apply(tx)).length > 0,
    audit: () => ({ step }),
    events: () => [
      { topic: 'inbox.leads.assessment', payload: { leadId: run.leadId, step } },
      ...also,
    ],
  });
}

/** Stores the write before it is made; null when another run stored or confirmed one since `row`. */
async function storeWrite(
  run: WriteRun,
  row: AssessmentRow,
  baseVersion: number,
  values: StoredValues,
): Promise<OpenWrite | null> {
  const open = { commandId: newId(), baseVersion, values };
  const stored = await writeChange(run, 'store', async (tx) => {
    await tx.query(
      `insert into tenant.inbox_lead_assessments (tenant_id, lead_id, type_id)
       values ($1::uuid, $2::uuid, $3::uuid) on conflict (tenant_id, lead_id) do nothing`,
      [tx.tenantId, run.leadId, run.binding.typeId],
    );
    return tx.query(
      `update tenant.inbox_lead_assessments
          set writing_seq = assessed_seq + 1, command_id = $4::uuid, pending_values = $5::jsonb,
              pending_base_version = $6, updated_at = now()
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
  const { touched, wrote } = await changesSince(run, row.writtenVersion, lead, version);
  const written = { ...row.written };
  for (const fieldId of touched) written[fieldId] = null;
  // As the store keeps them (an email in lower case), not as they were sent.
  for (const [fieldId, [, value]] of Object.entries(wrote)) {
    if (!(fieldId in open.values)) continue;
    if (value === null) delete written[fieldId];
    else written[fieldId] = value;
  }
  // No row: another run confirmed the same write.
  await writeChange(run, 'confirm', (tx) =>
    tx.query(
      `update tenant.inbox_lead_assessments
          set assessed_seq = writing_seq, writing_seq = null, command_id = null,
              pending_values = null, pending_base_version = null, written_values = $4::jsonb,
              written_version = $5, assessment_hash = $6, error_code = null, updated_at = now()
        where tenant_id = $1::uuid and lead_id = $2::uuid and command_id = $3::uuid
        returning lead_id`,
      [tx.tenantId, run.leadId, open.commandId, JSON.stringify(written), version, hash],
    ),
  );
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
  const { typeId } = run.binding;
  // The write of a run that was cut off: made already, perhaps with members' edits after it.
  const made = await versionOf(run, open, lead.version);
  if (made !== null) return made;
  if (shut) return shut;
  // A write stored while the contact facts were still allowed goes without them.
  const values = Object.fromEntries(
    Object.entries(open.values).filter(([fieldId]) => !isLeftOut(run, fieldId)),
  ) as ValuesPatch;
  try {
    const { version } = await run.store.update(typeId, run.leadId, {
      expectedVersion: open.baseVersion,
      values,
      commandId: open.commandId,
    });
    // A repeated command answers the record as it is now, which others may have changed since.
    if (version === open.baseVersion + 1) return version;
    return (await versionOf(run, open, version)) ?? version;
  } catch (error) {
    if (error instanceof NotFoundError) return 'gone';
    if (error instanceof ConflictError) {
      return (await versionOf(run, open, error.current.version)) ?? 'conflict';
    }
    if (!(error instanceof ValidationError)) throw error;
    // An urgency that is no option, an email another lead holds: the other fields are written.
    const named = error.issues.map((issue) => issue.path).filter((path) => path in values);
    for (const fieldId of named) run.refused.add(fieldId);
    return named.length > 0 ? 'again' : 'refused';
  }
}

/** The version the write `open` made, among those after its base up to `latest`; null: none. */
async function versionOf(run: WriteRun, open: OpenWrite, latest: number): Promise<number | null> {
  const until = Math.min(latest, open.baseVersion + MERGED_VERSIONS_MAX + 1);
  for (let version = open.baseVersion + 1; version <= until; version++) {
    const by = await commandIdOf(run.db, run.binding.typeId, run.leadId, version);
    if (by === open.commandId) return version;
  }
  return null;
}

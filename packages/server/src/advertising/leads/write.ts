// One receipt becomes one record (Q41.1627, Q41.1628): claim, find, fix, write, finish, each with its
// own transaction. A run can be killed, doubled or overtaken between any two of them, so:
// - the ids are written into the receipt before anything is made, and every run uses those that stand;
// - the record is written under the command id of the receipt. The store does a command once, so a
//   look at that command (`release`) says whether the record was ever made, also when nobody can read
//   it any more, and takes the command away from a run that is late;
// - what a transaction writes about a record holds only while the receipt still names that record.
// No value of a lead leaves this file but into the record and the sealed box.
import { createHash } from 'node:crypto';
import { toSchemaView } from '@erp/config';
import {
  type Actor,
  COMMAND_LOG_DAYS,
  claimCommand,
  commitChange,
  ForbiddenError,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
  TransactionTimeoutError,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isTimeZone } from '@erp/money';
import {
  ConflictError,
  commandIdOf,
  NotFoundError,
  QueryLimitError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
} from '@erp/records';
import { normalizeValue } from '@erp/records/model';
import { staleKeysByKeys, withoutGoneOptionalByKeys } from '../../binding/by-keys.ts';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';
import { writeOrigin } from '../../origins/store.ts';
import { RunFailure } from '../../workflows/errors.ts';
import { principalOf, publishedConfig } from '../../workflows/principal.ts';
import {
  LEAD_OPTIONAL_KEYS,
  LEAD_REQUIRED_KEYS,
  LEAD_SPEC,
  type LeadBinding,
  type LeadFieldKey,
  leadRoleFits,
  leadStore,
  sourceOption,
} from './binding.ts';
import { type MappedLead, mapLead } from './map-fields.ts';
import {
  type LeadField,
  type LeadReceipt,
  lockReceipt,
  openLead,
  readReceipt,
  sealLead,
} from './receipts.ts';

/** Who writes and how a lead is read; the caller loads it at every run. */
export interface LeadContext {
  binding: LeadBinding;
  roleId: string;
  /** The country national phone numbers are read with; null: only numbers with `+` or `00`. */
  country: string | null;
  /** The name of a lead without a name, an e-mail address and a phone number. */
  unnamed: string;
  /** The zone of the account, for the day the lead is counted on; null: UTC. */
  timeZone: string | null;
}

export type WaitReason = 'unbound' | 'role' | 'billing' | 'required';

export type WriteOutcome =
  /** `recordId` null: the record was made and then deleted by somebody, and stays deleted. */
  | { outcome: 'done'; typeId: string; recordId: string | null }
  /** Somebody else is at it: the same call again after this time. */
  | { outcome: 'again'; afterMs: number }
  | { outcome: 'waiting'; reason: string; code: string | null }
  /** No such receipt in this tenant, or it is at its end. */
  | { outcome: 'skipped' };

export type WriteStep = 'claim' | 'find' | 'fix' | 'write' | 'finish';

/** The test seam: called around each step that runs. A throw is a stop at that place. */
export interface WriteSeams {
  before?(step: WriteStep): Promise<void>;
  after?(step: WriteStep): Promise<void>;
}

/** What went wrong, without its message: a database error can repeat a value of the lead. */
export class LeadWriteError extends Error {
  readonly code = 'lead_write_failed';
  constructor(readonly what: string) {
    super(`the lead could not be written: ${what}`);
    this.name = 'LeadWriteError';
  }
}

/** The lead role is no person: whose name stands behind every write here. */
const NOBODY: Actor = { userId: null, staffId: null, requestId: 'ads_lead' };
const AGAIN: WriteOutcome = { outcome: 'again', afterMs: 5_000 };
const SKIPPED: WriteOutcome = { outcome: 'skipped' };
/** For so long one receipt keeps another of the same person waiting; then it counts as hanging. */
const HANGS_AFTER = `interval '10 minutes'`;
const CONFLICT_TRIES = 3;
/** How often one run begins again at "find" before it leaves the rest to its repeat. */
const TURNS = 5;
/** The name of a click id in an origin, as the platforms add it to a landing address. */
const CLICK_ID_NAMES: ReadonlyMap<string, string> = new Map([
  ['google', 'gclid'],
  ['meta', 'fbclid'],
  ['microsoft', 'msclkid'],
  ['tiktok', 'ttclid'],
  ['linkedin', 'li_fat_id'],
]);

// ---------- what the person answered ----------

type Member = Exclude<LeadFieldKey, 'source'>;

interface Lead {
  /** What the answers say; `name` only when the person gave one. */
  values: Partial<Record<Member, string>>;
  /** Every answer with the member it fills; null: it fills none. */
  answers: (LeadField & { member: Member | null })[];
}

const valuesOf = (mapped: MappedLead): [Exclude<Member, 'name'>, string | null][] => [
  ['email', mapped.email],
  ['phone', mapped.phone],
  ['postal_code', mapped.postalCode],
  ['city', mapped.city],
  ['message', mapped.message],
];

function readLead(tenantId: string, receipt: LeadReceipt, ctx: LeadContext): Lead {
  if (!receipt.fieldsBox) throw new SecretsUnavailableError('the receipt has no box');
  const { fields } = openLead(tenantId, receipt.id, receipt.fieldsBox);
  const mapped = mapLead(receipt.platform, fields, ctx);
  const left = [...mapped.left];
  const answers = fields
    .filter((field) => field.value !== '')
    .map((field) => {
      const at = left.findIndex((l) => l.name === field.name && l.value === field.value);
      if (at >= 0) left.splice(at, 1);
      if (at >= 0) return { ...field, member: null };
      // An answer that was used fills the same member when it stands alone.
      const [alone] = valuesOf(mapLead(receipt.platform, [field], ctx)).filter(([, v]) => v);
      return { ...field, member: alone?.[0] ?? ('name' as const) };
    });
  const values: Lead['values'] = {};
  if (answers.some((answer) => answer.member === 'name')) values.name = mapped.name;
  for (const [member, value] of valuesOf(mapped)) if (value !== null) values[member] = value;
  return { values, answers };
}

/** What the record is found by: the address, and the number only of a lead without one. */
function searchKey({ values }: Lead): { member: 'email' | 'phone'; value: string } | null {
  const email = values.email === undefined ? null : normalizeEmailKey(values.email);
  if (email !== null) return { member: 'email', value: email };
  return values.phone === undefined ? null : { member: 'phone', value: values.phone };
}

/** SHA-256 per address and number, in one order for every run: two never wait for each other. */
function personKeys(tenantId: string, { values }: Lead): string[] {
  const email = values.email === undefined ? null : normalizeEmailKey(values.email);
  return [['email', email] as const, ['phone', values.phone ?? null] as const]
    .filter(([, value]) => value !== null)
    .map(([kind, value]) =>
      createHash('sha256').update(`${tenantId}\n${kind}\n${value}`).digest('hex'),
    )
    .sort();
}

// ---------- the changes of a receipt ----------

/** Ends a change that must write nothing, its audit row included, with what was found instead. */
class Nothing extends Error {
  constructor(readonly found: unknown) {
    super('nothing to write');
  }
}

/** One change of a receipt. Its audit row and its event hold ids, codes and nothing else. */
async function change<T>(
  db: TenantDb,
  actor: Actor,
  receiptId: string,
  step: 'writing' | 'fixed' | 'released' | 'waiting' | 'ended' | 'received',
  apply: (tx: TenantWriteTx) => Promise<T>,
  said: JsonObject = {},
): Promise<T> {
  try {
    return await commitChange<T>(db, {
      actor,
      action: `advertising.lead.${step}`,
      object: { kind: 'ads_lead_receipt', id: receiptId },
      // A receipt belongs to a job of the tenant, not to a person: there is no right to ask for.
      authorize: async () => {},
      validate: async () => {},
      apply,
      audit: () => said,
      events: () => [{ topic: `advertising.lead.${step}`, payload: { receiptId, ...said } }],
    });
  } catch (error) {
    if (error instanceof Nothing) return error.found as T;
    throw error;
  }
}

const isOpen = (receipt: LeadReceipt | null): receipt is LeadReceipt =>
  receipt !== null && ['new', 'waiting', 'writing'].includes(receipt.state);

/** The record a receipt names. */
interface Target {
  typeId: string;
  recordId: string;
  commandId: string;
  /** It was there before this lead. */
  matched: boolean;
}

const targetOf = (receipt: LeadReceipt): Target | null =>
  receipt.recordId === null
    ? null
    : {
        typeId: receipt.typeId as string,
        recordId: receipt.recordId,
        commandId: receipt.commandId as string,
        matched: receipt.matched === true,
      };

/**
 * Whether the record was written under the command id of the receipt. Asking takes the command, as the
 * record store does it (records.md 6.14): when it was not written, no run that is late and still has
 * these ids writes anything with them any more, and one that is writing just now is waited for.
 */
async function wasWritten(tx: TenantWriteTx, target: Target): Promise<boolean> {
  const { typeId, recordId, commandId, matched } = target;
  // The log forgets a command after some days; a record that was made has its first version for ever,
  // also when it was deleted.
  const here = {
    tenantId: tx.tenantId,
    read: <T>(fn: (tx: TenantWriteTx) => Promise<T>) => fn(tx),
  };
  if (!matched && (await commandIdOf(here, typeId, recordId, 1)) !== null) return true;
  const command = await claimCommand(tx, {
    commandId,
    actor: NOBODY,
    action: matched ? 'record.update' : 'record.create',
    object: matched ? { kind: 'record', id: recordId } : { kind: 'type', id: typeId },
  });
  return command.replay && command.result !== null;
}

/** Of a record that was there before, a command older than the store keeps them says nothing. */
async function surelyNotWritten(tx: TenantWriteTx, target: Target): Promise<boolean> {
  if (!target.matched) return !(await wasWritten(tx, target));
  // `newId` begins with the 48 bits of its milliseconds.
  const ms = Number.parseInt(target.commandId.replace('-', '').slice(0, 12), 16);
  const [command] = await tx.query<{ kept: boolean }>(
    `select to_timestamp($1::float8 / 1000) > now() - make_interval(days => $2::int) as kept`,
    [ms, COMMAND_LOG_DAYS - 1],
  );
  return command?.kept === true && !(await wasWritten(tx, target));
}

const CLEARED = ', record_id = null, command_id = null, matched = null';
const CODE = /^[a-z][a-z0-9_]{0,59}$/;

/**
 * Lets an open receipt wait. Its answers stay, and the record it names when that was written for it.
 * Else it names none any more: it can wait for weeks, an old record that was found can be deleted
 * meanwhile or be gone already, and a receipt that names a record never expires. False when there is none in
 * this tenant or it is at its end. A receipt that waits for the same already is not written again, so
 * `updated_at` says since when.
 */
export function parkReceipt(
  db: TenantDb,
  actor: Actor,
  input: { receiptId: string; reason: WaitReason; code: string | null; now: string },
): Promise<boolean> {
  const { receiptId, reason, now } = input;
  const code = input.code !== null && CODE.test(input.code) ? input.code : null;
  return change(
    db,
    actor,
    receiptId,
    'waiting',
    async (tx) => {
      const receipt = await lockReceipt(tx, receiptId);
      if (!isOpen(receipt)) throw new Nothing(false);
      const { state, waitReason, errorCode } = receipt;
      if (state === 'waiting' && waitReason === reason && errorCode === code) {
        throw new Nothing(true);
      }
      const target = targetOf(receipt);
      const clears = target !== null && (await surelyNotWritten(tx, target));
      await tx.query(
        `update tenant.ads_lead_receipts
            set state = 'waiting', wait_reason = $3, error_code = $4, person_keys = null,
                updated_at = $5::timestamptz${clears ? CLEARED : ''}
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, receiptId, reason, code, now],
      );
      return true;
    },
    { reason, code },
  );
}

/** What stays the same in one run. */
interface Run {
  db: TenantDb;
  actor: Actor;
  receiptId: string;
  ctx: LeadContext;
  now: string;
  platform: string;
  /** Our id of the account that read the lead. */
  accountId: string;
  lead: Lead;
}

/** The end of a run whose receipt is no longer being written. */
function endedBy(receipt: LeadReceipt | null): WriteOutcome {
  if (receipt?.state === 'waiting') {
    return { outcome: 'waiting', reason: receipt.waitReason ?? '', code: receipt.errorCode };
  }
  return receipt?.state === 'new' ? AGAIN : SKIPPED;
}

/** The receipt, locked, when it is being written and still names `target`; else nothing is written. */
async function own(tx: TenantWriteTx, run: Run, target: Target): Promise<LeadReceipt> {
  const receipt = await lockReceipt(tx, run.receiptId);
  if (receipt?.state !== 'writing' || receipt.recordId !== target.recordId) {
    throw new Nothing('look');
  }
  return receipt;
}

// ---------- 1: claim ----------

interface Claimed {
  receipt: LeadReceipt;
  lead: Lead;
  target: Target | null;
}

function claim(run: Omit<Run, 'lead' | 'platform' | 'accountId'>): Promise<Claimed | WriteOutcome> {
  const { db, actor, receiptId, ctx, now } = run;
  return change<Claimed | WriteOutcome>(db, actor, receiptId, 'writing', async (tx) => {
    const receipt = await lockReceipt(tx, receiptId);
    if (!isOpen(receipt)) throw new Nothing(SKIPPED);
    const lead = readLead(tx.tenantId, receipt, ctx);
    const keys = personKeys(tx.tenantId, lead);
    for (const key of keys) {
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`ads_lead:${key}`]);
    }
    const [seen] = await tx.query<{ busy: boolean; paused: boolean }>(
      `select r.state <> 'writing' or r.updated_at <= $4::timestamptz - ${HANGS_AFTER} as paused,
              exists (select 1 from tenant.ads_lead_receipts o
                       where o.tenant_id = r.tenant_id and o.id <> r.id and o.state = 'writing'
                         and o.updated_at > $4::timestamptz - ${HANGS_AFTER}
                         and o.person_keys && array(select jsonb_array_elements_text($3::jsonb)))
                as busy
         from tenant.ads_lead_receipts r
        where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [tx.tenantId, receiptId, JSON.stringify(keys), now],
    );
    if (seen?.busy) throw new Nothing(AGAIN);
    const stands = targetOf(receipt);
    // While this receipt waited or hung, another one can have made a record of the same person. The
    // ids go in this very change: after it nothing says any more that there was a pause.
    const clears =
      seen?.paused === true &&
      stands !== null &&
      !stands.matched &&
      (await surelyNotWritten(tx, stands));
    await tx.query(
      `update tenant.ads_lead_receipts
          set state = 'writing', wait_reason = null, error_code = null,
              person_keys = array(select jsonb_array_elements_text($3::jsonb)),
              attempts = least(attempts + 1, 32767), updated_at = $4::timestamptz${clears ? CLEARED : ''}
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, receiptId, JSON.stringify(keys), now],
    );
    return { receipt, lead, target: clears ? null : stands };
  });
}

// ---------- the rights, as they are now ----------

interface Access {
  /** The store of one record type: the bound one, or the one an earlier run used. */
  storeOf(typeId: string): RecordStore;
  schema: SchemaView;
  binding: LeadBinding;
  /** Whether the role reads every record of the type, so that "not there" means "not there". */
  readsAll(typeId: string): boolean;
}

interface Refused {
  reason: WaitReason;
  code: string;
}

/**
 * The store of the lead role, when binding and role fit the published configuration. The store is
 * of the very version that was judged: another one could have a condition in its `read`, and the
 * record of this lead would look deleted. Null: the configuration changes all the time.
 */
async function openAccess(run: Run): Promise<Access | Refused | null> {
  const { db, ctx } = run;
  for (let tries = 0; tries < 3; tries++) {
    const before = await publishedConfig(db.tenantId);
    const schema = before ? toSchemaView(before.effective) : { types: [] };
    const stored = { lead: { typeId: ctx.binding.typeId, fields: { ...ctx.binding.fields } } };
    if (!before || staleKeysByKeys(LEAD_SPEC, stored, schema).length > 0) {
      return { reason: 'unbound', code: 'leads_binding_stale' };
    }
    const binding = withoutGoneOptionalByKeys(LEAD_SPEC, stored, schema).lead as LeadBinding;
    const fit = leadRoleFits(before.effective, ctx.roleId, binding);
    if (!fit.ok) return { reason: 'role', code: fit.code };
    let principal: Awaited<ReturnType<typeof principalOf>>;
    try {
      const role = { kind: 'role', userId: null, roleId: ctx.roleId } as const;
      principal = await principalOf(db, role, run.actor.requestId);
    } catch (error) {
      if (error instanceof RunFailure) return { reason: 'role', code: error.code };
      throw error;
    }
    if ((await publishedConfig(db.tenantId))?.version !== before.version) continue;
    const { store, policy } = principal;
    return {
      storeOf: (typeId) => leadStore(store, { ...binding, typeId }),
      schema,
      binding,
      readsAll: (typeId) => {
        const read = policy.types[typeId]?.read;
        return read?.allow === true && read.when === undefined && read.via === undefined;
      },
    };
  }
  return null;
}

// ---------- 2: find, 3: fix ----------

/** The one record of this person; null: none, more than one, or it could not be asked. */
async function find(run: Run, { binding, storeOf }: Access): Promise<string | null> {
  const key = searchKey(run.lead);
  if (!key) return null;
  const { typeId } = binding;
  const left = { field: binding.fields[key.member] };
  const filter = { v: 1 as const, root: { op: 'eq' as const, left, right: { value: key.value } } };
  try {
    const { rows } = await storeOf(typeId).list({ typeId, filter, limit: 2 });
    return rows.length === 1 ? (rows[0]?.id ?? null) : null;
  } catch (error) {
    if (error instanceof QueryLimitError || error instanceof ValidationError) return null;
    throw error;
  }
}

/** Writes the ids once; answers the ids that stand, whoever wrote them. */
function fix(run: Run, found: string | null): Promise<Target | WriteOutcome> {
  const target: Target = {
    typeId: run.ctx.binding.typeId,
    recordId: found ?? newId(),
    commandId: newId(),
    matched: found !== null,
  };
  return change<Target | WriteOutcome>(run.db, run.actor, run.receiptId, 'fixed', async (tx) => {
    const receipt = await lockReceipt(tx, run.receiptId);
    if (receipt?.state !== 'writing') throw new Nothing(endedBy(receipt));
    const stands = targetOf(receipt);
    if (stands) throw new Nothing(stands);
    await tx.query(
      `update tenant.ads_lead_receipts
          set type_id = $3::uuid, record_id = $4::uuid, command_id = $5::uuid, matched = $6,
              updated_at = $7::timestamptz
        where tenant_id = $1::uuid and id = $2::uuid`,
      [
        tx.tenantId,
        run.receiptId,
        target.typeId,
        target.recordId,
        target.commandId,
        target.matched,
        run.now,
      ],
    );
    return target;
  });
}

/**
 * Clears the ids, so that the run begins again at "find". With `unlessMade` only while the record was
 * not written under this command id; false: it was written, and nothing was changed.
 */
function release(run: Run, target: Target, { unlessMade }: { unlessMade: boolean }) {
  return change<boolean | 'look'>(run.db, run.actor, run.receiptId, 'released', async (tx) => {
    await own(tx, run, target);
    if (unlessMade && !(await surelyNotWritten(tx, target))) throw new Nothing(false);
    // Also when it was written: no run that is late writes with these ids any more.
    if (!unlessMade) await wasWritten(tx, target);
    await tx.query(
      `update tenant.ads_lead_receipts
          set updated_at = $3::timestamptz${CLEARED}
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, run.receiptId, run.now],
    );
    return true;
  }).then((released) => released !== false);
}

// ---------- 4: write ----------

/**
 * `there`: the record holds what it can. `closed`: it is there and the role may not change it.
 * `unseen`: it was made and the role cannot read it. `gone`: it was deleted. `look`: the ids were
 * cleared. `busy`: somebody else changes the record all the time.
 */
type Written = 'there' | 'closed' | 'unseen' | 'gone' | 'look' | 'busy' | Refused;

/** The bound values by field id. */
function byField(binding: LeadBinding, values: Partial<Record<LeadFieldKey, string>>) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = binding.fields[key as LeadFieldKey];
    if (field !== undefined) out[field] = value;
  }
  return out;
}

/** The sent fields a refusal names. */
const refusedOf = (error: ValidationError, sent: Record<string, string>): string[] =>
  error.issues.map((issue) => issue.path).filter((path) => Object.hasOwn(sent, path));

/** The record was made under this id and deleted since: a deleted record keeps its id. */
const tookDeleted = (error: unknown): boolean =>
  error instanceof NotFoundError ||
  (error instanceof ValidationError &&
    error.issues.some((i) => i.path === 'id' && i.code === 'id_taken'));

/** Creates the record under its fixed id, once more without what was refused. */
async function make(run: Run, access: Access, target: Target): Promise<Written> {
  const { binding, schema } = access;
  const { typeId, recordId: id, commandId } = target;
  const { values } = run.lead;
  const store = access.storeOf(typeId);
  const names = [values.name, values.email, values.phone, run.ctx.unnamed];
  const source = sourceOption(schema, binding) ?? undefined;
  let sent = byField(binding, {
    ...values,
    name: names.find((name) => name !== undefined) as string,
    ...(source === undefined ? {} : { source }),
  });
  for (let tries = 0; ; tries++) {
    try {
      await store.create(typeId, { id, commandId, values: sent });
      return 'there';
    } catch (error) {
      if (await store.get(typeId, id)) return 'there';
      if (tookDeleted(error)) return 'gone';
      if (error instanceof ForbiddenError) return { reason: 'role', code: 'role_cannot_create' };
      if (!(error instanceof ValidationError)) throw error;
      const refused = refusedOf(error, sent);
      if (tries > 0 || refused.length === 0) {
        const { issues } = error;
        const said = issues.find((i) => i.code === 'required') ?? issues[0];
        return { reason: 'required', code: said?.code ?? 'required' };
      }
      const kept = Object.entries(sent).filter(([field]) => !refused.includes(field));
      const { name: nameField } = binding.fields;
      if (refused.includes(nameField)) {
        // A name the record cannot hold is no reason to have no record: it stays in the box.
        const other = names.find((name) => name !== undefined && name !== sent[nameField]);
        if (other !== undefined) kept.push([nameField, other]);
      }
      sent = Object.fromEntries(kept);
    }
  }
}

/** Fills the empty fields of a record that was there before, never a filled one. */
async function fill(run: Run, access: Access, target: Target): Promise<Written> {
  const { typeId, recordId, commandId } = target;
  const store = access.storeOf(typeId);
  let refused: string[] | null = null;
  for (let conflicts = 0; conflicts < CONFLICT_TRIES; ) {
    const record = await store.get(typeId, recordId);
    if (!record) return 'gone';
    const empty = Object.entries(byField(access.binding, run.lead.values)).filter(
      ([field]) => record.values[field] === undefined && !refused?.includes(field),
    );
    if (empty.length === 0) return 'there';
    const values = Object.fromEntries(empty);
    try {
      await store.update(typeId, recordId, { expectedVersion: record.version, commandId, values });
      return 'there';
    } catch (error) {
      if (error instanceof NotFoundError) return 'gone';
      if (error instanceof ForbiddenError) return 'closed';
      if (error instanceof ConflictError) {
        conflicts++;
        continue;
      }
      if (!(error instanceof ValidationError)) throw error;
      const named = refusedOf(error, values);
      // Nothing of it can be written: the box keeps what the record does not have.
      if (refused || named.length === 0) return 'there';
      refused = named;
    }
  }
  return 'busy';
}

/** The binding has another type now than when the ids were fixed. */
async function ofOldType(run: Run, access: Access, target: Target): Promise<Written> {
  const { typeId, recordId } = target;
  const known = access.schema.types.some((type) => type.id === typeId);
  const readable = known && access.readsAll(typeId);
  const record = readable ? await access.storeOf(typeId).get(typeId, recordId) : null;
  // Nobody can see a record of a type that is gone, so the person needs a new one.
  if (!known) await release(run, target, { unlessMade: false });
  if (!known) return 'look';
  if ((target.matched || !record) && (await release(run, target, { unlessMade: true }))) {
    return 'look';
  }
  if (record) return 'there';
  return readable ? 'gone' : 'unseen';
}

async function write(run: Run, access: Access, target: Target): Promise<Written> {
  const { typeId, recordId } = target;
  if (typeId !== access.binding.typeId) return ofOldType(run, access, target);
  if (target.matched) return fill(run, access, target);
  if (await access.storeOf(typeId).get(typeId, recordId)) return 'there';
  return make(run, access, target);
}

// ---------- 5: finish ----------

/** The fields of the record's type: the bound ones, of an old type those with the same keys. */
function fieldsOf(access: Access, typeId: string): Partial<Record<LeadFieldKey, string>> {
  if (typeId === access.binding.typeId) return access.binding.fields;
  const fields = access.schema.types.find((type) => type.id === typeId)?.fields ?? [];
  const out: Partial<Record<LeadFieldKey, string>> = {};
  for (const key of [...LEAD_REQUIRED_KEYS, ...LEAD_OPTIONAL_KEYS]) {
    out[key] = fields.find((field) => field.key === key)?.id;
  }
  return out;
}

/** The answers whose value is not in the record as it is now, whatever was sent to it. */
function notIn(record: RecordRow, lead: Lead, access: Access): LeadField[] {
  const bound = fieldsOf(access, record.typeId);
  const defs = access.schema.types.find((type) => type.id === record.typeId)?.fields ?? [];
  const holds = (member: Member): boolean => {
    const field = defs.find((def) => def.id === bound[member]);
    if (!field) return false;
    const stored = normalizeValue(field, lead.values[member]);
    return stored.ok && stored.value !== null && stored.value === record.values[field.id];
  };
  return lead.answers.filter(({ member }) => member === null || !holds(member));
}

async function finish(
  run: Run,
  access: Access,
  target: Target,
  written: 'there' | 'closed' | 'unseen',
): Promise<WriteOutcome | 'look' | 'gone'> {
  const { typeId, recordId } = target;
  const { lead, now, receiptId, ctx, platform, accountId } = run;
  let left: LeadField[] = lead.answers;
  if (written !== 'unseen') {
    const record = await access.storeOf(typeId).get(typeId, recordId);
    if (!record) return 'gone';
    if (written === 'there') left = notIn(record, lead, access);
  }
  const answers = left.map(({ name, value }) => ({ name, value }));
  const box = answers.length > 0 ? sealLead(run.db.tenantId, receiptId, answers) : null;
  const said = { typeId, recordId };
  return change<WriteOutcome | 'look'>(
    run.db,
    run.actor,
    receiptId,
    'received',
    async (tx) => {
      // The receipt before the record's lock, as `eraseOrigins` takes them.
      const { externalIds, clickId, platformAt, externalLeadId } = await own(tx, run, target);
      const known = Object.entries(externalIds).filter((e): e is [string, string] => e[1] !== null);
      await writeOrigin(tx, {
        ...said,
        source: 'ad_form',
        sourceKey: receiptId,
        at: platformAt,
        landedAt: null,
        platform,
        // Our ids are looked up later (Q41.1605, 5).
        accountId: null,
        campaignId: null,
        adGroupId: null,
        adId: null,
        externalIds: Object.fromEntries(known),
        platformLeadId: externalLeadId,
        clickIds: clickId === null ? {} : { [CLICK_ID_NAMES.get(platform) ?? 'click_id']: clickId },
        utm: {},
        landing: null,
        referrerHost: null,
        country: null,
        consent: 'unknown',
        // A zone that cannot be read must not cost the lead.
        timeZone: ctx.timeZone !== null && isTimeZone(ctx.timeZone) ? ctx.timeZone : null,
      });
      await tx.query(
        `update tenant.ads_lead_receipts
            set state = 'done', done_at = $3::timestamptz, updated_at = $3::timestamptz,
                left_box = $4::jsonb, fields_box = null, person_keys = null, click_id = null
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, receiptId, now, box === null ? null : JSON.stringify(box)],
      );
      return { outcome: 'done', ...said };
    },
    { accountId, platform, ...said },
  );
}

/** The record was made for this lead and then deleted: nothing of the person stays or comes back. */
function endDeleted(run: Run, target: Target): Promise<WriteOutcome | 'look'> {
  const { typeId } = target;
  return change<WriteOutcome | 'look'>(
    run.db,
    run.actor,
    run.receiptId,
    'ended',
    async (tx) => {
      await own(tx, run, target);
      await tx.query(
        `update tenant.ads_lead_receipts
            set state = 'done', done_at = $3::timestamptz, updated_at = $3::timestamptz,
                record_id = null, left_box = null, fields_box = null, person_keys = null,
                click_id = null
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, run.receiptId, run.now],
      );
      return { outcome: 'done', typeId, recordId: null };
    },
    { typeId },
  );
}

// ---------- the run ----------

type Around = <T>(step: WriteStep, work: () => Promise<T>) => Promise<T>;

async function park(run: Run, { reason, code }: Refused): Promise<WriteOutcome> {
  const { db, actor, receiptId, now } = run;
  const parked = await parkReceipt(db, actor, { receiptId, reason, code, now });
  return parked ? { outcome: 'waiting', reason, code } : SKIPPED;
}

/** One way through the steps 2 to 5; `look`: the receipt names another record or none now. */
async function turn(
  run: Run,
  stands: Target | null,
  around: Around,
): Promise<WriteOutcome | 'look'> {
  let target = stands;
  if (!target) {
    const found = await around('find', async () => {
      const access = await openAccess(run);
      return access && 'storeOf' in access ? { id: await find(run, access) } : access;
    });
    if (!found) return AGAIN;
    if ('reason' in found) return park(run, found);
    const fixed = await around('fix', () => fix(run, found.id));
    if ('outcome' in fixed) return fixed;
    target = fixed;
  }
  const named = target;
  const done = await around('write', async () => {
    const access = await openAccess(run);
    if (!access || 'reason' in access) return { access: null, written: access ?? 'busy' } as const;
    return { access, written: await write(run, access, named) } as const;
  });
  if (typeof done.written === 'object') return park(run, done.written);
  if (done.written === 'busy' || !done.access) return AGAIN;
  if (done.written === 'look') return 'look';
  const { access, written } = done;
  return around('finish', async () => {
    const end = written === 'gone' ? 'gone' : await finish(run, access, named, written);
    if (end !== 'gone') return end;
    if (!named.matched) return endDeleted(run, named);
    // An old record that went away does not take the new lead with it.
    await release(run, named, { unlessMade: false });
    return 'look';
  });
}

/** An error that says nothing but the step, its class and its code. */
function bare(error: unknown, step: WriteStep): Error {
  if (
    error instanceof SecretsUnavailableError ||
    error instanceof TransactionTimeoutError ||
    error instanceof LeadWriteError
  ) {
    return error;
  }
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return new LeadWriteError([step, name, code].filter((x) => typeof x === 'string').join(' '));
}

/**
 * Makes one record of a receipt of this tenant, or joins it to the one record of the same person,
 * with its origin. Safe to call again at any time and at the same time; `now` is ISO text in UTC. It
 * raises no alarm: `waiting` answers the code. An error is one to try again after.
 */
export async function writeReceipt(
  db: TenantDb,
  receiptId: string,
  ctx: LeadContext,
  now: string,
  seams: WriteSeams = {},
): Promise<WriteOutcome> {
  let at: WriteStep = 'claim';
  const around: Around = async (step, work) => {
    at = step;
    await seams.before?.(step);
    const result = await work();
    await seams.after?.(step);
    return result;
  };
  const actor: Actor = { ...NOBODY, requestId: `ads_lead:${receiptId}` };
  try {
    const claimed = await around('claim', () => claim({ db, actor, receiptId, ctx, now }));
    if ('outcome' in claimed) return claimed;
    const { lead } = claimed;
    const { platform, accountId } = claimed.receipt;
    const run: Run = { db, actor, receiptId, ctx, now, platform, accountId, lead };
    let { target } = claimed;
    for (let turns = 0; turns < TURNS; turns++) {
      const end = await turn(run, target, around);
      if (end !== 'look') return end;
      const receipt = await db.read((tx) => readReceipt(tx, receiptId));
      if (receipt?.state !== 'writing') return endedBy(receipt);
      target = targetOf(receipt);
    }
    return AGAIN;
  } catch (error) {
    throw bare(error, at);
  }
}

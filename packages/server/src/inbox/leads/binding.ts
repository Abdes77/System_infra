// Where an assessment goes on the tenant's lead type (TINB4S02, QINB.62; docs/design/part-36.md
// D15). The inbox knows an assessment by its own keys (`LEAD_ASSESSMENT_KEYS`); a map held in the
// template (`templates/crm/inbox/lead-map.json`) says which field of the lead type each key is
// written to, which choice field is the status and which of its options mean qualified, not a fit,
// merged and closed. `bindLeads` looks the map's field keys up once on the lead type the inbox is
// bound to, never on a type found by another key, and stores the ids in
// `tenant.inbox_settings.lead_binding`; `readLeadBinding` answers them while they still fit.
//
// The lookup, the type and reference checks, the stale check and the write are those of
// `../../binding/by-keys.ts`: this file hands it the bound lead type with its fields under the
// assessment keys, so an issue names the assessment key (`score`) or the map's own key
// (`statusField`, `qualifiedValue`, `closedValues.0`).
import { KEY_PATTERN } from '@erp/config';
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';
import { enqueueJob } from '@erp/jobs';
import type { FieldTypeKey, SchemaView } from '@erp/records';
import { z } from 'zod';
import {
  type BindingSettings,
  type BindingSpec,
  type FieldRule,
  parseStored,
  readStored,
  resolveByKeys,
  staleKeysByKeys,
  storeBinding,
} from '../../binding/by-keys.ts';
import { type InboxBindings, publishedSchema, readBinding } from '../binding.ts';
import { autoMergeableSql, INBOX_LEADS_MERGE_JOB } from './match.ts';

/** Assessment key → the field type its lead field must have. */
export const LEAD_ASSESSMENT_KEYS = {
  name: 'text',
  email: 'email',
  phone: 'phone',
  address: 'text',
  service: 'text',
  urgency: 'choice',
  budget: 'money',
  score: 'number',
  qualified: 'boolean',
  reasons: 'longText',
  missing: 'longText',
  assessedAt: 'dateTime',
  /** Targets the bound lead type itself. */
  mergedInto: 'reference',
} as const satisfies Record<string, FieldTypeKey>;
export type LeadAssessmentKey = keyof typeof LEAD_ASSESSMENT_KEYS;

/** The keys every map holds; the others may be left out and are then never written. */
export const REQUIRED_LEAD_KEYS = ['score', 'qualified', 'assessedAt', 'mergedInto'] as const;
type RequiredLeadKey = (typeof REQUIRED_LEAD_KEYS)[number];

// ---------- the map ----------

const fieldKey = z.string().regex(KEY_PATTERN);
/** An option of the status field, by its id. */
const optionId = z.string().min(1).max(64);
/** The most options that mean "closed"; with it the stored binding stays under 8,192 bytes. */
const MAX_CLOSED_VALUES = 12;

/**
 * The lead map of a template. No field key and no status option may be named twice: two keys on
 * one field would overwrite each other, and a status that means two things decides nothing.
 */
export const leadMapSchema = z
  .strictObject({
    fields: z.strictObject({
      name: fieldKey.optional(),
      email: fieldKey.optional(),
      phone: fieldKey.optional(),
      address: fieldKey.optional(),
      service: fieldKey.optional(),
      urgency: fieldKey.optional(),
      budget: fieldKey.optional(),
      score: fieldKey,
      qualified: fieldKey,
      reasons: fieldKey.optional(),
      missing: fieldKey.optional(),
      assessedAt: fieldKey,
      mergedInto: fieldKey,
    } satisfies Record<LeadAssessmentKey, z.ZodType>),
    statusField: fieldKey,
    qualifiedValue: optionId,
    notAFitValue: optionId,
    mergedValue: optionId,
    closedValues: z.array(optionId).max(MAX_CLOSED_VALUES),
  })
  .superRefine((map, ctx) => {
    const once = (entries: [string, string | undefined][]) => {
      const seen = new Set<string>();
      for (const [key, value] of entries) {
        if (value === undefined) continue;
        if (seen.has(value)) {
          ctx.addIssue({ code: 'custom', message: 'duplicate', path: key.split('.') });
        }
        seen.add(value);
      }
    };
    once([...Object.entries(map.fields), [STATUS_FIELD, map.statusField]]);
    once(statusValues(map));
  });
export type LeadMap = z.output<typeof leadMapSchema>;

// ---------- the binding ----------

/** The stored binding: field ids of the lead type `typeId` and option ids of its status field. */
export interface LeadBinding {
  typeId: string;
  fields: Record<RequiredLeadKey, string> &
    Partial<Record<Exclude<LeadAssessmentKey, RequiredLeadKey>, string>>;
  statusFieldId: string;
  values: { qualified: string; notAFit: string; merged: string; closed: string[] };
}

export const LEAD_BINDING_CODES = [
  'inbox_not_bound',
  'inbox_leads_field_missing',
  'inbox_leads_field_type',
  'inbox_leads_value_missing',
  'inbox_leads_map_invalid',
  'inbox_leads_binding_stale',
] as const;
export type LeadBindingCode = (typeof LEAD_BINDING_CODES)[number];
/**
 * `key`: an assessment key, a key of the map (`statusField`, `closedValues.1`), `lead` for the
 * lead type itself, or `map` for the whole map.
 */
export interface LeadBindingIssue {
  code: LeadBindingCode;
  key: string;
}

export interface ResolvedLeadBinding {
  /** Null exactly when `issues` is not empty. */
  binding: LeadBinding | null;
  issues: LeadBindingIssue[];
}

export interface LeadBindingState {
  /** The stored binding when it still fits; null when none is stored or it is stale. */
  binding: LeadBinding | null;
  /** The binding as stored, also when stale; null when the tenant has none. */
  stored: LeadBinding | null;
  /** `inbox_leads_binding_stale` per key that no longer fits. */
  issues: LeadBindingIssue[];
}

const LEAD = 'lead';
const STATUS_FIELD = 'statusField';

const LEAD_SETTINGS: BindingSettings = {
  table: 'tenant.inbox_settings',
  column: 'lead_binding',
  action: 'inbox.settings.bindLeads',
  kind: 'inbox_settings',
};

const RULES: ReadonlyMap<string, FieldRule<typeof LEAD>> = new Map([
  ...Object.entries(LEAD_ASSESSMENT_KEYS).map(([key, type]): [string, FieldRule<typeof LEAD>] => [
    key,
    type === 'reference' ? { type, target: LEAD } : { type },
  ]),
  [STATUS_FIELD, { type: 'choice' }],
]);

/** The rules of the assessment keys and the status field that `keys` names. */
function specOf(keys: Iterable<string>): BindingSpec<typeof LEAD, 'inbox_leads'> {
  const wanted = new Set(keys);
  const lead = Object.fromEntries([...RULES].filter(([key]) => wanted.has(key)));
  return { typeKeys: [LEAD], rules: { lead }, prefix: 'inbox_leads' };
}

/** `lead.score` of the shared binding is `score` here; the type itself stays `lead`. */
const ownKey = (key: string): string =>
  key.startsWith(`${LEAD}.`) ? key.slice(LEAD.length + 1) : key;

/**
 * The type `typeId` alone, with the fields an assessment can be written to. A computed field and a
 * numbered one (`autoNumber`) count as missing: the store drops a value sent for them.
 */
function leadTypeOf(schema: SchemaView, typeId: string | undefined) {
  const type = schema.types.find((t) => t.id === typeId);
  return (
    type && { ...type, key: LEAD, fields: type.fields.filter((f) => !f.computed && !f.autoNumber) }
  );
}

/** The status options a map names, each under its key. */
function statusValues(map: {
  qualifiedValue?: unknown;
  notAFitValue?: unknown;
  mergedValue?: unknown;
  closedValues?: unknown;
}): [string, string | undefined][] {
  const id = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return [
    ['qualifiedValue', id(map.qualifiedValue)],
    ['notAFitValue', id(map.notAFitValue)],
    ['mergedValue', id(map.mergedValue)],
    ...(Array.isArray(map.closedValues)
      ? map.closedValues.map((v, i): [string, string | undefined] => [`closedValues.${i}`, id(v)])
      : [['closedValues', undefined] as [string, undefined]]),
  ];
}

/** The keys of `values` that are no option of the status field `fieldId`. */
function goneValues(
  type: NonNullable<ReturnType<typeof leadTypeOf>>,
  fieldId: string,
  values: [string, string | undefined][],
): string[] {
  const options = new Set(type.fields.find((f) => f.id === fieldId)?.options?.map((o) => o.id));
  return values.filter(([, v]) => v === undefined || !options.has(v)).map(([key]) => key);
}

/**
 * Looks the map's field keys up on the inbox's bound lead type (`inbox.lead.typeId`) and checks
 * each field's type, the target of `mergedInto` (that lead type) and that each status value is an
 * option of the status field.
 */
export function resolveLeadBinding(
  map: unknown,
  schema: SchemaView,
  inbox: Pick<InboxBindings, 'lead'> | null,
): ResolvedLeadBinding {
  const refused = (code: LeadBindingCode, keys: Iterable<string>): ResolvedLeadBinding => ({
    binding: null,
    issues: [...new Set(keys)].map((key) => ({ code, key })),
  });
  const parsed = leadMapSchema.safeParse(map);
  if (!parsed.success) {
    return refused(
      'inbox_leads_map_invalid',
      parsed.error.issues.map((i) => i.path.join('.').replace(/^fields\./, '') || 'map'),
    );
  }
  const type = leadTypeOf(schema, inbox?.lead.typeId);
  if (!type) return refused('inbox_not_bound', [LEAD]);

  const { fields: mapped, statusField, ...values } = parsed.data;
  const wanted = Object.entries({ ...mapped, [STATUS_FIELD]: statusField });
  // The lead type with its fields under the assessment keys, as the shared binding reads them.
  const fields = wanted.flatMap(([key, fieldKeyOf]) =>
    type.fields.filter((f) => f.key === fieldKeyOf).map((f) => ({ ...f, key })),
  );
  const resolved = resolveByKeys(specOf(wanted.map(([key]) => key)), {
    types: [{ ...type, fields }],
  });
  const issues: LeadBindingIssue[] = resolved.issues.map((i) => ({
    code: i.code as LeadBindingCode,
    key: ownKey(i.key),
  }));
  const status = fields.find((f) => f.key === STATUS_FIELD && f.type === 'choice');
  if (status) {
    const gone = goneValues(type, status.id, statusValues(values));
    issues.push(...refused('inbox_leads_value_missing', gone).issues);
  }
  if (!resolved.bindings || issues.length > 0) return { binding: null, issues };

  const { [STATUS_FIELD]: statusFieldId, ...ids } = resolved.bindings.lead.fields;
  return {
    binding: {
      typeId: type.id,
      fields: ids as LeadBinding['fields'],
      statusFieldId: statusFieldId as string,
      values: {
        qualified: values.qualifiedValue,
        notAFit: values.notAFitValue,
        merged: values.mergedValue,
        closed: values.closedValues,
      },
    },
    issues: [],
  };
}

/**
 * Binds the lead map to the inbox's lead type in `schema` (the tenant's published schema) and
 * stores the ids in one `commitChange` (audit action `inbox.settings.bindLeads`, ids only).
 * Refused with `ValidationError`, nothing written, when `resolveLeadBinding` has issues: each is
 * `{ path: <key>, code }`. Who may bind is the caller's check. The same change queues the merges
 * that waited for a binding (`queueWaitingMerges`).
 */
export async function bindLeads(
  db: TenantDb,
  actor: Actor,
  schema: SchemaView,
  map: unknown,
): Promise<LeadBinding> {
  const inbox = (await readBinding(db, schema)).bindings;
  const { binding, issues } = resolveLeadBinding(map, schema, inbox);
  return storeBinding(LEAD_SETTINGS, db, actor, {
    value: binding,
    issues,
    detail: ({ typeId, fields, statusFieldId }) => ({
      typeId,
      fields: { ...fields },
      statusFieldId,
    }),
    also: queueWaitingMerges,
  });
}

/** The most waiting merges one bind queues; the sweeper (`../sweep.ts`) queues what is left. */
const WAITING_MERGES_MAX = 1000;

/** Queues `job.inbox.leads.merge` for the suggestions that merge without a member, oldest first. */
async function queueWaitingMerges(tx: TenantWriteTx): Promise<void> {
  const waiting = await tx.query<{ id: string }>(
    `select m.id from tenant.inbox_merge_suggestions m
      where m.tenant_id = $1::uuid and ${autoMergeableSql('m')}
      order by m.created_at, m.id
      limit ${WAITING_MERGES_MAX}`,
    [tx.tenantId],
  );
  for (const { id } of waiting) await enqueueJob(tx, INBOX_LEADS_MERGE_JOB, { suggestionId: id });
}

/**
 * Where the lead binding stores "merged", for a reader that only has to recognize such a lead: the
 * status field and its value. Null without a stored binding of `leadTypeId`. Not checked against the
 * published types: a reader must cope with a field that is gone (or hidden from it), and a binding
 * that is stale at another key still says which leads are merged.
 */
export async function mergedStatusOf(
  db: TenantDb,
  leadTypeId: string,
): Promise<{ fieldId: string; value: string } | null> {
  const stored = (await readStored(LEAD_SETTINGS, db)) as Partial<LeadBinding> | undefined;
  const value = stored?.values?.merged;
  if (stored?.typeId !== leadTypeId || !stored.statusFieldId || !value) return null;
  return { fieldId: stored.statusFieldId, value };
}

/**
 * The stored lead binding, checked against `schema` (default: the tenant's published
 * configuration) and against the inbox's binding. A tenant that bound no leads has `binding` and
 * `stored` null and no issue. Stale at `lead` when the type is gone or is not the one the inbox is
 * bound to now (nor when the inbox's own binding is stale: nothing may be written then), else at
 * each key whose field or status option no longer fits.
 */
export async function readLeadBinding(
  db: TenantDb,
  schema?: SchemaView,
): Promise<LeadBindingState> {
  // `{}`, the column's default, is "none stored"; anything else is read as a binding.
  const raw = ((await readStored(LEAD_SETTINGS, db)) ?? {}) as Partial<LeadBinding>;
  if (Object.keys(raw).length === 0) return { binding: null, stored: null, issues: [] };
  const fields = { ...raw.fields, [STATUS_FIELD]: raw.statusFieldId };
  const spec = specOf([...REQUIRED_LEAD_KEYS, ...Object.keys(fields)]);
  const parsed = parseStored(spec, { [LEAD]: { typeId: raw.typeId, fields } });
  if (!parsed) return { binding: null, stored: null, issues: [] };

  const stored = raw as LeadBinding;
  const stale = (keys: string[]): LeadBindingState => ({
    binding: keys.length === 0 ? stored : null,
    stored,
    issues: keys.map((key) => ({ code: 'inbox_leads_binding_stale', key: ownKey(key) })),
  });
  if (parsed.missing.length > 0) return stale(parsed.missing);

  const view = schema ?? (await publishedSchema(db.tenantId));
  const inbox = (await readBinding(db, view)).bindings;
  const type = leadTypeOf(view, stored.typeId);
  if (!type || inbox?.lead.typeId !== stored.typeId) return stale([LEAD]);
  const gone = staleKeysByKeys(spec, parsed.bindings, { types: [type] });
  if (!gone.includes(`${LEAD}.${STATUS_FIELD}`)) {
    const values = stored.values as Partial<LeadBinding['values']> | undefined;
    gone.push(
      ...goneValues(
        type,
        stored.statusFieldId,
        statusValues({
          qualifiedValue: values?.qualified,
          notAFitValue: values?.notAFit,
          mergedValue: values?.merged,
          closedValues: values?.closed,
        }),
      ),
    );
  }
  return stale(gone);
}

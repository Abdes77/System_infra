// Which record type a lead of an ad platform becomes, which fields it fills and which role writes
// it (autobuild/SPEC.md Q41.1610). The leads know their record type only by the keys below, looked
// up once in the tenant's published configuration (`../../binding/by-keys.ts`, shared with the
// inbox and the schedule); from then on only the ids count. The role is found by rule and never by
// its name, and nothing is guessed: no role that fits is an answer too. Everything here is a pure
// function of a loaded configuration; storing the binding is its caller's.
// A `status` field is not bound (its own default holds), nor is an owner (no person made the record).
import { type EffectiveConfig, rolesOf } from '@erp/config';
import { buildServicePolicy, grantsOf, type RoleDef } from '@erp/permissions';
import type { RecordStore, SchemaView } from '@erp/records';
import type { AccessRule } from '@erp/records/model';
import {
  type BindingIssue,
  type BindingSpec,
  type FieldRule,
  resolveByKeys,
  restrictStore,
} from '../../binding/by-keys.ts';

export const LEAD_REQUIRED_KEYS = ['name', 'email', 'phone'] as const;
export const LEAD_OPTIONAL_KEYS = ['source', 'message', 'city', 'postal_code'] as const;
export type LeadFieldKey =
  | (typeof LEAD_REQUIRED_KEYS)[number]
  | (typeof LEAD_OPTIONAL_KEYS)[number];

/** What `by-keys.ts` binds for the leads; also for reading a stored binding and its stale keys. */
export const LEAD_SPEC: BindingSpec<'lead', 'leads'> = {
  typeKeys: ['lead'],
  rules: {
    lead: {
      name: { type: 'text' },
      email: { type: 'email' },
      phone: { type: 'phone' },
      source: { type: 'choice', optional: true },
      message: { type: 'longText', optional: true },
      city: { type: 'text', optional: true },
      postal_code: { type: 'text', optional: true },
    } satisfies Record<LeadFieldKey, FieldRule<'lead'>>,
  },
  prefix: 'leads',
};

/** The bound type and its field ids: the member `lead` of the `Bindings` that `by-keys.ts` stores. */
export interface LeadBinding {
  typeId: string;
  fields: Record<(typeof LEAD_REQUIRED_KEYS)[number], string> &
    Partial<Record<(typeof LEAD_OPTIONAL_KEYS)[number], string>>;
}

export type ResolvedLeadBinding =
  | { binding: LeadBinding; issues: [] }
  | { binding: null; issues: BindingIssue<'leads'>[] };

/** Finds the lead type and its fields by their keys in `schema`, or names what is missing. */
export function resolveLeadBinding(schema: SchemaView): ResolvedLeadBinding {
  const { bindings, issues } = resolveByKeys(LEAD_SPEC, schema);
  if (!bindings) return { binding: null, issues };
  return { binding: bindings.lead as LeadBinding, issues: [] };
}

const SOURCE_OPTION = 'advertising';

/** The option of the bound source field that says "from an ad"; null when it has none. */
export function sourceOption(schema: SchemaView, binding: LeadBinding): string | null {
  const field = schema.types
    .find((type) => type.id === binding.typeId)
    ?.fields.find((f) => f.id === binding.fields.source);
  if (field?.type !== 'choice') return null;
  return field.options?.some((option) => option.id === SOURCE_OPTION) ? SOURCE_OPTION : null;
}

export type LeadRoleCode = 'role_gone' | 'role_too_wide' | 'role_cannot_create';
export type LeadRoleFit = { ok: true } | { ok: false; code: LeadRoleCode };

/** Allowed for every record: no condition, and not through another record. */
const always = (rule: AccessRule | undefined): boolean =>
  rule?.allow === true && rule.when === undefined && rule.via === undefined;

function roleFits(role: RoleDef, binding: LeadBinding): LeadRoleFit {
  if (Object.values(grantsOf([role])).includes(true)) return { ok: false, code: 'role_too_wide' };
  const policy = buildServicePolicy([role]).types[binding.typeId];
  const closed = new Set([...(policy?.hidden ?? []), ...(policy?.readonly ?? [])]);
  const fits =
    always(policy?.read) &&
    always(policy?.create) &&
    LEAD_REQUIRED_KEYS.every((key) => !closed.has(binding.fields[key]));
  return fits ? { ok: true } : { ok: false, code: 'role_cannot_create' };
}

/**
 * Whether the role may write leads now, by the published `config`. It must hold no grant at all,
 * and as a service (`buildServicePolicy`, no person is acting) read and create every record of the
 * bound type and see and write its required fields. A role that reads only "its own" records does
 * not fit: it would never find what it has just written. Whether the binding itself still fits the
 * configuration is another question (`staleKeysByKeys` with `LEAD_SPEC`).
 */
export function leadRoleFits(
  config: EffectiveConfig,
  roleId: string,
  binding: LeadBinding,
): LeadRoleFit {
  const [role] = rolesOf(config, [roleId]);
  return role ? roleFits(role, binding) : { ok: false, code: 'role_gone' };
}

/** How many record types the role may change, a right with a condition included. */
function changeable(role: RoleDef): number {
  return Object.values(buildServicePolicy([role]).types).filter(
    (policy) => policy.create.allow || policy.update.allow || policy.delete.allow,
  ).length;
}

/**
 * The id of the fitting role that may change the fewest record types, between equals the lowest
 * id; null when no role fits.
 */
export function chooseLeadRole(config: EffectiveConfig, binding: LeadBinding): string | null {
  const roleIds = config.objects.filter((o) => o.kind === 'role').map((o) => o.id);
  let best: { id: string; types: number } | null = null;
  // `rolesOf` answers in the order of the ids, so the first of equals has the lowest.
  for (const role of rolesOf(config, roleIds)) {
    if (!roleFits(role, binding).ok) continue;
    const types = changeable(role);
    if (!best || types < best.types) best = { id: role.id, types };
  }
  return best?.id ?? null;
}

/** The leads' store was asked for a record type that is not the bound one. */
export class LeadTypeNotBoundError extends Error {
  readonly code = 'leads_type_not_bound';
  constructor(readonly typeId: string) {
    super(`the store of the leads serves only its bound record type, not ${typeId}`);
    this.name = 'LeadTypeNotBoundError';
  }
}

/** `store` limited to the bound type, whatever else the role behind it may do. */
export function leadStore(store: RecordStore, binding: LeadBinding): RecordStore {
  return restrictStore(store, [binding.typeId], (typeId) => new LeadTypeNotBoundError(typeId));
}

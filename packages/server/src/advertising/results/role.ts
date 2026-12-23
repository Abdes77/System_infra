// The role results are read as, and the store cut to what a binding names (autobuild/SPEC.md
// Q41.1704). Records are read as a role of the tenant, never as the system: one without any grant
// that may read the three types without a condition and sees every bound field. The configuration can
// change at any time, so `roleFits` is asked again before every run.
import { type EffectiveConfig, rolesOf, toSchemaView } from '@erp/config';
import { buildServicePolicy, grantsOf, type RoleDef } from '@erp/permissions';
import type { RecordStore, SchemaView } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { restrictStore } from '../../binding/by-keys.ts';
import type { LeadShape, ResultBinding } from './binding.ts';

export type RoleIssue = 'role_gone' | 'role_too_wide' | 'role_cannot_read';

/** The sale, the person and the lead type, each once. */
const typeIdsOf = (binding: ResultBinding, lead: LeadShape): string[] => [
  ...new Set([binding.typeId, binding.personTypeId ?? lead.typeId, lead.typeId]),
];

/** Every field the binding and the lead shape name. */
const fieldIdsOf = (binding: ResultBinding, lead: LeadShape): string[] =>
  [
    binding.fieldId,
    binding.qualified?.fieldId ?? null,
    binding.valueFieldId,
    binding.referenceFieldId,
    binding.emailFieldId,
    binding.phoneFieldId,
    lead.emailFieldId,
    lead.phoneFieldId,
  ].filter((id) => id !== null);

/** Any grant, also one this version does not know (`grantsOf` reads only the keys it knows). */
const holdsGrant = (role: RoleDef): boolean =>
  Object.values(grantsOf([role])).includes(true) ||
  Object.values(role.grants ?? {}).some((value) => value !== false && value !== undefined);

/** `roleFits` over the record types of `config`, which `roleFor` reads once for all its roles. */
function fitsIn(
  config: EffectiveConfig,
  schema: SchemaView,
  roleId: string,
  binding: ResultBinding,
  lead: LeadShape,
): { ok: true } | { ok: false; code: RoleIssue } {
  const [role] = rolesOf(config, [roleId]);
  if (role === undefined) return { ok: false, code: 'role_gone' };
  if (holdsGrant(role)) return { ok: false, code: 'role_too_wide' };

  // The policy the run's store is built with, as that store applies it (permissions.md §3.10): it
  // also hides a computed field that reads something the role does not see. So what is judged here
  // is what the run may do; the role's own list of hidden fields alone would say too much.
  const { types } = effectivePolicy(buildServicePolicy([role]), schema);
  const policies = typeIdsOf(binding, lead).map((id) =>
    Object.hasOwn(types, id) ? types[id] : undefined,
  );
  const readsAll = policies.every(
    (policy) =>
      policy?.read.allow === true &&
      policy.read.when === undefined &&
      policy.read.via === undefined,
  );
  const hidden = new Set(policies.flatMap((policy) => policy?.hidden ?? []));
  if (!readsAll || fieldIdsOf(binding, lead).some((id) => hidden.has(id))) {
    return { ok: false, code: 'role_cannot_read' };
  }
  return { ok: true };
}

/** Whether the bound role may be used for a run now. */
export function roleFits(
  config: EffectiveConfig,
  roleId: string,
  binding: ResultBinding,
  lead: LeadShape,
): { ok: true } | { ok: false; code: RoleIssue } {
  return fitsIn(config, toSchemaView(config), roleId, binding, lead);
}

/**
 * The first role that fits, in the order the configuration lists its roles: by `order` (absent
 * counts as 0), then as they stand, which is by id. Null: staff name one.
 */
export function roleFor(
  config: EffectiveConfig,
  binding: ResultBinding,
  lead: LeadShape,
): string | null {
  const schema = toSchemaView(config);
  const roles = config.objects
    .filter((o) => o.kind === 'role')
    .sort((a, b) => (a.body.order ?? 0) - (b.body.order ?? 0));
  return roles.find((role) => fitsIn(config, schema, role.id, binding, lead).ok)?.id ?? null;
}

/** A read of a type the binding does not name; refused before the record store is asked. */
export class ResultTypeNotBoundError extends Error {
  readonly code = 'result_type_not_bound';
  constructor() {
    super('results read only the types of their binding');
    this.name = 'ResultTypeNotBoundError';
  }
}

const refuse = () => new ResultTypeNotBoundError();

/** `methods` on an object without a prototype, frozen: nothing else can be reached from it. */
const only = <T extends object>(methods: T): T =>
  Object.freeze(Object.assign(Object.create(null) as object, methods)) as T;

/** Four methods and no other; `list` only where the caller asks for it. */
export type ResultReader = Pick<RecordStore, 'get' | 'getMany' | 'history'>;

/** `store`, built as the bound role, cut to the sale, the person and the lead type, and to reading. */
export function resultReader(
  store: RecordStore,
  binding: ResultBinding,
  lead: LeadShape,
): ResultReader {
  const cut = restrictStore(store, typeIdsOf(binding, lead), refuse);
  return only<ResultReader>({
    get: (typeId, id) => cut.get(typeId, id),
    getMany: (typeId, ids) => cut.getMany(typeId, ids),
    history: (typeId, id, options) => cut.history(typeId, id, options),
  });
}

/** `list` for the sale type alone, for the pass over all sales. */
export function resultLister(
  store: RecordStore,
  binding: ResultBinding,
): Pick<RecordStore, 'list'> {
  const cut = restrictStore(store, [binding.typeId], refuse);
  return only<Pick<RecordStore, 'list'>>({ list: (query) => cut.list(query) });
}

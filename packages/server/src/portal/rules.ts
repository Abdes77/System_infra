// The rules of a record type at a portal user's write (finding MUST-1 of the review of track T20B). The
// store judges a rule on every record it reads, as the system (records.md §6.8, §6.9), so whether a
// save passes would tell a portal user about a record or a field out of their reach: by trying values
// they could read a name or a limit off the answers. So on the portal a rule that reads other records
// is judged only when its writer reads all of it; else the save is refused with `rule_error`, the same
// whatever the hidden value is. The store then judges the rule as ever, on what the writer reads too.
import { readsAllOf } from '@erp/config/server';
import {
  type Actor,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { type AccessPolicy, createRecordStore, type SchemaView } from '@erp/records';
import { plansOf } from '@erp/records/formula/server';
import { formulaReadsHidden } from '@erp/records/model';
import { idsOf } from './references.ts';

/** A create (`id` undefined) or an update as it was sent, and what its writer sees. */
export interface PortalWrite {
  actor: Actor;
  schema: SchemaView;
  /** The effective policy of the writer. */
  policy: AccessPolicy;
  typeId: string;
  id?: string;
  values: Readonly<Record<string, unknown>>;
}

const SAVEPOINT = 'erp_portal_rule';

/** Reads inside the write's transaction, one at a time, whose settings do not outlast them. */
const readsOn = (tx: TenantWriteTx): TenantDb => ({
  tenantId: tx.tenantId,
  read: async (fn) => {
    await tx.query(`savepoint ${SAVEPOINT}`);
    const result = await fn(tx);
    await tx.query(`rollback to savepoint ${SAVEPOINT}`);
    await tx.query(`release savepoint ${SAVEPOINT}`);
    return result;
  },
});

/**
 * Refuses, with the issue `rule_error` the store gives a rule it cannot evaluate, a write on a type
 * with a rule that takes something its writer does not read: a hidden field, a hidden value the store
 * calculated from other records, records the writer is not known to read all of (`readsAllOf`), or a
 * record at the end of a reference that is out of their reach (or gone). Asked in the transaction of
 * the write, with its record locked. A rule on the record's own fields alone is the store's.
 */
export async function onlyReadableRules(tx: TenantWriteTx, write: PortalWrite): Promise<void> {
  const { actor, schema, policy, typeId, id, values } = write;
  const type = schema.types.find((t) => t.id === typeId);
  if (!type?.rules?.length) return;
  const plans = plansOf(schema);
  const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  const hidden = new Set(entry?.hidden);
  const locked = new Set([...hidden, ...(entry?.readonly ?? [])]);
  const readsHidden = formulaReadsHidden(policy, schema);
  const store = createRecordStore({ db: readsOn(tx), schema, policy, actor, actorOrgUnitId: null });

  /** Whether a computed field is made of other records, itself or through one it reads. */
  const ofOthers = (fieldId: string): boolean => {
    const reads = plans.fields.get(fieldId);
    if (reads === undefined) return false;
    const plan = plans.types.get(reads.typeId)?.computed.get(fieldId)?.plan;
    return (plan?.needs.length ?? 0) > 0 || reads.reads.some(ofOthers);
  };
  /** A record as the writer reads it, asked for once; undefined when they do not. */
  const seen = new Map<string, Promise<Readonly<Record<string, unknown>> | undefined>>();
  const valuesOf = (ofType: string, recordId: string) => {
    const key = `${ofType} ${recordId}`;
    const found = seen.get(key) ?? store.getMany(ofType, [recordId]).then(([row]) => row?.values);
    seen.set(key, found);
    return found;
  };
  /** Whether the writer reads each record on a path that starts at the record as it will be saved. */
  const readsPath = async (path: readonly string[]): Promise<boolean> => {
    const fields = new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)));
    const [first = ''] = path;
    const sent = Object.hasOwn(values, first) && !locked.has(first);
    // A default is a value nobody sent; what it names is not known here.
    if (id === undefined && !sent && fields.get(first)?.defaultValue !== undefined) return false;
    let row = sent ? values : id === undefined ? {} : await valuesOf(typeId, id);
    for (const hop of path) {
      if (row === undefined) return false;
      const [next] = idsOf(row[hop]);
      if (next === undefined) return true;
      const target = fields.get(hop)?.targetTypeId;
      if (target === undefined) return false;
      row = await valuesOf(target, next);
    }
    return row !== undefined;
  };

  const issues: ValidationIssue[] = [];
  for (const { id: ruleId, plan, fieldId } of plans.types.get(typeId)?.rules ?? []) {
    let known = !plan.deps.some((dep) => hidden.has(dep) && ofOthers(dep));
    if (known && plan.needs.length > 0) known = !readsHidden(typeId, 'rule', ruleId);
    for (const need of plan.needs) {
      if (!known) break;
      known =
        readsAllOf(policy, schema, typeId, need) ||
        (need.k === 'via' && (await readsPath(need.path)));
    }
    if (known) continue;
    const path = fieldId === undefined || hidden.has(fieldId) ? '' : fieldId;
    issues.push({ path, code: 'rule_error', ruleId });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

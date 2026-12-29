// The rules of a record type at a portal user's write (finding MUST-1 of the review of track T20B). The
// store judges a rule on every record it reads, as the system (records.md §6.8, §6.9), so whether a
// save passes would tell a portal user about a record or a field out of their reach: by trying values
// they could read a name or a limit off the answers. So on the portal a rule that reads other records
// is judged only when its writer reads all of it; else the save is refused with `rule_error`, the same
// whatever the hidden value is. The store then judges the rule as ever, on what the writer reads too.
//
// The same holds within the record (T20B-F21): with "the price is not below the cost" the writer of the
// price would find a cost hidden from them. So a rule that reads a hidden field is not judged on a
// write that moves something else the rule reads: a field the write sends, or one that moves without
// being sent (the clock, other records, a deletion). A condition of the role itself that compares the
// two is asked about in the same way, since it too answers by allowing or refusing the write.
import { readsAllOf } from '@erp/config/server';
import {
  type Actor,
  ForbiddenError,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import type { Plan } from '@erp/formula';
import {
  type AccessPolicy,
  createRecordStore,
  type ExprNode,
  type FieldDef,
  type SchemaView,
  type TypePolicy,
} from '@erp/records';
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

/** The system fields every write changes, whatever it sends. */
const MOVED_BY_ANY_WRITE: ReadonlySet<string> = new Set(['updatedAt', 'updatedBy', 'version']);

/** What a rule or a comparison takes, through computed fields of the record however deep. */
interface Taken {
  /** The fields of the record itself, by id; system fields by name. */
  fields: ReadonlySet<string>;
  /** Something of other records, or of a formula that cannot be read. */
  others: boolean;
  /** The clock or the writer themselves. */
  volatile: boolean;
}

/** The fields each comparison of the conditions of a policy entry names, one list per comparison. */
function comparedIn(entry: TypePolicy | undefined): string[][] {
  if (entry === undefined) return [];
  const out: string[][] = [];
  const visit = (node: ExprNode | undefined): void => {
    if (node === undefined) return;
    if ('args' in node) node.args.forEach(visit);
    else if (node.op === 'not') visit(node.arg);
    else {
      const operands = node.op === 'empty' ? [node.arg] : [node.left, node.right].flat();
      out.push(operands.flatMap((o) => ('field' in o ? [o.field] : [])));
    }
  };
  for (const rule of [entry.read, entry.create, entry.update, entry.delete]) {
    if (!rule.allow) continue;
    visit(rule.when?.root);
    for (const branch of rule.via ?? []) visit(branch.when?.root);
  }
  return out;
}

/**
 * Refuses, with the issue `rule_error` the store gives a rule it cannot evaluate, a write on a type
 * with a rule that takes something its writer does not read: a hidden field, a hidden value the store
 * calculated from other records, records the writer is not known to read all of (`readsAllOf`), or a
 * record at the end of a reference that is out of their reach (or gone). Asked in the transaction of
 * the write, with its record locked. A rule on the record's own fields alone is refused in the same
 * way when it reads a hidden one and this write moves another it reads; it is the store's when all it
 * reads is seen, or when nothing the writer has a hand in moves it. A condition of the writer's role
 * that compares a hidden field with one this write sends is `ForbiddenError`, whatever either is.
 */
export async function onlyReadableRules(tx: TenantWriteTx, write: PortalWrite): Promise<void> {
  const { actor, schema, policy, typeId, id, values } = write;
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) return;
  const plans = plansOf(schema);
  const own = plans.types.get(typeId);
  const creates = id === undefined;
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  const hidden = new Set(entry?.hidden);
  const locked = new Set([...hidden, ...(entry?.readonly ?? [])]);

  /** What a formula, or a list of fields, takes; at a create the defaults of the fields as well. */
  const takenBy = (from: Plan | readonly string[]): Taken => {
    const taken = { fields: new Set<string>(), others: false, volatile: false };
    const follow = (plan: Plan): void => {
      taken.others ||= plan.cross || plan.needs.length > 0;
      taken.volatile ||= plan.volatile;
      plan.deps.forEach(add);
    };
    const add = (fieldId: string): void => {
      if (taken.fields.has(fieldId)) return;
      taken.fields.add(fieldId);
      const made = own?.computed.get(fieldId)?.plan;
      if (made !== undefined) follow(made);
      else if (fields.get(fieldId)?.computed !== undefined) taken.others = true;
      const start = creates ? own?.defaults.get(fieldId) : undefined;
      if (start !== undefined) follow(start);
    };
    if ('deps' in from) follow(from);
    else from.forEach(add);
    return taken;
  };
  const takesHidden = (taken: Taken) => [...taken.fields].some((f) => hidden.has(f));
  /** A field the writer gives in this write; a create gives each it may, also one it leaves out. */
  const gives = (fieldId: string) =>
    fields.has(fieldId) && !locked.has(fieldId) && (creates || Object.hasOwn(values, fieldId));
  /** Whether the role removes records, which empties the references to them (records.md §6.10). */
  const removes = [...Object.values(policy.types), policy.all].some((t) => t?.delete.allow);
  /** A field that this write, or an earlier one of the writer, moves without giving it. */
  const movesUnsent = (fieldId: string): boolean => {
    const field = fields.get(fieldId);
    if (field === undefined) return creates || MOVED_BY_ANY_WRITE.has(fieldId);
    if (field.type === 'reference' || field.type === 'multiReference') {
      return removes && field.onDelete !== 'block';
    }
    return creates && field.autoNumber !== undefined;
  };
  const moves = (taken: Taken) =>
    taken.others || taken.volatile || [...taken.fields].some((f) => gives(f) || movesUnsent(f));

  if (hidden.size > 0) {
    for (const compared of comparedIn(entry)) {
      const taken = takenBy(compared);
      if (takesHidden(taken) && [...taken.fields].some(gives)) throw new ForbiddenError();
    }
  }
  if (!own?.rules.length) return;

  const readsHidden = formulaReadsHidden(policy, schema);
  const store = createRecordStore({ db: readsOn(tx), schema, policy, actor, actorOrgUnitId: null });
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
    const all = new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)));
    const [first = ''] = path;
    const sent = Object.hasOwn(values, first) && !locked.has(first);
    // A default is a value nobody sent; what it names is not known here.
    if (creates && !sent && fields.get(first)?.defaultValue !== undefined) return false;
    let row = sent ? values : id === undefined ? {} : await valuesOf(typeId, id);
    for (const hop of path) {
      if (row === undefined) return false;
      const [next] = idsOf(row[hop]);
      if (next === undefined) return true;
      const target = all.get(hop)?.targetTypeId;
      if (target === undefined) return false;
      row = await valuesOf(target, next);
    }
    return row !== undefined;
  };

  const issues: ValidationIssue[] = [];
  for (const { id: ruleId, plan, fieldId } of own.rules) {
    const taken = takenBy(plan);
    let known = !(takesHidden(taken) && moves(taken));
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

// The workflow principal matrix (design part 8, section 5, "Permission cases"; K2;
// permissions.md §2.11, §2.12).
//
// 1. A run as a role: for every role set and every case of the frozen permission matrix, the case
//    runs through the record store on both storage settings with `buildServicePolicy(roles)` and
//    an actor without a user, and the outcome must be the one of the same case with
//    `buildAccessPolicy(roles, { id: UNKNOWN })` for the user `UNKNOWN`, who owns no record.
// 2. Covering a role: generated roles from a fixed seed. A holder of the role itself holds all of
//    it (`coverIssues` is empty), and the role widened in exactly one thing (an action, a
//    condition, a hidden field shown, a read-only field made writable, a grant) gives exactly one
//    issue, of that kind; the widened role in turn holds all of the role it was made from.
import { isDeepStrictEqual } from 'node:util';
import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  type AccessPolicy,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import type { ExprNode } from '@erp/records/expr';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  buildServicePolicy,
  type CoverIssue,
  coverIssues,
  GRANT_KEYS,
  type GrantKey,
  grantsOf,
  OWN_RECORDS,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
} from '../src/index.ts';
import {
  type FieldState,
  type MatrixCase,
  matrixCases,
  type Outcome,
  RECORDS,
  type RecordKey,
  storedValues,
  submitted,
} from './contract/matrix-oracle.ts';
import { eq, expr, fieldId, STORAGES, sampleType, UNKNOWN } from './contract/support.ts';

// ---------- 1. a run as a role ----------

/** What a refusal is in the words of the oracle; any other error is thrown on. */
function refusal(e: unknown): 'forbidden' | 'not_found' | 'refused' {
  if (e instanceof ForbiddenError) return 'forbidden';
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ValidationError && e.issues.every((i) => i.code === 'unknown_field')) {
    return 'refused';
  }
  throw e;
}
const settle = <T>(run: () => Promise<T>, seen: (result: T) => Outcome): Promise<Outcome> =>
  run().then(seen, refusal);
function stateOf(value: unknown, before: unknown, sent: unknown): FieldState | 'another value' {
  if (value === undefined) return 'none';
  if (isDeepStrictEqual(value, sent)) return 'new';
  return isDeepStrictEqual(value, before) ? 'old' : 'another value';
}

/** A run as a role: no user (design 2.27). */
const SERVICE: Actor = { userId: null, staffId: null, requestId: 'workflow-principal-service' };
/** A user who owns no record of the matrix. */
const NOBODY: Actor = { userId: UNKNOWN, staffId: null, requestId: 'workflow-principal-unknown' };

it('runs every case of the frozen matrix on both storage settings', () => {
  const count = STORAGES.reduce((n, storage) => n + matrixCases(sampleType(storage)).length, 0);
  expect(count).toBeGreaterThanOrEqual(500);
});

describe.each(STORAGES)('a run as a role on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  let tenant: TestTenant;
  let db: TenantDb;
  const shared = {} as Record<RecordKey, RecordRow>;
  const store = (policy: AccessPolicy = systemPolicy(), actor: Actor = NOBODY): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor });
  const seed = (record: RecordKey) =>
    insertRawRecord(db, typeId, storedValues(type, record), { ownerId: RECORDS[record].ownerId });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const record of Object.keys(RECORDS) as RecordKey[]) shared[record] = await seed(record);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** One case of the matrix through the store with `policy` and `actor`, observed as the frozen matrix does. */
  async function observe(c: MatrixCase, policy: AccessPolicy, actor: Actor): Promise<unknown> {
    const field = fieldId(type, c.field ?? 'choice');
    const values = submitted(type, c);
    const as = store(policy, actor);
    if (c.action === 'create') {
      const id = newId();
      const outcome = await settle(
        () => as.create(typeId, { id, values }),
        (made) => ({
          stored: 'none',
          returned: stateOf(made.values[field], null, values[field]) as FieldState,
        }),
      );
      const row = await store().get(typeId, id);
      if (typeof outcome === 'string') return row === null ? outcome : `${outcome}, yet stored`;
      const stored = stateOf(row?.values[field], null, values[field]);
      return { ...outcome, stored, owner: row?.ownerId === actor.userId };
    }
    const record = c.record as RecordKey;
    if (c.action === 'get') {
      const get = () => as.get(typeId, shared[record].id);
      return settle(get, (row) => (row === null ? 'absent' : { shown: field in row.values }));
    }
    if (c.action === 'filter') {
      const { id } = shared[record];
      const withValue = { op: 'not', arg: { op: 'empty', arg: { field } } } as const;
      const filter = expr({ op: 'and', args: [eq('id', { value: id }), withValue] });
      return settle(
        () => as.list({ typeId, filter }),
        (page) => ({ listed: page.rows.some((row) => row.id === id) }),
      );
    }
    const before = await seed(record);
    const old = before.values[field];
    if (c.action === 'remove') {
      const remove = () => as.remove(typeId, before.id, { expectedVersion: 1 });
      const outcome = await settle(remove, () => 'deleted');
      const row = await store().get(typeId, before.id);
      if (outcome === 'deleted') return row === null ? outcome : 'deleted, yet still stored';
      return isDeepStrictEqual(row, before) ? outcome : `${String(outcome)}, yet changed`;
    }
    const outcome = await settle(
      () => as.update(typeId, before.id, { expectedVersion: 1, values }),
      (saved) => ({
        stored: 'old',
        returned: stateOf(saved.values[field], old, values[field]) as FieldState,
      }),
    );
    const row = await store().get(typeId, before.id);
    if (typeof outcome === 'string') {
      return isDeepStrictEqual(row, before) ? outcome : `${outcome}, yet changed`;
    }
    return { ...outcome, stored: stateOf(row?.values[field], old, values[field]) as FieldState };
  }

  // Each case writes only rows of its own, so the cases run a few at a time.
  it.concurrent.for(matrixCases(type))('$name', async (c, { expect }) => {
    const service = await observe(c, buildServicePolicy(c.roles), SERVICE);
    const nobody = await observe(c, buildAccessPolicy(c.roles, { id: UNKNOWN }), NOBODY);
    expect(service).toEqual(nobody);
  });
});

// ---------- 2. covering a role ----------

const SEED = 20261209;
const COVER_CASES = 250;
const MIN_COVER_CASES = 200;
const TYPES = [1, 2, 3, 4].map((n) => `0191a000-0000-7000-8000-00000000000${n}`);
/** Generated roles name the first three types; the fourth is always free for a new action. */
const RULE_TYPES = TYPES.slice(0, 3);
const FIELDS = [1, 2, 3, 4].map((n) => `0191a000-0000-7000-8000-0000000000f${n}`);
const KINDS = ['action', 'condition', 'hidden', 'readonly', 'grant'] as const;
type Widening = (typeof KINDS)[number];
const KIND_OF: Record<Widening, CoverIssue['kind']> = {
  action: 'action',
  condition: 'action',
  hidden: 'hidden',
  readonly: 'readonly',
  grant: 'grant',
};

function condition(rng: Rng, depth = 0): ExprNode {
  const field = rng.pick(FIELDS);
  const pick = rng.int(depth < 2 ? 7 : 5);
  if (pick === 0) return structuredClone(OWN_RECORDS.root);
  if (pick === 1) return { op: 'eq', left: { field }, right: { value: rng.pick(['a', 'b', 'c']) } };
  if (pick === 2) {
    return { op: 'in', left: { field }, right: [{ value: 'a' }, { value: rng.pick(['b', 'c']) }] };
  }
  if (pick === 3) return { op: 'not', arg: { op: 'empty', arg: { field } } };
  if (pick === 4) return { op: 'gt', left: { field }, right: { value: rng.int(100) } };
  const args = [condition(rng, depth + 1), condition(rng, depth + 1)];
  return { op: pick === 5 ? 'and' : 'or', args };
}

function generatedRole(rng: Rng): RoleDef {
  const grants: Partial<Record<GrantKey, boolean>> = {};
  for (const key of GRANT_KEYS) if (rng.chance(0.25)) grants[key] = true;
  const rules: Record<string, TypeRule> = {};
  for (const typeId of RULE_TYPES) {
    if (!rng.chance(0.7)) continue;
    const rule: TypeRule = {};
    for (const action of RULE_ACTIONS) {
      const how = rng.int(3);
      if (how === 1) rule[action] = { allow: true };
      if (how === 2) rule[action] = { allow: true, when: { v: 1, root: condition(rng) } };
    }
    const fields: Record<string, 'hidden' | 'readonly'> = {};
    for (const id of FIELDS) if (rng.chance(0.3)) fields[id] = rng.pick(['hidden', 'readonly']);
    if (Object.keys(fields).length > 0) rule.fields = fields;
    rules[typeId] = rule;
  }
  return { id: rng.id(), grants, rules };
}

const allows = (rule: TypeRule, action: RuleAction): boolean => rule[action]?.allow === true;
const ruleOf = (role: RoleDef, typeId: string): TypeRule => {
  role.rules[typeId] ??= {};
  return role.rules[typeId];
};
/** A field of a rule with the mark, made so when the rule has none. */
function markedField(rng: Rng, rule: TypeRule, mark: 'hidden' | 'readonly'): string {
  rule.fields ??= {};
  const fields = rule.fields;
  const marked = FIELDS.filter((id) => fields[id] === mark);
  if (marked.length > 0) return rng.pick(marked);
  const id = rng.pick(FIELDS);
  fields[id] = mark;
  return id;
}

interface CoverCase {
  name: string;
  kind: Widening;
  base: RoleDef;
  widened: RoleDef;
  issue: CoverIssue;
}

/**
 * A generated role, made able to be widened in `kind` where it is not yet, and the same role
 * widened in exactly that one thing, with the one issue that must give.
 */
function coverCase(rng: Rng, n: number, kind: Widening): CoverCase {
  const base = generatedRole(rng);
  let issue: CoverIssue;
  let widen: (role: RoleDef) => void;
  if (kind === 'action') {
    const free = TYPES.flatMap((typeId) =>
      RULE_ACTIONS.filter((a) => !allows(base.rules[typeId] ?? {}, a)).map((a) => [typeId, a]),
    ) as [string, RuleAction][];
    const [typeId, action] = rng.pick(free);
    issue = { kind: 'action', typeId, action };
    widen = (role) => {
      ruleOf(role, typeId)[action] = rng.chance(0.5)
        ? { allow: true }
        : { allow: true, when: { v: 1, root: condition(rng) } };
    };
  } else if (kind === 'condition') {
    const conditional = RULE_TYPES.flatMap((typeId) =>
      RULE_ACTIONS.filter((a) => base.rules[typeId]?.[a]?.when !== undefined).map((a) => [
        typeId,
        a,
      ]),
    ) as [string, RuleAction][];
    if (conditional.length === 0) {
      const made: [string, RuleAction] = [rng.pick(RULE_TYPES), rng.pick(RULE_ACTIONS)];
      ruleOf(base, made[0])[made[1]] = { allow: true, when: { v: 1, root: condition(rng) } };
      conditional.push(made);
    }
    const [typeId, action] = rng.pick(conditional);
    issue = { kind: 'action', typeId, action };
    widen = (role) => {
      const rule = ruleOf(role, typeId);
      const root = rule[action]?.when?.root as ExprNode;
      rule[action] = rng.chance(0.5)
        ? { allow: true }
        : { allow: true, when: { v: 1, root: { op: 'or', args: [root, condition(rng, 2)] } } };
    };
  } else if (kind === 'hidden') {
    const typeId = rng.pick(RULE_TYPES);
    const rule = ruleOf(base, typeId);
    if (!allows(rule, 'read')) rule.read = { allow: true };
    const fieldId = markedField(rng, rule, 'hidden');
    issue = { kind: 'hidden', typeId, fieldId };
    // Shown, and read-only, so that a role that writes the type does not also open it for writes.
    widen = (role) => {
      (ruleOf(role, typeId).fields as Record<string, string>)[fieldId] = 'readonly';
    };
  } else if (kind === 'readonly') {
    const typeId = rng.pick(RULE_TYPES);
    const rule = ruleOf(base, typeId);
    if (!allows(rule, 'create') && !allows(rule, 'update')) rule.update = { allow: true };
    const fieldId = markedField(rng, rule, 'readonly');
    issue = { kind: 'readonly', typeId, fieldId };
    widen = (role) => {
      delete (ruleOf(role, typeId).fields as Record<string, string>)[fieldId];
    };
  } else {
    const held = grantsOf([base]);
    if (GRANT_KEYS.every((key) => held[key])) {
      delete base.grants.customize;
      delete base.grants.manageMembers;
    }
    const now = grantsOf([base]);
    const open = GRANT_KEYS.filter((key) => key !== 'customize' && !now[key]);
    // `customize` alone only when it implies nothing the role lacks: then it is one issue.
    const grant = open.length > 0 ? rng.pick(open) : 'customize';
    issue = { kind: 'grant', grant };
    widen = (role) => {
      role.grants[grant] = true;
    };
  }
  const widened = structuredClone(base);
  widen(widened);
  return { name: `cover case ${n}: ${kind} widened`, kind, base, widened, issue };
}

function coverCases(): CoverCase[] {
  const rng = new Rng(SEED);
  return Array.from({ length: COVER_CASES }, (_, n) =>
    coverCase(rng, n, KINDS[n % KINDS.length] as Widening),
  );
}

const holderOf = (role: RoleDef) => ({
  policy: buildAccessPolicy([role], { id: UNKNOWN }),
  grants: grantsOf([role]),
});

describe('covering a role', () => {
  const cases = coverCases();
  let ran = 0;

  it.for(cases)('$name', (c, { expect }) => {
    expect(coverIssues(holderOf(c.base), c.base), 'the role itself').toEqual([]);
    expect(c.issue.kind).toBe(KIND_OF[c.kind]);
    expect(coverIssues(holderOf(c.base), c.widened), 'the role widened').toEqual([c.issue]);
    expect(coverIssues(holderOf(c.widened), c.base), 'the wider holder').toEqual([]);
    ran += 1;
  });

  it(`ran at least ${MIN_COVER_CASES} cover cases, every kind of widening`, () => {
    expect(ran).toBe(cases.length);
    expect(ran).toBeGreaterThanOrEqual(MIN_COVER_CASES);
    for (const kind of KINDS) {
      const of = cases.filter((c) => c.kind === kind).length;
      expect(of, kind).toBeGreaterThanOrEqual(MIN_COVER_CASES / KINDS.length / 2);
    }
  });
});

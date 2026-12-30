// KF2, SQL equals evaluator (autobuild Q7.34; docs/design/part-07.md 2.14, 2.16, section 9): on
// the `json` and the `table` sample type, generated rows are stored with `insertRawRecord` and
// generated boolean formulas of the `toExpr` subset are planned through `formulaEnv`. For every
// translated formula: the condition passes `parseExpr`; on every row `evaluatePlan` is true
// exactly when `evaluate` of the condition is; and the ids `compileExpr` selects in one query are
// the ids the evaluator accepts. The same `now`, `today` and user in all three. A long-digit
// literal either is refused by `toExpr` or agrees. With FORMULA_KPI=1: 500 formulas, else 100.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import type { Node, Plan } from '@erp/formula';
import { evaluatePlan } from '@erp/formula/eval';
import { toExpr } from '@erp/formula/expr';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GEN_NOW,
  GEN_TODAY,
  GEN_USER,
  type GenField,
  generateRows,
  generateSubset,
  type Kind,
  subsetForms,
} from '../../../formula/test/gen.ts';
import {
  FIELD_TYPES,
  type FieldClass,
  type RecordRow,
  type RecordTypeDef,
  type Scope,
  SYSTEM_FIELDS,
  type SystemFieldName,
  type Values,
} from '../../src/contract.ts';
import { evaluate, parseExpr } from '../../src/expr/index.ts';
import {
  currencyDigits,
  FORMULA_SYSTEM_NAMES,
  type FormulaBase,
  formulaEnv,
  rowContext,
} from '../../src/formula/index.ts';
import { planFormula } from '../../src/formula/plans.ts';
import { compileExpr } from '../../src/sql/compile.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import { STORAGES, tableOf } from '../contract/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const KPI = process.env.FORMULA_KPI === '1';
const FORMULAS = KPI ? 500 : 100;
const ROWS = 30;
const SEED = 0x6b6632; // "kf2"

const schema = sampleSchema();
const scope: Scope = { user: { id: GEN_USER }, now: GEN_NOW, today: GEN_TODAY };
const base: FormulaBase = {
  now: new Date(GEN_NOW),
  today: GEN_TODAY,
  timeZone: 'UTC',
  userId: GEN_USER,
  currencyDigits,
  deadlineMs: 2000,
};

/** The record values of a system name (`owner`) on a raw row. */
const SYSTEM_OPTIONS: Readonly<Record<string, string>> = {
  owner: 'ownerId',
  created_at: 'createdAt',
  created_by: 'createdBy',
  updated_at: 'updatedAt',
  updated_by: 'updatedBy',
};

/** The generator fields of a sample type: its field keys and the system names, as the env
 * types them. */
function genFields(type: RecordTypeDef): GenField[] {
  const env = formulaEnv(schema, type.id);
  const names = [...type.fields.map((f) => f.key), ...FORMULA_SYSTEM_NAMES.keys()];
  const out: GenField[] = [];
  for (const name of names) {
    const info = env.field(name);
    if (info === undefined || info.unusable === true) continue;
    out.push({
      name,
      type: info.type,
      ...(info.options === undefined ? {} : { options: info.options }),
    });
  }
  return out;
}

/** The condition class of a field id or system field name of `type`. */
function classOf(type: RecordTypeDef, id: string): FieldClass {
  if (Object.hasOwn(SYSTEM_FIELDS, id)) {
    return FIELD_TYPES[SYSTEM_FIELDS[id as SystemFieldName].type].class;
  }
  const field = type.fields.find((f) => f.id === id);
  if (field === undefined) throw new Error(`no field ${id}`);
  return FIELD_TYPES[field.type].class;
}

/** The forms `generateSubset` writes on each condition class (`id` takes user and record). */
function expectedForms(): Map<FieldClass, Set<string>> {
  const byKind: [FieldClass, Kind[]][] = [
    ['text', ['text']],
    ['number', ['number']],
    ['money', ['money']],
    ['date', ['date']],
    ['dateTime', ['dateTime']],
    ['boolean', ['boolean']],
    ['choice', ['choice']],
    ['multiChoice', ['list']],
    ['id', ['user', 'record']],
  ];
  return new Map(byKind.map(([cls, kinds]) => [cls, new Set(kinds.flatMap(subsetForms))]));
}

const COMPARE = new Set(['=', '<>', '<', '<=', '>', '>=']);
const isValue = (n: Node) =>
  n.k === 'num' ||
  n.k === 'text' ||
  n.k === 'bool' ||
  n.k === 'option' ||
  n.k === 'call' ||
  (n.k === 'un' && n.op === '-');

/** The forms a translated plan uses, as `<class> <form>` (`number <:swap`, `text contains`),
 * plus `logic <and|or|not>`. */
function formsOf(type: RecordTypeDef, ast: Node, out: Set<string>): void {
  const visit = (n: Node, boolPlace: boolean): void => {
    switch (n.k) {
      case 'field':
        if (boolPlace) out.add(`${classOf(type, n.id)} bare`);
        return;
      case 'un':
        if (n.op === 'not') {
          out.add('logic not');
          if (n.a.k === 'field') out.add(`${classOf(type, n.a.id)} not`);
          visit(n.a, true);
        }
        return;
      case 'bin': {
        if (n.op === 'and' || n.op === 'or') {
          out.add(`logic ${n.op}`);
          visit(n.l, true);
          visit(n.r, true);
          return;
        }
        if (!COMPARE.has(n.op)) return;
        if (n.l.k === 'field' && isValue(n.r)) out.add(`${classOf(type, n.l.id)} ${n.op}`);
        if (n.r.k === 'field' && isValue(n.l)) out.add(`${classOf(type, n.r.id)} ${n.op}:swap`);
        return;
      }
      case 'call': {
        const first = n.args[0];
        const form: Record<string, string> = {
          ISBLANK: 'empty',
          IN: 'in',
          CONTAINS: 'contains',
          STARTSWITH: 'startsWith',
        };
        if (n.fn === 'AND' || n.fn === 'OR' || n.fn === 'NOT') {
          out.add(`logic ${n.fn.toLowerCase()}`);
          if (n.fn === 'NOT' && first?.k === 'field') out.add(`${classOf(type, first.id)} not`);
          for (const a of n.args) visit(a, true);
          return;
        }
        const f = Object.hasOwn(form, n.fn) ? form[n.fn] : undefined;
        if (f !== undefined && first?.k === 'field') out.add(`${classOf(type, first.id)} ${f}`);
        return;
      }
      default:
        return;
    }
  };
  visit(ast, true);
}

/** The condition operator of a formula comparison, and with its operands exchanged. */
const OP_OF: Readonly<Record<string, string>> = {
  '=': 'eq',
  '<>': 'ne',
  '<': 'lt',
  '<=': 'lte',
  '>': 'gt',
  '>=': 'gte',
};
const SWAPPED: Readonly<Record<string, string>> = {
  eq: 'eq',
  ne: 'ne',
  lt: 'gt',
  lte: 'gte',
  gt: 'lt',
  gte: 'lte',
};
const CALL_OP: Readonly<Record<string, string>> = {
  ISBLANK: 'empty',
  IN: 'in',
  CONTAINS: 'contains',
  STARTSWITH: 'startsWith',
};

/** The significant digits of a number literal (`0.0300` has 1, `1234567890.123456` 16). */
const significant = (v: string): number =>
  v.replace('.', '').replace(/^0+/, '').replace(/0+$/, '').length;

/**
 * Why `toExpr` refused a generated subset formula at `[from, to]` (docs/FORMULAS.md "toExpr"):
 * `long` for a number literal of 16 or more significant digits (it may not survive as a JSON
 * number), `ops` for a test on a field whose `filterOps` lack that operator (`long_text =`).
 * Anything else is a refusal of the subset: undefined.
 */
function refusalOf(plan: Plan, from: number, to: number): 'long' | 'ops' | undefined {
  const ops = plan.filterOps ?? {};
  const lacks = (f: Node | undefined, op: string | undefined): boolean =>
    f?.k === 'field' &&
    op !== undefined &&
    !(Object.hasOwn(ops, f.id) ? (ops[f.id] ?? []) : []).includes(op);
  const stack: Node[] = [plan.ast];
  while (stack.length > 0) {
    const n = stack.pop() as Node;
    if (n.k === 'un') stack.push(n.a);
    if (n.k === 'bin') stack.push(n.l, n.r);
    if (n.k === 'call') stack.push(...n.args);
    if (n.at?.[0] !== from || n.at?.[1] !== to) continue;
    const lit = n.k === 'num' ? n : n.k === 'un' && n.op === '-' && n.a.k === 'num' ? n.a : null;
    if (lit !== null && significant(lit.v) >= 16) return 'long';
    if (n.k === 'field' && lacks(n, 'eq')) return 'ops';
    if (n.k === 'bin' && Object.hasOwn(OP_OF, n.op)) {
      const op = OP_OF[n.op] as string;
      if (lacks(n.l, op) || lacks(n.r, SWAPPED[op])) return 'ops';
    }
    if (n.k === 'call' && Object.hasOwn(CALL_OP, n.fn) && lacks(n.args[0], CALL_OP[n.fn])) {
      return 'ops';
    }
  }
  return undefined;
}

/** Stored values by name as the values and options of `insertRawRecord`. */
function rawOf(type: RecordTypeDef, stored: Record<string, unknown>) {
  const values: Values = {};
  const opts: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(stored)) {
    const field = type.fields.find((f) => f.key === name);
    if (field !== undefined) values[field.id] = v as Values[string];
    else if (Object.hasOwn(SYSTEM_OPTIONS, name)) opts[SYSTEM_OPTIONS[name] as string] = v;
  }
  if (opts.createdAt === undefined) opts.createdAt = GEN_NOW;
  return { values, opts };
}

describe.each(STORAGES)('toExpr equals the evaluator and SQL on %s storage', (storage) => {
  const type = schema.types.find((t) => t.storage === storage) as RecordTypeDef;
  const fields = genFields(type);
  let tenant: TestTenant;
  let db: TenantDb;
  const rows: RecordRow[] = [];

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const generated = generateRows(
      SEED,
      ROWS,
      fields.filter((f) => f.name !== 'id'),
    );
    for (const stored of generated) {
      const { values, opts } = rawOf(type, stored);
      rows.push(await insertRawRecord(db, type.id, values, opts));
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it(
    `${FORMULAS} generated formulas x ${ROWS} rows without a difference`,
    async () => {
      const formulas = generateSubset(SEED + (storage === 'json' ? 0 : 1), FORMULAS, fields);
      const differences: string[] = [];
      const forms = new Set<string>();
      let translated = 0;
      let refusedLong = 0;
      let hits = 0;
      let checks = 0;

      for (const [i, src] of formulas.entries()) {
        const fail = (what: string) => differences.push(`#${i} ${JSON.stringify(src)}: ${what}`);
        const planned = planFormula(schema, type.id, src, 'condition');
        if (!planned.ok) {
          fail(`does not check: ${JSON.stringify(planned.issues)}`);
          continue;
        }
        const plan: Plan = planned.plan;
        const result = toExpr(plan);
        if (!result.ok) {
          // Only a long-digit literal or a field without the operator may be refused.
          const why = refusalOf(plan, result.from, result.to);
          if (why === 'long') refusedLong++;
          else if (why === undefined) {
            fail(`toExpr refused ${JSON.stringify(src.slice(result.from, result.to))}`);
          }
          continue;
        }
        translated++;
        formsOf(type, plan.ast, forms);
        let expr: ReturnType<typeof parseExpr>;
        try {
          expr = parseExpr(result.expr);
        } catch (e) {
          fail(`parseExpr refused ${JSON.stringify(result.expr)}: ${String(e)}`);
          continue;
        }

        const accepted: string[] = [];
        for (const row of rows) {
          const got = evaluatePlan(plan, rowContext(type, row, base));
          const formula = got.value === true;
          const condition = evaluate(expr, { type, row }, scope);
          if (got.error !== undefined) fail(`row ${row.id}: error ${got.error}`);
          if (formula !== condition) {
            fail(`row ${JSON.stringify(row.values)}: formula ${formula}, condition ${condition}`);
          }
          checks++;
          if (condition) {
            hits++;
            accepted.push(row.id);
          }
        }

        // Compiled inside the transaction: only there is the place of a type known (records.md §1.10).
        const found = await db.read((tx) => {
          const { sql, params } = compileExpr(expr, (ref) => fieldSql(type, ref), scope, {
            firstParam: 2,
          });
          return tx.query(
            `select r.id from ${tableOf(type)} r where r.type_id = $1::uuid and ((${sql}) is true)`,
            [type.id, ...params],
          );
        });
        const selected = found.map((r) => r.id as string);
        const want = [...accepted].sort();
        const have = [...selected].sort();
        if (JSON.stringify(want) !== JSON.stringify(have)) {
          fail(`SQL selected ${have.length} rows, the evaluator accepts ${want.length}`);
        }
      }

      console.log(
        `KF2 sql ${formulas.length} formulas x ${rows.length} rows, differences ${differences.length} (${storage} storage; translated ${translated}, long-digit literals refused ${refusedLong}; true on ${hits} of ${checks} rows)`,
      );
      expect(differences.slice(0, 20)).toEqual([]);
      expect(differences.length).toBe(0);
      expect(translated).toBeGreaterThanOrEqual(formulas.length * 0.8);
      // Both answers occur often: the rows and the literals meet.
      expect(hits).toBeGreaterThan(checks * 0.2);
      expect(hits).toBeLessThan(checks * 0.8);

      // Every accepted form occurs on every field class it applies to.
      const missing: string[] = [];
      for (const [cls, want] of expectedForms()) {
        for (const form of want) if (!forms.has(`${cls} ${form}`)) missing.push(`${cls} ${form}`);
      }
      for (const op of ['and', 'or', 'not']) if (!forms.has(`logic ${op}`)) missing.push(op);
      expect(missing).toEqual([]);
    },
    KPI ? 600_000 : 120_000,
  );
});

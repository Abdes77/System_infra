// @vitest-environment node
// KF2, generated cases (autobuild Q7.35; docs/design/part-07.md section 9): seeded formulas over
// the `deal` env of envs.json. For each one: parse, print, parse again gives the same tree; the
// checker and the interpreter never throw; every evaluation ends in a value of the plan's type
// or an error code, and the JSON copy of the plan gives the same result. The outcome is decided
// by counted steps; the clock only serves as the deadline (50 ms with FORMULA_KPI=1, else 2,000
// ms) and `limit_time` counts as a difference. With FORMULA_KPI=1: 10,000 formulas, else 500.
import { describe, expect, it } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan, fromJsNumber } from '../src/eval/index.ts';
import { functionList } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import { printFormula } from '../src/print.ts';
import { childNodes, stripPositions } from '../src/tree.ts';
import type {
  CheckOptions,
  EvalContext,
  EvalResult,
  FType,
  FValue,
  Node,
  Plan,
  TypeEnv,
} from '../src/types.ts';
import { FORMULA_BIN_OPS, FORMULA_ERROR_CODES, FORMULA_UN_OPS } from '../src/types.ts';
import { isValueError } from '../src/values/decimal.ts';
import { fromMinor } from '../src/values/money.ts';
import { currencyDigits, type EnvJson, loadEnvs } from './corpus-format.ts';
import { sameValue, showValue } from './corpus-run.ts';
import { envFromJson } from './env-from-json.ts';
import {
  GEN_NOW,
  GEN_TODAY,
  GEN_USER,
  type GenField,
  type GenReverse,
  generateFormulas,
  generateRows,
  kindOf,
} from './gen.ts';

const KPI = process.env.FORMULA_KPI === '1';
const COUNT = KPI ? 10_000 : 500;
const DEADLINE_MS = KPI ? 50 : 2000;
const SEED = 0x6b6632; // "kf2"
const ROWS = 12;
const ROWS_PER_FORMULA = 3;

type Stored = Record<string, unknown>;

// ---- Names of the deal env -------------------------------------------------------------------

const envs = loadEnvs();
const json = (name: string): EnvJson => {
  const e = envs[name];
  if (e === undefined) throw new Error(`envs.json has no env ${name}`);
  return e;
};

/** The fields of an env of envs.json as generator fields, names prefixed with `prefix`. */
function fieldsOf(envName: string, prefix = ''): GenField[] {
  return Object.entries(json(envName).fields).map(([key, f]) => ({
    name: `${prefix}${key}`,
    type: f.type as FType,
    ...(f.options === undefined ? {} : { options: f.options.map((o) => ({ ...o })) }),
  }));
}

const DEAL = json('deal');
const FIELDS: GenField[] = [
  ...fieldsOf('deal'),
  ...fieldsOf('customer', 'customer.'),
  ...fieldsOf('region', 'customer.region.'),
  // Relation depth 3: `relation_too_deep`.
  { name: 'customer.region.country.name', type: 'text' },
  { name: 'threshold', type: 'number' },
  { name: 'cutoff', type: 'date' },
  ...fieldsOf('deal', 'old.').filter((f) =>
    ['old.title', 'old.quantity', 'old.stage', 'old.unit_price'].includes(f.name),
  ),
];
const REVERSES: GenReverse[] = Object.entries(DEAL.reverse ?? {}).map(([name, r]) => ({
  name,
  fields: fieldsOf(r.env),
}));

// ---- Evaluation context ----------------------------------------------------------------------

/** The formula value of a stored value of a field of type `t`. */
function toValue(t: FType, stored: unknown): FValue | null {
  if (stored === undefined || stored === null) return null;
  switch (kindOf(t)) {
    case 'number': {
      const d = fromJsNumber(stored as number);
      return isValueError(d) ? null : d;
    }
    case 'money': {
      const m = stored as { amount: number; currency: string };
      return fromMinor(m.amount, m.currency, currencyDigits(m.currency));
    }
    default:
      return stored as FValue;
  }
}

const viaKey = (path: string[], fieldId: string) => JSON.stringify([path, fieldId]);

/** For every generator field: how the context reaches it (own id, `via` key, variable). */
type Access = {
  own: Map<string, GenField>;
  via: Map<string, GenField>;
  old: Map<string, GenField>;
};

function accessOf(env: TypeEnv): Access {
  const own = new Map<string, GenField>();
  const via = new Map<string, GenField>();
  const old = new Map<string, GenField>();
  for (const f of FIELDS) {
    const segs = f.name.split('.');
    if (segs[0] === 'old') {
      const oldVar = env.variable('old');
      if (oldVar !== undefined && typeof oldVar === 'object' && 'record' in oldVar) {
        const info = (oldVar.record as TypeEnv).field(segs[1] as string);
        if (info !== undefined) old.set(info.id, f);
      }
      continue;
    }
    let info = env.field(segs[0] as string);
    if (info === undefined) continue;
    const path: string[] = [];
    let ok = true;
    for (const seg of segs.slice(1)) {
      path.push(info.id);
      const next: ReturnType<TypeEnv['field']> = info.target?.field(seg);
      if (next === undefined) {
        ok = false;
        break;
      }
      info = next;
    }
    if (!ok) continue;
    if (path.length === 0) own.set(info.id, f);
    else via.set(viaKey(path, info.id), f);
  }
  return { own, via, old };
}

/** The kind of every measure field of the reverse relations, by field id. */
function measureTypes(env: TypeEnv): Map<string, FType> {
  const out = new Map<string, FType>();
  for (const rev of REVERSES) {
    const r = env.reverse(rev.name);
    if (r === undefined) continue;
    for (const f of rev.fields) {
      const info = r.env.field(f.name);
      if (info !== undefined) out.set(info.id, info.type);
    }
  }
  return out;
}

/** A rollup value of the right type, varied by row. */
function rollupValue(
  need: Extract<Plan['needs'][number], { k: 'rollup' }>,
  measures: Map<string, FType>,
  rowIndex: number,
): FValue | null {
  if (rowIndex % 5 === 4) return null;
  const n = fromJsNumber((rowIndex * 7) % 11) as FValue;
  if (need.fn === 'COUNT') return n;
  const t = need.measure === undefined ? undefined : measures.get(need.measure);
  if (t === 'number') return n;
  if (t === 'money') return fromMinor(1050 * rowIndex - 200, 'EUR', 2);
  if (t === 'date') return `2026-03-1${String(rowIndex % 10)}`;
  return null;
}

function contextOf(
  plan: Plan,
  row: Stored,
  rowIndex: number,
  access: Access,
  measures: Map<string, FType>,
): EvalContext {
  const value = (f: GenField | undefined) =>
    f === undefined ? null : toValue(f.type, Object.hasOwn(row, f.name) ? row[f.name] : undefined);
  const rollups = new Map<string, FValue | null>();
  for (const need of plan.needs) {
    if (need.k === 'rollup') rollups.set(need.key, rollupValue(need, measures, rowIndex));
  }
  return {
    field: (id) => value(access.own.get(id)),
    via: (path, fieldId) => value(access.via.get(viaKey(path, fieldId))),
    rollup: (key) => rollups.get(key) ?? null,
    vars: {
      threshold: value(FIELDS.find((f) => f.name === 'threshold')),
      cutoff: value(FIELDS.find((f) => f.name === 'cutoff')),
      old: (fieldId: string) => value(access.old.get(fieldId)),
    },
    now: new Date(GEN_NOW),
    today: GEN_TODAY,
    timeZone: 'Europe/Paris',
    userId: GEN_USER,
    currencyDigits,
    deadlineMs: DEADLINE_MS,
  };
}

// ---- Outcome checks --------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isDecimal = (v: unknown): boolean =>
  isObj(v) && Array.isArray(v.c) && typeof v.e === 'number' && typeof v.s === 'number';

/** True when `v` is a value of type `t` (empty fits every type). */
function fits(t: FType, v: FValue | null): boolean {
  if (v === null) return true;
  if (typeof t === 'object' && 'list' in t) {
    return Array.isArray(v) && v.every((x) => fits(t.list, x));
  }
  switch (kindOf(t)) {
    case 'boolean':
      return typeof v === 'boolean';
    case 'number':
      return isDecimal(v);
    case 'money':
      return isObj(v) && isDecimal(v.amount) && typeof v.currency === 'string';
    case 'duration':
      return isObj(v) && isDecimal(v.ms);
    default:
      return typeof v === 'string';
  }
}

const ERROR_CODES: readonly string[] = FORMULA_ERROR_CODES;

function showResult(r: EvalResult): string {
  return r.error === undefined ? `value ${showValue(r.value)}` : `error ${r.error}`;
}

/** Every call name, binary and unary operator in a parse tree. */
function collect(node: Node, out: Set<string>): void {
  const stack: Node[] = [node];
  while (stack.length > 0) {
    const n = stack.pop() as Node;
    if (n.k === 'call') out.add(`fn:${n.fn}`);
    if (n.k === 'bin') out.add(`op:${n.op}`);
    if (n.k === 'un') out.add(`un:${n.op}`);
    stack.push(...childNodes(n));
  }
}

const CHECK_TYPES: FType[] = ['text', 'number', 'money', 'boolean', 'date'];

describe('KF2 generated formulas', () => {
  it(
    `parse, print and parse again, check and evaluate ${COUNT} formulas without a difference`,
    () => {
      const env = envFromJson('deal');
      const access = accessOf(env);
      const measures = measureTypes(env);
      const formulas = generateFormulas(SEED, COUNT, FIELDS, { reverses: REVERSES });
      const rows = generateRows(SEED + 1, ROWS, FIELDS);
      const differences: string[] = [];
      const seen = new Set<string>();
      let parsed = 0;
      let checked = 0;
      let evaluations = 0;
      let errors = 0;
      const issueCodes = new Map<string, number>();
      const errorCodes = new Map<string, number>();
      const tally = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

      formulas.forEach((text, i) => {
        const fail = (what: string) => differences.push(`#${i} ${JSON.stringify(text)}: ${what}`);
        try {
          const first = parseFormula(text);
          if (!first.ok) return;
          parsed++;
          collect(first.ast, seen);
          const printed = printFormula(first.ast);
          const again = parseFormula(printed);
          if (!again.ok) {
            fail(`the printed ${JSON.stringify(printed)} gives ${JSON.stringify(again.issues)}`);
            return;
          }
          const a = JSON.stringify(stripPositions(first.ast));
          const b = JSON.stringify(stripPositions(again.ast));
          if (a !== b) fail(`the printed ${JSON.stringify(printed)} parses to another tree`);

          const opts: CheckOptions = {
            allow: { volatile: true, cross: true, rollup: true },
            textLength: text.length,
          };
          if (i % 5 === 1) opts.moneyRound = true;
          if (i % 7 === 2) opts.expect = CHECK_TYPES[i % CHECK_TYPES.length] as FType;
          const result = checkFormula(first.ast, env, opts);
          if (!result.ok) {
            if (result.issues.length === 0) fail('the checker gave no plan and no issue');
            else tally(issueCodes, result.issues[0]?.code as string);
            return;
          }
          checked++;
          const plan = result.plan;
          const copy = JSON.parse(JSON.stringify(plan)) as Plan;
          for (let j = 0; j < ROWS_PER_FORMULA; j++) {
            const r = (i + j * 5) % ROWS;
            const row = rows[r] as Stored;
            const got = evaluatePlan(plan, contextOf(plan, row, r, access, measures));
            evaluations++;
            if (got.error !== undefined) {
              errors++;
              tally(errorCodes, got.error);
              if (!ERROR_CODES.includes(got.error)) fail(`unknown error code ${got.error}`);
              if (got.error === 'limit_time') fail(`ran past the ${DEADLINE_MS} ms deadline`);
            } else if (!fits(plan.type, got.value)) {
              fail(`row ${r}: ${showValue(got.value)} is no ${JSON.stringify(plan.type)}`);
            }
            const again2 = evaluatePlan(copy, contextOf(copy, row, r, access, measures));
            if (again2.error !== got.error || !sameValue(again2.value, got.value)) {
              fail(`row ${r}: the JSON copy gave ${showResult(again2)}, not ${showResult(got)}`);
            }
          }
        } catch (e) {
          fail(`threw ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
        }
      });

      console.log(`KF2 generated ${formulas.length}, differences ${differences.length}`);
      console.log(
        `KF2 generated: parsed ${parsed}, checked ${checked}, evaluations ${evaluations}, errors ${errors}`,
      );
      const show = (m: Map<string, number>) =>
        [...m]
          .sort((x, y) => y[1] - x[1])
          .map(([k, n]) => `${k} ${n}`)
          .join(', ');
      console.log(`KF2 generated: issues ${show(issueCodes)}; errors ${show(errorCodes)}`);
      expect(differences.slice(0, 20)).toEqual([]);
      expect(differences.length).toBe(0);
      // The generator mostly writes formulas that check, so the interpreter is exercised.
      expect(parsed).toBeGreaterThan(formulas.length * 0.9);
      expect(checked).toBeGreaterThan(formulas.length * 0.55);
      // Every function and operator is reached.
      const wanted = [
        ...functionList().map((f) => `fn:${f.name}`),
        ...FORMULA_BIN_OPS.map((op) => `op:${op}`),
        ...FORMULA_UN_OPS.map((op) => `un:${op}`),
      ];
      expect(wanted.filter((w) => !seen.has(w))).toEqual([]);
    },
    KPI ? 600_000 : 120_000,
  );

  it('is deterministic: the same seed gives the same formulas and rows', () => {
    expect(generateFormulas(7, 50, FIELDS, { reverses: REVERSES })).toEqual(
      generateFormulas(7, 50, FIELDS, { reverses: REVERSES }),
    );
    expect(generateRows(7, 5, FIELDS)).toEqual(generateRows(7, 5, FIELDS));
    expect(generateFormulas(8, 50, FIELDS)).not.toEqual(generateFormulas(7, 50, FIELDS));
  });
});

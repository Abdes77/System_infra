// @vitest-environment node
// `checkFormula` against the corpus and the rules of docs/FORMULAS.md ("Names", "Types",
// "Operators", "Rollups", "Checking"). Functions this step needs are test-only and named outside
// `FUNCTION_NAMES` (`T_NUM`, `T_KEEP`, `T_IF`, `T_ROUND`, `T_IN`, `T_LABEL`, `T_NOW`, `T_ANY`).
import { describe, expect, it } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { defineFunction, functionList } from '../src/functions/index.ts';
import { rollupKey } from '../src/keys.ts';
import { parseFormula } from '../src/parse/index.ts';
import { childNodes } from '../src/tree.ts';
import type { CheckOptions, FType, FunctionDef, Node, Plan } from '../src/types.ts';
import { type Example, FUNCTION_NAMES, loadCorpus } from './corpus-format.ts';
import { envFromJson, typeIdOf } from './env-from-json.ts';

const PARSE_CODES = new Set(['syntax', 'too_long', 'too_complex', 'too_deep']);

/** The names in the tree, rollups included, that are in `FUNCTION_NAMES` but not yet in
 * `functionList()` (the same wording in every runner). */
function missingFunctions(example: Pick<Example, 'formula'>): string[] {
  const parsed = parseFormula(example.formula);
  if (!parsed.ok) return [];
  const known = new Set(functionList().map((f) => f.name));
  const names = FUNCTION_NAMES as readonly string[];
  const missing = new Set<string>();
  const stack: Node[] = [parsed.ast];
  while (stack.length > 0) {
    const n = stack.pop() as Node;
    if (n.k === 'call' && names.includes(n.fn) && !known.has(n.fn)) missing.add(n.fn);
    stack.push(...childNodes(n));
  }
  return [...missing].sort();
}

// ---------------------------------------------------------------------------------------------
// Test-only functions (outside FUNCTION_NAMES): the checker reads their flags, never their names.

const noRun: FunctionDef['run'] = () => null;

defineFunction({
  name: 'T_NUM',
  params: ['x'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: (a) => (a[0] === 'number' ? 'number' : { code: 'type_mismatch', arg: 0 }),
  run: noRun,
});
/** Like `IF`: two branches of one type; money keeps. */
defineFunction({
  name: 'T_KEEP',
  params: ['condition', 'then', 'else'],
  returns: 'any',
  money: 'keeps',
  minArgs: 3,
  maxArgs: 3,
  typeOf: (a) => {
    if (a[0] !== 'boolean') return { code: 'type_mismatch', arg: 0 };
    const [, x, y] = a as [FType, FType, FType];
    return JSON.stringify(x) === JSON.stringify(y) ? x : { code: 'type_mismatch', arg: 2 };
  },
  run: noRun,
});
/** Like `IF` with an optional else: the condition first, then branches of one type. */
defineFunction({
  name: 'T_IF',
  params: ['condition', 'then', 'else'],
  returns: 'any',
  money: 'keeps',
  minArgs: 2,
  maxArgs: 3,
  typeOf: (a) => {
    if (a[0] !== 'boolean') return { code: 'type_mismatch', arg: 0 };
    const x = a[1] as FType;
    const y = a[2];
    if (y !== undefined && JSON.stringify(x) !== JSON.stringify(y)) {
      return { code: 'type_mismatch', arg: 2 };
    }
    return x;
  },
  run: noRun,
});
/** Like `ROUND`: number or money; money rounds. */
defineFunction({
  name: 'T_ROUND',
  params: ['x'],
  returns: 'number',
  money: 'rounds',
  minArgs: 1,
  maxArgs: 1,
  typeOf: (a) => (a[0] === 'number' || a[0] === 'money' ? a[0] : { code: 'type_mismatch', arg: 0 }),
  run: noRun,
});
/** Like `IN`: later arguments of the first's type; options of a choice. */
defineFunction({
  name: 'T_IN',
  params: ['x', 'values'],
  returns: 'boolean',
  options: 'in',
  minArgs: 2,
  maxArgs: 20,
  typeOf: (a) => {
    const first = a[0] as FType;
    const element = typeof first === 'object' && 'list' in first ? first.list : first;
    const bad = a.findIndex((t, i) => i > 0 && JSON.stringify(t) !== JSON.stringify(element));
    return bad < 0 ? 'boolean' : { code: 'type_mismatch', arg: bad };
  },
  run: noRun,
});
/** Like `LABEL`: a choice; asks for the option-label pairs. */
defineFunction({
  name: 'T_LABEL',
  params: ['choice'],
  returns: 'text',
  label: true,
  minArgs: 1,
  maxArgs: 1,
  typeOf: (a) => {
    const t = a[0] as FType;
    return typeof t === 'object' && 'choice' in t ? 'text' : { code: 'type_mismatch', arg: 0 };
  },
  run: noRun,
});
/** Like `TODAY`: volatile, no argument. */
defineFunction({
  name: 'T_NOW',
  params: [],
  returns: 'date',
  volatile: true,
  minArgs: 0,
  maxArgs: 0,
  typeOf: () => 'date',
  run: noRun,
});
/** Takes any one value; its type rule names no argument when it refuses a list. */
defineFunction({
  name: 'T_ANY',
  params: ['x'],
  returns: 'text',
  minArgs: 1,
  maxArgs: 1,
  typeOf: (a) => (typeof a[0] === 'object' && 'list' in a[0] ? { code: 'type_mismatch' } : 'text'),
  run: noRun,
});

// ---------------------------------------------------------------------------------------------

type Outcome = { ok: true; plan: Plan } | { ok: false; issues: unknown[] };

function check(src: string, env = 'deal', opts?: CheckOptions): Outcome {
  const parsed = parseFormula(src);
  if (!parsed.ok) throw new Error(`${src}: ${JSON.stringify(parsed.issues)}`);
  return checkFormula(parsed.ast, envFromJson(env), { textLength: src.length, ...opts });
}

function plan(src: string, env = 'deal', opts?: CheckOptions): Plan {
  const r = check(src, env, opts);
  if (!r.ok) throw new Error(`${src}: ${JSON.stringify(r.issues)}`);
  return r.plan;
}

/** The one issue of a refused formula, with its span. */
function issue(src: string, env = 'deal', opts?: CheckOptions) {
  const r = check(src, env, opts);
  if (r.ok) throw new Error(`${src}: checked as ${JSON.stringify(r.plan.type)}`);
  const i = r.issues[0] as { code: string; from: number; to: number; name?: string };
  expect(r.issues).toHaveLength(1);
  return { ...i, span: src.slice(i.from, i.to) };
}

const id = (n: number) => `0190a5e2-0000-7000-8000-000000000${String(n)}`;
const DEAL = typeIdOf('deal');
const CUSTOMER = typeIdOf('customer');
const TASK = typeIdOf('task');
const HANDOVER = typeIdOf('handover');
const F = {
  title: id(101),
  quantity: id(106),
  discount: id(107),
  unitPrice: id(108),
  budget: id(109),
  active: id(110),
  closeDate: id(111),
  stage: id(115),
  priority: id(116),
  tags: id(117),
  customer: id(118),
  lineTotal: id(122),
  custName: id(201),
  custCredit: id(204),
  custRegion: id(206),
  regionName: id(301),
  regionCountry: id(303),
  taskStatus: id(502),
  taskHours: id(503),
  taskCost: id(504),
  taskDue: id(505),
  taskDeal: id(507),
  fromDeal: id(601),
  toDeal: id(602),
  handoverValue: id(603),
  contactTitle: id(701),
};

const STATUS_OPEN: Node = { k: 'option', fieldId: id(502), id: 'open' };

describe('checkFormula on the corpus', () => {
  const corpus = loadCorpus();
  const runnable = corpus.filter((ex) => {
    if (missingFunctions(ex).length > 0) return false;
    const e = ex.expected;
    if ('issues' in e) return !PARSE_CODES.has((e.issues[0] as { code: string }).code);
    return true;
  });

  it('runs every example whose functions all exist', () => {
    // Without the function library only function-free examples run, and those naming a
    // function outside FUNCTION_NAMES (unknown_function).
    expect(runnable.length).toBeGreaterThan(400);
  });

  it('gives the exact issue, the expected type, and a plan for every value or error', () => {
    const failures: string[] = [];
    for (const ex of runnable) {
      const parsed = parseFormula(ex.formula);
      if (!parsed.ok) {
        failures.push(`${ex.name}: parse ${JSON.stringify(parsed.issues)}`);
        continue;
      }
      const opts = { ...ex.options, textLength: ex.formula.length };
      const r = checkFormula(parsed.ast, envFromJson(ex.env), opts);
      const e = ex.expected;
      if ('issues' in e) {
        const want = e.issues.map(({ span: _span, ...rest }) => rest);
        if (r.ok || JSON.stringify(r.issues) !== JSON.stringify(want)) {
          failures.push(`${ex.name}: ${JSON.stringify(r.ok ? r.plan.type : r.issues)}`);
        }
      } else if (!r.ok) {
        failures.push(`${ex.name}: ${JSON.stringify(r.issues)}`);
      } else if ('type' in e && JSON.stringify(r.plan.type) !== JSON.stringify(e.type)) {
        failures.push(`${ex.name}: type ${JSON.stringify(r.plan.type)}`);
      } else if (JSON.stringify(JSON.parse(JSON.stringify(r.plan))) !== JSON.stringify(r.plan)) {
        failures.push(`${ex.name}: the plan is not JSON`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('names', () => {
  it('reads own and system fields, keeping the at of the name', () => {
    expect(plan('quantity').ast).toEqual({ k: 'field', id: F.quantity, at: [0, 8] });
    expect(plan(' created_at ').ast).toEqual({ k: 'field', id: 'createdAt', at: [1, 11] });
    expect(plan('id').type).toEqual({ record: DEAL });
    expect(plan('customer').type).toEqual({ record: CUSTOMER });
  });

  it('walks one and two references, giving via paths', () => {
    expect(plan('customer.name').ast).toEqual({
      k: 'field',
      id: F.custName,
      via: [F.customer],
      at: [0, 13],
    });
    const two = plan('customer.region.name');
    expect(two.ast).toEqual({
      k: 'field',
      id: F.regionName,
      via: [F.customer, F.custRegion],
      at: [0, 20],
    });
    expect(two.needs).toEqual([
      { k: 'via', path: [F.customer, F.custRegion], fields: [F.regionName] },
    ]);
    expect(two.deps).toEqual([F.customer]);
    expect(two.cross).toBe(true);
    const ref = plan('customer.region.country');
    expect(ref.ast).toMatchObject({ id: F.regionCountry, via: [F.customer, F.custRegion] });
    expect(ref.type).toEqual({ record: typeIdOf('country') });
  });

  it('refuses a third reference with relation_too_deep', () => {
    expect(issue('customer.region.country.name')).toEqual({
      code: 'relation_too_deep',
      from: 0,
      to: 28,
      span: 'customer.region.country.name',
    });
    expect(issue('old.customer.name')).toMatchObject({
      code: 'relation_too_deep',
      from: 0,
      to: 17,
    });
    expect(issue('customer.name.first')).toMatchObject({ code: 'unknown_name', name: 'first' });
    expect(issue('customer.logo')).toMatchObject({ code: 'not_allowed_here', from: 0, to: 13 });
  });

  it('names reverse relations only as the first argument of a rollup, with _by_ names', () => {
    const p = plan('COUNT(handover_by_from_deal) + COUNT(handover_by_to_deal)');
    expect(p.needs).toEqual([
      {
        k: 'rollup',
        key: rollupKey({ fn: 'COUNT', typeId: HANDOVER, fieldId: F.fromDeal }),
        fn: 'COUNT',
        typeId: HANDOVER,
        fieldId: F.fromDeal,
      },
      {
        k: 'rollup',
        key: rollupKey({ fn: 'COUNT', typeId: HANDOVER, fieldId: F.toDeal }),
        fn: 'COUNT',
        typeId: HANDOVER,
        fieldId: F.toDeal,
      },
    ]);
    expect(p.ast).toEqual({
      k: 'bin',
      op: '+',
      l: { k: 'rollup', fn: 'COUNT', typeId: HANDOVER, fieldId: F.fromDeal, at: [0, 28] },
      r: { k: 'rollup', fn: 'COUNT', typeId: HANDOVER, fieldId: F.toDeal, at: [31, 57] },
      at: [0, 57],
    });
    expect(issue('T_NUM(handover)')).toMatchObject({ code: 'unknown_name', name: 'handover' });
    expect(issue('handover_by_to_deal')).toMatchObject({
      code: 'unknown_name',
      name: 'handover_by_to_deal',
    });
    expect(issue('task.title')).toMatchObject({ code: 'unknown_name', name: 'task', to: 10 });
    expect(issue('T_NUM(task)')).toMatchObject({ code: 'unknown_name', from: 6, to: 10 });
  });

  it('looks a name up as field key, system name, variable, reverse relation, in that order', () => {
    // contact: the variables title, owner and note, and the reverse relation note.
    expect(plan('title', 'contact').ast).toEqual({ k: 'field', id: F.contactTitle, at: [0, 5] });
    expect(plan('owner', 'contact')).toMatchObject({ type: 'user', ast: { id: 'ownerId' } });
    expect(plan('note', 'contact')).toMatchObject({
      type: 'text',
      ast: { k: 'var', name: 'note' },
    });
    const r = check('COUNT(note)', 'contact');
    expect(r.ok && r.plan.needs.length > 0).toBe(false);
    // A hand-made env where one name is everything at once.
    const related = envFromJson('note');
    const env = {
      field: (n: string) => (n === 'a' ? { id: 'fa', type: 'number' as const } : undefined),
      variable: (n: string) => (n === 'a' || n === 'b' ? ('text' as const) : undefined),
      reverse: (n: string) =>
        n === 'a' || n === 'b' || n === 'c'
          ? { typeId: 'tr', fieldId: `r${n}`, env: related }
          : undefined,
    };
    const run = (src: string) => {
      const parsed = parseFormula(src);
      if (!parsed.ok) throw new Error(src);
      return checkFormula(parsed.ast, env);
    };
    expect(run('a')).toMatchObject({ ok: true, plan: { type: 'number', ast: { k: 'field' } } });
    expect(run('b')).toMatchObject({ ok: true, plan: { type: 'text', ast: { k: 'var' } } });
    expect(run('c')).toEqual({
      ok: false,
      issues: [{ code: 'unknown_name', from: 0, to: 1, name: 'c' }],
    });
    expect(run('COUNT(c)')).toMatchObject({
      ok: true,
      plan: { type: 'number', ast: { k: 'rollup', fieldId: 'rc' } },
    });
  });

  it('reads variables: values alone, record variables with one field', () => {
    expect(plan('threshold + 1')).toMatchObject({
      cross: false,
      needs: [],
      ast: { l: { k: 'var', name: 'threshold', at: [0, 9] } },
    });
    const old = plan('old.stage');
    expect(old.ast).toEqual({ k: 'var', name: 'old', fieldId: F.stage, at: [0, 9] });
    expect(old).toMatchObject({ cross: true, deps: [], needs: [] });
    expect(issue('old')).toMatchObject({ code: 'not_allowed_here', from: 0, to: 3 });
    expect(issue('threshold.x')).toMatchObject({ code: 'unknown_name', name: 'x' });
  });

  it('never answers inherited object members', () => {
    for (const name of ['__proto__', 'constructor', 'prototype', '__definegetter__']) {
      expect(issue(name)).toMatchObject({ code: 'unknown_name', name });
    }
    expect(issue('customer.__proto__')).toMatchObject({ code: 'unknown_name', name: '__proto__' });
    expect(issue('old.constructor')).toMatchObject({ code: 'unknown_name', name: 'constructor' });
  });
});

describe('choice options', () => {
  it('names an option by id or by any label, on either side', () => {
    const byId = plan('stage = "won"');
    expect(byId.ast).toMatchObject({
      r: { k: 'option', fieldId: F.stage, id: 'won', at: [8, 13] },
    });
    expect(plan('stage = "Gagné"').ast).toMatchObject({ r: { k: 'option', id: 'won' } });
    expect(plan('"Won" <> stage').ast).toMatchObject({
      l: { k: 'option', fieldId: F.stage, id: 'won', at: [0, 5] },
    });
    expect(plan('customer.segment = "Gros"').ast).toMatchObject({
      r: { k: 'option', id: 'wholesale' },
    });
  });

  it('refuses an unknown or ambiguous option, covering the literal', () => {
    expect(issue('priority = "Haute"')).toEqual({
      code: 'ambiguous_option',
      from: 11,
      to: 18,
      span: '"Haute"',
    });
    expect(issue('stage = "WON"')).toMatchObject({ code: 'unknown_option', span: '"WON"' });
    expect(issue('stage = ""')).toMatchObject({ code: 'unknown_option', span: '""' });
  });

  it('names options in the arguments a definition marks with options', () => {
    const p = plan('T_IN(stage, "Won", "lost", BLANK)');
    expect(p.ast).toMatchObject({
      k: 'call',
      fn: 'T_IN',
      args: [
        { k: 'field', id: F.stage },
        { k: 'option', fieldId: F.stage, id: 'won', at: [12, 17] },
        { k: 'option', fieldId: F.stage, id: 'lost', at: [19, 25] },
        { k: 'blank' },
      ],
      argTypes: [
        { choice: F.stage },
        { choice: F.stage },
        { choice: F.stage },
        { choice: F.stage },
      ],
      type: 'boolean',
    });
    expect(plan('T_IN(tags, "VIP")').ast).toMatchObject({
      args: [{ k: 'field' }, { k: 'option', fieldId: F.tags, id: 'vip' }],
    });
    expect(issue('T_IN(stage, "Won", "Nope")')).toMatchObject({
      code: 'unknown_option',
      span: '"Nope"',
    });
    expect(issue('T_IN(priority, "Haute")')).toMatchObject({ code: 'ambiguous_option' });
    // Not a choice: the literal stays text.
    expect(plan('T_IN(title, "Won")').ast).toMatchObject({ args: [{}, { k: 'text', v: 'Won' }] });
  });

  it('appends the option id and label pairs for a definition with label', () => {
    expect(plan('T_LABEL(stage)').ast).toEqual({
      k: 'call',
      fn: 'T_LABEL',
      args: [
        { k: 'field', id: F.stage, at: [8, 13] },
        { k: 'text', v: 'open' },
        { k: 'text', v: 'Open' },
        { k: 'text', v: 'won' },
        { k: 'text', v: 'Won' },
        { k: 'text', v: 'lost' },
        { k: 'text', v: 'Lost' },
        { k: 'text', v: 'hold' },
        { k: 'text', v: 'hold' },
      ],
      argTypes: [{ choice: F.stage }, ...Array(8).fill('text')],
      type: 'text',
      at: [0, 14],
    });
  });
});

describe('calls', () => {
  it('checks the name, allow, the arguments, their number and their types', () => {
    expect(issue('NOPE_FN(nope)')).toMatchObject({ code: 'unknown_function', from: 0, to: 7 });
    expect(issue('T_NUM(nope)')).toMatchObject({ code: 'unknown_name', name: 'nope' });
    expect(issue('T_NUM(1, nope)')).toMatchObject({ code: 'unknown_name', name: 'nope' });
    expect(issue('T_NUM(1, 2)')).toEqual({
      code: 'wrong_arguments',
      from: 0,
      to: 11,
      span: 'T_NUM(1, 2)',
    });
    expect(issue('T_NUM("a")')).toMatchObject({ code: 'type_mismatch', span: '"a"' });
    expect(issue('T_KEEP(active, 1, "x")')).toMatchObject({ code: 'type_mismatch', span: '"x"' });
    // A rule that names no argument covers the whole call.
    expect(issue('1 & T_ANY(tags)')).toMatchObject({ code: 'type_mismatch', span: 'T_ANY(tags)' });
    expect(issue('T_NUM(quantity WHERE quantity > 1)')).toMatchObject({
      code: 'not_allowed_here',
      span: 'quantity > 1',
    });
  });

  it('gives a BLANK argument the type its place demands', () => {
    expect(plan('T_NUM(BLANK)').ast).toMatchObject({ argTypes: ['number'], type: 'number' });
    expect(plan('T_KEEP(active, BLANK, quantity)')).toMatchObject({
      type: 'number',
      ast: { argTypes: ['boolean', 'number', 'number'] },
    });
    expect(plan('T_KEEP(active, BLANK, BLANK)', 'deal', { expect: 'money' }).type).toBe('money');
    expect(plan('T_IN(title, BLANK)').ast).toMatchObject({ argTypes: ['text', 'text'] });
  });

  it('types a lone BLANK branch as text, not as the type of a condition beside it', () => {
    // docs/FORMULAS.md, "BLANK": a branch takes the type of the other branches; alone, text.
    expect(plan('T_IF(active, BLANK)')).toMatchObject({
      type: 'text',
      ast: { argTypes: ['boolean', 'text'] },
    });
    expect(plan('T_IF(active, BLANK)', 'deal', { expect: 'number' }).type).toBe('number');
    expect(plan('T_IF(active, BLANK, BLANK)').type).toBe('text');
    expect(plan('T_IF(quantity > 1, BLANK, quantity)').type).toBe('number');
    expect(plan('T_IF(active, stage, BLANK)').type).toEqual({ choice: F.stage });
    expect(plan('T_IF(active, tags, BLANK)').type).toEqual({ list: { choice: F.tags } });
    expect(plan('T_IF(BLANK, 1, 2)').ast).toMatchObject({
      argTypes: ['boolean', 'number', 'number'],
    });
  });
});

describe('rollups', () => {
  it('types rollups from the fixed table', () => {
    const typeOf = (src: string) => plan(src).type;
    expect(typeOf('COUNT(task)')).toBe('number');
    expect(typeOf('COUNT(task.status)')).toBe('number');
    expect(typeOf('SUM(task.hours)')).toBe('number');
    expect(typeOf('SUM(task.cost)')).toBe('money');
    expect(typeOf('AVG(task.hours)')).toBe('number');
    expect(typeOf('AVG(task.cost)')).toBe('money');
    expect(typeOf('MIN(task.due)')).toBe('date');
    expect(typeOf('MAX(task.created_at)')).toBe('dateTime');
    expect(typeOf('MAX(handover_by_to_deal.value)')).toBe('money');
    expect(issue('SUM(task)')).toMatchObject({ code: 'type_mismatch', span: 'task' });
    expect(issue('SUM(task.due)')).toMatchObject({ code: 'type_mismatch', span: 'task.due' });
    expect(issue('AVG(task.title)')).toMatchObject({ code: 'type_mismatch', span: 'task.title' });
    expect(issue('MIN(task.status)')).toMatchObject({ code: 'type_mismatch', span: 'task.status' });
    expect(issue('MAX(task.done)')).toMatchObject({ code: 'type_mismatch', span: 'task.done' });
    expect(issue('COUNT(task, task)')).toMatchObject({ code: 'wrong_arguments', from: 0, to: 17 });
    expect(issue('SUM(task.nope)')).toMatchObject({ code: 'unknown_name', name: 'nope' });
    expect(issue('SUM(task.deal.budget)')).toMatchObject({ code: 'relation_too_deep' });
    expect(issue('SUM(task.hours.x)')).toMatchObject({ code: 'unknown_name', name: 'x' });
  });

  it('gives the rollup node and its need', () => {
    const p = plan('SUM(task.hours WHERE status = "Open") + SUM(task.hours WHERE status = "Open")');
    const where = {
      k: 'bin',
      op: '=',
      l: { k: 'field', id: F.taskStatus, at: [21, 27] },
      r: { k: 'option', fieldId: F.taskStatus, id: 'open', at: [30, 36] },
      at: [21, 36],
    };
    const node = {
      k: 'rollup',
      fn: 'SUM',
      typeId: TASK,
      fieldId: F.taskDeal,
      measure: F.taskHours,
      where,
    };
    expect(p.ast).toMatchObject({ k: 'bin', l: { ...node, at: [0, 37] } });
    // One need per distinct rollup; the key ignores positions.
    expect(p.needs).toEqual([
      {
        k: 'rollup',
        key: rollupKey(node),
        fn: 'SUM',
        typeId: TASK,
        fieldId: F.taskDeal,
        measure: F.taskHours,
        where: {
          v: 1,
          root: { op: 'eq', left: { field: F.taskStatus }, right: { value: 'open' } },
        },
      },
    ]);
    expect(p).toMatchObject({ deps: [], cross: true, volatile: false });
  });

  it('checks WHERE as a boolean over the related type', () => {
    expect(issue('COUNT(task WHERE hours)')).toMatchObject({
      code: 'type_mismatch',
      span: 'hours',
    });
    expect(issue('COUNT(task WHERE hours > quantity)')).toMatchObject({
      code: 'unknown_name',
      name: 'quantity',
    });
    expect(issue('COUNT(task WHERE status = "Won")')).toMatchObject({
      code: 'unknown_option',
      span: '"Won"',
    });
    // BLANK passes the boolean rule of WHERE but is no condition of the subset.
    expect(issue('COUNT(task WHERE BLANK)')).toEqual({
      code: 'where_not_filterable',
      from: 17,
      to: 22,
      span: 'BLANK',
    });
  });

  it('gives Need.where, the WHERE translated to a version 1 condition', () => {
    const p = plan('COUNT(task WHERE status = "Open")');
    expect(p.needs).toEqual([
      {
        k: 'rollup',
        key: rollupKey({
          fn: 'COUNT',
          typeId: TASK,
          fieldId: F.taskDeal,
          where: { k: 'bin', op: '=', l: { k: 'field', id: F.taskStatus }, r: STATUS_OPEN },
        }),
        fn: 'COUNT',
        typeId: TASK,
        fieldId: F.taskDeal,
        where: {
          v: 1,
          root: { op: 'eq', left: { field: F.taskStatus }, right: { value: 'open' } },
        },
      },
    ]);
    // The fields of WHERE are the related type's: no deps, no filterOps of the own record.
    expect(p).toMatchObject({ deps: [], cross: true, volatile: false });
    expect(p.filterOps).toBeUndefined();
    const flat = plan('COUNT(task WHERE status = "Open" AND hours > 2 AND NOT done)');
    expect(flat.needs[0]).toMatchObject({
      where: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: F.taskStatus }, right: { value: 'open' } },
            { op: 'gt', left: { field: F.taskHours }, right: { value: 2 } },
            { op: 'not', arg: { op: 'eq', left: { field: id(506) }, right: { value: true } } },
          ],
        },
      },
    });
  });

  it('refuses a WHERE outside the subset with where_not_filterable covering it', () => {
    expect(issue('COUNT(task WHERE hours * 2 > 8)')).toEqual({
      code: 'where_not_filterable',
      from: 17,
      to: 30,
      span: 'hours * 2 > 8',
    });
    expect(issue('COUNT(task WHERE hours > hours)')).toEqual({
      code: 'where_not_filterable',
      from: 17,
      to: 30,
      span: 'hours > hours',
    });
    expect(issue('COUNT(task WHERE deal.title = "x")')).toEqual({
      code: 'where_not_filterable',
      from: 17,
      to: 33,
      span: 'deal.title = "x"',
    });
    expect(issue('COUNT(deal WHERE notes = "urgent")', 'customer')).toEqual({
      code: 'where_not_filterable',
      from: 17,
      to: 33,
      span: 'notes = "urgent"',
    });
    expect(issue('SUM(task.hours WHERE T_NUM(hours) > 1)')).toEqual({
      code: 'where_not_filterable',
      from: 21,
      to: 37,
      span: 'T_NUM(hours) > 1',
    });
    // An outer formula keeps its own issues first: the WHERE is read before the rollup's type.
    expect(issue('SUM(task.title WHERE hours * 2 > 8)')).toMatchObject({ code: 'type_mismatch' });
  });

  it('makes the plan volatile for a volatile call inside WHERE', () => {
    const p = plan('COUNT(task WHERE due < T_NOW())');
    expect(p).toMatchObject({ volatile: true, cross: true, type: 'number' });
    // A registered volatile function without arguments is the condition variable of its type.
    expect(p.needs[0]).toMatchObject({
      where: { v: 1, root: { op: 'lt', left: { field: F.taskDue }, right: { var: 'today' } } },
    });
    expect(p.ast).toMatchObject({
      k: 'rollup',
      where: { r: { k: 'call', fn: 'T_NOW', args: [], argTypes: [], type: 'date', at: [23, 30] } },
    });
    expect(
      issue('COUNT(task WHERE due < T_NOW())', 'deal', { allow: { volatile: false } }),
    ).toEqual({ code: 'not_allowed_here', from: 23, to: 30, span: 'T_NOW()' });
  });
});

describe('check options', () => {
  it('allow.volatile refuses volatile functions', () => {
    expect(plan('T_NOW()').volatile).toBe(true);
    expect(issue('close_date < T_NOW()', 'deal', { allow: { volatile: false } })).toEqual({
      code: 'not_allowed_here',
      from: 13,
      to: 20,
      span: 'T_NOW()',
    });
    expect(plan('close_date', 'deal', { allow: { volatile: false } }).volatile).toBe(false);
  });

  it('allow.cross refuses via paths, record variables and rollups', () => {
    const opts = { allow: { cross: false } };
    expect(issue('title & customer.name', 'deal', opts)).toMatchObject({
      code: 'not_allowed_here',
      span: 'customer.name',
    });
    expect(issue('old.title', 'deal', opts)).toMatchObject({ code: 'not_allowed_here', to: 9 });
    expect(issue('1 + COUNT(task)', 'deal', opts)).toMatchObject({
      code: 'not_allowed_here',
      span: 'COUNT(task)',
    });
    expect(plan('customer', 'deal', opts)).toMatchObject({ cross: false, deps: [F.customer] });
    expect(plan('threshold * 2', 'deal', opts).cross).toBe(false);
  });

  it('allow.rollup refuses rollups only', () => {
    const opts = { allow: { rollup: false } };
    expect(issue('COUNT(task) > 0', 'deal', opts)).toEqual({
      code: 'not_allowed_here',
      from: 0,
      to: 11,
      span: 'COUNT(task)',
    });
    expect(plan('customer.name & old.title', 'deal', opts).cross).toBe(true);
  });

  it('expect: the result type must equal it; BLANK alone meets any', () => {
    expect(plan('quantity', 'deal', { expect: 'number' }).type).toBe('number');
    expect(issue(' quantity ', 'deal', { expect: 'text' })).toEqual({
      code: 'result_type',
      from: 0,
      to: 10,
      span: ' quantity ',
    });
    expect(plan('BLANK', 'deal', { expect: { choice: F.stage } }).type).toEqual({
      choice: F.stage,
    });
    expect(plan('BLANK').type).toBe('text');
    // Without the text's length the issue covers the root node.
    const parsed = parseFormula(' (quantity) ');
    if (!parsed.ok) throw new Error('parse');
    expect(checkFormula(parsed.ast, envFromJson('deal'), { expect: 'boolean' })).toEqual({
      ok: false,
      issues: [{ code: 'result_type', from: 2, to: 10 }],
    });
    // Walk issues come first.
    expect(issue('1 + "a"', 'deal', { expect: 'boolean' })).toMatchObject({
      code: 'type_mismatch',
    });
  });

  it('moneyRound accepts money built from rounded parts and joins', () => {
    const opts = { moneyRound: true };
    for (const src of [
      'budget + line_total - unit_price',
      '-old.budget + customer.credit_limit',
      'T_ROUND(budget * 1.5)',
      'T_KEEP(active, budget, T_ROUND(unit_price / 3)) + SUM(task.cost)',
      'MIN(task.cost) - MAX(handover_by_to_deal.value)',
      'T_KEEP(active, budget, BLANK)',
      'budget / unit_price',
      'T_ROUND(budget) * 2 > budget',
    ]) {
      expect(check(src, 'deal', opts).ok, src).toBe(true);
    }
  });

  it('moneyRound refuses the first unrounded money part', () => {
    const opts = { moneyRound: true };
    expect(issue('budget + T_KEEP(active, budget, budget * 2)', 'deal', opts)).toEqual({
      code: 'money_needs_round',
      from: 32,
      to: 42,
      span: 'budget * 2',
    });
    expect(issue('budget - AVG(task.cost)', 'deal', opts)).toMatchObject({
      code: 'money_needs_round',
      span: 'AVG(task.cost)',
    });
    expect(issue('T_ROUND(budget) * 2', 'deal', opts)).toMatchObject({
      code: 'money_needs_round',
      span: 'T_ROUND(budget) * 2',
    });
    // result_type comes before money_needs_round; without moneyRound the same is accepted.
    expect(issue('budget * 2', 'deal', { moneyRound: true, expect: 'number' })).toMatchObject({
      code: 'result_type',
    });
    expect(check('budget + T_KEEP(active, budget, budget * 2)').ok).toBe(true);
    expect(check('AVG(task.cost)').ok).toBe(true);
  });
});

describe('the plan', () => {
  const src =
    'title & customer.name & customer.region.name & customer.country & COUNT(task) & ' +
    'COUNT(task) & old.title & threshold & T_NOW()';

  it('lists deps, needs, volatile, cross, nodes and filterOps', () => {
    const p = plan(src);
    expect(p.v).toBe(1);
    expect(p.type).toBe('text');
    expect(p.deps).toEqual([F.title, F.customer]);
    expect(p.needs).toEqual([
      { k: 'via', path: [F.customer], fields: [F.custName, id(202)] },
      { k: 'via', path: [F.customer, F.custRegion], fields: [F.regionName] },
      {
        k: 'rollup',
        key: rollupKey({ fn: 'COUNT', typeId: TASK, fieldId: F.taskDeal }),
        fn: 'COUNT',
        typeId: TASK,
        fieldId: F.taskDeal,
      },
    ]);
    expect(p.volatile).toBe(true);
    expect(p.cross).toBe(true);
    expect(p.nodes).toBe(17);
    expect(p.filterOps).toEqual({
      [F.title]: ['eq', 'ne', 'in', 'contains', 'startsWith', 'empty'],
      [F.customer]: ['eq', 'ne', 'in', 'empty'],
    });
  });

  it('keeps own-field plans local and sorted', () => {
    const p = plan('discount * quantity + quantity');
    expect(p).toMatchObject({
      deps: [F.quantity, F.discount],
      needs: [],
      volatile: false,
      cross: false,
      nodes: 5,
    });
    expect(plan('1 + 2').filterOps).toBeUndefined();
  });

  it('is JSON: a round trip gives the same plan, and the tree is left unchanged', () => {
    const parsed = parseFormula(src);
    if (!parsed.ok) throw new Error('parse');
    const before = JSON.stringify(parsed.ast);
    const r = checkFormula(parsed.ast, envFromJson('deal'));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(JSON.parse(JSON.stringify(r.plan))).toEqual(r.plan);
    expect(JSON.stringify(parsed.ast)).toBe(before);
    for (const s of [
      'T_LABEL(stage)',
      'SUM(task.cost WHERE status = "Open")',
      'T_IN(tags, "VIP")',
    ]) {
      const q = plan(s);
      expect(JSON.parse(JSON.stringify(q))).toEqual(q);
    }
  });
});

// @vitest-environment node
// The corpus is well formed: every example uses a known env, encodes its values for their
// types, names a unique example and places every issue on the text it covers. It is the
// specification of the language (docs/FORMULAS.md, "The corpus"), so a malformed example would
// mislead every later step.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FORMULA_ERROR_CODES, FORMULA_ISSUE_CODES, type FType } from '../src/types.ts';
import {
  callsOf,
  type EncodedValue,
  type EnvJson,
  type Example,
  type Expected,
  FUNCTION_NAMES,
  loadCorpus,
  loadCorpusFiles,
  loadCorrections,
  loadEnvs,
  OPERATORS,
  operatorsOf,
} from './corpus-format.ts';

const envs = loadEnvs();
const files = loadCorpusFiles();
const examples = files.flatMap(({ file, examples }) => examples.map((e) => ({ e, file })));

/** The files of the function-free examples; they never call a name of `FUNCTION_NAMES`. */
const FUNCTION_FREE_FILES = [
  'syntax',
  'literals',
  'operators',
  'empty',
  'types',
  'names',
  'options',
  'relations',
  'variables',
  'errors',
  'limits',
];

/** The files of the function examples (T07BS03) and the reference example. */
const FUNCTION_FILES = [
  'logic',
  'text',
  'number',
  'money',
  'dates',
  'rollups',
  'volatile',
  'purposes',
  'steps',
];

const formulasDoc = readFileSync(new URL('../../../docs/FORMULAS.md', import.meta.url), 'utf8');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/;
const SYSTEM = {
  id: 'id',
  owner: 'ownerId',
  created_at: 'createdAt',
  created_by: 'createdBy',
  updated_at: 'updatedAt',
  updated_by: 'updatedBy',
} as const;
const SYSTEM_IDS = new Set<string>(Object.values(SYSTEM));
const FILTER_OPS = new Set([
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'in',
  'contains',
  'startsWith',
  'hasAny',
  'hasAll',
  'empty',
]);
const SCALARS = new Set([
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
  'duration',
  'user',
]);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const keysWithin = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((k) => allowed.includes(k));

const typeIds = new Set(Object.values(envs).map((env) => env.typeId));
/** Every choice and multiple-choice field by id, with its options. */
const choiceFields = new Map<string, { id: string; labels: string[] }[]>();
for (const env of Object.values(envs)) {
  for (const field of Object.values(env.fields)) {
    if (field.options) choiceFields.set(field.id, field.options);
  }
}

function validType(t: unknown): t is FType {
  if (typeof t === 'string') return SCALARS.has(t);
  if (!isObject(t) || Object.keys(t).length !== 1) return false;
  if ('record' in t) return typeof t.record === 'string' && typeIds.has(t.record);
  if ('choice' in t) return typeof t.choice === 'string' && choiceFields.has(t.choice);
  if ('list' in t) return validType(t.list);
  return false;
}

function validDate(s: unknown): boolean {
  if (typeof s !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function validDateTime(s: unknown): boolean {
  if (typeof s !== 'string') return false;
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && d.toISOString() === s;
}

const only = (v: unknown, key: string): v is Record<string, unknown> =>
  isObject(v) && Object.keys(v).length === 1 && key in v;

/** A value encoded for type `t`; an empty list is written `null`. */
function validValue(t: FType, v: unknown): boolean {
  if (v === null) return true;
  if (typeof t === 'string') {
    switch (t) {
      case 'text':
        return typeof v === 'string';
      case 'boolean':
        return typeof v === 'boolean';
      case 'number':
        return only(v, 'num') && typeof v.num === 'string' && DECIMAL.test(v.num);
      case 'money':
        return (
          isObject(v) &&
          keysWithin(v, ['money', 'currency']) &&
          typeof v.money === 'string' &&
          DECIMAL.test(v.money) &&
          typeof v.currency === 'string' &&
          /^[A-Z]{3}$/.test(v.currency)
        );
      case 'date':
        return only(v, 'date') && validDate(v.date);
      case 'dateTime':
        return only(v, 'dateTime') && validDateTime(v.dateTime);
      case 'duration':
        return only(v, 'ms') && typeof v.ms === 'string' && DECIMAL.test(v.ms);
      case 'user':
        return typeof v === 'string' && UUID.test(v);
    }
  }
  if ('record' in t) return typeof v === 'string' && UUID.test(v);
  if ('choice' in t) {
    return typeof v === 'string' && (choiceFields.get(t.choice) ?? []).some((o) => o.id === v);
  }
  return Array.isArray(v) && v.length > 0 && v.every((x) => x !== null && validValue(t.list, x));
}

/** A value of some type: for rollups, whose types the corpus does not state. */
function validAnyValue(v: EncodedValue): boolean {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (Array.isArray(v)) return v.every(validAnyValue);
  return (['number', 'money', 'date', 'dateTime', 'duration'] as const).some((t) =>
    validValue(t, v),
  );
}

/** The field a dotted path reaches from `env`, walking reference targets. */
function resolvePath(env: EnvJson, path: string[]): { type: FType } | undefined {
  let current: EnvJson | undefined = env;
  for (const [i, segment] of path.entries()) {
    const field: EnvJson['fields'][string] | undefined = current?.fields[segment];
    if (!field) return undefined;
    if (i === path.length - 1) return field;
    current = field.target === undefined ? undefined : envs[field.target];
  }
  return undefined;
}

function fieldById(env: EnvJson, id: string) {
  return Object.values(env.fields).find((f) => f.id === id);
}

function expectedIssues(expected: Expected, formula: string): string[] {
  if (!('issues' in expected)) return [];
  const problems: string[] = [];
  if (!Array.isArray(expected.issues) || expected.issues.length !== 1) {
    return ['issues must hold exactly one issue'];
  }
  for (const issue of expected.issues) {
    if (!isObject(issue) || !keysWithin(issue, ['code', 'from', 'to', 'span', 'name'])) {
      problems.push('issue has unknown members');
      continue;
    }
    if (!(FORMULA_ISSUE_CODES as readonly string[]).includes(issue.code)) {
      problems.push(`unknown issue code ${issue.code}`);
    }
    const { from, to } = issue;
    if (!Number.isInteger(from) || !Number.isInteger(to)) problems.push('from/to not integers');
    if (!(0 <= from && from <= to && to <= formula.length)) problems.push('from/to out of range');
    if (formula.slice(from, to) !== issue.span) problems.push('span is not the text at from/to');
    if ((issue.code === 'unknown_name') !== (typeof issue.name === 'string')) {
      problems.push('name is set exactly for unknown_name');
    }
  }
  return problems;
}

function expectedProblems(expected: unknown, formula: string): string[] {
  if (!isObject(expected)) return ['expected is not an object'];
  if ('issues' in expected) {
    if (!keysWithin(expected, ['issues'])) return ['issues with other members'];
    return expectedIssues(expected as Expected, formula);
  }
  if ('error' in expected) {
    if (!keysWithin(expected, ['error'])) return ['error with other members'];
    return (FORMULA_ERROR_CODES as readonly string[]).includes(expected.error as string)
      ? []
      : [`unknown error code ${String(expected.error)}`];
  }
  if (!keysWithin(expected, ['type', 'value']) || !('type' in expected && 'value' in expected)) {
    return ['expected is none of { type, value }, { error }, { issues }'];
  }
  if (!validType(expected.type)) return ['expected type is not a known FType'];
  return validValue(expected.type, expected.value) ? [] : ['expected value does not fit its type'];
}

function exampleProblems(e: Example): string[] {
  const problems: string[] = [];
  if (
    !keysWithin(e as unknown as Record<string, unknown>, [
      'name',
      'formula',
      'env',
      'record',
      'expected',
      'options',
      'ctx',
    ])
  ) {
    problems.push('unknown member');
  }
  if (typeof e.name !== 'string' || e.name.length === 0) problems.push('name');
  if (typeof e.formula !== 'string') return [...problems, 'formula is not a string'];
  const env = envs[e.env];
  if (!env) return [...problems, `unknown env ${e.env}`];
  if (e.record !== null) {
    if (!isObject(e.record)) problems.push('record is neither null nor an object');
    else {
      for (const [id, value] of Object.entries(e.record)) {
        const field = fieldById(env, id);
        if (!field) problems.push(`record names no field ${id}`);
        else if (!validValue(field.type, value)) problems.push(`record value of ${id}`);
      }
    }
  }
  problems.push(...expectedProblems(e.expected, e.formula));
  if (e.options !== undefined) {
    const o = e.options as Record<string, unknown>;
    if (!isObject(o) || !keysWithin(o, ['expect', 'allow', 'moneyRound'])) problems.push('options');
    else {
      if (o.expect !== undefined && !validType(o.expect)) problems.push('options.expect');
      if (o.moneyRound !== undefined && typeof o.moneyRound !== 'boolean') {
        problems.push('options.moneyRound');
      }
      if (o.allow !== undefined) {
        const a = o.allow;
        if (
          !isObject(a) ||
          !keysWithin(a, ['volatile', 'cross', 'rollup']) ||
          !Object.values(a).every((x) => typeof x === 'boolean')
        ) {
          problems.push('options.allow');
        }
      }
    }
  }
  if (e.ctx !== undefined) problems.push(...contextProblems(e, env));
  return problems;
}

function contextProblems(e: Example, env: EnvJson): string[] {
  const c = e.ctx as Record<string, unknown>;
  const problems: string[] = [];
  const allowed = ['now', 'today', 'timeZone', 'userId', 'deadlineMs', 'via', 'rollups', 'vars'];
  if (!isObject(c) || !keysWithin(c, allowed)) return ['ctx has unknown members'];
  if (c.now !== undefined && !validDateTime(c.now)) problems.push('ctx.now');
  if (c.today !== undefined && !validDate(c.today)) problems.push('ctx.today');
  if (c.timeZone !== undefined && typeof c.timeZone !== 'string') problems.push('ctx.timeZone');
  if (c.userId !== undefined && c.userId !== null) {
    if (typeof c.userId !== 'string' || !UUID.test(c.userId)) problems.push('ctx.userId');
  }
  if (c.deadlineMs !== undefined) {
    if (typeof c.deadlineMs !== 'number' || c.deadlineMs < 0) problems.push('ctx.deadlineMs');
  }
  if (c.via !== undefined) {
    if (!isObject(c.via)) problems.push('ctx.via');
    else {
      for (const [dotted, value] of Object.entries(c.via)) {
        const path = dotted.split('.');
        const field = path.length >= 2 ? resolvePath(env, path) : undefined;
        if (!field) problems.push(`ctx.via names no field: ${dotted}`);
        else if (!validValue(field.type, value)) problems.push(`ctx.via value of ${dotted}`);
      }
    }
  }
  if (c.rollups !== undefined) {
    if (!Array.isArray(c.rollups) || !c.rollups.every(validAnyValue)) problems.push('ctx.rollups');
  }
  if (c.vars !== undefined) {
    if (!isObject(c.vars)) problems.push('ctx.vars');
    else {
      for (const [name, value] of Object.entries(c.vars)) {
        const declared = env.vars?.[name];
        if (declared === undefined) {
          problems.push(`ctx.vars names an unknown variable ${name}`);
          continue;
        }
        const recordEnv =
          isObject(declared) && 'record' in declared ? envs[declared.record] : undefined;
        if (recordEnv) {
          if (!isObject(value)) problems.push(`ctx.vars.${name} is not a record`);
          else {
            for (const [fieldName, v] of Object.entries(value)) {
              const field = recordEnv.fields[fieldName];
              if (!field || !validValue(field.type, v as EncodedValue)) {
                problems.push(`ctx.vars.${name}.${fieldName}`);
              }
            }
          }
        } else if (!validValue(declared as FType, value)) {
          problems.push(`ctx.vars.${name}`);
        }
      }
    }
  }
  return problems;
}

describe('formula corpus: environments', () => {
  it('every env is well formed', () => {
    const problems: string[] = [];
    for (const [name, env] of Object.entries(envs)) {
      if (!UUID.test(env.typeId)) problems.push(`${name}: typeId`);
      for (const [key, field] of Object.entries(env.fields)) {
        const at = `${name}.${key}`;
        if (!/^[a-z_][a-z0-9_]*$/.test(key)) problems.push(`${at}: key`);
        const system = (SYSTEM as Record<string, string>)[key];
        if (system !== undefined ? field.id !== system : !UUID.test(field.id)) {
          problems.push(`${at}: id`);
        }
        if (!validType(field.type)) problems.push(`${at}: type`);
        const t = field.type as FType;
        const choiceOf = typeof t === 'object' && 'list' in t ? t.list : t;
        if (typeof choiceOf === 'object' && 'choice' in choiceOf) {
          if (choiceOf.choice !== field.id) problems.push(`${at}: choice of another field`);
          if (!field.options?.every((o) => /^[A-Za-z0-9_-]{1,64}$/.test(o.id))) {
            problems.push(`${at}: options`);
          }
        } else if (field.options !== undefined) problems.push(`${at}: options on a non-choice`);
        if (field.target !== undefined) {
          const target = envs[field.target];
          if (!target || typeof t !== 'object' || !('record' in t) || t.record !== target.typeId) {
            problems.push(`${at}: target`);
          }
        } else if (typeof t === 'object' && 'record' in t && !SYSTEM_IDS.has(field.id)) {
          problems.push(`${at}: reference without target`);
        }
        if (field.filterOps && !field.filterOps.every((op) => FILTER_OPS.has(op))) {
          problems.push(`${at}: filterOps`);
        }
        if (field.filterOps && !field.filterOps.includes('empty')) {
          problems.push(`${at}: filterOps without empty`);
        }
      }
      for (const [key, rev] of Object.entries(env.reverse ?? {})) {
        const source = envs[rev.env];
        const field = source && fieldById(source, rev.fieldId);
        if (!source || source.typeId !== rev.typeId || field?.target !== name) {
          problems.push(`${name}: reverse ${key}`);
        }
      }
      for (const [key, v] of Object.entries(env.vars ?? {})) {
        const ok = isObject(v) && 'record' in v ? envs[v.record] !== undefined : validType(v);
        if (!ok) problems.push(`${name}: variable ${key}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('covers the field types, system names, relations and variables the corpus needs', () => {
    const deal = envs.deal as EnvJson;
    const fields = Object.values(deal.fields);
    const has = (pred: (f: EnvJson['fields'][string]) => boolean) => fields.some(pred);
    const scalar = (t: string) => has((f) => f.type === t);
    for (const t of ['text', 'number', 'money', 'boolean', 'date', 'dateTime', 'user']) {
      expect(scalar(t), t).toBe(true);
    }
    expect(has((f) => typeof f.type === 'object' && 'choice' in f.type)).toBe(true);
    expect(
      has((f) => typeof f.type === 'object' && 'list' in f.type && 'choice' in f.type.list),
    ).toBe(true);
    expect(
      has((f) => typeof f.type === 'object' && 'list' in f.type && 'record' in f.type.list),
    ).toBe(true);
    expect(has((f) => f.target !== undefined)).toBe(true);
    // longText: text with contains and startsWith only
    expect(
      has((f) => f.type === 'text' && f.filterOps?.join() === 'contains,startsWith,empty'),
    ).toBe(true);
    expect(has((f) => f.unusable === true)).toBe(true);
    for (const [name, id] of Object.entries(SYSTEM)) expect(deal.fields[name]?.id).toBe(id);
    // a second hop: a reference whose target has a reference
    expect(
      Object.values(envs).some((env) =>
        Object.values(env.fields).some(
          (f) =>
            f.target !== undefined &&
            Object.values(envs[f.target]?.fields ?? {}).some(
              (g) => g.target !== undefined && !SYSTEM_IDS.has(g.id),
            ),
        ),
      ),
    ).toBe(true);
    const reverse = Object.entries(deal.reverse ?? {});
    expect(reverse.some(([key]) => !key.includes('_by_'))).toBe(true);
    const byPairs = reverse.filter(([key]) => key.includes('_by_'));
    expect(byPairs.length).toBeGreaterThanOrEqual(2);
    expect(new Set(byPairs.map(([, r]) => r.typeId)).size).toBeLessThan(byPairs.length);
    expect(deal.vars?.old).toEqual({ record: 'deal' });
  });
});

describe('formula corpus: examples', () => {
  it('every corpus file is a non-empty array, and the function-free files exist', () => {
    for (const { file, examples } of files) {
      expect(Array.isArray(examples), file).toBe(true);
      expect(examples.length, file).toBeGreaterThan(0);
    }
    const names = files.map((f) => f.file);
    for (const f of FUNCTION_FREE_FILES) expect(names).toContain(`${f}.json`);
  });

  it('every example is well formed', () => {
    const problems = examples.flatMap(({ e, file }) =>
      exampleProblems(e).map((p) => `${file}: ${e.name}: ${p}`),
    );
    expect(problems).toEqual([]);
  });

  it('names are unique', () => {
    const seen = new Set<string>();
    const dupes = examples.map(({ e }) => e.name).filter((n) => seen.has(n) || !seen.add(n));
    expect(dupes).toEqual([]);
  });

  it('every operator occurs in a formula', () => {
    const used = new Set<string>();
    for (const { e } of examples) for (const op of operatorsOf(e.formula)) used.add(op);
    expect(OPERATORS.filter((op) => !used.has(op))).toEqual([]);
  });

  it('the function-free files call no function of design 4.3', () => {
    const calling = examples
      .filter(({ file }) => FUNCTION_FREE_FILES.includes(file.replace(/\.json$/, '')))
      .filter(({ e }) => callsOf(e.formula).length > 0)
      .map(({ e }) => e.name);
    expect(calling).toEqual([]);
  });

  it('holds at least 300 examples', () => {
    expect(examples.length).toBeGreaterThanOrEqual(300);
  });

  it('the function files and reference.json exist', () => {
    const names = files.map((f) => f.file);
    for (const f of [...FUNCTION_FILES, 'reference']) expect(names).toContain(`${f}.json`);
  });

  it('reference.json holds exactly one typical computed field that evaluates without error', () => {
    const reference = files.find((f) => f.file === 'reference.json')?.examples ?? [];
    expect(reference).toHaveLength(1);
    const [e] = reference as [Example];
    expect('type' in e.expected && 'value' in e.expected).toBe(true);
    expect((e.expected as { type: FType }).type).toBe('money');
    expect((e.expected as { value: EncodedValue }).value).not.toBeNull();
    expect(callsOf(e.formula)).toEqual(expect.arrayContaining(['IF', 'ROUND']));
    expect(e.options?.moneyRound).toBe(true);
  });

  it('every function is called in at least two examples and documented in FORMULAS.md', () => {
    const calls = new Map<string, number>(FUNCTION_NAMES.map((name) => [name, 0]));
    for (const { e } of examples) {
      for (const name of callsOf(e.formula)) calls.set(name, (calls.get(name) ?? 0) + 1);
    }
    expect([...calls].filter(([, n]) => n < 2).map(([name]) => name)).toEqual([]);
    const undocumented = FUNCTION_NAMES.filter(
      (name) => !new RegExp(`\x60${name}[(\x60]`).test(formulasDoc),
    );
    expect(undocumented).toEqual([]);
  });

  it('every issue code and every error code is expected by at least one example', () => {
    const codes = new Set<string>();
    for (const e of loadCorpus()) {
      if ('issues' in e.expected) for (const issue of e.expected.issues) codes.add(issue.code);
      if ('error' in e.expected) codes.add(e.expected.error);
    }
    expect(FORMULA_ISSUE_CODES.filter((c) => !codes.has(c))).toEqual([]);
    expect(FORMULA_ERROR_CODES.filter((c) => !codes.has(c))).toEqual([]);
  });

  it('every function has a wrong_arguments example, and a type_mismatch one where it has a type rule', () => {
    // ISBLANK and CONCAT take any type; NOW, TODAY and CURRENT_USER take no argument.
    const anyType = new Set(['ISBLANK', 'CONCAT', 'NOW', 'TODAY', 'CURRENT_USER']);
    const arity = new Set<string>();
    const typed = new Set<string>();
    for (const e of loadCorpus()) {
      if (!('issues' in e.expected)) continue;
      for (const issue of e.expected.issues) {
        if (issue.code === 'wrong_arguments') {
          const fn = /^([A-Z][A-Z0-9_]*)\(/.exec(issue.span)?.[1];
          if (fn !== undefined) arity.add(fn);
        }
        if (issue.code === 'type_mismatch') for (const fn of callsOf(e.formula)) typed.add(fn);
      }
    }
    expect(FUNCTION_NAMES.filter((name) => !arity.has(name))).toEqual([]);
    expect(FUNCTION_NAMES.filter((name) => !anyType.has(name) && !typed.has(name))).toEqual([]);
  });
});

describe('formula corpus: helpers', () => {
  it('callsOf finds calls by exact name, directly followed by a parenthesis', () => {
    expect(callsOf('MINUTE(x)')).toEqual(['MINUTE']);
    expect(callsOf('MIN(a, b) + MAX(c)')).toEqual(['MIN', 'MAX']);
    expect(callsOf('a AND b OR NOT (c)')).toEqual([]);
    expect(callsOf('NOT(c)')).toEqual(['NOT']);
    expect(callsOf('SUM (1)')).toEqual([]);
    expect(callsOf('"SUM(1)" & XSUM(2) & SUMM(3)')).toEqual([]);
  });

  it('operatorsOf tells unary from binary minus and calls from operators', () => {
    expect([...operatorsOf('1 - -2')].sort()).toEqual(['-', 'unary -']);
    expect([...operatorsOf('(1) - 2')]).toEqual(['-']);
    expect([...operatorsOf('NOT(a) AND b <= c')].sort()).toEqual(['<=', 'AND']);
    expect([...operatorsOf('"a - b" & c <> d')].sort()).toEqual(['&', '<>']);
  });

  it('loadCorpus applies the corrections', () => {
    const corrected = new Map(loadCorrections().map((c) => [c.name, c.expected]));
    for (const e of loadCorpus()) {
      if (corrected.has(e.name)) expect(e.expected).toEqual(corrected.get(e.name));
    }
  });
});

describe('formula corpus: corrections', () => {
  const headings = new Set(
    formulasDoc
      .split('\n')
      .filter((line) => /^#{1,6} /.test(line))
      .map((line) => line.replace(/^#{1,6} /, '').trim()),
  );

  it('every correction names an example, cites a heading and is well formed', () => {
    const corrections = loadCorrections();
    expect(Array.isArray(corrections)).toBe(true);
    const byName = new Map(examples.map(({ e }) => [e.name, e]));
    const problems: string[] = [];
    for (const c of corrections) {
      if (!isObject(c) || !keysWithin(c, ['name', 'expected', 'rule', 'reason'])) {
        problems.push('correction has unknown members');
        continue;
      }
      const target = byName.get(c.name);
      if (!target) problems.push(`${c.name}: names no example`);
      if (!headings.has(c.rule)) problems.push(`${c.name}: rule is no heading of FORMULAS.md`);
      if (typeof c.reason !== 'string' || c.reason.length === 0) problems.push(`${c.name}: reason`);
      if (target) {
        for (const p of expectedProblems(c.expected, target.formula)) {
          problems.push(`${c.name}: ${p}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

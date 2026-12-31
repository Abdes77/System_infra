// @vitest-environment node
// The case files themselves, without calling a function of the package: they parse, ids are unique,
// there are as many cases as the plan asks for, every `in` and `out` has exactly the members and
// kinds of values of `src/contract.ts`, and every code of every list is the answer of some case.
import { describe, expect, it } from 'vitest';
import type { CaseFiles } from './load.ts';
import { change, load } from './load.ts';

// ---------- a small checker: what is wrong with a value, each with its place ----------

type Check = (value: unknown, at: string) => string[];

const says = (ok: boolean, at: string, want: string): string[] => (ok ? [] : [`${at}: ${want}`]);
const text: Check = (v, at) => says(typeof v === 'string', at, 'a text');
const number: Check = (v, at) => says(typeof v === 'number', at, 'a number');
const flag: Check = (v, at) => says(typeof v === 'boolean', at, 'true or false');
const nothing: Check = (v, at) => says(v === null, at, 'null');
const count: Check = (v, at) => says(Number.isInteger(v) && Number(v) >= 0, at, 'a whole number');
const anything: Check = () => [];
const one =
  (...of: unknown[]): Check =>
  (v, at) =>
    says(of.includes(v), at, `one of ${of.join(', ')}`);
const list =
  (item: Check): Check =>
  (v, at) =>
    Array.isArray(v) ? v.flatMap((x, i) => item(x, `${at}.${i}`)) : [`${at}: a list`];
const either =
  (...checks: Check[]): Check =>
  (v, at) => {
    const found = checks.map((check) => check(v, at));
    return found.some((f) => f.length === 0) ? [] : (found[0] ?? []);
  };
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** Exactly the members of `must`, and of `may` any. */
const members =
  (must: Record<string, Check>, may: Record<string, Check> = {}): Check =>
  (v, at) => {
    if (!isObject(v)) return [`${at}: an object`];
    const found: string[] = [];
    for (const [key, check] of Object.entries(must)) {
      if (Object.hasOwn(v, key)) found.push(...check(v[key], `${at}.${key}`));
      else found.push(`${at}.${key}: is missing`);
    }
    for (const key of Object.keys(v)) {
      const optional = Object.hasOwn(may, key) ? may[key] : undefined;
      if (optional) found.push(...optional(v[key], `${at}.${key}`));
      else if (!Object.hasOwn(must, key)) found.push(`${at}.${key}: is unknown`);
    }
    return found;
  };
const record =
  (member: Check): Check =>
  (v, at) =>
    isObject(v)
      ? Object.entries(v).flatMap(([key, m]) => member(m, `${at}.${key}`))
      : [`${at}: an object`];

/** An ISO text in UTC, or the one text that stands for a time nobody can read. */
const time: Check = (v, at) =>
  says(
    v === 'unreadable' ||
      (typeof v === 'string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(v) &&
        !Number.isNaN(Date.parse(v))),
    at,
    'an ISO time in UTC',
  );
const isoTime: Check = (v, at) => (v === 'unreadable' ? [`${at}: a readable time`] : time(v, at));

// ---------- the types of the contract ----------

const WHY = [
  'in_use',
  'candidate',
  'old_in_trial',
  'previous',
  'base',
  'watch_silent',
  'unreadable',
];
const CONTENT_CODES = [
  'not_an_object',
  'too_large',
  'unknown_part',
  'missing_part',
  'wrong_kind',
  'out_of_range',
  'too_many_decimals',
  'not_a_choice',
  'too_long',
  'too_many_items',
  'link',
  'email',
  'phone',
  'money',
  'placeholder',
  'tool_name',
  'markup',
  'invisible',
  'direction',
];
const ACT_KINDS = ['never', 'output', 'most', 'fact_missing', 'unknown_act'];
const NEXT_STEPS = [
  { do: 'stay', why: 'time' },
  { do: 'stay', why: 'figures' },
  { do: 'stay', why: 'limits_incomplete' },
  { do: 'stay', why: 'frozen' },
  { do: 'forward', to: 2 },
  { do: 'forward', to: 3 },
  { do: 'replace' },
  { do: 'finish' },
  { do: 'end', as: 'no_better' },
  { do: 'end', as: 'undecided', why: 'too_long' },
  { do: 'end', as: 'undecided', why: 'too_few_figures' },
  { do: 'end', as: 'waits_for_staff' },
];
/** `staff` is a cause of the contract, but never the answer of `shouldReturn`. */
const CAUSES = ['limit', 'failures', 'burst', 'figure'];

const partValue = either(text, number, flag, list(text));
const partHead = { key: text, purpose: text };
const part: Check = (v, at) => {
  const kinds: Record<string, Check> = {
    text: members({ ...partHead, kind: text, maxChars: number }, { placeholders: list(text) }),
    texts: members({ ...partHead, kind: text, maxItems: number, maxChars: number }),
    number: members({ ...partHead, kind: text, min: number, max: number, decimals: number }),
    choice: members({ ...partHead, kind: text, of: list(text) }),
    switch: members({ ...partHead, kind: text }),
  };
  const kind = isObject(v) ? kinds[String(v.kind)] : undefined;
  return kind ? kind(v, at) : [`${at}: a part of a known kind`];
};
const limit = members(
  {
    code: text,
    kind: one('never', 'output', 'most'),
    act: text,
    fact: text,
    op: one('is', 'in', 'below', 'at_most'),
    value: either(members({ fixed: partValue }), members({ staff: one(true) })),
  },
  { why: text },
);
const better = one('more', 'less');
const figureHead = {
  key: text,
  type: one('share', 'ratio', 'grade'),
  better,
  after: number,
};
const figureMay = { names: one('winner'), early: one(true) };
const figure = members(figureHead, figureMay);
const definition = members(
  {
    key: text,
    format: number,
    unit: one('case', 'tenant'),
    parts: list(part),
    base: record(partValue),
    acts: list(text),
    limits: list(limit),
    figures: list(figure),
  },
  { quietEnds: list(text), failureCodes: list(text), needsRelease: text, toolNames: list(text) },
);

const versionRow = members({
  number: count,
  origin: one('code', 'improver', 'staff'),
  sha256: text,
  format: count,
  content: record(partValue),
  state: one(
    'written',
    'checking',
    'refused',
    'ready',
    'trial',
    'in_use',
    'kept',
    'returned',
    'no_better',
    'undecided',
    'waits_for_staff',
  ),
  limitsRev: count,
});
const state = members({
  inUse: either(versionRow, nothing),
  previous: either(versionRow, nothing),
  trial: either(
    members({
      id: text,
      testId: text,
      stage: one(1, 2, 3, 4),
      candidate: versionRow,
      against: versionRow,
      watchedUntil: time,
      full: flag,
      place: either(count, nothing),
      tenants: either(count, nothing),
    }),
    nothing,
  ),
  freeze: flag,
  base: flag,
  returnedBases: list(text),
  now: time,
});
const chooseInput = members({
  takesPart: flag,
  limitsRev: count,
  baseSha256: text,
  arm: one('new', 'old', null),
  remembered: either(state, nothing),
});

const total = members({ n: number, sum: number, squares: number });
const pair = members({ new: count, old: count });
const totals = { share: number, new: total, old: total };
const figureFacts = members(
  {
    ...figureHead,
    mean: number,
    stages: list(members({ stage: one(1, 2, 3, 4), ...totals }, { nonZero: pair })),
  },
  figureMay,
);
const changes = { new: list(number), old: list(number) };
const tenantFigure = members({ ...figureHead, ...changes }, figureMay);
const figureLists = { figures: list(figureFacts), tenantFigures: list(tenantFigure) };
const orNull = (must: Record<string, Check>) => either(members(must), nothing);
const returnFacts = members({
  stage: one(1, 2, 3, 4, null),
  now: isoTime,
  isBase: flag,
  touches: orNull({ units: count, tenants: count, code: text }),
  share: either(number, nothing),
  failures: pair,
  most: pair,
  quietEnds: list(members({ code: text, new: count, old: count })),
  ...figureLists,
  burst: orNull({ units: count, least: either(count, nothing) }),
  burstPutInUse: orNull({ lastBurstAt: isoTime }),
  switched: orNull({ tenants: count, active: count }),
});
const stageFacts = members({
  unit: one('case', 'tenant'),
  stage: one(1, 2, 3, 4),
  now: time,
  trialSince: time,
  stageSince: time,
  readAt: either(isoTime, nothing),
  frozen: flag,
  full: flag,
  unitsOpen: count,
  gradesWaiting: count,
  paidOut: flag,
  limitsComplete: flag,
  compares: flag,
  mode: one('apply', 'show'),
  verdict: one('new', 'old', 'none', null),
  ...figureLists,
});

const throws = one('throws');
const stage = one(1, 2, 3, 4);
const NUMBER_FNS: Record<string, { args: Check; out: Check }> = {
  splitLeast: { args: members({ share: number, index: count }), out: count },
  tenantsOnNew: { args: members({ stage, total: count }), out: count },
  armOfTenant: { args: members({ place: count, stage, tenants: count }), out: one('new', 'old') },
  stageMost: {
    args: members({ early: figure, before: members({ mean: number, notZero: number }) }),
    out: either(count, nothing),
  },
  burstLeast: {
    args: members({ highest: number, daysOfHistory: number, yesterday: either(number, nothing) }),
    out: either(count, nothing),
  },
  harm: {
    args: members({
      stages: list(members(totals)),
      p: members({ mean: number, type: figureHead.type, better }, { nonZero: pair }),
    }),
    out: members({ enough: flag, harm: number, lower: number, worse: flag }),
  },
  harmOfTenants: {
    args: members({ changes: members(changes), better }),
    out: members({ enough: flag, worse: flag }),
  },
};

// ---------- the files ----------

type File = Exclude<keyof CaseFiles, 'starts.json'>;
interface Shape {
  prefix: string;
  least: number;
  in: Check;
  out: Check;
  more?: Record<string, Check>;
}
const nextStep: Check = (v, at) =>
  says(
    NEXT_STEPS.some((step) => JSON.stringify(step) === JSON.stringify(v)),
    at,
    'a NextStep the design gives, its members in the order of the contract',
  );
const SHAPES: Record<File, Shape> = {
  'definitions.json': { prefix: 'define', least: 36, in: definition, out: one('ok', 'throws') },
  'contents.json': {
    prefix: 'content',
    least: 70,
    in: members({ definition, content: anything }),
    out: either(one('ok'), list(members({ part: text, code: one(...CONTENT_CODES) }))),
  },
  'acts.json': {
    prefix: 'act',
    least: 40,
    in: members({
      definition,
      limits: members({ rev: count, values: record(partValue), complete: flag }),
      act: members({ name: text, facts: record(partValue) }),
    }),
    out: either(
      members({ ok: one(true) }),
      members({ ok: one(false), code: text, kind: one(...ACT_KINDS) }),
    ),
  },
  'choose.json': {
    prefix: 'choose',
    least: 84,
    in: members({ definition, state: either(state, nothing), input: chooseInput }),
    out: members({
      drawOpen: flag,
      number: count,
      content: either(count, one('base')),
      why: one(...WHY),
      counted: flag,
    }),
  },
  'return.json': {
    prefix: 'return',
    least: 48,
    in: returnFacts,
    out: either(
      members({ cause: one(...CAUSES), code: text }),
      members({ stay: one('elsewhere') }),
      nothing,
    ),
  },
  'next.json': { prefix: 'next', least: 46, in: stageFacts, out: either(nextStep, throws) },
  'numbers.json': {
    prefix: 'number',
    least: 60,
    in: (v, at) => {
      const fn = isObject(v) ? NUMBER_FNS[String(v.fn)] : undefined;
      return fn ? members({ fn: text, args: fn.args })(v, at) : [`${at}.fn: a known function`];
    },
    // Checked with the function of the case below.
    out: anything,
    more: { near: number },
  },
};
const FILES = Object.keys(SHAPES) as File[];

/** The answers of a file as texts, to look for one of them. */
const answers = (file: File): Set<string> =>
  new Set(load(file).cases.map((c) => JSON.stringify(c.out)));

describe('the case files', () => {
  for (const file of FILES) {
    const shape = SHAPES[file];
    describe(file, () => {
      const { about, cases } = load(file);

      it(`holds at least ${shape.least} cases with an id of their own`, () => {
        expect(about).toMatch(/\S/);
        expect(cases.length).toBeGreaterThanOrEqual(shape.least);
        const ids = cases.map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.filter((id) => !new RegExp(`^${shape.prefix}-\\d{3}$`).test(id))).toEqual([]);
      });

      it('has exactly the members and kinds of values of the contract', () => {
        const check = members(
          { id: text, clause: text, say: text, in: shape.in, out: shape.out },
          shape.more,
        );
        expect(cases.flatMap((c) => check(c, c.id))).toEqual([]);
        expect(cases.filter((c) => !c.clause.trim() || !c.say.trim()).map((c) => c.id)).toEqual([]);
      });
    });
  }

  it('the starts have the shapes of the contract', () => {
    const check = members({
      about: text,
      definitions: record(definition),
      states: record(state),
      returnFacts: record(returnFacts),
      stageFacts: record(stageFacts),
    });
    expect(check(load('starts.json'), 'starts')).toEqual([]);
  });
});

describe('every code is the answer of a case', () => {
  it('contents: each code of a problem at least twice', () => {
    const seen = load('contents.json').cases.flatMap((c) =>
      c.out === 'ok' ? [] : c.out.map((problem) => problem.code),
    );
    expect(CONTENT_CODES.filter((code) => seen.filter((s) => s === code).length < 2)).toEqual([]);
    expect(answers('contents.json')).toContain('"ok"');
  });

  it('acts: each kind of a refusal, and an act that is allowed', () => {
    const seen = load('acts.json').cases.map((c) => (c.out.ok ? 'ok' : c.out.kind));
    expect([...ACT_KINDS, 'ok'].filter((kind) => !seen.includes(kind as 'ok'))).toEqual([]);
  });

  it('choose: each reason, both answers of the draw and of counted', () => {
    const { cases } = load('choose.json');
    expect(WHY.filter((why) => !cases.some((c) => c.out.why === why))).toEqual([]);
    for (const yes of [true, false]) {
      expect(cases.some((c) => c.out.drawOpen === yes)).toBe(true);
      expect(cases.some((c) => c.out.counted === yes)).toBe(true);
    }
  });

  it('return: each cause but staff, elsewhere and none; staff is never an answer', () => {
    const { cases } = load('return.json');
    const seen = cases.map((c) =>
      c.out === null ? 'none' : 'stay' in c.out ? c.out.stay : c.out.cause,
    );
    for (const cause of [...CAUSES, 'elsewhere', 'none']) expect(seen).toContain(cause);
    expect(seen).not.toContain('staff');
    const [answer] = SHAPES['return.json'].out({ cause: 'staff', code: 'x' }, 'out');
    expect(answer).toBe('out.cause: one of limit, failures, burst, figure');
  });

  it('next: each step the design gives, and a refusal', () => {
    const seen = answers('next.json');
    expect(NEXT_STEPS.filter((step) => !seen.has(JSON.stringify(step)))).toEqual([]);
    expect(seen).toContain('"throws"');
  });

  it('definitions: both answers', () => {
    expect([...answers('definitions.json')].sort()).toEqual(['"ok"', '"throws"']);
  });
});

describe('numbers.json', () => {
  const { cases } = load('numbers.json');

  it('has the answer of its function in every case', () => {
    const wrong = cases.flatMap((c) =>
      either(NUMBER_FNS[c.in.fn]?.out ?? anything, throws)(c.out, `${c.id}.out`),
    );
    expect(wrong).toEqual([]);
  });

  it('has cases for every function, six of harm worked out with the sum in `say`', () => {
    const of = (fn: string) => cases.filter((c) => c.in.fn === fn);
    expect(Object.keys(NUMBER_FNS).filter((fn) => of(fn).length === 0)).toEqual([]);
    const byHand = of('harm').filter((c) => 'near' in c && /H = .*L = /s.test(c.say));
    expect(byHand.length).toBeGreaterThanOrEqual(6);
  });

  it('has the fixed points of the spec', () => {
    const points = cases.flatMap((c) =>
      c.in.fn === 'splitLeast' && c.out !== 'throws'
        ? [[c.in.args.share, c.in.args.index, c.out]]
        : [],
    );
    const rows: [number, number[]][] = [
      [0.05, [3, 3, 4, 7]],
      [0.15, [4, 5, 7, 13]],
      [0.5, [10, 13, 22, 46]],
      [0.9, [66, 88, 154, 352]],
    ];
    for (const [share, row] of rows) {
      for (const [i, index] of [0, 1, 5, 20].entries()) {
        expect(points).toContainEqual([share, index, row[i]]);
      }
    }
  });
});

describe('choose.json', () => {
  it('names only versions its state holds, and one number is one version', () => {
    for (const c of load('choose.json').cases) {
      const held = c.in.state ?? c.in.input.remembered;
      const rows = [held?.inUse, held?.previous, held?.trial?.candidate, held?.trial?.against];
      const byNumber = new Map<number, string>();
      for (const row of rows) {
        if (!row) continue;
        const written = JSON.stringify(row);
        expect(byNumber.get(row.number) ?? written, `${c.id}, version ${row.number}`).toBe(written);
        byNumber.set(row.number, written);
      }
      if (c.out.number === 0) expect(c.out.content, c.id).toBe('base');
      else expect(c.out.content, c.id).toBe(c.out.number);
      if (c.out.content !== 'base') expect(byNumber.has(c.out.content), c.id).toBe(true);
      // Two versions of one state never have one content, so a runner tells them apart.
      const contents = new Map(rows.flatMap((r) => (r ? [[r.number, r.content.prompt]] : [])));
      expect(new Set(contents.values()).size, c.id).toBe(contents.size);
    }
  });
});

describe('the reader of the files', () => {
  it('changes what a path names, and refuses a path that does not exist', () => {
    const start = () => ({ trial: { full: false }, figures: [{ mean: 1 }] });
    const changed = (path: string, value: unknown) => {
      const value_ = start();
      change(value_, path, value);
      return value_;
    };
    expect(changed('trial.full', true)).toEqual({ ...start(), trial: { full: true } });
    expect(changed('figures.0.mean', 2)).toEqual({ ...start(), figures: [{ mean: 2 }] });
    expect(changed('figures.1', 2)).toEqual({ ...start(), figures: [{ mean: 1 }, 2] });
    expect(changed('trial.extra', 1)).toEqual({ ...start(), trial: { full: false, extra: 1 } });
    for (const path of ['trail.full', 'figures.1.mean', 'figures.2', 'figures.x', 'trial.full.x']) {
      expect(() => changed(path, 1), path).toThrow('does not exist');
    }
  });

  it('puts numbers and repeated texts JSON does not hold in their places', () => {
    const { cases } = load('contents.json');
    const values = cases.flatMap((c) => (isObject(c.in.content) ? [c.in.content] : []));
    expect(values.some((v) => Number.isNaN(v.warmth))).toBe(true);
    expect(values.some((v) => v.warmth === Number.POSITIVE_INFINITY)).toBe(true);
    expect(values.some((v) => v.a === 'a'.repeat(8000))).toBe(true);
    expect(values.some((v) => Object.hasOwn(v, '__proto__'))).toBe(true);
  });

  it('answers objects nobody else holds', () => {
    const first = load('choose.json').cases[0];
    const second = load('choose.json').cases[0];
    expect(first).toEqual(second);
    expect(first?.in.state).not.toBe(second?.in.state);
    expect(first?.in.state?.inUse).not.toBe(first?.in.state?.trial?.against);
  });

  it('the checker names what is missing, unknown and of another kind', () => {
    const check = members({ a: number }, { b: text });
    expect(check({ a: 1, b: 'x' }, 'v')).toEqual([]);
    expect(check({ a: '1', c: 1 }, 'v')).toEqual(['v.a: a number', 'v.c: is unknown']);
    expect(check({}, 'v')).toEqual(['v.a: is missing']);
    expect(time('2026-12-20T10:00:00+01:00', 'v')).toEqual(['v: an ISO time in UTC']);
  });
});

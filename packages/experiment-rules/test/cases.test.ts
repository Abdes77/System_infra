// @vitest-environment node
// Keeps the frozen cases in every `pnpm verify`: the files agree with themselves and with `reference.ts`, and
// every group whose functions `src/index.ts` exports agrees with its cases. Below that, the runner itself is
// held against functions that stand in for `src`, so that it is known to fail.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as functions from '../src/index.ts';
import {
  type Case,
  type Files,
  GROUPS,
  hasFile,
  missingFunctions,
  readFiles,
  runCases,
  runGroup,
  selfCheck,
  tooFew,
} from './cases-run.ts';

const groups = Object.keys(GROUPS);

describe('the case files', () => {
  it.each(groups.filter(hasFile))('%s: shapes, names, numbers and figures', (group) => {
    expect(selfCheck(group).disagreements).toEqual([]);
  });

  it('are there for every group', () => {
    expect(groups.filter(hasFile)).toEqual(groups);
  });
});

describe('src against the cases', () => {
  for (const group of groups) {
    const missing = missingFunctions(group, functions);
    if (missing.length === GROUPS[group]?.functions.length) {
      // Only a group of which nothing is exported counts as not built; half a group fails below.
      it(`${group}: not built yet (${missing.join(', ')})`, () => {
        expect(Object.keys(functions)).not.toEqual(expect.arrayContaining(missing));
      });
    } else {
      it(`${group}: every case`, () => {
        expect(runGroup(group, functions)).toEqual([]);
      });
    }
  }
});

describe('the runner', () => {
  const all = readFiles('lead').cases;
  const figures = all.find((c) => !c.expect.throws) as Case;
  const refused = all.find((c) => c.expect.throws?.value) as Case;
  const only = (c: Case, more: Partial<Files> = {}): Files => ({
    cases: [structuredClone(c)],
    disputed: [],
    problems: [],
    ...more,
  });
  const lead = (answer: (...args: never[]) => unknown) => ({ leadOf: answer });
  const entry = (name: string, expected: unknown = figures.expect) => ({
    group: 'lead',
    name,
    rulesLine: 'section 2, enough',
    why: 'the rules say otherwise',
    expect: expected,
  });

  it('accepts the expected answer, and one that is off by rounding', () => {
    const near = { ...figures.expect, lead: figures.expect.lead * (1 + 1e-12) };
    expect(
      runGroup(
        'lead',
        lead(() => figures.expect),
        only(figures),
      ),
    ).toEqual([]);
    expect(
      runGroup(
        'lead',
        lead(() => near),
        only(figures),
      ),
    ).toEqual([]);
  });

  it.each([
    ['a wrong figure', { lead: figures.expect.lead + 1e-6 }, 'lead: expected'],
    ['a figure that is no number', { high: Number.NaN }, 'high: expected'],
    ['a wrong condition', { enough: !figures.expect.enough }, 'enough: expected'],
    ['a member too many', { other: 1 }, 'other: expected undefined'],
    ['a member too few', { uncutLead: undefined }, 'uncutLead: expected null'],
  ])('fails for %s and names case and member', (_, change, line) => {
    const lines = runGroup(
      'lead',
      lead(() => ({ ...figures.expect, ...change })),
      only(figures),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`lead, "${figures.name}": ${line}`);
  });

  it('fails for a changed input, although the answer is right', () => {
    const changing = lead((stages: { shares: { b: number } }[]) => {
      if (stages[0]) stages[0].shares.b += 1;
      return figures.expect;
    });
    const lines = runGroup('lead', changing, only(figures));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('after the call');
  });

  it('fails for an error where an answer is expected', () => {
    const throwing = lead(() => {
      throw new TypeError('leadOf: key');
    });
    expect(runGroup('lead', throwing, only(figures))[0]).toContain('got TypeError: leadOf: key');
  });

  it('wants a TypeError that names the function and the member and no value', () => {
    const { member, value } = refused.expect.throws;
    const linesFor = (error: Error) =>
      runGroup(
        'lead',
        lead(() => {
          throw error;
        }),
        only(refused),
      );
    expect(linesFor(new TypeError(`leadOf: stages[0].totals.b.${member[0]}`))).toEqual([]);
    expect(linesFor(new RangeError(`leadOf: ${member[0]}`))[0]).toContain('expected a TypeError');
    expect(linesFor(new TypeError(`verdictOf: ${member[0]}`))[0]).toContain('the name leadOf');
    expect(linesFor(new TypeError('leadOf: goal'))[0]).toContain('expected the member');
    expect(linesFor(new TypeError(`leadOf: ${member[0]} is ${value}`))[0]).toContain('no value');
    expect(
      runGroup(
        'lead',
        lead(() => null),
        only(refused),
      )[0],
    ).toContain('expected a TypeError');
  });

  it('names a missing function and counts no case as right', () => {
    const { agreed, total, disagreements } = runCases('lead', {}, only(figures));
    expect([agreed, total]).toEqual([0, 1]);
    expect(disagreements).toEqual(['lead: the function leadOf is missing']);
  });

  it('allows the part of its size that a case names, and no more', () => {
    const c = readFiles('forecast').cases.find((one) => one.within) as Case;
    const days = (factor: number) => ({
      forecast: () => ({ ...c.expect, daysFor50: c.expect.daysFor50 * factor }),
    });
    expect(runGroup('forecast', days(1.24), only(c))).toEqual([]);
    expect(runGroup('forecast', days(1.26), only(c))).toHaveLength(1);
  });

  it('compares a disputed case with the answer of its entry, and shows the entry', () => {
    const other = { ...figures.expect, enough: !figures.expect.enough };
    const files = only(figures, { disputed: [entry(figures.name, other)] });
    const { disagreements, disputed } = runCases(
      'lead',
      lead(() => other),
      files,
    );
    expect(disagreements).toEqual([]);
    expect(disputed).toHaveLength(1);
    expect(disputed[0]).toContain(figures.name);
    expect(
      runGroup(
        'lead',
        lead(() => figures.expect),
        files,
      ),
    ).toHaveLength(1);
  });

  it('allows three disputed entries of a group and fails for a fourth', () => {
    const four = [1, 2, 3, 4].map((i) => ({ ...structuredClone(figures), name: `case ${i}` }));
    const linesWith = (count: number) =>
      runGroup(
        'lead',
        lead(() => figures.expect),
        {
          cases: four,
          disputed: four.slice(0, count).map((c) => entry(c.name)),
          problems: [],
        },
      );
    expect(linesWith(3)).toEqual([]);
    expect(linesWith(4)).toEqual(['lead: disputed.json: 4 entries, at most 3 are allowed']);
  });

  it('refuses a disputed entry with an unknown name or group, a repeated one and one without a reason', () => {
    const linesWith = (...disputed: ReturnType<typeof entry>[]) =>
      runGroup(
        'lead',
        lead(() => figures.expect),
        only(figures, { disputed }),
      );
    const good = entry(figures.name);
    expect(linesWith(entry('no such case'))[0]).toContain('no case has this name');
    expect(linesWith({ ...good, group: 'leads' })[0]).toContain('no group "leads"');
    expect(linesWith(good, good)[0]).toContain('twice');
    expect(linesWith({ ...good, why: '' })[0]).toContain('no reason');
  });

  it('checks the files: a wrong figure, a wrong total, a name used twice, a case without its line', () => {
    const linesFor = (...cases: Case[]) =>
      selfCheck('lead', { cases, disputed: [], problems: [] }).disagreements;
    const wrong = structuredClone(figures);
    wrong.expect.low += 1e-6;
    const total = structuredClone(figures);
    total.input.stages[0].totals.a.squares += 1;
    expect(linesFor(figures)).toEqual([]);
    expect(linesFor(wrong)[0]).toContain('expect.low');
    expect(linesFor(total)[0]).toContain('totals.a.squares');
    expect(linesFor(figures, figures)[0]).toContain('used twice');
    expect(linesFor({ ...figures, why: 'because' })[0]).toContain('why');
  });

  it('fails for too few cases of a kind', () => {
    const problems = tooFew('lead', all.slice(0, 12));
    expect(problems).toEqual([
      '12 cases (figures), at least 40 are needed',
      '0 cases (throws), at least 10 are needed',
    ]);
    const files = only(figures, { problems });
    expect(
      runGroup(
        'lead',
        lead(() => figures.expect),
        files,
      ),
    ).toHaveLength(2);
  });

  it('calls the function of limits that the input is for', () => {
    const cases = readFiles('limits').cases;
    const called = (member: string, not?: string) => {
      const c = cases.find((one) => member in one.input && !(not && not in one.input)) as Case;
      const names: string[] = [];
      const note = (name: string) => () => {
        names.push(name);
        return c.expect;
      };
      const all = Object.fromEntries((GROUPS.limits?.functions ?? []).map((n) => [n, note(n)]));
      expect(runGroup('limits', all, only(c))).toEqual([]);
      return names;
    };
    expect(called('act')).toEqual(['checkFacts']);
    expect(called('currencies', 'confirmed')).toEqual(['missingCodes']);
    expect(called('confirmed')).toEqual(['limitsComplete']);
  });

  it('holds the calls of draw and check against a guard case, not only the answer', () => {
    // The drawn version is refused and `a` is allowed: one draw, then `check` for both.
    const c = readFiles('guard').cases.find(
      (one) => one.expect.answer.why === 'refused' && one.expect.draws === 1 && one.input.drawn,
    ) as Case;
    interface Asked {
      draw: () => string;
      check: (key: string) => unknown;
      off: boolean;
      open: { dropped: string[] };
    }
    const linesFor = (act: (input: Asked) => void) =>
      runGroup(
        'guard',
        {
          chooseVersion: (input: Asked) => {
            act(input);
            return c.expect.answer;
          },
        },
        only(c),
      );
    const right = ({ draw, check }: Asked) => {
      check(draw());
      check('a');
    };
    expect(linesFor(right)).toEqual([]);
    expect(linesFor(({ check }) => [c.input.drawn, 'a'].forEach(check))[0]).toContain('draws: exp');
    expect(linesFor(({ draw, check }) => check(draw()))[0]).toContain('checked: expected');
    expect(linesFor(({ check }) => check('d'))[0]).toContain('no answer for "d"');
    const changing = linesFor((input) => {
      right(input);
      input.open.dropped.push('b');
    });
    expect(changing).toHaveLength(1);
    expect(changing[0]).toContain('after the call');
    // `draw` and `check` are put into a copy, so a member changed there would not show in the case.
    const replacing = linesFor((input) => {
      right(input);
      input.off = true;
    });
    expect(replacing).toHaveLength(1);
    expect(replacing[0]).toContain('read only');
  });

  it('checks a guard case: a touch, a call or a count that does not go with its data', () => {
    const c = readFiles('guard').cases.find((one) => one.expect.answer.why === 'refused') as Case;
    const linesFor = (change: (expected: Case['expect']) => void) => {
      const wrong = structuredClone(c);
      change(wrong.expect);
      return selfCheck('guard', only(wrong)).disagreements.join();
    };
    expect(linesFor(() => {})).toBe('');
    expect(linesFor((e) => (e.answer.touch.code = 'other'))).toContain('touch.code');
    expect(linesFor((e) => (e.answer.touch = null))).toContain('answer.touch');
    expect(linesFor((e) => (e.answer.counts = 'c'))).toContain('answer.counts');
    expect(linesFor((e) => e.checked.pop())).toContain('expect.checked');
    expect(linesFor((e) => (e.draws = 2))).toContain('expect.draws');
  });

  it('checks the figures of the refusals of a move case', () => {
    const c = readFiles('move').cases.find((one) => one.figures?.[0]?.touch) as Case;
    const linesFor = (change: (one: Case) => void) => {
      const wrong = structuredClone(c);
      change(wrong);
      return selfCheck('move', only(wrong)).disagreements.join();
    };
    expect(linesFor(() => {})).toBe('');
    expect(linesFor((one) => (one.figures[0].chance *= 1.001))).toContain('figures.0.chance');
    expect(linesFor((one) => (one.figures[0].touch = false))).toContain('figures.0.touch');
    expect(linesFor((one) => delete one.figures)).toContain('figures');
    expect(linesFor((one) => (one.expect = { do: 'stop' }))).toContain('expect.do');
    // At 10/90 three refusals to none are a chance of 0.001 exactly: rounding would decide.
    const edge = [
      { code: 'cap', key: 'a', refused: 0, acts: 900 },
      { code: 'cap', key: 'b', refused: 3, acts: 100 },
    ];
    expect(linesFor((one) => (one.input.refusals = edge))).toContain('hangs on rounding');
  });

  it('runs in plain Node and exits 1 for a group it does not know', () => {
    const script = fileURLToPath(new URL('./run-cases.mjs', import.meta.url));
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    const self = run('--self', 'split');
    expect(self.stdout).toMatch(/^split: (\d+) of \1\n$/);
    expect(self.status).toBe(0);
    expect(run('nothing').status).toBe(1);
    expect(run().status).toBe(1);
  });
});

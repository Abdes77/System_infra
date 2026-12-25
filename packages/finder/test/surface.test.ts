// @vitest-environment node
// The public surface of @erp/finder: the values each module may export, the fixed form of
// `src/index.ts`, one `"."` entry and `"sideEffects": false`. A value that is not on the list
// fails here; that every listed one exists is tested by the last step of the track.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as address from '../src/address.ts';
import * as answer from '../src/answer.ts';
import * as days from '../src/days.ts';
import * as fixed from '../src/fixed.ts';
import * as form from '../src/form.ts';
import * as guard from '../src/guard.ts';
import * as finder from '../src/index.ts';
import * as law from '../src/law.ts';
import * as letter from '../src/letter.ts';
import * as money from '../src/money.ts';
import * as plan from '../src/plan.ts';
import * as same from '../src/same.ts';
import * as score from '../src/score.ts';
import * as share from '../src/share.ts';

const PUBLIC: Record<string, string> = {
  address: 'addressKindOf',
  answer: 'answerMeans newTextOf',
  days: 'brakeOf mailboxAllowance sendAt',
  fixed: 'callerText finishLetter fixedLanguageOf fixedTexts ruleHash stopPage',
  form: 'legalFormOf',
  guard: 'mayApproach',
  law: 'LAW lawRowOf openCountries',
  letter: 'checkLetter',
  money: 'emptyShare guardView shareStep',
  plan: 'checkFinderPlan finderPlanHash',
  same: 'KEY_RULES allKeysOf keysOf',
  score: 'orderOf scoreOf',
  share: 'SHARE_RULE shareOf',
};

const modules: Record<string, object> = {
  address,
  answer,
  days,
  fixed,
  form,
  guard,
  law,
  letter,
  money,
  plan,
  same,
  score,
  share,
};

/** The exported values of a module that its list does not name. */
const unlisted = (module: string, exports: object): string[] =>
  Object.keys(exports).filter((name) => !PUBLIC[module]?.split(' ').includes(name));

/** The lines of code of an index, without comments and empty lines. */
const linesOf = (source: string): string[] =>
  source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .sort();

const INDEX = [
  "export type * from './types.ts';",
  ...Object.keys(PUBLIC).map((module) => `export * from './${module}.ts';`),
].sort();

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the public surface of @erp/finder', () => {
  it('has a list for each of the 13 modules', () => {
    expect(Object.keys(modules).sort()).toEqual(Object.keys(PUBLIC).sort());
    expect(Object.keys(PUBLIC)).toHaveLength(13);
  });

  it.each(Object.entries(modules))('%s exports no value beside its list', (name, exports) => {
    expect(unlisted(name, exports)).toEqual([]);
  });

  it('has no value beside the lists at run time', () => {
    const all = Object.values(PUBLIC).join(' ').split(' ');
    expect(Object.keys(finder).filter((name) => !all.includes(name))).toEqual([]);
  });

  it('keeps the form of index.ts', () => {
    expect(linesOf(read('../src/index.ts'))).toEqual(INDEX);
  });

  it('has one "." entry and "sideEffects": false', () => {
    const pkg = JSON.parse(read('../package.json'));
    expect(pkg.name).toBe('@erp/finder');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
  });

  it('the rules bite', () => {
    expect(unlisted('form', { legalFormOf: 1, helper: 2 })).toEqual(['helper']);
    expect(unlisted('form', { mayApproach: 1 })).toEqual(['mayApproach']);
    expect(unlisted('form', { default: 1 })).toEqual(['default']);
    for (const other of ['export const a = 1;', "export * from './internal/x.ts';"]) {
      expect(linesOf([...INDEX, other].join('\n'))).not.toEqual(INDEX);
    }
    expect(linesOf(INDEX.slice(1).join('\n'))).not.toEqual(INDEX);
  });
});

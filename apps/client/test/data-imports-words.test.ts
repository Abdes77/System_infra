// KIMP61: every code an import can answer has its text in both languages (Q40.739), and so has every
// state and kind the page says in words. The lists are the contract's; a new code there is red here
// until it has a line in `refusals.ts` and a text.
import * as codes from '@erp/api-contract/intake-codes';
import { describe, expect, it } from 'vitest';
import type { Project, Run } from '../src/views/settings/data-imports/queries';
import {
  droppedOf,
  GENERAL,
  type Refusal,
  refusalFrom,
  refusalOf,
} from '../src/views/settings/data-imports/refusals';
import { conflict, en, failure, invalid, xb } from './data-imports-fakes';

const catalogs = [
  ['en', en],
  ['ar-XB', xb],
] as const;
const lookUp = (catalog: unknown, key: string): unknown =>
  key
    .split(/[:.]/)
    .reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], catalog);
const missing = (keys: readonly string[]) =>
  catalogs.flatMap(([lang, catalog]) =>
    keys
      .filter((key) => {
        const text = lookUp(catalog, key);
        return typeof text !== 'string' || text.trim() === '';
      })
      .map((key) => `${lang} ${key}`),
  );

/** Every list of codes the contract exports; the other exports are numbers and file extensions. */
const LISTS = Object.entries(codes).filter(
  (entry): entry is [string, readonly string[]] =>
    Array.isArray(entry[1]) && entry[0] !== 'INTAKE_FILE_EXTENSIONS',
);
const of = (list: string) => (list === 'INTAKE_DROP_CODES' ? droppedOf : refusalOf);
const keysOf = ({ text, next }: Refusal) => (next === null ? [text] : [text, next]);

describe('the words of the codes (KIMP61)', () => {
  it('knows the nine lists', () => {
    expect(LISTS.map(([name]) => name).sort()).toEqual([
      'INTAKE_ASK_CODES',
      'INTAKE_CANNOT_CODES',
      'INTAKE_CONFLICT_REASONS',
      'INTAKE_DROP_CODES',
      'INTAKE_ISSUE_CODES',
      'INTAKE_NOTICE_CODES',
      'INTAKE_RUN_CODES',
      'INTAKE_SOURCE_CODES',
      'INTAKE_VALIDATION_CODES',
    ]);
  });

  it.each(LISTS)('%s: every code has its line and its text in both languages', (name, list) => {
    expect(list.length).toBeGreaterThan(0);
    expect(list.filter((code) => of(name)(code) === GENERAL)).toEqual([]);
    expect(missing(list.flatMap((code) => keysOf(of(name)(code))))).toEqual([]);
  });

  it('says what to do next for every refusal of a file, a run, a call and a value', () => {
    const lists = [
      ...codes.INTAKE_SOURCE_CODES,
      ...codes.INTAKE_RUN_CODES,
      ...codes.INTAKE_CONFLICT_REASONS,
      ...codes.INTAKE_VALIDATION_CODES,
      ...codes.INTAKE_CANNOT_CODES,
    ];
    // Of a virus there is nothing more to say than that the file was not read.
    expect(lists.filter((code) => refusalOf(code).next === null)).toEqual(['infected']);
  });

  it('has no text for a code nobody answers', () => {
    const known = new Set(LISTS.flatMap(([, list]) => list));
    expect(
      Object.keys(en.dataImports.code).filter((c) => c !== 'general' && !known.has(c)),
    ).toEqual([]);
  });

  it('tells the files of an import that is full from an AI that answered too much', () => {
    expect(refusalOf('too_many').text).toBe('dataImports:code.too_many');
    expect(droppedOf('too_many').text).toBe('dataImports:dropped.too_many');
  });

  it('gives the general text for an unknown code, also one JavaScript knows', () => {
    for (const code of ['brand_new', 'constructor', '__proto__', '']) {
      expect(refusalOf(code), code).toBe(GENERAL);
      expect(droppedOf(code), code).toBe(GENERAL);
    }
    expect(missing(keysOf(GENERAL))).toEqual([]);
  });

  it('reads a failed call by its code, never by its words', () => {
    expect(refusalFrom(invalid('too_many_projects'))).toBe(refusalOf('too_many_projects'));
    expect(refusalFrom(conflict('run_active'))).toBe(refusalOf('run_active'));
    expect(refusalFrom(conflict('brand_new'))).toBe(GENERAL);
    const errors = [
      failure('NOT_FOUND'),
      failure('FORBIDDEN'),
      failure('TENANT_READ_ONLY'),
      failure('RATE_LIMITED'),
      failure('QUOTA_EXCEEDED', { key: 'intake.projects' }),
      failure('INTERNAL_SERVER_ERROR'),
      new Error('no code at all'),
      null,
    ];
    const texts = errors.map((e) => refusalFrom(e));
    expect(texts[0]?.text).toBe('dataImports:error.notFound');
    expect(
      missing(texts.filter((r) => !r.text.startsWith('limits:quota')).flatMap(keysOf)),
    ).toEqual([]);
  });
});

// The compiler holds each of these equal to the contract.
const STATES = { open: 1, closed: 1, removing: 1 } satisfies Record<Project['state'], 1>;
const KINDS = {
  ...{ collect: 1, preview: 1, load: 1, changes: 1, undo: 1 },
  ...{ extract: 1, people: 1, files: 1, propose: 1 },
} satisfies Record<Run['kind'], 1>;
const DOING = {
  ...{ queued: 1, running: 1, paused: 1, done: 1, failed: 1, cancelled: 1 },
} satisfies Record<Run['state'], 1>;

describe('the words of the page', () => {
  it('has every state of an import, and every kind and state of what was done', () => {
    expect(
      missing([
        ...Object.keys(STATES).map((s) => `dataImports:state.${s}`),
        ...Object.keys(KINDS).map((k) => `dataImports:kind.${k}`),
        ...Object.keys(DOING).map((s) => `dataImports:doing.${s}`),
        ...['files', 'match', 'preview', 'report'].map((s) => `dataImports:step.${s}`),
      ]),
    ).toEqual([]);
  });

  it('uses no word of the code or the plan', () => {
    const texts: string[] = [];
    const walk = (node: unknown) => {
      if (typeof node === 'string') texts.push(node.replace(/\{\{\w+\}\}/g, ''));
      else for (const below of Object.values(node as Record<string, unknown>)) walk(below);
    };
    walk(en.dataImports);
    const own =
      /\b(record types?|mapp\w*|options?|references?|decimal|pars(e|ed|ing)|propos\w*|runs?|running)\b/i;
    expect(texts.length).toBeGreaterThan(200);
    expect(texts.filter((text) => own.test(text))).toEqual([]);
  });
});

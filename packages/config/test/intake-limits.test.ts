import { describe, expect, it } from 'vitest';
import { INTAKE_LIMITS, intakeLimitsOf } from '../src/index.ts';

const DEFAULTS = {
  rows: 250_000,
  projects: 20,
  fileBytes: 26_214_400,
  stagedBytes: 524_288_000,
  documentPages: 50,
};
const all = (value: unknown) =>
  Object.fromEntries(Object.values(INTAKE_LIMITS).map((l) => [l.key, value])) as Record<
    string,
    number
  >;

describe('intakeLimitsOf', () => {
  it('names the five keys of the design with their defaults', () => {
    expect(Object.values(INTAKE_LIMITS).map((l) => [l.key, l.default])).toEqual([
      ['intake.rows', 250_000],
      ['intake.projects', 20],
      ['intake.file_bytes', 26_214_400],
      ['intake.staged_bytes', 524_288_000],
      ['intake.document_pages', 50],
    ]);
  });

  it('gives the defaults for empty limits', () => {
    expect(intakeLimitsOf({})).toEqual(DEFAULTS);
  });

  it('takes a raised value, and a lowered file limit', () => {
    expect(
      intakeLimitsOf({
        'intake.rows': 1_000_000,
        'intake.projects': 50,
        'intake.file_bytes': 1024,
        'intake.staged_bytes': 1_000_000_000,
        'intake.document_pages': 200,
      }),
    ).toEqual({
      rows: 1_000_000,
      projects: 50,
      fileBytes: 1024,
      stagedBytes: 1_000_000_000,
      documentPages: 200,
    });
  });

  it('never gives a file limit above its default', () => {
    expect(intakeLimitsOf({ 'intake.file_bytes': 26_214_401 }).fileBytes).toBe(26_214_400);
  });

  it.each([
    [499, 499],
    [500, 500],
    [501, 500],
    [1_000_000, 500],
  ])('%d pages of a document count as %d', (stored, counts) => {
    expect(intakeLimitsOf({ 'intake.document_pages': stored }).documentPages).toBe(counts);
  });

  it('a stored 0 is the limit: it allows none', () => {
    expect(intakeLimitsOf(all(0))).toEqual({
      rows: 0,
      projects: 0,
      fileBytes: 0,
      stagedBytes: 0,
      documentPages: 0,
    });
  });

  it.each([-3, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '9', null])(
    'a value of %s takes the default',
    (bad) => {
      expect(intakeLimitsOf(all(bad))).toEqual(DEFAULTS);
    },
  );

  it('reads only its own keys, not inherited ones', () => {
    const inherited = Object.create({ 'intake.rows': 7 }) as Record<string, number>;
    expect(intakeLimitsOf(inherited).rows).toBe(250_000);
  });
});

import { describe, expect, it } from 'vitest';
import { contentDisposition } from '../../src/adapters/object-store.ts';
import { cleanFileName } from '../../src/files/detect.ts';
import { attachedFileName } from '../../src/print/file-name.ts';

const row = {
  format: 'pdf',
  lang: 'en',
  timeZone: 'UTC',
  createdAt: '2026-12-31T20:00:00.000Z',
  finishedAt: '2026-12-31T20:00:05.000Z',
} as const;
const ID = '01a2ce5c-61d0-760d-a753-d5b39b71f764';

/** A page as `config.resolved` gives it, as far as a name reads it. */
const page = (title: Record<string, string>, head: object = {}) => ({
  title,
  params: [],
  vars: [],
  ...head,
});

describe('attachedFileName', () => {
  it.each([
    ['Document label', 'Document label 2026-12-31.pdf'],
    ['Offre é 客户 عرض', 'Offre é 客户 عرض 2026-12-31.pdf'],
    ['Invoice / Receipt', 'Invoice - Receipt 2026-12-31.pdf'],
    ['a\\b:c*d?e"f<g>h|i', 'a-b-c-d-e-f-g-h-i 2026-12-31.pdf'],
    ['..hidden.. ', 'hidden 2026-12-31.pdf'],
    ['evil\u202efdp\u0000.exe\n', 'evilfdp.exe 2026-12-31.pdf'],
    ['', 'Document 2026-12-31.pdf'],
    [' . ', 'Document 2026-12-31.pdf'],
    // Names a field: withheld from some of who reads the name.
    ['Slip {= salary }', 'Document 2026-12-31.pdf'],
    [`Slip ${ID}`, 'Document 2026-12-31.pdf'],
    [`Slip ${ID.toUpperCase()}`, 'Document 2026-12-31.pdf'],
  ])('%j gives %j', (title, name) => {
    expect(attachedFileName(page({ en: title }), row)).toBe(name);
    // As the files of a person are kept: nothing is left to take out.
    expect(cleanFileName(name)).toBe(name);
  });

  it('has the day it was made where the person was, and the ending of its format', () => {
    expect(attachedFileName(page({ en: 'A' }), { ...row, timeZone: 'Pacific/Auckland' })).toBe(
      'A 2027-01-01.pdf',
    );
    expect(attachedFileName(page({ en: 'A' }), { ...row, format: 'xlsx', finishedAt: null })).toBe(
      'A 2026-12-31.xlsx',
    );
  });

  it('takes the title of its language, and none of a page the person does not get', () => {
    const both = page({ en: 'Slip', 'ar-XB': 'Other' });
    expect(attachedFileName(both, { ...row, lang: 'ar-XB' })).toBe('Other 2026-12-31.pdf');
    expect(attachedFileName(undefined, row)).toBe('Document 2026-12-31.pdf');
  });

  // The page goes as a whole when any part of its head names a hidden field (configuration.md 5.9).
  it.each([
    ['its title in another language', page({ en: 'Pay slip', fr: 'Slip {= salary }' })],
    ['a parameter', page({ en: 'Pay slip' }, { params: [{ name: 'x', fieldId: ID }] })],
    ['a variable', page({ en: 'Pay slip' }, { vars: [{ name: 'x', initial: '{= salary }' }] })],
    ['a formula split by a mark that is taken out', page({ en: 'Pay slip {\u200e= salary }' })],
  ])('has no title of a page that names a field in %s', (_where, named) => {
    expect(attachedFileName(named, row)).toBe('Document 2026-12-31.pdf');
  });

  it.each([
    ['plain', 'n'.repeat(200)],
    ['of two units each', '\u{1f600}'.repeat(200)],
    ['beginning with one unit', `A${'\u{1f600}'.repeat(199)}`],
  ])('keeps the day and the ending of a long title %s, also in the download', (_what, title) => {
    const name = attachedFileName(page({ en: title }), row);
    expect(name).toMatch(/ 2026-12-31\.pdf$/);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.length).toBeGreaterThan(197);
    const sent = contentDisposition('attachment', name).split("filename*=UTF-8''")[1] as string;
    expect(decodeURIComponent(sent)).toBe(name);
  });
});

it('a download header cuts no character of a long name in two', () => {
  const sent = contentDisposition('attachment', `A${'\u{1f600}'.repeat(300)}`);
  expect(decodeURIComponent(sent)).toContain(`A${'\u{1f600}'.repeat(199)}`);
});

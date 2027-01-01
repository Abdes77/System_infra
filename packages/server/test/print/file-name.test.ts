import { describe, expect, it } from 'vitest';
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
    expect(attachedFileName(title, row)).toBe(name);
    // As the files of a person are kept: nothing is left to take out.
    expect(cleanFileName(name)).toBe(name);
  });

  it('has the day it was made where the person was, and the ending of its format', () => {
    expect(attachedFileName('A', { ...row, timeZone: 'Pacific/Auckland' })).toBe(
      'A 2027-01-01.pdf',
    );
    expect(attachedFileName('A', { ...row, format: 'xlsx', finishedAt: null })).toBe(
      'A 2026-12-31.xlsx',
    );
  });

  it('keeps the day and the ending of a long title, and cuts no character in two', () => {
    const name = attachedFileName('\u{1f600}'.repeat(300), row);
    expect(name).toBe(`${'\u{1f600}'.repeat(200)} 2026-12-31.pdf`);
    expect(cleanFileName(name)).toBe(name);
  });
});

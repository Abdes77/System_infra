// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { localizedTextSchema } from '../../config/src/format/schema.ts';
import {
  CHECKLIST_LIMITS,
  type ChecklistDoc,
  ChecklistDocError,
  checklistDocSchema,
  checklistSha256Input,
  parseChecklistDoc,
} from '../src/index.ts';
import { doc, en, item } from './docs.ts';

function issues(input: unknown): { path: string; code: string }[] {
  try {
    parseChecklistDoc(input);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(ChecklistDocError);
    return (e as ChecklistDocError).issues;
  }
}

const at = 'sections.0.items.0';
const numberItem = (min: string | null, max: string | null, decimals: 0 | 1 | 2 | 3 = 0) =>
  item('number', { number: { min, max, decimals, measure: en('km') } });
const options = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ key: `o${i}`, label: en(`Option ${i}`) }));
const many = (n: number, prefix = 'i') =>
  Array.from({ length: n }, (_, i) => item('check', {}, `${prefix}${i}`));
const sections = (sizes: number[]): ChecklistDoc => ({
  format: 1,
  sections: sizes.map((size, s) => ({
    key: `s${s}`,
    label: en('Section'),
    items: many(size, `i${s}_`),
  })),
});

describe('parseChecklistDoc', () => {
  it('accepts every kind of item with its members', () => {
    const full = doc(
      item('check', { noteWhen: ['remark', 'fail'], photoWhen: ['fail'], mayNotApply: false }),
      item('choice'),
      item('number', {
        number: { min: '-1.5', max: '10', decimals: 1, measure: en('h') },
        reading: 'usage',
      }),
      item('text', { help: en('Help') }),
      item('date'),
      item('photo', { photos: { least: 2, most: 4 } }),
    );
    expect(parseChecklistDoc(full)).toEqual(full);
  });

  it.each<[string, unknown, string, string]>([
    ['another format', { ...doc(item('check')), format: 2 }, 'format', 'invalid_value'],
    ['an unknown member', { ...doc(item('check')), extra: 1 }, '', 'unrecognized_keys'],
    ['no section', { format: 1, sections: [] }, 'sections', 'too_small'],
    ['a section without items', doc(), 'sections.0.items', 'too_small'],
    ['a kind that is none', doc(item('money' as never)), `${at}.kind`, 'invalid_value'],
    ['a key with a capital', doc(item('check', {}, 'Ab')), `${at}.key`, 'invalid_format'],
    ['a label without en', doc(item('check', { label: { sv: 'x' } })), `${at}.label`, 'custom'],
    ['an empty label', doc(item('check', { label: en('') })), `${at}.label`, 'custom'],
    [
      'two items with one key',
      doc(item('check', {}, 'a'), item('text', {}, 'a')),
      'sections.0.items.1.key',
      'duplicate_key',
    ],
    [
      'options on a check',
      doc(item('check', { options: options(2) })),
      `${at}.options`,
      'not_for_kind',
    ],
    [
      'a number rule on a text',
      doc(item('text', { number: { min: null, max: null, decimals: 0, measure: null } })),
      `${at}.number`,
      'not_for_kind',
    ],
    [
      'a reading on a text',
      doc(item('text', { reading: 'usage' })),
      `${at}.reading`,
      'not_for_kind',
    ],
    [
      'photoWhen on a choice',
      doc(item('choice', { photoWhen: ['fail'] })),
      `${at}.photoWhen`,
      'not_for_kind',
    ],
    ['noteWhen on a date', doc(item('date', { noteWhen: [] })), `${at}.noteWhen`, 'not_for_kind'],
    [
      'the same state twice',
      doc(item('check', { noteWhen: ['fail', 'fail'] })),
      `${at}.noteWhen`,
      'duplicate',
    ],
    [
      'a choice without options',
      doc(item('choice', { options: undefined })),
      `${at}.options`,
      'needed',
    ],
    [
      'a number without its rule',
      doc(item('number', { number: undefined })),
      `${at}.number`,
      'needed',
    ],
    [
      'an option key twice',
      doc(item('choice', { options: [...options(2), ...options(1)] })),
      `${at}.options.2.key`,
      'duplicate_key',
    ],
    [
      'a minimum that is no number',
      doc(numberItem('1e3', null)),
      `${at}.number.min`,
      'invalid_number',
    ],
    [
      'a maximum too exact',
      doc(numberItem(null, '1.25', 1)),
      `${at}.number.max`,
      'too_many_decimals',
    ],
    ['a minimum above the maximum', doc(numberItem('2', '1')), `${at}.number.min`, 'above_max'],
    [
      'more photos needed than allowed',
      doc(item('photo', { photos: { least: 3, most: 2 } })),
      `${at}.photos.least`,
      'above_most',
    ],
    [
      'a photo item that takes none',
      doc(item('photo', { photos: { least: 0, most: 0 } })),
      `${at}.photos.most`,
      'no_photo_allowed',
    ],
  ])('refuses %s', (_name, input, path, code) => {
    expect(issues(input)).toContainEqual({ path, code });
  });

  it.each<[string, unknown, unknown]>([
    [
      '30 sections',
      sections(Array(CHECKLIST_LIMITS.templateSections).fill(1)),
      sections(Array(CHECKLIST_LIMITS.templateSections + 1).fill(1)),
    ],
    [
      '60 items in a section',
      sections([CHECKLIST_LIMITS.sectionItems]),
      sections([CHECKLIST_LIMITS.sectionItems + 1]),
    ],
    ['300 items in all', sections([60, 60, 60, 60, 60]), sections([60, 60, 60, 60, 60, 1])],
    [
      '30 options',
      doc(item('choice', { options: options(CHECKLIST_LIMITS.choiceOptions) })),
      doc(item('choice', { options: options(CHECKLIST_LIMITS.choiceOptions + 1) })),
    ],
    [
      '2 options at least',
      doc(item('choice', { options: options(2) })),
      doc(item('choice', { options: options(1) })),
    ],
    [
      '20 photos on an item',
      doc(item('photo', { photos: { least: 20, most: 20 } })),
      doc(item('photo', { photos: { least: 20, most: 21 } })),
    ],
    [
      '200 characters of a label',
      doc(item('check', { label: en('😀'.repeat(200)) })),
      doc(item('check', { label: en('😀'.repeat(201)) })),
    ],
  ])('takes %s and not one more', (_name, atEdge, above) => {
    expect(issues(atEdge)).toEqual([]);
    expect(issues(above).length).toBeGreaterThan(0);
  });

  it('takes a document of the largest size and not one byte more', () => {
    const big = sections([60, 60, 60, 60, 60]);
    const items = big.sections.flatMap((s) => s.items);
    const size = () => new TextEncoder().encode(checklistSha256Input(big)).length;
    for (const it of items) it.help = { en: 'x'.repeat(200) };
    for (const it of items) it.label = { en: 'x'.repeat(200), sv: 'x' };
    let filler = 0;
    while (size() < CHECKLIST_LIMITS.templateBytes) {
      const target = items[filler % items.length];
      if (!target) throw new Error('no item');
      const lang = `q${String.fromCharCode(97 + Math.floor(filler / items.length))}`;
      const free = CHECKLIST_LIMITS.templateBytes - size();
      target.label[lang] = 'x'.repeat(Math.max(1, Math.min(200, free - 8)));
      filler += 1;
    }
    const over = size() - CHECKLIST_LIMITS.templateBytes;
    const first = items[0]?.label;
    if (!first?.en) throw new Error('no label');
    first.en = first.en.slice(over);
    expect(size()).toBe(CHECKLIST_LIMITS.templateBytes);
    expect(issues(big)).toEqual([]);
    const last = items.at(-1)?.label;
    if (!last) throw new Error('no label');
    last.sv = 'xx';
    expect(issues(big)).toEqual([{ path: '', code: 'too_large' }]);
  });

  it('names no value in an issue or in the message', () => {
    const secret = 'Secret Person';
    const bad = {
      ...doc(item('check', { label: { [secret]: secret }, key: secret })),
      [secret]: secret,
    };
    try {
      parseChecklistDoc(bad);
      throw new Error('accepted');
    } catch (e) {
      const error = e as ChecklistDocError;
      expect(error.issues.length).toBeGreaterThan(0);
      expect(`${error.message} ${JSON.stringify(error.issues)}`).not.toContain(secret);
    }
  });

  it('names the language map, never a member of it, when a text is no text', () => {
    const wrong = { en: 'a', 'Secret Person': 5 } as never;
    const number = { min: null, max: null, decimals: 0 as const, measure: wrong };
    const option = { key: 'a', label: wrong };
    const input = doc(
      item('check', { label: wrong, help: wrong }, 'a'),
      item('number', { number }, 'b'),
      item('choice', { options: [option, { key: 'b', label: en('B') }] }, 'c'),
    );
    expect(issues(input)).toEqual(
      ['0.label', '0.help', '1.number.measure', '2.options.0.label'].map((path) => ({
        path: `sections.0.items.${path}`,
        code: 'invalid_type',
      })),
    );
  });

  it('judges a label as the configuration does', () => {
    const cases = [
      en('a'),
      { sv: 'a' },
      { en: '' },
      { en: 'a', xx_: 'a' },
      { en: 'a', 'zh-Hant': 'b' },
      { en: 'a'.repeat(200) },
      { en: 'a'.repeat(201) },
      { en: 1 },
    ];
    for (const label of cases) {
      const ours = checklistDocSchema.safeParse(doc(item('check', { label: label as never })));
      expect(ours.success, JSON.stringify(label)).toBe(
        localizedTextSchema.safeParse(label).success,
      );
    }
  });
});

describe('checklistSha256Input', () => {
  it('is one text whatever the order of the members', () => {
    const one = doc(item('check'));
    const [section] = one.sections;
    const other = {
      sections: [{ items: section?.items, label: section?.label, key: section?.key }],
      format: 1,
    } as ChecklistDoc;
    expect(checklistSha256Input(other)).toBe(checklistSha256Input(one));
    expect(checklistSha256Input(one).startsWith('{"format":1,"sections":[')).toBe(true);
  });
});

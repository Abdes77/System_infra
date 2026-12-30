// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  type Answer,
  CHECKLIST_LIMITS,
  type ChecklistItem,
  type ChecklistPhoto,
  checkAnswer,
  type ItemAnswer,
  incomplete,
  type PhotoScan,
} from '../src/index.ts';
import { doc, item } from './docs.ts';

const answer = (more: Partial<Answer> = {}): Answer => ({
  state: null,
  value: null,
  note: null,
  ...more,
});
const codes = (it_: ChecklistItem, more: Partial<Answer>) =>
  checkAnswer(it_, answer(more)).map((i) => `${i.path}:${i.code}`);

const limited = item('number', {
  number: { min: '-2.5', max: '100.25', decimals: 2, measure: null },
});

describe('checkAnswer', () => {
  it.each<[string, ChecklistItem, Partial<Answer>]>([
    ['nothing yet', item('check'), {}],
    ['a fine check', item('check'), { state: 'ok' }],
    ['a remark', item('check'), { state: 'remark', note: 'scratch' }],
    ['a fault', item('check'), { state: 'fail' }],
    ['a choice', item('choice'), { value: 'blue' }],
    ['a number', limited, { value: '12.50' }],
    ['a number at the minimum', limited, { value: '-2.50' }],
    ['a number at the maximum', limited, { value: '100.25' }],
    ['zeros after the last decimal', limited, { value: '1.2500' }],
    ['a large whole number', item('number'), { value: '999999999999999' }],
    ['a text', item('text'), { value: 'as said' }],
    ['a text at the limit', item('text'), { value: '😀'.repeat(CHECKLIST_LIMITS.textChars) }],
    ['a note at the limit', item('check'), { note: 'n'.repeat(CHECKLIST_LIMITS.noteChars) }],
    ['a day', item('date'), { value: '2028-02-29' }],
    ['does not apply, said why', item('photo'), { state: 'not_applicable', note: 'none here' }],
  ])('takes %s', (_name, it_, more) => {
    expect(codes(it_, more)).toEqual([]);
  });

  it.each<[string, ChecklistItem, Partial<Answer>, string]>([
    ['a value on a check', item('check'), { value: 'yes' }, 'value:value_not_allowed'],
    ['a value on a photo item', item('photo'), { value: 'x' }, 'value:value_not_allowed'],
    ['a state on a text', item('text'), { state: 'ok' }, 'state:not_for_kind'],
    ['a state that is none', item('check'), { state: 'good' as never }, 'state:invalid_value'],
    ['an option that is none', item('choice'), { value: 'green' }, 'value:unknown_option'],
    ['a number as a number', item('number'), { value: 5 as never }, 'value:invalid_type'],
    ['a comma', limited, { value: '1,5' }, 'value:invalid_number'],
    ['an exponent', limited, { value: '1e2' }, 'value:invalid_number'],
    ['a leading zero', limited, { value: '01' }, 'value:invalid_number'],
    ['sixteen digits', item('number'), { value: '1000000000000000' }, 'value:invalid_number'],
    ['a third decimal', limited, { value: '1.005' }, 'value:too_many_decimals'],
    ['a decimal where none is', item('number'), { value: '1.5' }, 'value:too_many_decimals'],
    ['one step below', limited, { value: '-2.51' }, 'value:too_small'],
    ['one step above', limited, { value: '100.26' }, 'value:too_big'],
    ['an empty value', item('text'), { value: '  ' }, 'value:empty'],
    [
      'a character too many',
      item('text'),
      { value: 'x'.repeat(CHECKLIST_LIMITS.textChars + 1) },
      'value:too_long',
    ],
    [
      'a note too long',
      item('check'),
      { note: 'n'.repeat(CHECKLIST_LIMITS.noteChars + 1) },
      'note:too_long',
    ],
    ['a day that does not exist', item('date'), { value: '2027-02-29' }, 'value:invalid_date'],
    ['a time', item('date'), { value: '2027-02-01T10:00:00Z' }, 'value:invalid_date'],
    ['does not apply, no note', item('check'), { state: 'not_applicable' }, 'note:note_needed'],
    [
      'does not apply, blank note',
      item('number'),
      { state: 'not_applicable', note: ' ' },
      'note:note_needed',
    ],
    [
      'does not apply where it must',
      item('check', { mayNotApply: false }),
      { state: 'not_applicable', note: 'why' },
      'state:may_not_apply',
    ],
    [
      'does not apply with a value',
      item('text'),
      { state: 'not_applicable', note: 'why', value: 'x' },
      'value:value_not_allowed',
    ],
  ])('refuses %s', (_name, it_, more, expected) => {
    expect(codes(it_, more)).toEqual([expected]);
  });
});

const given = (it_: ChecklistItem, more: Partial<ItemAnswer> = {}): ItemAnswer => ({
  itemKey: it_.key,
  ...answer(),
  ...more,
});
const photo = (
  it_: ChecklistItem,
  scan: PhotoScan = 'clean',
  setAside: string | null = null,
): ChecklistPhoto => ({ itemKey: it_.key, scan, setAside });
const missing = (
  it_: ChecklistItem,
  answers: ItemAnswer[] = [],
  photos: ChecklistPhoto[] = [],
  photosPossible = true,
) => incomplete(doc(it_), answers, photos, { photosPossible }).map((m) => m.missing);

describe('incomplete', () => {
  it.each<[ChecklistItem, Partial<ItemAnswer>]>([
    [item('check'), { state: 'ok' }],
    [item('choice'), { value: 'red' }],
    [item('number'), { value: '0' }],
    [item('text'), { value: 'x' }],
    [item('date'), { value: '2027-01-01' }],
  ])('asks for a required answer until there is one', (it_, more) => {
    expect(missing(it_)).toEqual(['answer']);
    expect(missing(it_, [given(it_)])).toEqual(['answer']);
    expect(missing(it_, [given(it_, more)])).toEqual([]);
    expect(missing({ ...it_, required: false })).toEqual([]);
  });

  it('asks a required photo item for a photo, or for its least number', () => {
    const one = item('photo');
    expect(missing(one)).toEqual(['photo']);
    expect(missing(one, [], [photo(one)])).toEqual([]);
    const two = item('photo', { photos: { least: 2, most: 3 } });
    expect(missing(two, [], [photo(two)])).toEqual(['photo']);
    expect(missing(two, [], [photo(two), photo(two)])).toEqual([]);
  });

  it('asks an optional item for its least number once it is begun', () => {
    const it_ = item('photo', { required: false, photos: { least: 2, most: 3 } });
    expect(missing(it_)).toEqual([]);
    expect(missing(it_, [], [photo(it_)])).toEqual(['photo']);
    const check = item('check', { required: false, photos: { least: 1, most: 3 } });
    expect(missing(check)).toEqual([]);
    expect(missing(check, [given(check, { state: 'ok' })])).toEqual(['photo']);
  });

  it('asks for a photo and a note as photoWhen and noteWhen say', () => {
    const it_ = item('check', { photoWhen: ['fail'], noteWhen: ['remark', 'fail'] });
    expect(missing(it_, [given(it_, { state: 'ok' })])).toEqual([]);
    expect(missing(it_, [given(it_, { state: 'remark' })])).toEqual(['note']);
    expect(missing(it_, [given(it_, { state: 'remark', note: 'n' })])).toEqual([]);
    expect(missing(it_, [given(it_, { state: 'fail', note: ' ' })])).toEqual(['note', 'photo']);
    expect(missing(it_, [given(it_, { state: 'fail', note: 'n' })], [photo(it_)])).toEqual([]);
  });

  it('does not count a photo set aside or refused by the scan, but one still being checked', () => {
    const it_ = item('photo');
    expect(missing(it_, [], [photo(it_, 'clean', 'blurred')])).toEqual(['photo']);
    expect(missing(it_, [], [photo(it_, 'infected')])).toEqual(['photo']);
    expect(missing(it_, [], [photo(it_, 'failed')])).toEqual(['photo']);
    expect(missing(it_, [], [photo(it_, 'scanning')])).toEqual([]);
  });

  it('asks for no photo where no photos are possible', () => {
    const it_ = item('photo', { photos: { least: 4, most: 4 } });
    expect(missing(it_, [], [], false)).toEqual([]);
    const check = item('check', { photoWhen: ['fail'], noteWhen: ['fail'] });
    expect(missing(check, [given(check, { state: 'fail' })], [], false)).toEqual(['note']);
  });

  it.each(['check', 'choice', 'number', 'text', 'date', 'photo'] as const)(
    'is finished for a %s item by "does not apply" with a note, its photos included',
    (kind) => {
      const it_ = item(kind, { photos: { least: 3, most: 3 } });
      const na = (note: string | null) => [given(it_, { state: 'not_applicable', note })];
      expect(missing(it_, na('not here'))).toEqual([]);
      expect(missing(it_, na(null))).toEqual(['note']);
      const must = { ...it_, mayNotApply: false };
      expect(missing(must, na('not here'))).toEqual(
        kind === 'photo' ? ['photo'] : ['answer', 'photo'],
      );
    },
  );

  it('reports two answers, also on an item that is otherwise finished', () => {
    const it_ = item('check', { required: false });
    expect(missing(it_, [given(it_, { state: 'ok', rival: true })])).toEqual(['two_answers']);
    const na = given(it_, { state: 'not_applicable', note: 'n', rival: true });
    expect(missing(it_, [na])).toEqual(['two_answers']);
  });

  it('lists every section in the order of the document', () => {
    const two = doc(item('check', {}, 'b'), item('text', {}, 'a'));
    two.sections.push({ key: 't', label: { en: 'T' }, items: [item('date', {}, 'c')] });
    expect(
      incomplete(two, [given(item('check', {}, 'zz'), { state: 'ok' })], [], {
        photosPossible: true,
      }),
    ).toEqual(['b', 'a', 'c'].map((itemKey) => ({ itemKey, missing: 'answer' })));
  });
});

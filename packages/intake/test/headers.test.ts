// @vitest-environment node
// The rules H1 to H10 of matching headers: which column fits which field, why, and which type a
// table is.
import { describe, expect, it } from 'vitest';
import { conceptsOf, isContested, kindFits, resolveHeaders } from '../src/headers.ts';
import {
  type ColumnKind,
  type ColumnProfile,
  type Dictionary,
  loadDictionary,
  matchHeaders,
  normalizeHeader,
  rankTypes,
  type TargetField,
  type TargetType,
} from '../src/index.ts';

const REAL = loadDictionary(['en', 'sv']);
const NONE: Dictionary = {};

type FieldType = TargetField['type'];
type Extra = Partial<TargetField>;

const field = (key: string, type: FieldType = 'text', extra: Extra = {}): TargetField => ({
  key,
  labels: [],
  type,
  required: false,
  writable: true,
  indexed: false,
  ...extra,
});
const target = (...fields: TargetField[]): TargetType => ({ key: 'thing', labels: [], fields });

const PHONES = ['+46 70 174 06 05', '+46 70 174 06 06', '08-465 004 01'];

/** Columns `[name, kind, more]`; 100 cells, all different. */
type Spec = [name: string, kind?: ColumnKind, extra?: Partial<ColumnProfile>];
const columns = (...specs: Spec[]): ColumnProfile[] =>
  specs.map(([name, kind = 'text', extra = {}], index) => ({
    index,
    name,
    filled: kind === 'empty' ? 0 : 100,
    distinct: kind === 'empty' ? 0 : 100,
    kind,
    confidence: 1,
    examples: kind === 'phone' ? PHONES : [],
    ...extra,
  }));

/** `field reason score` for each column, `none` for one without a match. */
function matched(specs: Spec[], to: TargetType, dictionary: Dictionary = NONE): string[] {
  return matchHeaders(columns(...specs), to, dictionary).map(({ fieldKey, score, reason }) => {
    if (fieldKey === null) return score === 0 && reason === 'none' ? 'none' : `none? ${reason}`;
    return `${fieldKey} ${reason} ${Math.round(score * 1000) / 1000}`;
  });
}
const contested = (specs: Spec[], to: TargetType, dictionary: Dictionary = NONE) =>
  resolveHeaders(columns(...specs), to, dictionary).map(isContested);

describe('names', () => {
  it('H1: lower case, accents folded, other characters one space, trimmed', () => {
    expect(normalizeHeader('Förnamn ')).toBe('fornamn');
    expect(normalizeHeader('E-Mail')).toBe('e mail');
    expect(normalizeHeader('  Zip / Postal__code (home)')).toBe('zip postal code home');
    expect(normalizeHeader('--')).toBe('');
  });

  it('H1: capitals of other alphabets and of signs, not by the locale', () => {
    expect(normalizeHeader('ID')).toBe('id');
    expect(normalizeHeader('İD')).toBe('id');
    expect(normalizeHeader('℡')).toBe('tel');
    expect(normalizeHeader('ＮＡＭＥ')).toBe('name');
  });

  it('H1: other scripts keep their letters', () => {
    expect(normalizeHeader('Имя Клиента')).toBe('имя клиента');
    expect(normalizeHeader('電話 番号')).toBe('電話 番号');
  });

  it('H1: normalizing twice changes nothing', () => {
    for (const text of ['Förnamn', 'ẞ-Å', '℡ №', 'Ünï  Cødé', 'Ελλάς', 'ﬁrst']) {
      expect(normalizeHeader(normalizeHeader(text))).toBe(normalizeHeader(text));
    }
  });

  it.each(['firstName', 'First name', 'first_name', 'FIRST-NAME', 'Firstname'])(
    'H1: "%s" equals the key first_name',
    (name) => {
      expect(matched([[name]], target(field('first_name')))).toEqual(['first_name key 1']);
    },
  );

  it('H1: a header that is empty after normalizing equals nothing', () => {
    const to = target(field('--', 'text', { labels: ['', '%'] }));
    expect(matched([['--'], ['%'], ['']], to)).toEqual(['none', 'none', 'none']);
    expect(conceptsOf('%', { x: ['%', ''] }).size).toBe(0);
  });

  it('H2: a placeholder equals no key, label or header of the dictionary', () => {
    const to = target(field('column_1'), field('b', 'text', { labels: ['Column 2'] }));
    expect(matched([['column_1'], ['column_2']], to)).toEqual(['none', 'none']);
    expect(conceptsOf('column_3', { x: ['Column 3'] }).size).toBe(0);
  });

  it('H2: a placeholder is matched by its kind', () => {
    expect(matched([['column_1', 'email']], target(field('mail', 'email')))).toEqual([
      'mail kind 0.6',
    ]);
  });

  it('H2: only the exact form a reader writes is a placeholder', () => {
    const to = target(field('column_a'), field('column'));
    expect(matched([['column_a'], ['Column']], to)).toEqual(['column_a key 1', 'column key 1']);
  });
});

describe('kinds', () => {
  const ALL: ColumnKind[] = [
    'empty',
    'text',
    'longText',
    'number',
    'money',
    'date',
    'dateTime',
    'boolean',
    'email',
    'phone',
    'url',
    'choice',
    'multiChoice',
    'identifier',
  ];
  const short = ALL.filter((kind) => kind !== 'longText' && kind !== 'empty');
  const FITS: Record<FieldType, ColumnKind[]> = {
    text: short,
    longText: ALL.filter((kind) => kind !== 'empty'),
    number: ['number'],
    money: ['number', 'money'],
    date: ['date', 'dateTime'],
    dateTime: ['date', 'dateTime'],
    boolean: ['boolean'],
    choice: ['boolean', 'choice'],
    multiChoice: ['choice', 'multiChoice'],
    reference: short,
    user: ['email'],
    email: ['text', 'email'],
    phone: ['text', 'number', 'phone', 'identifier'],
    url: ['text', 'url'],
    multiReference: [],
    attachment: [],
    orgUnit: [],
    legalEntity: [],
  };
  const EACH = Object.entries(FITS) as [FieldType, ColumnKind[]][];

  it.each(EACH)('H3: the kinds that fill a field of type %s', (type, kinds) => {
    // 100 distinct values and no decimal sign: the two conditions have their own tests.
    expect(ALL.filter((kind) => kindFits({ kind, distinct: 100 }, type))).toEqual(kinds);
  });

  it('H3: codes fill a number or an amount only when they read as whole numbers', () => {
    const codes = { kind: 'identifier', distinct: 50 } as const;
    for (const type of ['number', 'money'] as const) {
      expect(kindFits(codes, type)).toBe(false);
      expect(kindFits({ ...codes, format: {} }, type)).toBe(false);
      expect(kindFits({ ...codes, format: { decimal: '.' } }, type)).toBe(true);
    }
    expect(kindFits({ ...codes, format: { decimal: '.' } }, 'choice')).toBe(false);
  });

  it('H3: a text fills a choice with at most 20 distinct values', () => {
    expect(kindFits({ kind: 'text', distinct: 20 }, 'choice')).toBe(true);
    expect(kindFits({ kind: 'text', distinct: 21 }, 'choice')).toBe(false);
    expect(kindFits({ kind: 'text', distinct: 2 }, 'multiChoice')).toBe(false);
  });

  it('H4: a field that is not writable is never matched, by no reason', () => {
    const to = target(
      field('email', 'email', { writable: false, labels: ['Address'], concepts: ['c'] }),
    );
    const specs: Spec[] = [['email', 'email'], ['Address'], ['Known'], ['Adress'], ['column_5']];
    expect(matched(specs, to, { c: ['Known'] })).toEqual(Array(5).fill('none'));
    expect(matched([['column_1', 'email']], to)).toEqual(['none']);
  });

  it('H4: a field whose type the kind cannot fill is no candidate', () => {
    const to = target(field('amount', 'money', { labels: ['Belopp'], concepts: ['c'] }));
    const specs: Spec[] = [['Amount', 'date']];
    expect(matched(specs, to)).toEqual(['none']);
    expect(matched([['Known', 'boolean']], to, { c: ['Known'] })).toEqual(['none']);
    expect(matched([['Beloppp', 'email']], to)).toEqual(['none']);
  });

  it('H4: an empty column has no candidate and takes no field from another', () => {
    const to = target(field('email', 'email', { labels: ['E-post'] }));
    expect(
      matched(
        [
          ['Email', 'empty'],
          ['E-post', 'email'],
        ],
        to,
      ),
    ).toEqual(['none', 'email label 1']);
  });
});

describe('one reason per column', () => {
  it('H5: a key is given before a label, both score 1', () => {
    const to = target(field('city', 'text', { labels: ['City', 'Ort'] }));
    expect(matched([['City']], to)).toEqual(['city key 1']);
    expect(matched([['Ort']], to)).toEqual(['city label 1']);
  });

  it('H5: the label of a read-only field never becomes another field', () => {
    const to = target(
      field('serial', 'text', { labels: ['Number'], writable: false }),
      field('member', 'text', { labels: ['Numbers'], concepts: ['c'] }),
    );
    expect(matched([['Number']], to, { c: ['Number'] })).toEqual(['none']);
    expect(contested([['Number']], to)).toEqual([true]);
  });

  it('H5: tie, the key of one field and the label of another stay open', () => {
    const to = target(field('title'), field('name', 'text', { labels: ['Title'] }));
    expect(matched([['Title']], to)).toEqual(['none']);
    expect(contested([['Title']], to)).toEqual([true]);
  });

  it('H5: tie, a label of a writable and of a read-only field stay open', () => {
    const to = target(
      field('a', 'text', { labels: ['Total'] }),
      field('b', 'text', { labels: ['Total'], writable: false }),
    );
    expect(matched([['Total']], to)).toEqual(['none']);
  });

  it('H5: an exact header whose kind does not fit does not look further', () => {
    const to = target(field('phone', 'phone'), field('mail', 'email', { concepts: ['c'] }));
    // The cells are addresses: neither the concept nor the kind may move them to `mail`.
    expect(matched([['Phone', 'email']], to, { c: ['Phone'] })).toEqual(['none']);
    expect(contested([['Phone', 'email']], to)).toEqual([true]);
  });

  it('H5: the dictionary gives a header a concept the field has', () => {
    const to = target(field('ph', 'phone', { concepts: ['person.phone'] }));
    expect(matched([['Telefonnummer', 'phone']], to, REAL)).toEqual(['ph concept 0.9']);
  });

  it('H5: tie, two candidates with the concept stay open', () => {
    const to = target(
      field('a', 'text', { concepts: ['c'] }),
      field('b', 'text', { concepts: ['c'] }),
    );
    expect(matched([['Known']], to, { c: ['Known'] })).toEqual(['none']);
    expect(contested([['Known']], to, { c: ['Known'] })).toEqual([true]);
  });

  it('H5: of two fields with the concept the only candidate gets the column', () => {
    const to = target(
      field('a', 'text', { concepts: ['c'], writable: false }),
      field('b', 'date', { concepts: ['c'] }),
      field('d', 'text', { concepts: ['c'] }),
    );
    expect(matched([['Known']], to, { c: ['Known'] })).toEqual(['d concept 0.9']);
  });

  it('H5: a header with a concept in each language needs one candidate over both', () => {
    const words = { a: ['Slut'], b: ['SLUT'] };
    const one = field('x', 'text', { concepts: ['a', 'b'] });
    expect([...conceptsOf('slut', words)]).toEqual(['a', 'b']);
    expect(matched([['Slut']], target(one), words)).toEqual(['x concept 0.9']);
    const two = target(one, field('y', 'text', { concepts: ['b'] }));
    expect(matched([['Slut']], two, words)).toEqual(['none']);
  });

  it('H5: a known header without a field ends the search and is not contested', () => {
    const to = target(field('faxe', 'text', { labels: ['Fax numbre'] }), field('tel', 'phone'));
    expect(matched([['Fax number', 'phone']], to, REAL)).toEqual(['none']);
    expect(contested([['Fax number', 'phone']], to, REAL)).toEqual([false]);
  });

  it('H5: an exact name is found before a concept', () => {
    const to = target(field('mobile', 'phone'), field('b', 'phone', { concepts: ['c'] }));
    expect(matched([['Mobile', 'phone']], to, { c: ['Mobile'] })).toEqual(['mobile key 1']);
  });
});

describe('likeness', () => {
  const like = (header: string, label: string, dictionary = NONE) =>
    matched([[header]], target(field('x', 'text', { labels: [label] })), dictionary)[0];

  it('H6: a misspelling scores 0.8 times its likeness', () => {
    expect(like('Departmant', 'Department')).toBe('x similar 0.72');
    expect(like('Befatning', 'Befattning')).toBe('x similar 0.72');
  });

  it('H6: a likeness of 0.85 is enough, less is not', () => {
    const label = 'abcdefghijklmnopqrst'; // 20 letters
    expect(like('abcdefghijklmnopqxyz', label)).toBe('x similar 0.68');
    expect(like('abcdefghijklmnopwxyz', label)).toBe('none');
    expect(like('abcdefghijklmnopq', label)).toBe('x similar 0.68');
    expect(like('abcdefghijklmnop', label)).toBe('none');
  });

  it('H6: short names have no misspelling', () => {
    expect(like('Citty', 'City')).toBe('none');
    expect(like('Emial', 'Email')).toBe('none');
  });

  it('H6: the number of words is the same', () => {
    expect(like('Departmentname', 'Department names')).toBe('none');
    expect(like('Departmental head', 'Departmentalhead s')).toBe('none');
  });

  it('H6: the digits are the same in the same order', () => {
    expect(like('Delivery adress 1', 'Delivery address 2')).toBe('none');
    expect(like('Reference 12', 'Reference 21')).toBe('none');
    expect(like('Delivery adress 1', 'Delivery address 1')).toBe('x similar 0.756');
  });

  it.each([
    ['Contact date', 'Contract date'],
    ['Contract date', 'Contact date'],
    ['Contact name', 'Contract name'],
    ['Contract name', 'Contact name'],
  ])('H6: "%s" is not "%s", with the real dictionary', (header, label) => {
    expect(like(header, label, REAL)).toBe('none');
  });

  it.each([
    ['Minimum order quantity', 'Maximum order quantity'],
    ['Preferred supplier north', 'Preferred supplier south'],
    ['Total annual revenue USD', 'Total annual revenue SEK'],
    ['Address B', 'Address A'],
  ])('H6: "%s" is not "%s", although no dictionary knows the word that differs', (one, two) => {
    for (const dictionary of [NONE, REAL]) {
      expect(like(one, two, dictionary)).toBe('none');
      expect(like(two, one, dictionary)).toBe('none');
    }
  });

  it('H6: a word that differs is more than three quarters alike', () => {
    expect(like('Quarterly budget linez', 'Quarterly budget lines')).toBe('x similar 0.764');
    expect(like('Quarterly budget sitz', 'Quarterly budget site')).toBe('none');
    // Two letters of nine, then two of eight.
    expect(like('Quarterly allotmnet', 'Quarterly allotment')).toBe('x similar 0.716');
    expect(like('Quarterly shipmnet', 'Quarterly shipment')).toBe('none');
  });

  it('H6: a word of a key or a label of the target is known too', () => {
    const near = field('x', 'text', { labels: ['Shipment date'] });
    expect(matched([['Shipmant date']], target(near))).toEqual(['x similar 0.738']);
    const other = field('shipmant', 'number');
    expect(matched([['Shipmant date']], target(near, other))).toEqual(['none']);
  });

  it('H6: the most similar field is taken', () => {
    const to = target(
      field('a', 'text', { labels: ['Departmenta'] }),
      field('b', 'text', { labels: ['Departmentabc'] }),
    );
    expect(matched([['Departmentab']], to)).toEqual(['b similar 0.738']);
  });

  it('H6: tie, two fields equally similar stay open', () => {
    const to = target(field('departmena'), field('departmenb'));
    expect(matched([['Departmenx']], to)).toEqual(['none']);
    expect(contested([['Departmenx']], to)).toEqual([true]);
  });

  it('H6: a field equally similar by its key and a label is one field', () => {
    const to = target(field('departmena', 'text', { labels: ['Departmenb', 'Departmenb'] }));
    expect(matched([['Departmenx']], to)).toEqual(['departmena similar 0.72']);
  });

  it('H6: a misspelt read-only field does not become the next similar one', () => {
    const near = target(
      field('a', 'text', { labels: ['Departments ab'], writable: false }),
      field('b', 'text', { labels: ['Departmentz ab'] }),
    );
    expect(matched([['Departmentss ab']], near)).toEqual(['none']);
  });

  it('H6: a header over 200 characters is left out', () => {
    const label = 'a'.repeat(200);
    expect(like(`${'a'.repeat(199)}b`, label)).toBe('x similar 0.796');
    expect(like('a'.repeat(201), label)).toBe('none');
  });

  it('H6: every pair within the limit is found, however the letters lie', () => {
    // Swapped, inserted, dropped and replaced letters against the plain definition.
    const label = 'invoicing department';
    for (const header of [
      'invoicing departmnet',
      'invoicinng departmentt',
      'invoicng deparment',
      'ynvoicing depyrtment',
      'gniciovni department',
    ]) {
      const distance = plainDistance(header, label);
      const likeness = 1 - distance / Math.max(header.length, label.length);
      const score = Math.round(800 * likeness) / 1000;
      expect(like(header, label)).toBe(likeness >= 0.85 ? `x similar ${score}` : 'none');
    }
  });
});

/** The edit distance by its definition. */
function plainDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(change, (row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

describe('by kind', () => {
  const mail = field('mail', 'email');
  const tel = field('tel', 'phone');
  const site = field('site', 'url');

  it('H7: addresses, telephone numbers and web addresses find their one field', () => {
    const specs: Spec[] = [
      ['column_1', 'url'],
      ['column_2', 'email'],
      ['column_3', 'phone'],
    ];
    expect(matched(specs, target(mail, tel, site))).toEqual([
      'site kind 0.6',
      'mail kind 0.6',
      'tel kind 0.6',
    ]);
  });

  it('H7: a header that nobody knows is a question, one without a letter or digit is no header', () => {
    for (const [name, kind] of [
      ['Reach', 'email'],
      ['Revisorns mejl', 'email'],
      ['Kontaktens mejl', 'email'],
      ['Direktnummer', 'phone'],
      ['Alarmcentral', 'phone'],
      ['Logo', 'url'],
    ] as const) {
      expect(matched([[name, kind]], target(mail, tel, site), REAL)).toEqual(['none']);
    }
    expect(matched([['@', 'email']], target(mail), REAL)).toEqual(['mail kind 0.6']);
  });

  it('H7: other kinds say too little', () => {
    const to = target(field('sum', 'money'), field('day', 'date'), field('words'));
    const specs: Spec[] = [['column_1', 'money'], ['column_2', 'date'], ['column_3']];
    expect(matched(specs, to)).toEqual(['none', 'none', 'none']);
  });

  it('H7: not when another column has the kind, matched or not', () => {
    const specs: Spec[] = [
      ['mail', 'email'],
      ['column_2', 'email'],
    ];
    expect(matched(specs, target(mail, field('mail_b', 'email')))).toEqual(['mail key 1', 'none']);
  });

  it('H7: exactly one free field of the type', () => {
    const one: Spec[] = [['column_1', 'email']];
    expect(matched(one, target(mail, field('b', 'email')))).toEqual(['none']);
    expect(matched(one, target(mail, field('b', 'email', { writable: false })))).toEqual([
      'mail kind 0.6',
    ]);
    // Only a field of that very type: a text field is none.
    expect(matched(one, target(field('words')))).toEqual(['none']);
  });

  it('H7: a taken or contested field is not free', () => {
    const labelled = field('mail', 'email', { labels: ['Post'] });
    expect(matched([['Mail'], ['column_9', 'email']], target(labelled))).toEqual([
      'mail key 1',
      'none',
    ]);
    expect(matched([['Mail'], ['Post'], ['column_9', 'email']], target(labelled))).toEqual([
      'none',
      'none',
      'none',
    ]);
    // The other field of the type is then the only free one.
    expect(
      matched([['Mail'], ['column_9', 'email']], target(labelled, field('b', 'email'))),
    ).toEqual(['mail key 1', 'b kind 0.6']);
  });

  it('H7: a field that the header of another column means is not given by kind', () => {
    for (const kind of ['empty', 'boolean'] as const) {
      expect(
        matched(
          [
            ['Mail', kind],
            ['column_2', 'email'],
          ],
          target(mail),
        ),
      ).toEqual(['none', 'none']);
    }
  });

  it('H7: a known or an exact header ends the search', () => {
    expect(matched([['Fax', 'phone']], target(tel), REAL)).toEqual(['none']);
    const to = target(tel, field('dial', 'text', { writable: false }));
    expect(matched([['Dial', 'phone']], to)).toEqual(['none']);
  });

  it('H7: nearly all values differ', () => {
    const one = (filled: number, distinct: number) =>
      matched([['column_1', 'email', { filled, distinct }]], target(mail))[0];
    expect(one(100, 90)).toBe('mail kind 0.6');
    expect(one(100, 89)).toBe('none');
    expect(one(200, 3)).toBe('none');
    // `distinct` counts a sample of 1,000.
    expect(one(50_000, 900)).toBe('mail kind 0.6');
    expect(one(50_000, 899)).toBe('none');
  });

  it('H7: a telephone number is written as one in more than half of the examples', () => {
    const one = (...examples: string[]) =>
      matched([['column_1', 'phone', { examples }]], target(tel))[0];
    expect(one('01234567', '01234568', '01234569')).toBe('none');
    expect(one('01234567', '+4684650040')).toBe('none');
    expect(one('01234567', '+4684650040', '004684650041')).toBe('tel kind 0.6');
    expect(one('08-46500401', '(555) 010-9999', '08 465 004')).toBe('tel kind 0.6');
    expect(one()).toBe('none');
  });

  it('H7: a column whose header means two fields alike is not given by kind', () => {
    const to = target(
      field('a', 'text', { labels: ['Departmena'] }),
      field('b', 'text', { labels: ['Departmenb'] }),
      mail,
    );
    expect(matched([['Departmenx', 'email']], to)).toEqual(['none']);
  });
});

describe('one column per field', () => {
  const email = field('email', 'email', { labels: ['E-post'], concepts: ['person.email'] });

  it('H8: the highest score gets the field', () => {
    const specs: Spec[] = [
      ['Mejladress', 'email'],
      ['Email', 'email'],
    ];
    expect(matched(specs, target(email), REAL)).toEqual(['none', 'email key 1']);
    expect(contested(specs, target(email), REAL)).toEqual([true, false]);
  });

  it('H8: tie, a key and a label leave the field to none', () => {
    const specs: Spec[] = [
      ['Email', 'email'],
      ['E-post', 'email'],
    ];
    expect(matched(specs, target(email))).toEqual(['none', 'none']);
    expect(contested(specs, target(email))).toEqual([true, true]);
  });

  it('H8: tie, two concepts leave it to none, and a lower score does not get it either', () => {
    const to = target(field('department', 'text', { labels: ['Departments x'], concepts: ['c'] }));
    const specs: Spec[] = [['One'], ['Two'], ['Departmant']];
    expect(matched(specs, to, { c: ['One', 'Two'] })).toEqual(['none', 'none', 'none']);
  });

  it('H8: tie, two equal misspellings leave it to none', () => {
    const specs: Spec[] = [['Departmant'], ['Departmint']];
    expect(matched(specs, target(field('department')))).toEqual(['none', 'none']);
  });

  it('H8: a column that loses does not look for a second field', () => {
    const to = target(email, field('other', 'email'));
    const specs: Spec[] = [['E-mailadress', 'email'], ['Email']];
    expect(matched(specs, to, REAL)).toEqual(['none', 'email key 1']);
  });

  it('H8: a third column after a tie with a higher score gets the field', () => {
    const to = target(field('department', 'text', { concepts: ['c'] }));
    const specs: Spec[] = [['One'], ['Two'], ['Department']];
    expect(matched(specs, to, { c: ['One', 'Two'] })).toEqual(['none', 'none', 'department key 1']);
  });

  it('H8: one entry per profile in order, with the index of the profile', () => {
    const profiles = columns(['Email', 'email'], ['Other'], ['Void', 'empty']).map((p) => ({
      ...p,
      index: p.index + 7,
    }));
    expect(matchHeaders(profiles, target(email), NONE)).toEqual([
      { index: 7, fieldKey: 'email', score: 1, reason: 'key' },
      { index: 8, fieldKey: null, score: 0, reason: 'none' },
      { index: 9, fieldKey: null, score: 0, reason: 'none' },
    ]);
    expect(matchHeaders([], target(email), NONE)).toEqual([]);
  });
});

describe('types', () => {
  const type = (key: string, ...fields: TargetField[]): TargetType => ({ key, labels: [], fields });

  it('H9: the sum of the scores divided by the columns with data, best first', () => {
    const person = type('person', field('first_name'), field('city', 'text', { concepts: ['c'] }));
    const place = type('place', field('city'));
    const profiles = columns(['First name'], ['City'], ['Zzz'], ['Void', 'empty']);
    expect(rankTypes(profiles, [place, person], NONE)).toEqual([
      { typeKey: 'person', score: 0.666666666667 },
      { typeKey: 'place', score: 0.333333333333 },
    ]);
  });

  it('H9: equal scores keep the order of the targets', () => {
    const known = { c: ['Known'], d: ['Other'], e: ['Third'] };
    const common = ['c', 'd', 'e'].map((concept) =>
      field(concept, 'text', { concepts: [concept] }),
    );
    // The same scores in another order of the columns: as plain sums 0.9 + 0.9 + 0.9 + 1 is more
    // than 1 + 0.9 + 0.9 + 0.9.
    const first = type('first', field('one'), ...common);
    const second = type('second', field('two'), ...common);
    const profiles = columns(['One'], ['Known'], ['Other'], ['Third'], ['Two']);
    expect(rankTypes(profiles, [first, second], known).map((r) => r.typeKey)).toEqual([
      'first',
      'second',
    ]);
    expect(rankTypes(profiles, [second, first], known).map((r) => r.typeKey)).toEqual([
      'second',
      'first',
    ]);
  });

  it('H9: no columns with data score 0, no targets give an empty list', () => {
    const one = type('one', field('a'));
    expect(rankTypes([], [one], NONE)).toEqual([{ typeKey: 'one', score: 0 }]);
    expect(rankTypes(columns(['a', 'empty']), [one], NONE)).toEqual([{ typeKey: 'one', score: 0 }]);
    expect(rankTypes(columns(['a']), [], NONE)).toEqual([]);
  });

  it('H9: the scores are those of matchHeaders', () => {
    const to = type('one', field('email', 'email', { concepts: ['person.email'] }), field('city'));
    const profiles = columns(['Mejladress', 'email'], ['City'], ['Stad']);
    const sum = matchHeaders(profiles, to, REAL).reduce((total, { score }) => total + score, 0);
    expect(rankTypes(profiles, [to], REAL)[0]?.score).toBeCloseTo(sum / 3, 10);
  });
});

describe('safe keys', () => {
  const ODD = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];

  it.each(ODD)('H10: a column named "%s" is an ordinary name', (name) => {
    expect(matched([[name]], target(field('a')), REAL)).toEqual(['none']);
    expect(contested([[name]], target(field('a')), REAL)).toEqual([false]);
    expect(conceptsOf(name, REAL).size).toBe(0);
    expect(matched([[name]], target(field(name)))).toEqual([`${name} key 1`]);
  });

  it.each(ODD)('H10: "%s" is an ordinary label, concept and header', (name) => {
    expect(matched([[name]], target(field('a', 'text', { labels: [name] })))).toEqual([
      'a label 1',
    ]);
    const words = Object.fromEntries([[name, ['Known']]]);
    const to = target(field('a', 'text', { concepts: [name] }));
    expect(matched([['Known']], to, words)).toEqual(['a concept 0.9']);
    expect(
      matched([[name]], target(field('b', 'text', { concepts: ['c'] })), { c: [name] }),
    ).toEqual(['b concept 0.9']);
  });

  it('H10: nothing given is changed, and the same input gives the same answer', () => {
    const profiles = columns(['Email', 'email'], ['Ort']);
    const to = target(field('email', 'email'), field('city', 'text', { labels: ['Ort'] }));
    const before = structuredClone({ profiles, to });
    const first = matchHeaders(profiles, to, REAL);
    expect(matchHeaders(profiles, to, REAL)).toEqual(first);
    expect({ profiles, to }).toEqual(before);
  });

  it('H10: a dictionary that can still change is read anew', () => {
    const words: Record<string, string[]> = { c: ['One'] };
    expect(conceptsOf('Two', words).size).toBe(0);
    words.c?.push('Two');
    expect([...conceptsOf('Two', words)]).toEqual(['c']);
  });
});

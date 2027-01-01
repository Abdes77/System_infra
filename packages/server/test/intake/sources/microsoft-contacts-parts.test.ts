// The pure part of the source for the Outlook address book, with fixed cases. The expected values
// are written out by hand.
import { describe, expect, it } from 'vitest';
import {
  addFolders,
  type Folder,
  folderName,
  GROUP_FIELDS,
  type GroupPlace,
  groupCells,
  hasInternalAddress,
  hold,
  homeAfter,
  isWhole,
  learnHome,
  type Mark,
  markOf,
  next,
  PEOPLE_FIELDS,
  PEOPLE_MEMBERS,
  type Place,
  personCells,
  queue,
  readGroupPlace,
  readMark,
  readPlace,
  release,
  writeGroupPlace,
  writePlace,
} from '../../../src/intake/sources/microsoft-contacts-parts.ts';

const PERSON_COLUMNS = [
  'id parentFolderId folder displayName fileAs givenName middleName surname nickName initials',
  'title generation yomiGivenName yomiSurname yomiCompanyName email emailAddresses phone',
  'mobilePhone businessPhones homePhones',
  'businessStreet businessCity businessState businessPostalCode businessCountryOrRegion',
  'homeStreet homeCity homeState homePostalCode homeCountryOrRegion',
  'otherStreet otherCity otherState otherPostalCode otherCountryOrRegion',
  'companyName department jobTitle officeLocation profession businessHomePage manager',
  'assistantName spouseName children imAddresses categories birthday birthdayText personalNotes',
  'createdDateTime lastModifiedDateTime',
]
  .join(' ')
  .split(' ');

const place = (over: Partial<Place> = {}): Place => ({
  v: 1,
  s: 'first',
  home: null,
  token: null,
  folders: [],
  ...over,
});

const person = (row: unknown, folder: unknown = null): Record<string, string | null> => {
  const cells = personCells(row, folder);
  return Object.fromEntries(PEOPLE_FIELDS.map((f, i) => [f.column, cells[i] ?? null]));
};

const group = (row: unknown): Record<string, string | null> => {
  const cells = groupCells(row);
  return Object.fromEntries(GROUP_FIELDS.map((f, i) => [f.column, cells[i] ?? null]));
};

const address = (kind: string) => ({
  street: `${kind} street`,
  city: `${kind} city`,
  state: `${kind} state`,
  postalCode: `${kind} code`,
  countryOrRegion: `${kind} land`,
});

const TEXTS = [
  'displayName fileAs givenName middleName surname nickName initials title generation',
  'yomiGivenName yomiSurname yomiCompanyName companyName department jobTitle officeLocation',
  'profession manager assistantName spouseName personalNotes businessHomePage',
]
  .join(' ')
  .split(' ');

const WHOLE: Record<string, unknown> = {
  id: 'p1',
  parentFolderId: 'f1',
  ...Object.fromEntries(TEXTS.map((name) => [name, `the ${name}`])),
  emailAddresses: [{ name: 'Ann', address: 'ann@example.test' }],
  mobilePhone: '+1 555 0100',
  businessPhones: ['+1 555 0101', '+1 555 0102'],
  homePhones: ['+1 555 0103'],
  businessAddress: address('b'),
  homeAddress: address('h'),
  otherAddress: address('o'),
  children: ['Kim', 'Lee'],
  imAddresses: ['ann@chat.example.test'],
  categories: ['Red', 'A|B'],
  birthday: '1980-05-17T11:59:00Z',
  createdDateTime: '2024-01-02T03:04:05Z',
  lastModifiedDateTime: '2024-02-03T04:05:06.7Z',
};

describe('columns', () => {
  it('are fixed, key, column and label alike', () => {
    expect(PEOPLE_FIELDS.map((f) => f.column)).toEqual(PERSON_COLUMNS);
    expect(GROUP_FIELDS.map((f) => f.column)).toEqual(
      'id displayName notes categories members createdDateTime lastModifiedDateTime'.split(' '),
    );
    for (const f of [...PEOPLE_FIELDS, ...GROUP_FIELDS]) {
      expect([f.key, f.label, f.custom, f.options]).toEqual([f.column, f.column, false, undefined]);
    }
  });

  it('have the types of their cells', () => {
    const typed = (fields: typeof PEOPLE_FIELDS) =>
      Object.fromEntries(fields.filter((f) => f.type !== 'text').map((f) => [f.key, f.type]));
    expect(typed(PEOPLE_FIELDS)).toEqual({
      email: 'email',
      emailAddresses: 'other',
      phone: 'phone',
      mobilePhone: 'phone',
      businessPhones: 'other',
      homePhones: 'other',
      businessHomePage: 'url',
      children: 'other',
      imAddresses: 'other',
      categories: 'multiChoice',
      birthday: 'date',
      personalNotes: 'longText',
      createdDateTime: 'dateTime',
      lastModifiedDateTime: 'dateTime',
    });
    expect(typed(GROUP_FIELDS)).toEqual({
      notes: 'longText',
      categories: 'multiChoice',
      members: 'other',
      createdDateTime: 'dateTime',
      lastModifiedDateTime: 'dateTime',
    });
  });
});

describe('person cells', () => {
  it('shows every column of a whole row', () => {
    expect(person(WHOLE, 'Kunder')).toEqual({
      id: 'p1',
      parentFolderId: 'f1',
      folder: 'Kunder',
      ...Object.fromEntries(TEXTS.map((name) => [name, `the ${name}`])),
      email: 'ann@example.test',
      emailAddresses: '[{"name":"Ann","address":"ann@example.test"}]',
      phone: '+1 555 0100',
      mobilePhone: '+1 555 0100',
      businessPhones: '["+1 555 0101","+1 555 0102"]',
      homePhones: '["+1 555 0103"]',
      businessStreet: 'b street',
      businessCity: 'b city',
      businessState: 'b state',
      businessPostalCode: 'b code',
      businessCountryOrRegion: 'b land',
      homeStreet: 'h street',
      homeCity: 'h city',
      homeState: 'h state',
      homePostalCode: 'h code',
      homeCountryOrRegion: 'h land',
      otherStreet: 'o street',
      otherCity: 'o city',
      otherState: 'o state',
      otherPostalCode: 'o code',
      otherCountryOrRegion: 'o land',
      children: '["Kim","Lee"]',
      imAddresses: '["ann@chat.example.test"]',
      categories: 'Red|A/B',
      birthday: '1980-05-17',
      birthdayText: null,
      createdDateTime: '2024-01-02T03:04:05.000Z',
      lastModifiedDateTime: '2024-02-03T04:05:06.700Z',
    });
  });

  it('is empty for an empty row and for what is no row', () => {
    const empty = Object.fromEntries(PERSON_COLUMNS.map((c) => [c, null]));
    const hollow = Object.fromEntries(PEOPLE_MEMBERS.map((m) => [m, '']));
    const lists = {
      emailAddresses: [],
      businessPhones: [''],
      categories: [''],
      businessAddress: {},
    };
    for (const row of [{}, null, undefined, 7, 'x', [], hollow, lists]) {
      expect(person(row)).toEqual(empty);
    }
  });

  it('gives nothing for a wrong kind at every member', () => {
    const empty = Object.fromEntries(PERSON_COLUMNS.map((c) => [c, null]));
    for (const wrong of [7, true, { a: 1 }, [{ a: 1 }, 7, null]]) {
      const row = Object.fromEntries(PEOPLE_MEMBERS.map((m) => [m, wrong]));
      expect(person(row, wrong)).toEqual(empty);
    }
    for (const wrong of ['text', 7]) {
      expect(person({ businessAddress: wrong, emailAddresses: wrong }).businessCity).toBeNull();
    }
  });

  it('cleans texts and cuts a folder name at 255 characters, never inside a pair', () => {
    expect(person({ displayName: 'a\u0000b\uD83D' }).displayName).toBe('ab\uFFFD');
    expect(folderName('a'.repeat(300))).toBe('a'.repeat(255));
    expect(folderName(`${'a'.repeat(254)}\u{1F600}`)).toBe('a'.repeat(254));
    expect(folderName(`${'a'.repeat(253)}\u{1F600}x`)).toBe(`${'a'.repeat(253)}\u{1F600}`);
    for (const none of ['', '\u0000', 4, null, {}]) expect(folderName(none)).toBeNull();
  });
});

describe('main address', () => {
  const rows: [unknown, string | null, boolean][] = [
    [[{ address: 'a@x.test' }, { address: 'b@x.test' }], 'a@x.test', false],
    [[{ address: '' }, { address: 'b@x.test' }], 'b@x.test', false],
    [[{ name: 'A' }, { address: 'b@x.test' }], 'b@x.test', false],
    [[{ address: '/o=Org/ou=x' }, { address: 'b@x.test' }], 'b@x.test', true],
    [[{ address: '/O=ORG' }], null, true],
    [[{ address: 5 }, 'c@x.test', null], null, false],
    [[], null, false],
    ['a@x.test', null, false],
  ];
  it.each(rows)('%j', (emailAddresses, email, internal) => {
    expect(person({ emailAddresses }).email).toBe(email);
    expect(hasInternalAddress({ emailAddresses })).toBe(internal);
  });

  it('keeps every entry in the list, only with what it has', () => {
    const emailAddresses = [{ name: 'A', address: '/o=x' }, { name: '' }, { address: 'b@x.test' }];
    expect(person({ emailAddresses }).emailAddresses).toBe(
      '[{"name":"A","address":"/o=x"},{"address":"b@x.test"}]',
    );
  });

  const numbers: [Record<string, unknown>, string | null][] = [
    [{ mobilePhone: '1', businessPhones: ['2'], homePhones: ['3'] }, '1'],
    [{ mobilePhone: '', businessPhones: ['', '2'], homePhones: ['3'] }, '2'],
    [{ businessPhones: [], homePhones: ['3'] }, '3'],
    [{ mobilePhone: 9, businessPhones: 'x' }, null],
  ];
  it.each(numbers)('the main number of %j', (row, phone) => {
    expect(person(row).phone).toBe(phone);
  });
});

describe('birthdays', () => {
  const rows: [unknown, string | null, string | null][] = [
    ['1980-05-17T11:59:00Z', '1980-05-17', null],
    ['1980-05-17T00:00:00Z', '1980-05-17', null],
    ['1605-01-01T11:59:00Z', '1605-01-01', null],
    ['1604-02-29T11:59:00Z', null, '--02-29'],
    ['0002-12-31T11:59:00Z', null, '--12-31'],
    ['0001-01-01T00:00:00Z', null, null],
    ['0000-01-01T00:00:00Z', null, null],
    ['4499-12-31T00:00:00Z', '4499-12-31', null],
    ['4500-08-01T00:00:00Z', null, null],
    ['4501-01-01T00:00:00Z', null, null],
    ['17 May', null, '17 May'],
    ['1980-02-30T00:00:00Z', null, '1980-02-30T00:00:00Z'],
    ['', null, null],
    [19800517, null, null],
    [null, null, null],
  ];
  it.each(rows)('%j', (birthday, date, text) => {
    const cells = person({ birthday });
    expect([cells.birthday, cells.birthdayText]).toEqual([date, text]);
  });
});

describe('whole rows', () => {
  const nulls = Object.fromEntries(PEOPLE_MEMBERS.map((m) => [m, null]));
  const { birthday: _birthday, ...less } = nulls;
  const rows: [string, unknown, boolean][] = [
    ['every member, all null', nulls, true],
    ['a whole row', WHOLE, true],
    ['one missing', less, false],
    ['inherited members', Object.create(nulls), false],
    ['empty', {}, false],
    ['no row', null, false],
    ['a list', [], false],
  ];
  it.each(rows)('%s', (_name, row, whole) => {
    expect(isWhole(row)).toBe(whole);
  });

  it('a whole row has the members of the list', () => {
    expect(PEOPLE_MEMBERS).toHaveLength(37);
    expect(isWhole({ ...nulls, ...WHOLE })).toBe(true);
  });
});

describe('group cells', () => {
  const rows: [Record<string, unknown>, Record<string, string | null>][] = [
    [
      {
        id: 'g1',
        displayName: 'Friends',
        notes: 'n',
        categories: ['Blue'],
        members: [
          { type: 'oneOff', displayName: 'A', memberId: 'm', id: 'i', address: 'left out' },
          { displayName: '' },
          7,
          { id: 'j' },
        ],
        createdDateTime: '2024-01-02T03:04:05Z',
        lastModifiedDateTime: '2024-01-02T03:04:05+01:00',
      },
      {
        id: 'g1',
        displayName: 'Friends',
        notes: 'n',
        categories: 'Blue',
        members: '[{"type":"oneOff","displayName":"A","memberId":"m","id":"i"},{"id":"j"}]',
        createdDateTime: '2024-01-02T03:04:05.000Z',
        lastModifiedDateTime: '2024-01-02T02:04:05.000Z',
      },
    ],
    [
      { id: 7, displayName: {}, notes: [], categories: 'x', members: {}, createdDateTime: 'x' },
      Object.fromEntries(GROUP_FIELDS.map((f) => [f.key, null])),
    ],
  ];
  it.each(rows)('%j', (row, cells) => {
    expect(group(row)).toEqual(cells);
  });
});

const idOf = (row: Folder) => row[0];
const rowsOf = (ids: string[], parentFolderId?: string) =>
  ids.map((id) => ({ id, parentFolderId, displayName: `Name of ${id}` }));

/** Walks as the source does; `tree` gives the children of a folder, '' the top list. */
function walked(start: Place, tree: Record<string, string[]>, changes = false) {
  let at = start;
  const asked: string[] = [];
  let cut = 0;
  for (let i = 0; i < 1_000 && at.s !== 'end'; i += 1) {
    if (at.s === 'top' || at.s === 'sub') {
      const n = at.n ?? 0;
      const of =
        at.s === 'top'
          ? ''
          : n === 0
            ? (at.home as string)
            : n < 0
              ? (at.up?.[-n - 1] as string)
              : idOf(at.folders[n - 1] as Folder);
      asked.push(at.s === 'top' ? 'top' : `sub ${of}`);
      const parent = of === '' ? 'root' : of;
      const added = addFolders(at, rowsOf(tree[of] ?? [], parent));
      if (added === null) throw new Error('bad row');
      at = added.place;
      cut += added.cut;
    } else {
      asked.push(at.s === 'rest' ? `rest ${idOf(at.folders[(at.n ?? 0) - 1] as Folder)}` : at.s);
    }
    expect(readPlace(writePlace(at).text)).toEqual(at);
    at = next(at, changes, false);
  }
  return { asked, cut, place: at };
}

const walkStart = (over: Partial<Place> = {}) => place({ s: 'top', ...over });

describe('folder walk', () => {
  const tree = { '': ['a', 'b'], home: ['c'], a: ['d'], d: ['e'] };

  it('reads a tree of three levels breadth first, the default folder once', () => {
    const { asked } = walked(place({ home: 'home' }), tree);
    expect(asked).toEqual([
      'first',
      'top',
      'sub home',
      'sub a',
      'sub b',
      'sub c',
      'sub d',
      'sub e',
      'rest a',
      'rest b',
      'rest c',
      'rest d',
      'rest e',
    ]);
  });

  it('ends on a tree that loops', () => {
    const loop = { '': ['a'], home: ['home', 'a'], a: ['b', 'a'], b: ['a', 'home'] };
    const { asked, place: end } = walked(walkStart({ home: 'home' }), loop);
    expect(asked).toEqual(['top', 'sub home', 'sub a', 'sub b', 'rest a', 'rest b']);
    expect(end.folders.map(idOf)).toEqual(['a', 'b']);
  });

  it('cuts at 200 folders and says how many', () => {
    const many = Array.from({ length: 201 }, (_, i) => `f${i}`);
    const added = addFolders(place(), rowsOf(many));
    expect([added?.place.folders.length, added?.cut]).toEqual([200, 1]);
    expect(addFolders(added?.place as Place, rowsOf(['x', 'x', 'f1']))?.cut).toBe(1);
  });

  it('keeps the list within 40,000 characters', () => {
    const long = Array.from({ length: 100 }, (_, i) => `${i}`.padStart(500, 'a'));
    const added = addFolders(place(), rowsOf(long));
    const kept = added?.place.folders ?? [];
    expect([kept.length, added?.cut]).toEqual([78, 22]);
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(40_000);
    expect(JSON.stringify([...kept, [long[78], null]]).length).toBeGreaterThan(40_000);
  });

  it.each([
    ['200 folders', 200, 4],
    ['40,000 characters', 78, 500],
  ])(
    'remembers past %s that folders were left out, to the end of the read',
    (_what, fit, chars) => {
      const named = (n: number) =>
        rowsOf(Array.from({ length: n }, (_, i) => `${i}`.padStart(chars, 'a')));
      const at = walkStart({ home: 'h' });
      expect(addFolders(at, named(fit))?.place.cut).toBeUndefined();
      let place = addFolders(at, named(fit + 1))?.place as Place;
      expect(place.cut).toBe(true);
      // A later page of the list on which everything fits or is known does not take it back.
      expect(addFolders(place, named(1))?.place.cut).toBe(true);
      for (const changes of [false, true]) {
        place = next({ ...place, s: 'top' }, changes, true);
        for (let i = 0; place.s !== 'end'; i += 1) {
          expect(place.cut).toBe(true);
          expect(readPlace(writePlace(place).text)).toEqual(place);
          expect(i).toBeLessThan(300);
          place = next(place, changes, false);
        }
        expect(place.cut).toBe(true);
      }
    },
  );

  it('refuses hostile ids', () => {
    for (const id of ['a/b', '../x', 'a b', '', 'a'.repeat(501), 'ä', 7, null, undefined, {}]) {
      expect(addFolders(place(), [{ id: 'ok' }, { id }])).toBeNull();
    }
    for (const row of [null, 'x', []]) expect(addFolders(place(), [row])).toBeNull();
    expect(addFolders(place(), 'x')).toEqual({ place: place(), cut: 0 });
    expect(addFolders(place(), rowsOf(['a'], '../up'))?.place.up).toBeUndefined();
  });

  it('learns the default folder from the first usable row, once', () => {
    expect(learnHome(place(), [{}, { parentFolderId: 'a/b' }, null]).home).toBeNull();
    const known = learnHome(place(), [{ parentFolderId: 5 }, { parentFolderId: 'h' }]);
    expect(known.home).toBe('h');
    expect(learnHome(known, [{ parentFolderId: 'other' }]).home).toBe('h');
    expect(learnHome(place(), undefined).home).toBeNull();
    const same = [{ parentFolderId: 'h' }, { parentFolderId: 7 }, { parentFolderId: 'h' }];
    expect(learnHome(place(), same).home).toBe('h');
    // Rows that name more than one folder do not say which is the default one.
    expect(learnHome(place(), [...same, { parentFolderId: 'k' }]).home).toBeNull();
  });

  it('takes the default folder from the first page of its people, unless a later one names another', () => {
    const h = [{ parentFolderId: 'h' }, { parentFolderId: 'a/b' }];
    const k = [{ parentFolderId: 'h' }, { parentFolderId: 'k' }];
    expect(homeAfter(place({ me: true }), h, false).home).toBe('h');
    const later = place({ me: true, home: 'h', p: 'x' });
    expect(homeAfter(later, h, false)).toEqual(later);
    expect(homeAfter(later, k, false)).toEqual({ ...later, home: null });
    expect(homeAfter({ ...later, home: null }, h, false).home).toBeNull();
    // Read under its own id, it is what that id says.
    expect(homeAfter(place({ home: 'h', p: 'x' }), k, false).home).toBe('h');
    // After a walk only a folder of the list may be taken back: the walk left out the one it knew.
    expect(homeAfter(later, k, true).home).toBe('h');
    expect(homeAfter({ ...later, folders: [['h', null]] }, k, true).home).toBeNull();
  });

  it('walks without the default folder, and asks a root that names it', () => {
    const unknown = { '': ['a'], root: ['home', 'a'], home: ['c'], c: ['d'] };
    const { asked } = walked(walkStart(), unknown);
    expect(asked).toEqual([
      'top',
      'sub a',
      'sub root',
      'sub home',
      'sub c',
      'sub d',
      'rest a',
      'rest home',
      'rest c',
      'rest d',
    ]);
  });

  it('passes over the default folder when it is learned late or stands in the list', () => {
    const late = place({
      folders: [
        ['a', null],
        ['home', null],
        ['b', null],
      ],
    });
    const learned = learnHome(late, [{ parentFolderId: 'home' }]);
    expect(walked(learned, tree).asked.slice(0, 2)).toEqual(['first', 'top']);
    const rest = walked({ ...learned, s: 'rest', n: 1 }, {}).asked;
    expect(rest).toEqual(['rest a', 'rest b']);
    expect(next({ ...learned, s: 'sub', n: 1 }, false, false).n).toBe(3);
    const marked = markOf({
      ...learned,
      token: 't',
      folders: [
        ['a', 'ta'],
        ['home', null],
        ['b', false],
      ],
    });
    expect(marked).toEqual({ v: 1, home: 'home', token: 't', folders: [['a', 'ta']] });
  });

  it('takes at most 5 folders above, and none once the default one is known', () => {
    let at = place();
    for (let i = 0; i < 8; i += 1) {
      at = addFolders(at, rowsOf([`f${i}`], `p${i % 7}`))?.place as Place;
    }
    expect(at.up).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(addFolders(place({ home: 'h' }), rowsOf(['a'], 'p'))?.place.up).toBeUndefined();
    const { asked } = walked({ ...at, s: 'top' }, {});
    expect(asked.filter((a) => a.startsWith('sub p'))).toHaveLength(5);
  });

  it('ends the walk on stop, and only the walk', () => {
    const at = walkStart({ folders: [['a', null]], up: ['r'] });
    expect(next(at, false, true)).toEqual(place({ s: 'rest', n: 1, folders: [['a', null]] }));
    expect(next(at, true, true)).toEqual(place({ s: 'first', folders: [['a', null]] }));
    expect(next(place(), false, true).s).toBe('top');
  });
});

describe('cursor and mark', () => {
  const full: Folder[] = [
    ['a', 'ta'],
    ['b', null],
    ['c', false],
  ];
  const stages: Place[] = [
    place(),
    place({ p: 'sk+/=1' }),
    place({ s: 'top' }),
    place({ s: 'top', p: 100, last: 'f99', home: 'h' }),
    place({ s: 'sub', n: 0, home: 'h', p: 'x' }),
    place({ s: 'sub', n: 3, folders: full }),
    place({ s: 'sub', n: -1, w: 3, folders: full, up: ['r'] }),
    place({ s: 'rest', n: 1, folders: full, q: ['p1'], me: true, token: 'd', lost: true }),
    place({ s: 'end', q: [], token: 'd', home: 'h' }),
    place({ s: 'end', token: 'd', home: 'h', ahead: true }),
    place({ s: 'rest', n: 1, folders: full, home: 'h', cut: true, q: ['p1'] }),
    place({ s: 'top', home: 'h', q: ['p1'], out: true }),
    place({ s: 'sub', n: 0, home: 'h', held: ['p1', 'p2'] }),
  ];

  it('writes and reads each stage', () => {
    for (const stage of stages) {
      expect(readPlace(JSON.stringify(stage))).toEqual(stage);
    }
    const groups: GroupPlace[] = [
      { v: 1, p: 'tok' },
      { v: 1, p: 100, last: 'g' },
      { v: 1, ids: ['g', 'h'], n: 1 },
    ];
    for (const stage of groups) {
      expect(readGroupPlace(writeGroupPlace(stage))).toEqual(stage);
    }
    const marks: Mark[] = [
      { v: 1, none: true },
      { v: 1, home: null, me: true, token: 't', folders: [] },
      { v: 1, home: 'h', token: 't', folders: [['a', 'ta']] },
    ];
    for (const mark of marks) expect(readMark(JSON.stringify(mark))).toEqual(mark);
  });

  const good = { v: 1, s: 'first', home: null, token: null, folders: [] };
  const damaged: unknown[] = [
    { ...good, v: 2 },
    { ...good, extra: 1 },
    { ...good, s: 'other' },
    { ...good, home: 5 },
    { ...good, home: 'a/b' },
    { ...good, home: 'Delta' },
    { ...good, ahead: false },
    { ...good, cut: false },
    { ...good, cut: 1 },
    { ...good, out: false },
    { ...good, held: [] },
    { ...good, held: ['a/b'] },
    { ...good, held: Array.from({ length: 1_001 }, (_, i) => `${i}`) },
    { ...good, held: Array.from({ length: 21 }, (_, i) => `${i}`.padStart(500, 'a')) },
    { ...good, token: 'a b' },
    { ...good, folders: {} },
    { ...good, folders: [['a']] },
    { ...good, folders: [['a', 'x', 'y']] },
    { ...good, folders: [['a', true]] },
    { ...good, n: 1 },
    { ...good, p: 5 },
    { ...good, p: 'x', last: 'a' },
    { ...good, p: 5, last: 'a' },
    { ...good, s: 'top', p: 0, last: 'a' },
    { ...good, s: 'top', p: 1_000_001, last: 'a' },
    { ...good, s: 'end', p: 'x' },
    { ...good, s: 'rest' },
    { ...good, s: 'rest', n: 1 },
    { ...good, s: 'sub', n: 0 },
    { ...good, s: 'sub', n: 1 },
    { ...good, s: 'sub', n: -1 },
    { ...good, s: 'sub', n: -2, w: 0, up: ['r'] },
    { ...good, s: 'top', w: 0, up: ['r'] },
    { ...good, up: [] },
    { ...good, me: false },
    { ...good, q: ['a b'] },
    { ...good, q: Array.from({ length: 30 }, () => 'a'.repeat(500)) },
  ];
  const broken = ['', 'x', 'null', '[]', '1', '{', `{"v":1,"__proto__":{}}`];

  it('reads nothing damaged', () => {
    for (const text of [...broken, ...damaged.map((d) => JSON.stringify(d))]) {
      expect([text, readPlace(text)]).toEqual([text, null]);
      expect(readGroupPlace(text)).toBeNull();
      expect(readMark(text)).toBeNull();
    }
    for (const not of [null, undefined, 5, {}]) expect(readPlace(not)).toBeNull();
    for (const group of [
      { v: 1 },
      { v: 1, p: 1 },
      { v: 1, p: 0, last: 'a' },
      { v: 1, ids: ['a'] },
      { v: 1, ids: ['a'], n: 1 },
      { v: 1, p: 'x', n: 0 },
      { v: 1, ids: [], n: 0 },
    ]) {
      expect(readGroupPlace(JSON.stringify(group))).toBeNull();
    }
    for (const mark of [
      { v: 1, none: false },
      { v: 1, home: null, token: 't', folders: [] },
      { v: 1, home: 'h', token: null, folders: [] },
      { v: 1, home: 'h', token: 't', folders: [['a', null]] },
    ]) {
      expect(readMark(JSON.stringify(mark))).toBeNull();
    }
  });

  it('refuses a member __proto__ anywhere', () => {
    const texts = [
      `{"v":1,"s":"first","home":null,"token":null,"folders":[],"__proto__":{"a":1}}`,
      `{"v":1,"none":true,"__proto__":1}`,
      `{"v":1,"p":"x","__proto__":1}`,
    ];
    expect(readPlace(texts[0])).toBeNull();
    expect(readMark(texts[1])).toBeNull();
    expect(readGroupPlace(texts[2])).toBeNull();
  });

  const grown = { '': ['a'], h: ['b'], a: ['c'], b: ['d'] };

  it('goes over a growing tree in a whole read', () => {
    const { asked } = walked(place({ home: 'h' }), grown);
    expect(asked).toEqual([
      ...['first', 'top', 'sub h', 'sub a', 'sub b', 'sub c', 'sub d'],
      ...['rest a', 'rest b', 'rest c', 'rest d'],
    ]);
  });

  it('goes over it in a read of changes, the walk first', () => {
    const { asked, place: end } = walked(walkStart({ home: 'h' }), grown, true);
    expect(asked).toEqual([
      ...['top', 'sub h', 'sub a', 'sub b', 'sub c', 'sub d'],
      ...['first', 'rest a', 'rest b', 'rest c', 'rest d'],
    ]);
    expect(next(end, true, false).s).toBe('end');
  });

  it('passes over a folder that is gone', () => {
    const at = place({
      s: 'rest',
      n: 1,
      folders: [
        ['a', null],
        ['b', false],
        ['c', null],
      ],
    });
    expect(next(at, false, false).n).toBe(3);
    expect(next(place({ folders: [['a', false]] }), true, false).s).toBe('end');
  });

  it('gives the tokens as the mark, or none', () => {
    const done = place({
      home: 'h',
      token: 't',
      folders: [
        ['a', 'ta'],
        ['b', false],
      ],
    });
    expect(markOf(done)).toEqual({ v: 1, home: 'h', token: 't', folders: [['a', 'ta']] });
    expect(markOf({ ...done, home: null, me: true })).toMatchObject({ home: null, me: true });
    const none = { v: 1, none: true };
    for (const over of [
      { lost: true as const },
      { token: null },
      { folders: [['a', null]] as Folder[] },
      { home: null },
    ]) {
      expect(markOf({ ...done, ...over })).toEqual(none);
    }
  });

  it('queues ids once and says when they are too many', () => {
    const one = queue(place({ q: ['a'] }), ['b', 'a', 'b', 'x y', 7]);
    expect(one?.q).toEqual(['a', 'b']);
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `${i}`.padStart(497, 'a'));
    expect(queue(place(), ids(19))?.q).toHaveLength(19);
    expect(queue(place(), ids(20))).toBeNull();
    expect(queue(place(), null)?.q).toEqual([]);
  });
});

describe('limits', () => {
  const listed = (count: number, token: number): Folder[] =>
    Array.from({ length: count }, (_, i) => [`${i}`.padStart(150, 'a'), 't'.repeat(token)]);

  it.each([300, 2_000])('drops tokens of %i characters and keeps them out', (length) => {
    const at = place({
      s: 'rest',
      n: 1,
      p: 'p'.repeat(8_192),
      home: 'h',
      token: 'd'.repeat(length),
      folders: [...listed(199, length), ['gone', false]],
    });
    const { text, lost } = writePlace(at);
    expect(lost).toBe(true);
    expect(text.length).toBeLessThanOrEqual(60_000);
    const read = readPlace(text) as Place;
    expect([read.lost, read.token, read.p]).toEqual([true, null, at.p]);
    expect(read.folders.map((f) => f[1])).toEqual([...Array(199).fill(null), false]);
    const later = writePlace({ ...read, token: 'd' });
    expect([later.lost, readPlace(later.text)?.token]).toEqual([true, null]);
    expect(markOf(read)).toEqual({ v: 1, none: true });
  });

  it('keeps tokens that fit', () => {
    const at = place({ s: 'end', home: 'h', token: 'd', folders: listed(100, 300) });
    expect(writePlace(at).lost).toBe(false);
    expect(readMark(JSON.stringify(markOf(at)))).toEqual(markOf(at));
  });

  it('gives no mark over 60,000 characters', () => {
    const at = place({ s: 'end', home: 'h', token: 'd', folders: listed(200, 300) });
    expect(markOf(at)).toEqual({ v: 1, none: true });
  });

  it('always fits the largest place without tokens', () => {
    // 200 ids that fill the list to 40,000 characters.
    const ids = Array.from({ length: 200 }, (_, i) => `${i}`.padStart(189, 'a'));
    const rows = rowsOf(ids);
    let at = addFolders(place({ home: 'h'.repeat(500) }), rows)?.place as Place;
    const spare = 40_000 - JSON.stringify(at.folders).length;
    expect(spare).toBeGreaterThanOrEqual(0);
    expect(at.folders).toHaveLength(200);
    ids[0] = `${ids[0]}${'b'.repeat(spare)}`;
    at = addFolders(place({ home: 'h'.repeat(500) }), rowsOf(ids))?.place as Place;
    expect(JSON.stringify(at.folders)).toHaveLength(40_000);
    const q = Array.from({ length: 20 }, (_, i) => `${i}`.padStart(i < 19 ? 500 : 439, 'q'));
    expect(JSON.stringify(q)).toHaveLength(10_000);
    const largest: Place = {
      ...at,
      s: 'rest',
      n: 200,
      p: 'p'.repeat(8_192),
      me: true,
      folders: at.folders.map(([id]) => [id, false]),
      q,
      lost: true,
      ahead: true,
    };
    const { text } = writePlace(largest);
    expect(text.length).toBeGreaterThan(58_000);
    expect(text.length).toBeLessThanOrEqual(59_096);
    expect(readPlace(text)).toEqual(largest);
    const cut: Place = { ...largest, cut: true, out: true };
    expect(writePlace(cut).text.length).toBeLessThanOrEqual(60_000);
    expect(readPlace(writePlace(cut).text)).toEqual(cut);
  });

  it('holds people to 1,000 of them and 10,000 characters, each once, until something is said', () => {
    const fill = (chars: number) => {
      let at: Place = place();
      let count = 0;
      for (let i = 0; i < 2_000; i += 1) {
        const more = hold(at, `${i}`.padStart(chars, 'a'));
        if (more === null) break;
        expect(readPlace(writePlace(more).text)).toEqual(more);
        at = more;
        count += 1;
      }
      return { at, count };
    };
    expect(fill(4).count).toBe(1_000);
    expect(fill(150).count).toBe(65);
    const { at } = fill(150);
    const held = at.held as string[];
    expect(hold(at, held[3] as string)).toEqual(at);
    expect(release(at, [held[0] as string, 'other']).held).toEqual(held.slice(1));
    expect(release(at, held)).toEqual(place());
  });

  it('a walk that holds people still fits when every token is of the longest kind', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `${i}`.padStart(190, 'a'));
    const at = addFolders(place({ home: 'h'.repeat(500) }), rowsOf(ids))?.place as Place;
    const held = Array.from({ length: 19 }, (_, i) => `${i}`.padStart(500, 'q'));
    const token = 't'.repeat(8_192);
    const full: Place = { ...at, s: 'sub', n: 5, p: 'p'.repeat(8_192), token, held, out: true };
    const { text, lost } = writePlace(full);
    expect(lost).toBe(true);
    expect(text.length).toBeLessThanOrEqual(65_536);
    expect(readPlace(text)?.held).toEqual(held);
  });

  it('after the walk, people held beside a full `q` go before a token does', () => {
    const q = Array.from({ length: 19 }, (_, i) => `${i}`.padStart(500, 'q'));
    const held = Array.from({ length: 19 }, (_, i) => `${i}`.padStart(500, 'h'));
    const ids = Array.from({ length: 200 }, (_, i) => `${i}`.padStart(150, 'a'));
    const at = addFolders(place({ home: 'h' }), rowsOf(ids))?.place as Place;
    const folders = at.folders.map(([id]): Place['folders'][number] => [id, 't'.repeat(50)]);
    const bare: Place = { ...at, folders, s: 'rest', n: 200, token: 't', q };
    expect(writePlace({ ...bare, held })).toEqual({ text: JSON.stringify(bare), lost: false });
    const small = held.slice(0, 1);
    expect(readPlace(writePlace({ ...bare, held: small }).text)).toEqual({ ...bare, held: small });
    // At the bounds of everything it is still one the runner takes.
    const long = Array.from({ length: 200 }, (_, i) => `${i}`.padStart(190, 'a'));
    const full = addFolders(place({ home: 'h'.repeat(500) }), rowsOf(long))?.place as Place;
    const n = full.folders.length;
    const last: Place = { ...full, s: 'rest', n, p: 'p'.repeat(8_192), lost: true, q, held };
    const { text } = writePlace(last);
    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(readPlace(text)).toMatchObject({ q, lost: true });
    expect(readPlace(text)?.held).toBeUndefined();
  });

  it('gives no group place over 60,000 characters', () => {
    const ids = Array.from({ length: 200 }, () => 'g'.repeat(400));
    expect(writeGroupPlace({ v: 1, ids, n: 0 })).toBeNull();
  });
});

it('holds no name, address or folder name in a place or a mark', () => {
  const secrets = {
    displayName: 'Secret Name',
    emailAddresses: [{ name: 'Secret Name', address: 'secret@example.test' }],
    businessAddress: { street: 'Secret Street' },
  };
  const rows = [
    { ...secrets, id: 'a', parentFolderId: 'root' },
    { ...secrets, id: 'b', parentFolderId: 'h', displayName: 'Secret Folder' },
  ];
  let at = addFolders(place(), rows)?.place as Place;
  at = learnHome(at, rows.slice(1));
  at = queue({ ...at, token: 't' }, ['c', 'secret@example.test', 'Secret Name']) as Place;
  personCells(rows[0], 'Secret Folder');
  const all: Folder[] = at.folders.map(([id]) => [id, 't']);
  const texts = [writePlace(at).text, JSON.stringify(markOf({ ...at, folders: all }))];
  expect(texts.join()).not.toMatch(/secret/i);
});

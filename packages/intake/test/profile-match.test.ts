// Which profile the tables of an upload belong to, and which table is which (rules C1 to C3): a
// wrong guess would load records into wrong fields, so every doubt answers `null`.
import { beforeAll, describe, expect, it } from 'vitest';
import { matchProfile, type Profile, type ProfileTable, profileSchema } from '../src/index.ts';
import { groupHeaders } from '../src/profile-match.ts';
import {
  fieldbookProfile,
  fieldbookTables,
  ledgerProfile,
  ledgerTables,
  leftOut,
  profileOf,
} from './profile-samples.ts';

interface Table {
  name: string;
  columns: string[];
}

const both = () => [ledgerProfile(), fieldbookProfile()];

/** The tables of the ledger's export, by name and columns alone. */
const ledger = (): Table[] => ledgerTables().map(({ name, columns }) => ({ name, columns }));
function ledgerTable(name: string): Table {
  const table = ledger().find((t) => t.name === name);
  if (!table) throw new Error(`no table ${name}`);
  return table;
}
const PEOPLE = ['Person ID', 'First name', 'Surname'];

/** Each recognised table and what it was recognised as. */
const pairs = (names: string[], as: string[] = names) =>
  names.map((table, i) => ({ table, profileTable: as[i] }));

/** A table of an upload with the people's required columns. */
const people = (name = 'people', ...more: string[]): Table => ({
  name,
  columns: [...PEOPLE, ...more],
});

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

describe('matchProfile', () => {
  it('match: the right one of two profiles, with every table', () => {
    const names = ['people', 'organisations', 'sales', 'staff'];
    expect(matchProfile(ledger(), both())).toEqual({
      profileId: 'ledger',
      score: 1,
      tables: pairs(names),
    });
    expect(matchProfile(fieldbookTables(), both())).toEqual({
      profileId: 'fieldbook',
      score: 1,
      tables: pairs(['clients', 'sites', 'jobs', 'visits']),
    });
  });

  it("match: a header renamed within a group's aliases counts, one renamed out of them does not", () => {
    const table = (last: string) => [
      { name: 'people', columns: ['Person ID', 'Given name', last] },
    ];
    for (const last of ['Last name', 'Family name', 'Surname']) {
      expect(matchProfile(table(last), both())?.tables).toEqual(pairs(['people']));
    }
    expect(matchProfile(table('Sobriquet'), both())).toBeNull();
    expect(matchProfile(table('Surnames'), both())).toBeNull();
  });

  it('match: a table with one required column missing is not recognised', () => {
    const tables = ledger();
    const [first] = tables;
    if (!first) throw new Error('no table');
    first.columns = first.columns.filter((column) => column !== 'Surname');
    expect(matchProfile([first], both())).toBeNull();
    expect(matchProfile(tables, both())).toEqual({
      profileId: 'ledger',
      score: 0.75,
      tables: pairs(['organisations', 'sales', 'staff']),
    });
  });

  it('match: two headers of one group count once and do not stand in for a missing group', () => {
    // Two names for the last name, no first name.
    const columns = ['Person ID', 'Last name', 'Surname'];
    expect(matchProfile([{ name: 'people', columns }], both())).toBeNull();
    // Nor do they make a table the one with more groups: two each, so it stays undecided.
    const profile = profileOf(
      'twins',
      leftOut('one', [['number']], [['colour', 'shade']]),
      leftOut('other', [['number']], [['size']]),
    );
    const table = (name: string, ...more: string[]) => ({ name, columns: ['Number', ...more] });
    expect(matchProfile([table('a', 'Colour', 'Shade', 'Size')], [profile])).toBeNull();
    // Each table of the upload is counted afresh.
    const tables = [table('a', 'Colour', 'Shade'), table('b', 'Colour', 'Shade')];
    expect(matchProfile(tables, [profile])?.tables).toEqual(pairs(['a', 'b'], ['one', 'one']));
  });

  it('match: extra columns, placeholders among them, change nothing', () => {
    const tables = ledger().map(({ name, columns }) => ({
      name,
      columns: ['Own note', ...columns, 'column_12', 'Shoe size'],
    }));
    expect(matchProfile(tables, both())).toEqual(matchProfile(ledger(), both()));
  });

  it('match: a header in another case, with accents and signs, is the same header', () => {
    const columns = ['PERSON_ID', '  fírst-name: ', '«Súrname»'];
    expect(matchProfile([{ name: 'people', columns }], both())).toEqual({
      profileId: 'ledger',
      score: 1,
      tables: pairs(['people']),
    });
  });

  it('match: a tie between profiles is null', () => {
    const twin = { ...ledgerProfile(), id: 'twin' };
    expect(matchProfile(ledger(), [ledgerProfile(), twin])).toBeNull();
    // Equally many tables each, though not the same ones.
    const tables = [ledgerTable('people'), ...fieldbookTables().slice(0, 1)];
    expect(matchProfile(tables, both())).toBeNull();
  });

  it('match: one table of four recognised', () => {
    const unknown = ['a', 'b', 'c'].map((name) => ({ name, columns: ['Colour', 'Shape'] }));
    expect(matchProfile([...unknown, people()], both())).toEqual({
      profileId: 'ledger',
      score: 0.25,
      tables: pairs(['people']),
    });
  });

  it('match: none recognised, or no profile to ask', () => {
    expect(matchProfile([{ name: 'people', columns: ['Colour', 'Shape'] }], both())).toBeNull();
    expect(matchProfile(ledger(), [])).toBeNull();
  });

  it('match: no tables is null, and a table without columns does not count', () => {
    const empty = { name: 'empty', columns: [] };
    expect(matchProfile([], both())).toBeNull();
    expect(matchProfile([empty], both())).toBeNull();
    expect(matchProfile([empty, ...ledger()], both())).toEqual(matchProfile(ledger(), both()));
  });

  it('match: of two tables of one profile the one with more groups, then by file name, else none', () => {
    const table = (id: string, fileNames?: string[]): ProfileTable => ({
      ...leftOut(id, [['number'], ['label']], [['colour'], ['size']]),
      recognise: {
        required: [['number'], ['label']],
        optional: [['colour'], ['size']],
        ...(fileNames ? { fileNames } : {}),
      },
    });
    const more = leftOut('more', [['number'], ['label']], [['weight'], ['height'], ['depth']]);
    const profile = profileOf(
      'twins',
      table('open', ['open', 'now open']),
      table('shut', ['shut']),
    );
    const ask = (name: string, columns = ['Number', 'Label']) =>
      matchProfile([{ name, columns }], [profile])?.tables[0]?.profileTable ?? null;

    // Most groups present decides first, whatever the file is called.
    const three = { ...profile, tables: [...profile.tables, more] };
    const columns = ['Number', 'Label', 'Weight'];
    expect(matchProfile([{ name: 'open', columns }], [three])?.tables).toEqual(
      pairs(['open'], ['more']),
    );
    // Equally many: the last part of the name equals a file name, or begins with it and a space.
    expect(ask('open')).toBe('open');
    expect(ask('Export/2026/Shut')).toBe('shut');
    expect(ask('now_open-2026')).toBe('open');
    expect(ask('shut 2')).toBe('shut');
    // Not the last part, not a whole word, or a file name of neither or of both: undecided.
    expect(ask('open/list')).toBeNull();
    expect(ask('shutter')).toBeNull();
    expect(ask('the shut ones')).toBeNull();
    expect(ask('list')).toBeNull();
    const alike = profileOf('alike', table('a', ['list']), table('b', ['list']));
    expect(matchProfile([{ name: 'list', columns: ['Number', 'Label'] }], [alike])).toBeNull();
    const nameless = profileOf('nameless', table('a'), table('b'));
    expect(matchProfile([{ name: 'a', columns: ['Number', 'Label'] }], [nameless])).toBeNull();
  });

  it('match: an export split in parts, two tables of one profile table', () => {
    const parts = ['people 1', 'people 2'];
    expect(matchProfile([people('people 1'), people('people 2', 'E-mail')], both())).toEqual({
      profileId: 'ledger',
      score: 1,
      tables: pairs(parts, ['people', 'people']),
    });
  });

  it('match: neither of two tables of one name is recognised', () => {
    expect(matchProfile([people(), people()], both())).toBeNull();
    expect(matchProfile([people(), { name: 'people', columns: ['Colour'] }], both())).toBeNull();
    expect(matchProfile([people(), people(), ledgerTable('sales')], both())).toEqual({
      profileId: 'ledger',
      score: 1 / 3,
      tables: pairs(['sales']),
    });
  });

  it('match: a table the profile leaves out counts like any other', () => {
    const staff = ledgerTable('staff');
    expect(matchProfile([staff], both())).toEqual({
      profileId: 'ledger',
      score: 1,
      tables: pairs(['staff']),
    });
    // It also decides between profiles: two tables of one against one of the other.
    const tables = [staff, ledgerTable('people'), ...fieldbookTables().slice(0, 1)];
    expect(matchProfile(tables, both())?.profileId).toBe('ledger');
  });

  it('order: profiles in another order give the same choice', () => {
    const mixed = [...ledger().slice(0, 2), ...fieldbookTables().slice(0, 1)];
    const twin = { ...ledgerProfile(), id: 'twin' };
    for (const profiles of [both(), [ledgerProfile(), twin, fieldbookProfile()]]) {
      const expected = matchProfile(mixed, profiles);
      expect(matchProfile(mixed, [...profiles].reverse())).toEqual(expected);
    }
    expect(matchProfile(mixed, both().reverse())?.profileId).toBe('ledger');
    expect(matchProfile(mixed, [twin, ledgerProfile()])).toBeNull();
    // The tables of a profile in another order, too.
    const turned = ledgerProfile();
    turned.tables.reverse();
    expect(matchProfile(ledger(), [turned])).toEqual(matchProfile(ledger(), [ledgerProfile()]));
  });

  it('order: tables in another order give the same choice, listed as given, and nothing changes', () => {
    const tables = deepFreeze(ledger().reverse());
    const profiles = deepFreeze(both());
    expect(matchProfile(tables, profiles)).toEqual({
      profileId: 'ledger',
      score: 1,
      tables: pairs(['staff', 'sales', 'organisations', 'people']),
    });
  });
});

describe('groupHeaders', () => {
  it('headers: of several that fit one group the first in alias order is taken', () => {
    const recognise = {
      required: [['email', 'e mail']],
      optional: [['mobile phone', 'mobile'], ['newsletter']],
    };
    const columns = ['E-mail', 'MOBILE', 'EMail', 'Email', 'Mobile Phone', 'Colour'];
    expect([...groupHeaders(columns, recognise)]).toEqual([
      ['email', 'EMail'], // of two equal once normalized, the first column
      ['mobile phone', 'Mobile Phone'],
    ]);
  });
});

// ---- speed

const PROFILES = 40;
const TABLES = 40;
const COLUMNS = 500;
const GROUPS = 300;
const LIMIT = 262_144;

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * The hardest case for the index: every header of the upload is in every table of every profile,
 * every table fits, all with equally many groups, so the file name must decide each time. Only one
 * table of one profile has the file name. `fileNames` that fit nothing fill the profile to its limit.
 */
function heavyProfile(p: number): Profile {
  const groups = Array.from({ length: GROUPS }, (_, g) =>
    g + GROUPS < COLUMNS ? [`h${g}`, `h${g + GROUPS}`] : [`h${g}`],
  );
  const tables = Array.from({ length: TABLES }, (_, t): ProfileTable => {
    const table = leftOut(`t${t}`, groups.slice(0, 1), groups.slice(1));
    table.recognise.fileNames = p === 7 && t === 3 ? ['upload'] : [];
    return table;
  });
  const profile = profileOf(`p${p}`, ...tables);
  // Each entry below takes as many bytes as its length and three more.
  const room = Math.floor((LIMIT - bytes(profile)) / TABLES);
  for (const { recognise } of profile.tables) {
    for (let used = 0, f = 0; ; f += 1) {
      const fileName = `f${f}`;
      used += fileName.length + 3;
      if (used > room) break;
      recognise.fileNames?.push(fileName);
    }
  }
  return profile;
}

describe('matchProfile at its largest', () => {
  const columns = Array.from({ length: COLUMNS }, (_, c) => `H${c}`);
  const tables = Array.from({ length: 100 }, (_, t) => ({ name: `upload ${t}`, columns }));
  let profiles: Profile[] = [];

  beforeAll(() => {
    profiles = Array.from({ length: PROFILES }, (_, p) => heavyProfile(p));
    for (const profile of profiles) {
      expect(bytes(profile)).toBeGreaterThan(LIMIT - 1000);
      expect(profileSchema.safeParse(profile).success).toBe(true);
    }
  }, 120_000);

  it('speed: 100 tables of 500 columns against 40 profiles of the largest size within 2 s', () => {
    matchProfile(tables, profiles); // the warm-up
    const start = performance.now();
    const match = matchProfile(tables, profiles);
    const time = performance.now() - start;
    console.log(`matchProfile at its largest: ${Math.round(time)} ms`);
    expect(match?.profileId).toBe('p7');
    expect(match?.score).toBe(1);
    expect(match?.tables).toEqual(tables.map(({ name }) => ({ table: name, profileTable: 't3' })));
    expect(time).toBeLessThan(2000);
  }, 60_000);
});

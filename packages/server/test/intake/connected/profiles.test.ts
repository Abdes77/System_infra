// The profiles of the four connected platforms (autobuild/SPEC.md Q40.342, KIMP1): each fake is read
// whole through the source kit, nothing is staged, and the rows are planned with the profile of the
// source and the record types of the CRM template. The plan is held against the lists of `expected/`,
// and applied to every row, since `compare` does not look at values.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { closeConnections } from '@erp/db/testing';
import {
  type AppliedRow,
  applyPlan,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  matchProfile,
  normalizeHeader,
  type OpenItem,
  type Profile,
  planFromProfile,
  profileSchema,
  type SourceTable,
} from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PROFILES } from '../../../../../templates/crm/intake/connected.ts';
import { crmTargets } from '../../../../../tools/seed/crm-exports-run.ts';
import { getIntakeSource } from '../../../src/intake/sources/index.ts';
import {
  objectsTaken,
  profilesFor,
  setTemplateProfiles,
} from '../../../src/intake/template-profiles.ts';
import { crmWorkspace } from '../../procedures/support.ts';
import { googleContactsFake } from '../sources/fakes/google-contacts.ts';
import { gid, jobberFake } from '../sources/fakes/jobber.ts';
import { microsoftFake } from '../sources/fakes/microsoft.ts';
import { pipedriveFake } from '../sources/fakes/pipedrive.ts';
import { prepareKit, type SourceFake, startSource } from '../sources/kit.ts';
import { type Compared, compare, expectedOf, LISTED } from './expected.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

type Source = (typeof LISTED)[number];
const FAKES: Record<Source, SourceFake> = {
  pipedrive: pipedriveFake,
  jobber: jobberFake,
  google_contacts: googleContactsFake,
  microsoft_contacts: microsoftFake,
};
const OPTIONS = { defaultCountry: 'US', defaultCurrency: 'USD', zone: 'Europe/Stockholm' };

/** What a list gives a place to and no plan can fill; the step's report says why. */
const OPEN: Record<Source, string[]> = {
  // They lead to a deal as `deal_id` does, but to rows of another table.
  pipedrive: ['activities.lead_id', 'notes.lead_id'],
  jobber: [],
  // A list of addresses as one JSON text: a field for one address refuses every value of it.
  google_contacts: ['contacts.urls'],
  microsoft_contacts: [],
};
/** Links of which the fake has no filled cell: no note of it names an organization. */
const UNFILLED: Partial<Record<Source, { object: string; column: string; link: string }[]>> = {
  pipedrive: [{ object: 'notes', column: 'org_id', link: 'notes.company -> organizations' }],
};
/** Columns a profile knows that the fake's list of fields does not name, the vendor's does. */
const BEYOND_THE_FAKE: Partial<Record<Source, Record<string, string[]>>> = {
  pipedrive: { activities: ['owner id', 'priority'] },
};

interface Read {
  tables: SourceTable[];
  /** The normalized standard columns of each object. */
  standard: Record<string, string[]>;
}
const read = {} as Record<Source, Read>;

/** Every object of a source to its end, with the fields it saves; nothing is staged. */
async function readWhole(key: Source): Promise<Read> {
  const source = getIntakeSource(key);
  if (!source) throw new Error(`the source ${key} is not registered`);
  const s = await startSource(source, FAKES[key]);
  try {
    const result: Read = { tables: [], standard: {} };
    for (const { key: object } of FAKES[key].objects) {
      const fields = await s.fields(object);
      const { rows, end } = await s.drive(object, { fields });
      if (end.state !== 'done') throw new Error(`${key}: ${object} ends as ${end.state}`);
      const columns = fields.map(({ column }) => column);
      result.tables.push({
        name: object,
        columns,
        rows: [...rows.values()].map(({ cells }) => columns.map((c) => cells.get(c) ?? null)),
      });
      result.standard[object] = fields
        .filter(({ custom }) => !custom)
        .map(({ column }) => normalizeHeader(column));
    }
    return result;
  } finally {
    await s.close();
  }
}

const connectedProfile = (key: string): Profile => {
  const [template] = Object.values(PROFILES);
  return profileSchema.parse(template?.connected[key]);
};
const fileProfiles = (): Profile[] => {
  const [template] = Object.values(PROFILES);
  return (template?.files ?? []).map((data) => profileSchema.parse(data));
};

interface Planned {
  profile: Profile;
  plan: IntakePlan;
  open: OpenItem[];
  recognised: Record<string, string>;
}
const planned = new Map<Source, Planned>();

function planOf(key: Source): Planned {
  const known = planned.get(key);
  if (known) return known;
  const { tables } = read[key];
  const profile = connectedProfile(key);
  const match = matchProfile(tables, [profile]);
  if (!match) throw new Error(`${profile.id} knows no table`);
  const made = planFromProfile(
    profile,
    match,
    tables.map((table) => ({ table, profiles: detectColumns(table) })),
    crmTargets(),
    { dictionary: loadDictionary(['en', 'sv']), hints: { ...OPTIONS, allowNewFields: true } },
  );
  const recognised = Object.fromEntries(match.tables.map((t) => [t.table, t.profileTable]));
  const result = { profile, ...made, recognised };
  planned.set(key, result);
  return result;
}

/** Of each object of the plan its rows by id, and what of them could not be read. */
function appliedOf(key: Source) {
  const { plan } = planOf(key);
  const rows = new Map<string, Map<string, AppliedRow>>();
  const issues = new Set<string>();
  /** The texts that were refused, as they stand in the source. */
  const refused: string[] = [];
  for (const object of plan.objects) {
    const table = read[key].tables.find(({ name }) => name === object.source);
    if (!table) throw new Error(`no table ${object.source}`);
    const byId = new Map<string, AppliedRow>();
    for (const row of table.rows) {
      const applied = applyPlan(object, table.columns, row, OPTIONS);
      for (const { column, code, value } of applied.issues) {
        issues.add(`${object.source}.${column}: ${code}`);
        refused.push(value);
      }
      byId.set(applied.sourceId ?? '', applied);
    }
    rows.set(object.source, byId);
  }
  const values = (object: string, id: string) => rows.get(object)?.get(id)?.values;
  return { rows, issues, refused, values };
}

/** The links of which not one row finds its target, and the objects they should be found in. */
function deadLinks(key: Source): string[] {
  const { plan } = planOf(key);
  const { rows } = appliedOf(key);
  return plan.objects.flatMap(({ source, fields }) =>
    fields.flatMap(({ to, transform }) => {
      if (transform.kind !== 'reference') return [];
      const name = 'newField' in to ? to.newField.key : 'fieldKey' in to ? to.fieldKey : '';
      const there = rows.get(transform.object);
      const found = [...(rows.get(source)?.values() ?? [])].some(({ values }) => {
        const value = values[name];
        return (
          typeof value === 'object' &&
          value !== null &&
          'reference' in value &&
          there?.has(value.reference.key) === true
        );
      });
      return found ? [] : [`${source}.${name} -> ${transform.object}`];
    }),
  );
}

const figures: Partial<Record<Source, Pick<Compared, 'standard' | 'withPlace' | 'mapped'>>> = {};

beforeAll(async () => {
  await prepareKit();
  // One after the other: the gate of the kit is one for the process.
  for (const key of LISTED) read[key] = await readWhole(key);
}, 420_000);

afterAll(async () => {
  const folder = fileURLToPath(new URL('../../../../../.tmp/intake-connected/', import.meta.url));
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}KIMP1-profiles.json`, `${JSON.stringify({ sources: figures })}\n`);
  setTemplateProfiles({});
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

describe.each(LISTED)('%s', (key) => {
  const slow = { timeout: 60_000 };
  it(`KIMP1: ${key}: at least 95 % of the fields with a place are mapped, none wrong`, slow, () => {
    const { plan, recognised } = planOf(key);
    const expected = expectedOf(key);
    // Every object is known by the profile's table of its own name, and every standard column is
    // one of that table's groups, with no other than those the vendor names beyond the fake.
    expect(recognised).toEqual(Object.fromEntries(read[key].tables.map((t) => [t.name, t.name])));
    for (const { id, recognise } of planOf(key).profile.tables) {
      const groups = [...recognise.required, ...(recognise.optional ?? [])].flat();
      const columns = [...(read[key].standard[id] ?? []), ...(BEYOND_THE_FAKE[key]?.[id] ?? [])];
      expect(groups.sort(), id).toEqual(columns.sort());
    }

    const { standard, withPlace, mapped, wrong } = compare(expected, plan);
    figures[key] = { standard, withPlace, mapped };
    expect(wrong).toEqual([]);
    expect(mapped).toBeGreaterThanOrEqual(0.95 * withPlace);
    // By name: what is not mapped is what no plan can fill, and nothing else.
    const unmapped = Object.entries(expected).flatMap(([object, entries]) =>
      Object.entries(entries).flatMap(([column, entry]) => {
        if (!('field' in entry)) return [];
        const one = { [object]: { [column]: entry } };
        return compare(one, plan).mapped === 1 ? [] : [`${object}.${column}`];
      }),
    );
    expect(unmapped).toEqual(OPEN[key]);
    expect(withPlace - mapped).toBe(OPEN[key].length);
  });

  it(`taken: ${key}: the objects with a place, and no other`, () => {
    const objects = FAKES[key].objects.map((object) => object.key);
    const withPlace = Object.entries(expectedOf(key)).flatMap(([object, entries]) =>
      Object.values(entries).some((entry) => 'field' in entry) ? [object] : [],
    );
    const taken = objectsTaken(connectedProfile(key), objects);
    expect(taken.sort()).toEqual(withPlace.sort());
  });

  it(`links: ${key}: every link finds rows in the object it points at`, slow, () => {
    const unfilled = UNFILLED[key] ?? [];
    for (const { object, column } of unfilled) {
      const table = read[key].tables.find(({ name }) => name === object);
      const at = table?.columns.indexOf(column) ?? -1;
      expect(at, `${object}.${column}`).toBeGreaterThanOrEqual(0);
      expect(table?.rows.filter((cells) => cells[at] !== null)).toEqual([]);
    }
    expect(deadLinks(key)).toEqual(unfilled.map((one) => one.link));
  });
});

const link = (object: string, key: string) => ({ reference: { object, key } });
const user = (key: string) => ({ user: { by: 'sourceId', key } });
const option = (optionId: string) => ({ option: { optionId } });
const word = (newOption: string) => ({ option: { newOption } });
const usd = (amount: number) => ({ amount, currency: 'USD' });

/** The id of the row of an object whose column holds `text`. */
function idOf(key: Source, object: string, column: string, text: string): string {
  const table = read[key].tables.find(({ name }) => name === object);
  const at = table?.columns.indexOf(column) ?? -1;
  const id = table?.rows.find((cells) => cells[at] === text)?.[table.columns.indexOf('id')];
  if (!id) throw new Error(`${object} has no row with ${column} ${text}`);
  return id;
}

// Each owner, link, amount and time as the fake's rows have them: `compare` cannot see them.
describe('applied:', () => {
  it('pipedrive: ids as ids, the amount with its currency, the times of the source', () => {
    const { values, issues } = appliedOf('pipedrive');
    expect(values('deals', '201')).toMatchObject({
      name: 'New pier',
      amount: { amount: 9_850_075, currency: 'SEK' },
      pipeline: word('1'),
      stage: word('21'),
      contact: link('persons', '1'),
      company: link('organizations', '101'),
      owner: user('11'),
      ownerId: user('11'),
      expected_close: '2026-06-30',
    });
    expect(values('deals', '202')).toMatchObject({
      stage: option('won'),
      won_at: '2026-03-02T14:40:05.000Z',
    });
    expect(values('deals', '203')).toMatchObject({
      stage: option('lost'),
      lost_at: '2026-03-02T14:50:05.000Z',
      lost_reason: 'Too expensive',
    });
    const lead = idOf('pipedrive', 'leads', 'title', 'Boat lift for spring');
    expect(values('leads', lead)).toMatchObject({
      amount: { amount: 1_500_000, currency: 'SEK' },
      stage: option('lead'),
      contact: link('persons', '1'),
      company: link('organizations', '101'),
      owner: user('11'),
      expected_close: '2026-04-15',
    });
    expect(values('persons', '1')).toMatchObject({
      email: 'alva@example.com',
      phone: '+46315550101',
      owner: user('12'),
    });
    expect(values('organizations', '101')).toMatchObject({
      owner: user('11'),
      ownerId: user('11'),
      annual_revenue: usd(420_000_000),
      employees: 14,
      tags: { options: [{ newOption: 'Customer' }] },
    });
    expect(values('activities', '301')).toMatchObject({
      due: '2026-03-20',
      done: false,
      deal: link('deals', '201'),
      contact: link('persons', '1'),
      company: link('organizations', '101'),
    });
    expect(values('activities', '302')).toMatchObject({ done: true });
    expect(values('notes', '401')).toMatchObject({
      author: user('11'),
      deal: link('deals', '201'),
      contact: link('persons', '1'),
    });
    expect([...issues]).toEqual([]);
  });

  it('jobber: ids as ids, the addresses in one, the day a quote was sent', () => {
    const { values, issues } = appliedOf('jobber');
    const [client, quote, request] = [gid('Client', 1), gid('Quote', 1), gid('Request', 1)];
    expect(values('clients', gid('Client', 51))).toMatchObject({
      is_company: true,
      company_name: 'Kajens Fastigheter AB',
      salutation: 'Dr',
      phone: '+46701740605',
      billing_address: 'Varvsvägen 2, Floor 3, Göteborg, Västra Götaland, 417 64, Sweden',
      archived: false,
      account_balance: usd(123_450),
      tags: { options: [{ optionId: 'vip' }, { newOption: 'North' }] },
    });
    expect(values('quotes', quote)).toMatchObject({
      status: option('sent'),
      contact: link('clients', client),
      deal: link('requests', request),
      issued_on: '2026-02-01',
      notes: 'Quote 1\nThank you for asking.',
    });
    expect(values('quote_lines', gid('LineItem', 1))).toMatchObject({
      quote: link('quotes', quote),
      product: 'Pier boards',
      quantity: 12.5,
      unit_price: usd(8_000),
    });
    expect(values('requests', request)).toMatchObject({
      name: 'Request 1',
      stage: word('assessment_completed'),
      contact: link('clients', client),
      lead_source: word('Website'),
    });
    expect(values('client_notes', gid('Note', 1))).toMatchObject({
      contact: link('clients', client),
    });
    expect([...issues]).toEqual([]);
  });

  it('google_contacts: both given names, the main number, the groups as tags', () => {
    const { values, issues, refused } = appliedOf('google_contacts');
    expect(values('contacts', '4f2a9c0000000001')).toMatchObject({
      salutation: 'Dr.',
      first_name: 'Anna Maria',
      last_name: 'Lindqvist',
      email: 'anna.lindqvist@example.com',
      phone: '+46701740601',
      company_name: 'Påhittade Bygg AB',
      website: 'https://example.com/anna',
      tags: { options: [{ newOption: 'Kunder' }] },
    });
    // One number has no international form from Google: a Swedish one, read in a US workspace.
    expect([...issues]).toEqual(['contacts.phone: invalid_phone']);
    expect(refused).toEqual(['0701-74 06 05']);
  });

  it('microsoft_contacts: three addresses apart, and only two numbers in one list are refused', () => {
    const { values, issues, refused } = appliedOf('microsoft_contacts');
    const vera = idOf('microsoft_contacts', 'contacts', 'email', 'vera.lindqvist@example.com');
    expect(values('contacts', vera)).toMatchObject({
      first_name: 'Vera Ingrid',
      last_name: 'Lindqvist',
      phonetic_name: 'Bera Rindokuvisuto',
      phone: '+46701740611',
      address: 'Kajvägen 3, Uddevalla, Västra Götaland, 451 34, Sverige',
      home_address: 'Tallstigen 8, Lysekil, Bohuslän, 453 30, Sverige',
      other_address: 'Bryggan 2, Smögen, Sotenäs, 456 51, Sverige',
      website: 'https://nordkaj.example.com',
    });
    expect([...issues].sort()).toEqual([
      'contacts.businessPhones: invalid_phone',
      'contacts.homePhones: invalid_phone',
    ]);
    // Every refused text is a list of more than one; the fake's one list of one number is read.
    expect(refused.filter((text) => !/^\["[^"]+",/.test(text))).toEqual([]);
    const maja = idOf('microsoft_contacts', 'contacts', 'displayName', 'Maja Granlo');
    expect(values('contacts', maja)).toMatchObject({ home_phone: '+46701740641' });
  });
});

// What no row of the fakes shows: the tables are the fakes' own, with cells or columns more.
describe('beyond the fake:', () => {
  /** The values and issues of one row of an object by the source's profile, the cells put into it. */
  function appliedWith(key: Source, object: string, cells: Record<string, string>) {
    const profile = connectedProfile(key);
    const tables = read[key].tables.map((table) => {
      if (table.name !== object) return table;
      const columns = [...new Set([...table.columns, ...Object.keys(cells)])];
      const rows = table.rows.map((row) => columns.map((c, at) => cells[c] ?? row[at] ?? null));
      return { ...table, columns, rows };
    });
    const match = matchProfile(tables, [profile]);
    if (!match) throw new Error(`${profile.id} knows no table`);
    const { plan } = planFromProfile(
      profile,
      match,
      tables.map((table) => ({ table, profiles: detectColumns(table) })),
      crmTargets(),
      { dictionary: loadDictionary(['en', 'sv']), hints: { ...OPTIONS, allowNewFields: true } },
    );
    const planned = plan.objects.find(({ source }) => source === object);
    const table = tables.find(({ name }) => name === object);
    const row = table?.rows[0];
    if (!planned || !table || !row) throw new Error(`no row of ${object}`);
    return applyPlan(planned, table.columns, row, OPTIONS);
  }

  it('pipedrive: who an activity is for, by id, and its priority', () => {
    const cells = { owner_id: '12', priority: 'High' };
    expect(appliedWith('pipedrive', 'activities', cells).values).toMatchObject({
      assignee: user('12'),
      ownerId: user('12'),
      priority: option('high'),
    });
  });

  // The record store refuses a longer text, and with it the row: the list goes, the contact stays.
  it.each([
    ['pipedrive', 'persons', 'emails_all', 'more_emails'],
    ['pipedrive', 'persons', 'phones_all', 'more_phones'],
    ['jobber', 'clients', 'emails_all', 'more_emails'],
    ['jobber', 'clients', 'phones_all', 'more_phones'],
    ['google_contacts', 'contacts', 'emailAddresses', 'more_emails'],
    ['google_contacts', 'contacts', 'phoneNumbers', 'more_phones'],
    ['microsoft_contacts', 'contacts', 'emailAddresses', 'more_emails'],
    ['microsoft_contacts', 'contacts', 'imAddresses', 'chat'],
  ] as const)(
    '%s: %s with %s over 500 characters come in without it',
    (key, object, column, to) => {
      const fits = 'x'.repeat(500);
      expect(appliedWith(key, object, { [column]: fits }).values[to]).toBe(fits);
      const { values, issues, skip } = appliedWith(key, object, { [column]: `${fits}x` });
      expect(values[to]).toBeUndefined();
      expect(issues).toContainEqual(expect.objectContaining({ to, column, code: 'too_long' }));
      expect(skip).toBe(false);
    },
  );
});

describe('own profile only:', () => {
  it.each(LISTED)('%s: no other platform’s profile and none of files knows its tables', (key) => {
    const others = [
      ...LISTED.filter((other) => other !== key).map(connectedProfile),
      ...fileProfiles(),
    ];
    expect(others.length).toBeGreaterThan(8);
    expect(matchProfile(read[key].tables, others)).toBeNull();
  });

  it('a connected project is given the profile of its source, and files those of files', async () => {
    setTemplateProfiles(PROFILES);
    const { tenantId } = await crmWorkspace();
    for (const source of LISTED) {
      const sourceConfig = { source, params: {}, objects: [], account: null };
      const given = await profilesFor(tenantId, { sourceKind: 'connector', sourceConfig });
      expect(given.map(({ id }) => id)).toEqual([`${source}-connected`]);
    }
    const files = await profilesFor(tenantId, { sourceKind: 'files', sourceConfig: null });
    expect(files.map(({ id }) => id)).toEqual(fileProfiles().map(({ id }) => id));
  }, 120_000);
});

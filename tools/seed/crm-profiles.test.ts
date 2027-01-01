// The test every profile of a known system goes through (design part 40, M15). It loops over the
// files of `templates/crm/intake/profiles` and over the fixture exports of those systems, so a new
// profile brings data and gets its tests: it must fit the template, know its own tables and no
// other's, and fill or name every column. What the filled values are is `crm-exports-run.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type AppliedRow,
  applyPlan,
  matchProfile,
  normalizeHeader,
  type PlanField,
  type PlanObject,
  type Profile,
  type ProfileTable,
  profileSchema,
} from '../../packages/intake/src/index.ts';
import { groupHeaders } from '../../packages/intake/src/profile-match.ts';
import { FRESH } from '../../packages/intake/test/fixtures/fresh/index.ts';
import { FIXTURES, HELD_OUT } from '../../packages/intake/test/fixtures/index.ts';
import { readSource } from '../../packages/intake-files/src/index.ts';
import { EXPORTS } from '../../templates/crm/intake/fixtures/index.ts';
import type { ExportTable, VendorExport } from '../../templates/crm/intake/fixtures/types.ts';
import {
  crmProfiles,
  crmTargets,
  mappedOf,
  type PlannedExport,
  planExport,
  WORKSPACES,
} from './crm-exports-run.ts';
import { TARGETS } from './crm-exports-score.ts';
import { NEW_FIELDS } from './crm-new-fields.ts';
import { groupIds, profileIssues, valueKey } from './profile-issues.ts';

type RecordTable = Extract<ProfileTable, { object: PlanObject }>;
type Listed = { name: string; columns: string[] };

const PROFILES = crmProfiles();
const PROFILED = PROFILES.map((profile) => ({
  profile,
  exports: EXPORTS.filter((made) => made.profile === profile.id),
}));
const INTAKE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'templates',
  'crm',
  'intake',
);
const README = readFileSync(join(INTAKE, 'README.md'), 'utf8');

const isRecordTable = (table: ProfileTable): table is RecordTable => 'object' in table;
const recordTables = ({ tables }: Profile) => tables.filter(isRecordTable);
const leftOut = ({ tables }: Profile) =>
  tables.flatMap((table) => ('leaveOut' in table && table.leaveOut ? [table] : []));
const groupsOf = ({ recognise: { required, optional = [] } }: ProfileTable) => [
  ...required,
  ...optional,
];
const listed = ({ name, columns }: ExportTable): Listed => ({
  name,
  columns: columns.map(({ header }) => header),
});
const sorted = (list: Iterable<string>) => [...list].sort();

function tableOf(profile: Profile, id: string): ProfileTable {
  const table = profile.tables.find((one) => one.id === id);
  if (!table) throw new Error(`${profile.id} has no table ${id}`);
  return table;
}

function typeKeyOf({ object: { target } }: RecordTable): string {
  if (!('typeKey' in target)) throw new Error('a profile makes no new type');
  return target.typeKey;
}

/** The columns a field reads, the one of its currency apart. */
const readBy = ({ from }: PlanField): string[] =>
  'column' in from ? [from.column] : 'columns' in from ? from.columns : [];

/** Group id -> the value keys it fills in any alternative, `sourceId` and `currency` among them. */
function usesOf({ object, override = [] }: RecordTable): Map<string, Set<string>> {
  const uses = new Map<string, Set<string>>();
  const use = (group: string, key: string) =>
    uses.set(group, (uses.get(group) ?? new Set<string>()).add(key));
  if (object.sourceId !== undefined) use(object.sourceId, 'sourceId');
  for (const field of object.fields) {
    for (const group of readBy(field)) use(group, valueKey(field.to));
    const { transform } = field;
    if (transform.kind === 'money' && 'column' in transform.currency) {
      use(transform.currency.column, 'currency');
    }
  }
  for (const { to, by } of override) use(by, to);
  return uses;
}

// ---------- the README ----------

interface Row {
  aliases: string[];
  goesTo: string;
  from: string;
}
interface Section {
  text: string;
  /** By profile table, the rows of its columns. */
  tables: Map<string, Row[]>;
  leftOut: string[][];
  limits: string[];
}

const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, text]) => text ?? '');

/** The section `## <id>`: a table of columns under each `### <table>`, the rest anywhere in it. */
function sectionOf(id: string): Section {
  const [, ...found] = README.split(/^## /m);
  const text = found.find((section) => section.startsWith(`${id}\n`));
  if (text === undefined) throw new Error(`README.md has no section ## ${id}`);
  const section: Section = { text, tables: new Map(), leftOut: [], limits: [] };
  let table = '';
  let head = '';
  let inLimits = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('### ')) table = line.slice(4).trim();
    if (line.trim() === 'Limits:') inLimits = true;
    if (inLimits && line.startsWith('- ')) section.limits.push(line);
    if (!line.startsWith('|')) {
      head = '';
      continue;
    }
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (head === '') {
      head = cells.join(' | ').toLowerCase();
      continue;
    }
    if (cells.every((cell) => /^-+$/.test(cell))) continue;
    if (head === 'left out | reason') section.leftOut.push(cells);
    if (head === 'column | aliases | goes to | from') {
      const [column = '', aliases = '', goesTo = '', from = ''] = cells;
      const row = { aliases: [...quoted(column), ...quoted(aliases)], goesTo, from };
      section.tables.set(table, [...(section.tables.get(table) ?? []), row]);
    }
  }
  return section;
}

const REASON = /^none: (system|duplicate|private|scale)$/;
const LIMIT_KEYS = [
  'ids-joined',
  'split-parent',
  'missing-required',
  'row-filter',
  'mixed-ids',
  'currency',
  'client-rows',
];

/** The limits that a profile and its exports show themselves; its section must name them. */
function limitsOf(profile: Profile, exports: readonly VendorExport[]): Set<string> {
  const limits = new Set<string>(['missing-required']); // every type has a required field
  for (const { tables } of exports)
    for (const { expected } of tables)
      for (const { limit } of expected) if (limit) limits.add(limit);
  for (const { object } of recordTables(profile)) {
    const pointsAt = new Map<string, Set<string>>();
    for (const field of object.fields) {
      const { to, transform } = field;
      if (transform.kind === 'money') limits.add('currency');
      if ('newField' in to && /^(?:converted|private)$/.test(to.newField.key))
        limits.add('row-filter');
      if (transform.kind !== 'reference') continue;
      if (transform.object !== object.source) limits.add('split-parent');
      for (const group of readBy(field)) {
        const objects = (pointsAt.get(group) ?? new Set<string>()).add(transform.object);
        pointsAt.set(group, objects);
        if (objects.size > 1) limits.add('mixed-ids');
      }
    }
  }
  return limits;
}

/** What the section of a profile says otherwise than the profile. */
function readmeFaults(
  profile: Profile,
  exports: readonly VendorExport[],
  { text, tables, leftOut: out, limits }: Section,
): string[] {
  const faults: string[] = [];
  if (!text.includes('No real export file was available.')) faults.push('the sentence is missing');
  const ids = recordTables(profile).map(({ id }) => id);
  for (const id of tables.keys()) if (!ids.includes(id)) faults.push(`no such table: ${id}`);
  for (const table of recordTables(profile)) {
    const rows = tables.get(table.id) ?? [];
    const uses = usesOf(table);
    const named = new Set<string>();
    for (const { aliases, goesTo, from } of rows) {
      const [group = ''] = aliases.map(normalizeHeader);
      const at = `${table.id}: ${aliases[0]}`;
      const known = groupsOf(table).find(([id]) => id === group);
      if (named.has(group)) faults.push(`${at}: twice`);
      named.add(group);
      if (!known) {
        faults.push(`${at}: no group of the profile`);
        continue;
      }
      if (sorted(new Set(aliases.map(normalizeHeader))).join() !== sorted(known).join())
        faults.push(`${at}: other names than ${known.join(', ')}`);
      const keys = sorted(uses.get(group) ?? []);
      const said =
        keys.length > 0 ? sorted(quoted(goesTo)).join() === keys.join() : REASON.test(goesTo);
      if (!said)
        faults.push(`${at}: goes to "${goesTo}", the profile: ${keys.join(', ') || 'none'}`);
      if (!/`[\w-]+\.md`|\bmemory\b/.test(from)) faults.push(`${at}: from "${from}"`);
    }
    for (const id of groupIds(table.recognise))
      if (!named.has(id)) faults.push(`${table.id}: ${id}: not in the README`);
  }
  const wanted = leftOut(profile).map(({ id, reason }) => `\`${id}\` | ${reason}`);
  if (sorted(out.map((cells) => cells.join(' | '))).join('\n') !== sorted(wanted).join('\n'))
    faults.push('left out: not the tables and reasons of the profile');
  const keys = limits.map((line) => /^- ([a-z-]+): \S/.exec(line)?.[1] ?? line);
  for (const key of keys) if (!LIMIT_KEYS.includes(key)) faults.push(`no such limit: ${key}`);
  for (const key of limitsOf(profile, exports))
    if (!keys.includes(key)) faults.push(`limit not named: ${key}`);
  return faults;
}

// ---------- owners ----------

const OWNER =
  /(?:^| )(?:owner|author|assignee)(?:id| id)?$|^(?:owner|author|assignee)id$|(?:^| )assigned to(?: |$)|^\w+ user$|(?:agare|forfattare)(?: id)?$|(?:^| )(?:ansvarig|tilldelad)/;

/** The columns of an owner that fill something else than the user field and the owner. */
function ownerFaults(profile: Profile, { tables }: Section): string[] {
  return recordTables(profile).flatMap((table) => {
    const type = typeKeyOf(table);
    const users = crmTargets()
      .find(({ key }) => key === type)
      ?.fields.flatMap((field) => (field.type === 'user' ? [field.key] : []));
    const wanted = sorted([...(users ?? []), 'ownerId']).join();
    const uses = usesOf(table);
    return groupsOf(table).flatMap((aliases) => {
      const [id = ''] = aliases;
      if (!aliases.some((alias) => OWNER.test(alias))) return [];
      if (sorted(uses.get(id) ?? []).join() === wanted) return [];
      const row = tables
        .get(table.id)
        ?.find(({ aliases: [name = ''] }) => normalizeHeader(name) === id);
      return row?.goesTo === 'none: duplicate' ? [] : [`${table.id}: ${id}`];
    });
  });
}

// ---------- links and options ----------

/**
 * The links of a plan that find nothing in the table they point at. The score compares the key of
 * a link, never the column it is looked up in: a name looked up among ids would pass unseen.
 */
function linkFaults({ objects, tables }: Pick<PlannedExport, 'objects' | 'tables'>): string[] {
  const cells = (name: string, column: string | undefined) => {
    const table = tables.find((one) => one.name === name);
    const at = column === undefined ? -1 : (table?.columns.indexOf(column) ?? -1);
    return (table?.rows ?? []).map((row) => (row[at] ?? '').trim()).filter((cell) => cell !== '');
  };
  return objects.flatMap(({ source, fields }) =>
    fields.flatMap((field) => {
      const { to, transform } = field;
      if (transform.kind !== 'reference') return [];
      const { object, by } = transform;
      const column =
        by === 'sourceId' ? objects.find((one) => one.source === object)?.sourceId : by.column;
      const there = new Set(cells(object, column));
      const keys = readBy(field).flatMap((header) => cells(source, header));
      return keys.some((key) => there.has(key))
        ? []
        : [`${source}: ${valueKey(to)}: no key is in ${object}: ${column}`];
    }),
  );
}

/** The fields whose words a customer chooses: nobody guesses which of ours one means. */
const OWN_WORDS = ['stage', 'industry'];

/** The words of a stage or an industry that fill an option with another label, won and lost apart. */
function joinedWords(profile: Profile): string[] {
  return recordTables(profile).flatMap((table) => {
    const type = crmTargets().find(({ key }) => key === typeKeyOf(table));
    return table.object.fields.flatMap(({ to, transform }) => {
      const key = valueKey(to);
      if (!OWN_WORDS.includes(key) || transform.kind !== 'choice') return [];
      const options = type?.fields.find((field) => field.key === key)?.options ?? [];
      return Object.entries(transform.map).flatMap(([word, ref]) => {
        const id = 'optionId' in ref ? ref.optionId : '';
        if (key === 'stage' && (id === 'won' || id === 'lost')) return [];
        const labels = options.find((option) => option.id === id)?.labels ?? [];
        return labels.includes(word) ? [] : [`${profile.id}: ${table.id}: ${key}: ${word}`];
      });
    });
  });
}

// ---------- the profiles ----------

describe.each(PROFILED)('$profile.id', ({ profile, exports }) => {
  const own = exports.flatMap(({ id, tables }) =>
    tables.flatMap((table) => (table.profileTable === null ? [] : [{ id, table }])),
  );
  /** The profile table that recognises a table alone, with this profile alone. */
  const alone = (table: Listed) =>
    matchProfile([table], [profile])?.tables[0]?.profileTable ?? null;

  it(`static: ${profile.id}`, () => {
    expect(profileIssues(profile, crmTargets())).toEqual([]);
  });

  it(`owner: ${profile.id}`, () => {
    expect(ownerFaults(profile, sectionOf(profile.id))).toEqual([]);
  });

  it(`readme: ${profile.id}`, () => {
    expect(readmeFaults(profile, exports, sectionOf(profile.id))).toEqual([]);
  });

  it(`named: ${profile.id}`, () => {
    expect(own.length).toBeGreaterThan(0);
    const faults = own.flatMap(({ id, table }) => {
      if (table.type === null) return [];
      const known = new Set(groupsOf(tableOf(profile, alone(listed(table)) ?? '')).flat());
      return table.columns.flatMap(({ header, own: isOwn = false }) =>
        known.has(normalizeHeader(header)) === isOwn
          ? [`${id}: ${table.name}: ${header}: ${isOwn ? 'the customer’s own' : 'not named'}`]
          : [],
      );
    });
    expect(faults).toEqual([]);
  });

  it(`apart: ${profile.id}`, () => {
    const faults = EXPORTS.flatMap((made) =>
      made.tables.flatMap((table) => {
        const wanted = made.profile === profile.id ? table.profileTable : null;
        const got = alone(listed(table));
        return got === wanted ? [] : [`${made.id}: ${table.name}: ${got}, not ${wanted}`];
      }),
    );
    expect(faults).toEqual([]);
  });

  it(`subset: ${profile.id}`, () => {
    // Every table of an export, and each profile table by its own names: some are in no export.
    const tables = [
      ...own.map(({ table }) => ({ ...listed(table), id: table.profileTable ?? '' })),
      ...profile.tables.map(({ id, recognise }) => ({
        name: id,
        columns: groupIds(recognise),
        id,
      })),
    ];
    for (const { name, columns, id } of tables) {
      const { required } = tableOf(profile, id).recognise;
      const only = [...groupHeaders(columns, { required }).values()];
      expect(only).toHaveLength(required.length);
      expect(alone({ name, columns: only }), `${name}: only the required`).toBe(id);
      for (const aliases of required) {
        const without = (list: string[]) =>
          list.filter((column) => !aliases.includes(normalizeHeader(column)));
        const why = `${name} without ${aliases[0]}`;
        expect(alone({ name, columns: without(only) }), why).toBeNull();
        expect(alone({ name, columns: without(columns) }), `${why}, all others there`).toBeNull();
      }
    }
  });

  for (const made of exports) {
    it(`recognise: ${made.id}`, () => {
      const match = matchProfile(made.tables.map(listed), PROFILES);
      expect(match?.profileId).toBe(profile.id);
      expect(match?.tables).toEqual(
        made.tables.flatMap(({ name, profileTable }) =>
          profileTable === null ? [] : [{ table: name, profileTable }],
        ),
      );
    });

    it(`columns: ${made.id}`, async () => {
      const { objects } = await planExport(made);
      const misses: string[] = [];
      let count = 0;
      for (const table of made.tables) {
        if (table.type === null || table.profileTable === null) continue;
        const object = objects.find(({ source }) => source === table.name);
        const from = tableOf(profile, table.profileTable);
        if (!object || !isRecordTable(from)) throw new Error(`${table.name} gives no records`);
        const mapped = new Map(Object.entries(mappedOf(object)));
        const uses = usesOf(from);
        const groupOf = new Map(
          [...groupHeaders(listed(table).columns, from.recognise)].map(([id, header]) => [
            header,
            id,
          ]),
        );
        const fields = crmTargets().find(({ key }) => key === table.type)?.fields ?? [];
        const judged = new Set([
          ...fields.map(({ key }) => key),
          ...Object.keys(NEW_FIELDS[table.type] ?? {}),
          'ownerId',
          'sourceId',
          'currency',
        ]);
        for (const { header, to } of table.columns) {
          count += 1;
          const got = mapped.get(header) ?? [];
          const of = uses.get(groupOf.get(header) ?? '') ?? new Set();
          const wanted = to === null ? [] : typeof to === 'string' ? [to] : to;
          const right =
            to === null
              ? !got.some((key) => judged.has(key))
              : sorted(got).join() === sorted(wanted).join() && wanted.every((key) => of.has(key));
          if (!right)
            misses.push(
              `${table.name}: ${header}: ${got.join('+') || 'nothing'}, not ${wanted.join('+') || 'nothing'}`,
            );
        }
      }
      expect(count).toBeGreaterThan(0);
      for (const miss of misses) console.warn(`columns: ${made.id}: ${miss}`);
      expect(1 - misses.length / count, misses.join('\n')).toBeGreaterThanOrEqual(TARGETS.columns);
    });

    it(`links: ${made.id}`, async () => {
      expect(linkFaults(await planExport(made))).toEqual([]);
    });
  }
});

/** The systems whose export is a CSV or a zip of them; the vCard is a format, not a system. */
const SYSTEMS = [
  'google-contacts',
  'hubspot',
  'jobber',
  'outlook-contacts',
  'pipedrive',
  'salesforce',
  'zoho-crm',
];

describe('all profiles', () => {
  const files = readdirSync(join(INTAKE, 'profiles'));

  it('complete: exports', () => {
    const without = EXPORTS.filter(({ profile }) => !files.includes(`${profile}.json`));
    expect(EXPORTS.length).toBeGreaterThanOrEqual(13);
    expect(without.map(({ id }) => id)).toEqual([]);
  });

  it('complete: profiles', () => {
    expect(sorted(files)).toEqual(sorted(PROFILES.map(({ id }) => `${id}.json`)));
    expect(PROFILES.map(({ id }) => id)).toEqual(expect.arrayContaining(SYSTEMS));
    const unproven = PROFILED.filter(({ exports }) => exports.length === 0);
    expect(unproven.map(({ profile }) => profile.id)).toEqual([]);
    const sections = [...README.matchAll(/^## (.+)$/gm)].map(([, title]) => title);
    expect(PROFILES.map(({ id }) => id).filter((id) => !sections.includes(id))).toEqual([]);
  });

  it('options: a stage or an industry joins no words that are not equal', () => {
    expect(PROFILES.flatMap(joinedWords)).toEqual([]);
  });

  it('lead: the status and the address are those of the template, in every profile', () => {
    for (const key of ['status', 'address']) expect(NEW_FIELDS.lead).not.toHaveProperty(key);
    const lead = crmTargets().find(({ key }) => key === 'lead');
    const options = lead?.fields.find(({ key }) => key === 'status')?.options?.map(({ id }) => id);
    const filled = PROFILES.flatMap((profile) =>
      recordTables(profile).flatMap((table) =>
        typeKeyOf(table) !== 'lead'
          ? []
          : table.object.fields.flatMap(({ to, transform }) => {
              const key = valueKey(to);
              const label = 'newField' in to ? to.newField.label : '';
              if (!/status|address/i.test(`${key} ${label}`)) return [];
              if (key === 'old_status') {
                // The word as it was, every one of them: nothing of it is lost or reported.
                expect(transform, profile.id).toEqual({ kind: 'choice', map: {}, other: 'new' });
                return [`${profile.id}: ${key}`];
              }
              // A new field here would be a second one, whatever its key.
              expect(to, profile.id).toEqual({ fieldKey: key });
              if (transform.kind === 'choice') {
                // A word that means none of the options is reported; it never becomes one more.
                expect(transform.other, profile.id).toBe('error');
                for (const [word, ref] of Object.entries(transform.map))
                  expect(options, `${profile.id}: ${word}`).toContain(
                    'optionId' in ref ? ref.optionId : ref,
                  );
              }
              return [`${profile.id}: ${key}`];
            }),
      ),
    );
    expect(filled).toEqual([
      'hubspot: status',
      'hubspot: old_status',
      'salesforce: address',
      'salesforce: status',
      'salesforce: old_status',
      'zoho-crm: status',
      'zoho-crm: old_status',
      'zoho-crm: address',
    ]);
  });

  it('labels: one key of a new field has one label in every profile', () => {
    const labels = new Map<string, Set<string>>();
    for (const table of PROFILES.flatMap(recordTables))
      for (const { to } of table.object.fields)
        if ('newField' in to) {
          const { key, label } = to.newField;
          labels.set(key, (labels.get(key) ?? new Set<string>()).add(label));
        }
    expect([...labels].filter(([, said]) => said.size > 1)).toEqual([]);
  });
});

// ---------- what the fixtures of a system do not show ----------

/** Tables of a Salesforce backup beside or fuller than those of the fixture (salesforce.md 2.4). */
const SALESFORCE_TABLES: [name: string, columns: string, profileTable: string | null][] = [
  [
    'User', // with a customer portal its users have an account and a contact
    'Id Username LastName FirstName Name CompanyName Division Department Title Street City State PostalCode Country Email Phone Fax MobilePhone Alias IsActive UserType ManagerId ContactId AccountId CreatedDate CreatedById LastModifiedDate LastModifiedById SystemModstamp',
    'users',
  ],
  [
    'Quote',
    'Id OwnerId IsDeleted Name CreatedDate CreatedById LastModifiedDate LastModifiedById SystemModstamp OpportunityId AccountId ContactId QuoteNumber Status ExpirationDate Description Subtotal TotalPrice BillingName BillingStreet BillingCity BillingState BillingPostalCode BillingCountry ShippingStreet ShippingCity ShippingState ShippingPostalCode ShippingCountry Email Phone Fax',
    'quotes',
  ],
  [
    'CampaignMember',
    'Id CampaignId LeadId ContactId AccountId Status HasResponded Salutation Name FirstName LastName Title Street City State PostalCode Country Email Phone Fax MobilePhone Description LeadSource CompanyOrAccount SystemModstamp',
    'campaign-members',
  ],
  [
    'Campaign',
    'Id Name ParentId Type Status StartDate EndDate ExpectedRevenue Description NumberOfLeads NumberOfContacts OwnerId SystemModstamp',
    'campaigns',
  ],
  [
    'Order',
    'Id OwnerId AccountId Name Status Type OrderNumber BillingStreet BillingCity BillingState BillingPostalCode BillingCountry ShippingCity Description SystemModstamp',
    null,
  ],
  ['FeedItem', 'Id ParentId Type Title Body LinkUrl CreatedById CreatedDate SystemModstamp', null],
  [
    'Attachment',
    'Id ParentId Name ContentType BodyLength Body Description IsPrivate OwnerId SystemModstamp',
    null,
  ],
];

/** Tables of other programs that share the headers of a table one of the profiles leaves out. */
const FOREIGN_TABLES: [name: string, columns: string][] = [
  ['users', 'Id,Username,First Name,Last Name,Email,IsActive'],
  ['a calendar', 'Subject,StartDateTime,EndDateTime,Location'],
  ['support cases', 'CaseNumber,Subject,Status,Email'],
  ['a list of calls', 'Call Start Time,Call Type,Caller,Duration'],
  ['quotes', 'Quote Number,Quote Stage,Title,Account,Grand Total'],
  // With IsClosed and no IsWon every won sale would be read as lost.
  ['sales without IsWon', 'Id,Name,StageName,IsClosed,Amount,SystemModstamp'],
];

type Values = AppliedRow['values'];
interface Case {
  profile: string;
  /** The files of one export by name: a line of headers, then the rows, divided at `;`. */
  files: Record<string, string[]>;
  /** Of each table its type and what each row becomes; null: no record is made of it. */
  gives: Record<string, { type: string; rows: Values[] } | null>;
}
const link = (object: string, key: string): Values[string] => ({ reference: { object, key } });
const option = (optionId: string): Values[string] => ({ option: { optionId } });

/** Columns known from memory only, which no fixture has: what they fill and what they must not. */
const FROM_MEMORY: [title: string, made: Case][] = [
  [
    'hubspot, the flags decide whether a sale is won',
    {
      profile: 'hubspot',
      files: {
        deals: [
          'Record ID;Deal name;Deal stage;Amount;Is closed won;Is closed lost',
          '1;Alfa;Signed;;true;false',
          '2;Beta;No thanks;;false;true',
          '3;Gamma;Offer;;false;false',
        ],
      },
      gives: {
        deals: {
          type: 'deal',
          rows: [
            { name: 'Alfa', stage: option('won') },
            { name: 'Beta', stage: option('lost') },
            { name: 'Gamma', stage: { option: { newOption: 'Offer' } } },
          ],
        },
      },
    },
  ],
  [
    'hubspot, an opt-out is kept and private columns fill nothing',
    {
      profile: 'hubspot',
      files: {
        contacts: [
          'Record ID;Last name;Email;Phone number;Contact owner;Unsubscribed from all email;Date of birth;Gender;Marital status;Relationship status;Military status;School;Degree;Field of study;Graduation date',
          '1;Berg;berg@example.com;;;true;1980-02-03;Female;Married;Married;Veteran;Lund;Master;Law;2004-06-01',
          '2;Lind;lind@example.com;;;false;1981-02-03;Male;Single;Single;None;Umea;Master;Art;2005-06-01',
        ],
      },
      gives: {
        contacts: {
          type: 'contact',
          rows: [
            { last_name: 'Berg', email: 'berg@example.com', email_opt_out: true },
            { last_name: 'Lind', email: 'lind@example.com', email_opt_out: false },
          ],
        },
      },
    },
  ],
  [
    'pipedrive, links by its own ids and names, and projects are no interactions',
    {
      profile: 'pipedrive',
      files: {
        organizations: [
          'Organization - ID;Organization - Name;Organization - Address;Organization - Owner;Organization - People;Organization - Open deals;Organization - Next activity date',
          '7;Alfa Org;;;3;2;2026-05-04',
        ],
        people: [
          'Person - ID;Person - Name;Person - Organization;Person - Owner;Person - Marketing status;Person - Birthday;Person - Open deals;Person - Closed deals;Person - Next activity date',
          '8;Eva Berg;Alfa Org;;Unsubscribed;1980-02-03;1;4;2026-05-04',
          '9;Ola Lind;Alfa Org;;Subscribed;1981-02-03;2;5;2026-05-06',
        ],
        deals: [
          'Deal - ID;Deal - Title;Deal - Value;Deal - Currency of Value;Deal - Stage;Deal - Status;Deal - Organization ID;Deal - Contact person;Deal - Next activity date;Deal - Total activities',
          '1;Roof;100;EUR;Offer;Won;7;Eva Berg;2026-05-04;6',
        ],
        projects: ['Project - Title;Project - Phase;Project - Start date', 'Move;Plan;2026-01-02'],
      },
      gives: {
        organizations: { type: 'company', rows: [{ name: 'Alfa Org' }] },
        people: {
          type: 'contact',
          rows: [
            {
              first_name: 'Eva',
              last_name: 'Berg',
              company: link('organizations', 'Alfa Org'),
              email_opt_out: true,
            },
            {
              first_name: 'Ola',
              last_name: 'Lind',
              company: link('organizations', 'Alfa Org'),
              email_opt_out: false,
            },
          ],
        },
        deals: {
          type: 'deal',
          rows: [
            {
              name: 'Roof',
              amount: { amount: 10_000, currency: 'EUR' },
              stage: option('won'),
              company: link('organizations', '7'),
              contact: link('people', 'Eva Berg'),
            },
          ],
        },
        projects: null,
      },
    },
  ],
  [
    'salesforce, middle names, private columns and its own bookkeeping',
    {
      profile: 'salesforce',
      files: {
        Contact: [
          'Id;AccountId;FirstName;MiddleName;LastName;Suffix;MailingCity;GenderIdentity;Pronouns;PhotoUrl;CleanStatus;MailingLatitude;LastViewedDate;SystemModstamp',
          '1;;Eva;Maria;Berg;Jr;Lund;Female;She/Her;/images/photo/1;Pending;55.7;2026-01-02;2026-01-02',
        ],
        Individual: [
          'Id;LastName;FirstName;HasOptedOutProcessing;ShouldForget;SystemModstamp',
          '2;Berg;Eva;0;0;2026-01-02',
        ],
      },
      gives: {
        Contact: {
          type: 'contact',
          rows: [
            { first_name: 'Eva Maria', last_name: 'Berg', name_suffix: 'Jr', address: 'Lund' },
          ],
        },
        Individual: null,
      },
    },
  ],
  [
    'zoho-crm, an old name of deals, a contact by name and the currency of a revenue',
    {
      profile: 'zoho-crm',
      files: {
        Accounts: [
          'Record Id;Account Name;Account Owner;Annual Revenue;Currency;Exchange Rate',
          '1;Alfa Org;Eva;500;EUR;11.2',
        ],
        Contacts: ['Record Id;Last Name;Account Name;Full Name', '2;Berg;Alfa Org;Eva Berg'],
        Potentials: [
          'Record Id;Potential Name;Potential Owner;Stage;Closing Date;Account Name;Contact Name',
          '3;Roof;Eva;Closed-Lost to Competition;2026-03-31;Alfa Org;Eva Berg',
        ],
      },
      gives: {
        Accounts: {
          type: 'company',
          rows: [{ name: 'Alfa Org', annual_revenue: { amount: 50_000, currency: 'EUR' } }],
        },
        Contacts: {
          type: 'contact',
          rows: [{ last_name: 'Berg', company: link('Accounts', 'Alfa Org') }],
        },
        Potentials: {
          type: 'deal',
          rows: [
            {
              name: 'Roof',
              stage: option('lost'),
              expected_close: '2026-03-31',
              company: link('Accounts', 'Alfa Org'),
              contact: link('Contacts', 'Eva Berg'),
            },
          ],
        },
      },
    },
  ],
  [
    'jobber, a report repeats the clients and is left out',
    {
      profile: 'jobber',
      files: {
        clients: ['J-ID;Is Company?;First Name;Last Name', '1_1;false;Eva;Berg'],
        invoices: [
          'Invoice #;Client name;Client email;Marked paid date;Days to paid',
          '5;Eva Berg;berg@example.com;2026-01-02;3',
        ],
      },
      gives: {
        clients: {
          type: 'contact',
          rows: [{ is_company: false, first_name: 'Eva', last_name: 'Berg' }],
        },
        invoices: null,
      },
    },
  ],
];

/** Google's parts of an address, in the order of a letter; its files have them in another. */
const partsOf = (n: number) =>
  ['Street', 'Extended Address', 'PO Box', 'City', 'Region', 'Postal Code', 'Country'].map(
    (part) => `Address ${n} - ${part}`,
  );
/** Address books whose first source of an address is missing, and what is read in its place. */
const SECOND_SOURCES: [id: string, first: RegExp, second: Record<string, string[]>][] = [
  ['google-contacts-new', / Formatted$/, { address: partsOf(1), other_address: partsOf(2) }],
  ['google-contacts-old', / Formatted$/, { address: partsOf(1), other_address: partsOf(2) }],
  [
    'google-contacts-outlook',
    /^(?:Business|Home|Other) (?:Street|City|State|Postal|Country|Address PO)/,
    {
      address: ['Business Address'],
      home_address: ['Home Address'],
      other_address: ['Other Address'],
    },
  ],
];

describe('exports the fixtures do not show', () => {
  for (const state of ['missing', 'empty']) {
    it.each(SECOND_SOURCES)(`second source: %s, the first ${state}`, async (id, first, second) => {
      const made = EXPORTS.find((one) => one.id === id);
      if (!made) throw new Error(`no export ${id}`);
      const { objects } = await planExport(made, {
        read: async (input) => {
          const result = await readSource(input);
          if (!result.ok) return result;
          const tables = result.bundle.tables.map(({ name, columns, rows }) => {
            const kept = columns.flatMap((column, c) =>
              state === 'missing' && first.test(column) ? [] : [c],
            );
            const cell = (row: (typeof rows)[number], c: number) =>
              first.test(columns[c] ?? '') ? null : (row[c] ?? null);
            return {
              name,
              columns: columns.filter((_, c) => kept.includes(c)),
              rows: rows.map((row) => kept.map((c) => cell(row, c))),
            };
          });
          return { ...result, bundle: { ...result.bundle, tables } };
        },
      });
      const fields = objects.flatMap((object) => object.fields);
      const got = Object.keys(second).map((key) => [
        key,
        fields.filter(({ to }) => valueKey(to) === key).flatMap(readBy),
      ]);
      expect(Object.fromEntries(got)).toEqual(second);
    });
  }

  it.each(SALESFORCE_TABLES)('look-alike: salesforce %s', (name, columns, profileTable) => {
    const match = matchProfile([{ name, columns: columns.split(' ') }], PROFILES);
    expect(match?.tables[0]?.profileTable ?? null).toBe(profileTable);
  });

  it.each(FOREIGN_TABLES)('look-alike: %s of another program', (name, columns) => {
    expect(matchProfile([{ name, columns: columns.split(',') }], PROFILES)).toBeNull();
  });

  it.each(FROM_MEMORY)('from memory: %s', async (_, { profile, files, gives }) => {
    const made: VendorExport = {
      id: profile,
      profile,
      language: 'en',
      files: Object.entries(files).map(([name, lines]) => ({
        name: `${name}.csv`,
        content: new TextEncoder().encode(lines.join('\r\n')),
      })),
      tables: [],
    };
    const { match, objects, tables } = await planExport(made);
    expect(match?.profileId).toBe(profile);
    expect(match?.tables.map(({ table }) => table)).toEqual(Object.keys(files));
    const got = tables.map(({ name, columns, rows }) => {
      const object = objects.find(({ source }) => source === name);
      if (!object) return [name, null];
      const applied = rows.map((row) => applyPlan(object, columns, row, WORKSPACES.en));
      expect(applied.flatMap(({ issues }) => issues)).toEqual([]);
      const type = 'typeKey' in object.target ? object.target.typeKey : '';
      return [name, { type, rows: applied.map(({ values }) => values) }];
    });
    expect(Object.fromEntries(got)).toEqual(gives);
  });

  /** A CSV of leads alone: what the plan fills, and what each row becomes. */
  async function leadsOf(profile: string, lines: string[]) {
    const { match, objects, tables } = await planExport({
      id: profile,
      profile,
      language: 'en',
      files: [{ name: 'leads.csv', content: new TextEncoder().encode(lines.join('\r\n')) }],
      tables: [],
    });
    const [object] = objects;
    const [table] = tables;
    if (!object || !table) throw new Error(`no leads of ${profile}`);
    expect(match).toEqual({ ...match, profileId: profile });
    expect(object.target).toEqual({ typeKey: 'lead' });
    return {
      fills: object.fields.map(({ to }) => to),
      rows: table.rows.map((row) => applyPlan(object, table.columns, row, WORKSPACES.en)),
    };
  }

  /** The status words of each system: the option that means the same; null: none does. */
  const LEAD_STATUS: [profile: string, words: Record<string, string | null>][] = [
    [
      'hubspot',
      {
        New: 'new',
        Attempting: null,
        Connected: null,
        Qualified: 'qualified',
        Disqualified: 'not_a_fit',
      },
    ],
    [
      'salesforce',
      {
        New: 'new',
        'Open - Not Contacted': 'new',
        'Working - Contacted': null,
        'Closed - Converted': 'qualified',
        'Closed - Not Converted': 'lost',
        Qualified: 'qualified',
        Unqualified: 'not_a_fit',
      },
    ],
    [
      'zoho-crm',
      {
        'Not Contacted': 'new',
        'Attempted to Contact': null,
        Contacted: null,
        'Contact in Future': null,
        'Pre-Qualified': null,
        Qualified: 'qualified',
        'Not Qualified': 'not_a_fit',
        'Junk Lead': 'not_a_fit',
        'Lost Lead': 'lost',
      },
    ],
  ];
  const LEAD_HEADERS: Record<string, [headers: string, status: string]> = {
    hubspot: ['Record ID;Lead Name;Lead Pipeline Stage', 'Lead Pipeline Stage'],
    salesforce: ['Id;LastName;Status;Company;IsConverted;SystemModstamp', 'Status'],
    'zoho-crm': ['Record Id;Last Name;Lead Status;Lead Owner', 'Lead Status'],
  };

  it.each(LEAD_STATUS)('lead status: %s', async (profile, words) => {
    const [headers = '', column] = LEAD_HEADERS[profile] ?? [];
    const { fills, rows } = await leadsOf(profile, [
      headers,
      ...Object.keys(words).map((word, i) => `${i + 1};Berg;${word};;;`),
    ]);
    expect(fills).toContainEqual({ fieldKey: 'status' });
    // The word is kept on the lead too: the load stores an issue without its value.
    expect(rows.map(({ values }) => values.old_status)).toEqual(
      Object.keys(words).map((word) => ({ option: { newOption: word } })),
    );
    const got = rows.map(({ values, issues }) => ({ status: values.status, issues }));
    expect(got).toEqual(
      Object.entries(words).map(([word, id]) =>
        id === null
          ? // The word is told with its column, so nothing of the export goes in silence.
            {
              status: undefined,
              issues: [{ to: 'status', column, value: word, code: 'unknown_option' }],
            }
          : { status: option(id), issues: [] },
      ),
    );
  });

  it.each([
    [
      'salesforce',
      [
        'Id;LastName;Company;Street;City;State;PostalCode;Country;IsConverted;SystemModstamp',
        '1;Berg;Alfa;1 Main St;Austin;TX;78701;USA;0;2026-01-02',
        `2;Lind;Alfa;${'x'.repeat(500)};Austin;TX;78701;USA;0;2026-01-02`,
      ],
    ],
    [
      'zoho-crm',
      [
        'Record Id;Last Name;Lead Owner;Street;City;State;Zip Code;Country',
        '1;Berg;Eva;1 Main St;Austin;TX;78701;USA',
        `2;Lind;Eva;${'x'.repeat(500)};Austin;TX;78701;USA`,
      ],
    ],
  ])('lead address: %s', async (profile, lines) => {
    const { fills, rows } = await leadsOf(profile, lines);
    expect(fills).toContainEqual({ fieldKey: 'address' });
    expect(fills.filter((to) => 'newField' in to && /address/.test(to.newField.key))).toEqual([]);
    expect(rows[0]).toMatchObject({
      values: { address: '1 Main St, Austin, TX, 78701, USA' },
      issues: [],
    });
    // More than the store takes in a short text is told, not sent to be refused.
    expect(rows[1]?.values).not.toHaveProperty('address');
    expect(rows[1]?.issues).toMatchObject([{ to: 'address', code: 'too_long' }]);
  });

  it('lead: no export gives a second status or address, or one more status', async () => {
    let leads = 0;
    for (const made of EXPORTS) {
      const { objects, tables } = await planExport(made);
      for (const object of objects) {
        if (!('typeKey' in object.target) || object.target.typeKey !== 'lead') continue;
        const seconds = object.fields.flatMap(({ to }) =>
          'newField' in to && /status|address/.test(to.newField.key) ? [to.newField.key] : [],
        );
        // The one field beside them keeps the old system's word.
        expect(
          seconds.filter((key) => key !== 'old_status'),
          made.id,
        ).toEqual([]);
        const table = tables.find(({ name }) => name === object.source);
        for (const row of table?.rows ?? []) {
          leads += 1;
          const { status } = applyPlan(object, table?.columns ?? [], row, WORKSPACES.en).values;
          if (status !== undefined) expect(status, made.id).toHaveProperty('option.optionId');
        }
      }
    }
    expect(leads).toBeGreaterThan(100);
  });

  it('by name: a Zoho export without the id columns is recognised and linked by name', async () => {
    const made = EXPORTS.find(({ id }) => id === 'zoho-crm');
    if (!made) throw new Error('no export zoho-crm');
    const planned = await planExport(made, {
      read: async (input) => {
        const result = await readSource(input);
        if (!result.ok) return result;
        const tables = result.bundle.tables.map(({ name, columns, rows }) => {
          const kept = columns.flatMap((column, c) => (/\.id$/.test(column) ? [] : [c]));
          return {
            name,
            columns: columns.filter((_, c) => kept.includes(c)),
            rows: rows.map((row) => kept.map((c) => row[c] ?? null)),
          };
        });
        return { ...result, bundle: { ...result.bundle, tables } };
      },
    });
    expect(planned.match?.tables).toEqual(
      made.tables.flatMap(({ name, profileTable }) =>
        profileTable === null ? [] : [{ table: name, profileTable }],
      ),
    );
    const links = planned.objects.flatMap(({ target, fields }) =>
      fields.flatMap(({ to, transform }) =>
        transform.kind === 'reference' && 'typeKey' in target
          ? [`${target.typeKey}.${valueKey(to)}`]
          : [],
      ),
    );
    expect(links).toEqual(
      expect.arrayContaining(['contact.company', 'deal.company', 'task.deal', 'task.company']),
    );
    expect(linkFaults(planned).filter((fault) => !fault.startsWith('Notes'))).toEqual([]);
  });
});

// ---------- tables of no known system ----------

/** What the profiles take of tables that are none of theirs: each alone, then all together. */
function taken(tables: readonly { says: string; columns: string[] }[]): string[] {
  const named = tables.map(({ says, columns }, t) => ({ says, name: `table ${t + 1}`, columns }));
  const sets = [...PROFILES.map((profile) => [profile]), PROFILES];
  return sets.flatMap((profiles) => {
    const by = profiles.map(({ id }) => id).join(' + ');
    const found = [...named.map((table) => [table]), named].flatMap(
      (list) => matchProfile(list, profiles)?.tables ?? [],
    );
    return found.map(({ table, profileTable }) => {
      const says = named.find(({ name }) => name === table)?.says;
      return `${by}: ${profileTable} takes ${says}`;
    });
  });
}

/** Tables as other systems of this kind write them: many share a header or two with a profile. */
const OTHER_CRMS: Record<string, string[]> = {
  'English persons': [
    'ID',
    'First name',
    'Last name',
    'Email',
    'Phone',
    'Mobile',
    'Job title',
    'Company',
    'Owner',
    'Lead source',
    'Tags',
    'Created',
    'Last contacted',
  ],
  'English organisations': [
    'ID',
    'Company name',
    'Website',
    'Phone number',
    'Industry',
    'Number of employees',
    'Annual revenue',
    'Address',
    'City',
    'Country',
    'Owner',
    'Created',
  ],
  // The ids and the names of a sale are written like this by more than one system.
  'English sales': [
    'Record ID',
    'Deal name',
    'Deal stage',
    'Deal value',
    'Deal owner',
    'Associated company',
    'Associated people',
    'Close date',
    'Lead source',
    'Created at',
  ],
  'English tasks': [
    'ID',
    'Task title',
    'Due date',
    'Priority',
    'Status',
    'Assigned to',
    'Related to',
    'Description',
    'Created',
    'Completed',
  ],
  'Swedish persons': [
    'ID',
    'Förnamn',
    'Efternamn',
    'E-post',
    'Telefonnummer',
    'Mobil',
    'Titel',
    'Företag',
    'Ansvarig',
    'Källa',
    'Etiketter',
    'Skapad',
  ],
  'Swedish organisations': [
    'ID',
    'Företagsnamn',
    'Organisationsnummer',
    'Webbplats',
    'Telefon',
    'Bransch',
    'Antal anställda',
    'Adress',
    'Postnummer',
    'Ort',
    'Ansvarig',
    'Skapad',
  ],
  'Swedish sales': [
    'ID',
    'Affär',
    'Företag',
    'Kontaktperson',
    'Steg',
    'Status',
    'Belopp',
    'Valuta',
    'Sannolikhet',
    'Stängningsdatum',
    'Ägare',
    'Källa',
    'Skapad',
  ],
  'Swedish tasks': [
    'ID',
    'Uppgift',
    'Typ',
    'Förfallodatum',
    'Prioritet',
    'Status',
    'Tilldelad',
    'Kund',
    'Anteckning',
    'Skapad',
  ],
};

describe('tables of no known system', () => {
  it('none: no profile takes a table of the rules’ fixtures or a fresh one', () => {
    // Of a held-out or fresh table a failure says no more than that it is one.
    const secret = new Set([...HELD_OUT, ...FRESH].map(({ id }) => id));
    const tables = [...FIXTURES, ...FRESH].map(({ id, columns }) => ({
      says: secret.has(id) ? 'a held-out or fresh table' : id,
      columns,
    }));
    expect(tables.length).toBeGreaterThanOrEqual(20);
    expect(taken(tables)).toEqual([]);
  });

  it('none: no profile takes a bare list of people', () => {
    expect(
      taken([
        { says: 'a bare list', columns: ['Name', 'Email', 'Phone', 'City', 'Company'] },
        { says: 'a bare Swedish list', columns: ['Namn', 'E-post', 'Telefon', 'Ort', 'Företag'] },
      ]),
    ).toEqual([]);
  });

  it('none: no profile takes a bare price list or list of messages', () => {
    expect(
      taken([
        { says: 'a price list', columns: ['Product name', 'Product code', 'Unit price'] },
        { says: 'a list of messages', columns: ['From', 'To', 'Host', 'Subject', 'Date'] },
      ]),
    ).toEqual([]);
  });

  it('none: no profile takes a table of eight of a CRM we have no profile for', () => {
    const tables = Object.entries(OTHER_CRMS).map(([says, columns]) => ({ says, columns }));
    expect(tables).toHaveLength(8);
    expect(tables.filter(({ columns }) => columns.length < 8 || columns.length > 15)).toEqual([]);
    expect(taken(tables)).toEqual([]);
  });
});

// ---------- the check can fail ----------

/** What the two checks say of a profile, the first alone when it already refuses. */
function faultsOf(profile: unknown): string[] {
  const { success, data, error } = profileSchema.safeParse(profile);
  if (!success) return error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`);
  return profileIssues(data, crmTargets());
}

function good(): Profile {
  const profile = PROFILES.find(({ id }) => id === 'hubspot');
  if (!profile) throw new Error('no profile hubspot');
  return structuredClone(profile);
}
function recordTable(profile: Profile, id: string): RecordTable {
  const table = tableOf(profile, id);
  if (!isRecordTable(table)) throw new Error(`${id} gives no records`);
  return table;
}
function fieldOf(profile: Profile, table: string, key: string): PlanField {
  const field = recordTable(profile, table).object.fields.find(({ to }) => valueKey(to) === key);
  if (!field) throw new Error(`${table} fills no ${key}`);
  return field;
}
const linkTo = (key: string, label: string, column: string, object: string): PlanField => ({
  to: { newField: { key, type: 'reference', label } },
  from: { column },
  transform: { kind: 'reference', object, by: 'sourceId' },
  onError: 'skip_value',
});

const groupCount = (id: string) => tableOf(good(), id).recognise.optional?.length ?? 0;
const fieldIndex = (id: string, key: string) =>
  recordTable(good(), id).object.fields.findIndex(({ to }) => valueKey(to) === key);

/** One fault each, and every line the check must say of it. */
const DAMAGES: [title: string, damage: (profile: Profile) => void, says: string[]][] = [
  [
    'a type that does not exist',
    (p) => {
      recordTable(p, 'tasks').object.target = { typeKey: 'errand' };
      // Its new fields are those of a task; without them the type is the one fault.
      const { object } = recordTable(p, 'tasks');
      object.fields = object.fields.filter(({ to }) => 'fieldKey' in to);
    },
    ['tasks: target.typeKey: unknown_type'],
  ],
  [
    'a field that does not exist',
    (p) => {
      fieldOf(p, 'contacts', 'job_title').to = { fieldKey: 'star_sign' };
    },
    ['contacts: star_sign.to.fieldKey: unknown_field'],
  ],
  [
    'an option that does not exist',
    (p) => {
      const { transform } = fieldOf(p, 'companies', 'industry');
      if (transform.kind === 'choice') transform.map = { Mining: { optionId: 'mining' } };
    },
    ['companies: industry.transform.map.0.optionId: unknown_option'],
  ],
  [
    'an alias twice in one table',
    (p) => {
      tableOf(p, 'contacts').recognise.optional?.at(-1)?.push('email');
    },
    [`tables.0.recognise.optional.${groupCount('contacts') - 1}.1: alias used twice`],
  ],
  [
    'a transform that does not fit the field',
    (p) => {
      fieldOf(p, 'contacts', 'email').transform = { kind: 'number', decimal: '.' };
    },
    ['contacts: email.transform.kind: transform_not_for_type'],
  ],
  [
    'a reference to a table that is not there',
    (p) => {
      const { transform } = fieldOf(p, 'contacts', 'company');
      if (transform.kind === 'reference') transform.object = 'branches';
    },
    [`tables.0.object.fields.${fieldIndex('contacts', 'company')}.transform.object: no such table`],
  ],
  [
    'a circle of references',
    (p) => {
      // Two tables of companies, each the parent of the other.
      const companies = recordTable(p, 'companies');
      const branches = structuredClone(companies);
      branches.id = 'branches';
      branches.object.source = 'branches';
      companies.object.fields.push(linkTo('parent_company', 'Parent', 'description', 'branches'));
      branches.object.fields.push(linkTo('parent_company', 'Parent', 'description', 'companies'));
      p.tables.push(branches);
    },
    [
      'companies: parent_company.transform.object: reference_cycle',
      'branches: parent_company.transform.object: reference_cycle',
    ],
  ],
  [
    'a new field with the key of a field of the template',
    (p) => {
      fieldOf(p, 'contacts', 'phone').to = {
        newField: { key: 'phone', type: 'phone', label: 'Phone' },
      };
    },
    [
      'contacts: phone.to.newField.key: duplicate_target',
      'contacts: phone: no new field of contact',
    ],
  ],
  [
    'an override to an option that does not exist',
    (p) => {
      recordTable(p, 'deals').override = [
        { to: 'stage', by: 'deal probability', map: { 1: 'won', 0: 'shelved' } },
      ];
    },
    ['deals: stage.transform.map.0.optionId: unknown_option'],
  ],
  [
    'an override of a field that is no choice',
    (p) => {
      recordTable(p, 'deals').override = [{ to: 'name', by: 'pipeline', map: { Sales: 'won' } }];
    },
    ['tables.2.override.0.to: not a choice field of one column'],
  ],
  [
    'a fault in a second alternative',
    (p) => {
      const alternative = recordTable(p, 'companies').object.fields.filter(
        ({ to }) => valueKey(to) === 'website',
      )[1];
      if (alternative) alternative.transform = { kind: 'phone' };
    },
    ['companies: website.transform.kind: transform_not_for_type'],
  ],
  [
    'a new field that no profile may make',
    (p) => {
      fieldOf(p, 'contacts', 'company_name').to = {
        newField: { key: 'star_sign', type: 'text', label: 'Star sign' },
      };
    },
    ['contacts: star_sign: no new field of contact'],
  ],
  [
    'a new field of another type',
    (p) => {
      fieldOf(p, 'deals', 'lost_reason').to = {
        newField: { key: 'lost_reason', type: 'longText', label: 'Lost reason' },
      };
    },
    ['deals: lost_reason: a new field of type text, not longText'],
  ],
  [
    'a new reference to another type',
    (p) => {
      const { transform } = fieldOf(p, 'tasks', 'company');
      if (transform.kind === 'reference') transform.object = 'contacts';
    },
    ['tasks: company: refers to company, not contact'],
  ],
];

describe('a damaged profile', () => {
  it('has no fault before the damage', () => {
    expect(faultsOf(good())).toEqual([]);
  });

  it.each(DAMAGES)('broken: %s', (_, damage, says) => {
    const profile = good();
    damage(profile);
    expect(sorted(faultsOf(profile))).toEqual(sorted(says));
  });

  it('broken: a stage joined to an option with another label', () => {
    const profile = good();
    const { transform } = fieldOf(profile, 'deals', 'stage');
    if (transform.kind === 'choice') transform.map['Contract sent'] = { optionId: 'negotiation' };
    expect(joinedWords(profile)).toEqual(['hubspot: deals: stage: Contract sent']);
  });

  it('broken: a link looked up in a column that has no such key', async () => {
    const made = EXPORTS.find(({ profile }) => profile === 'hubspot');
    if (!made) throw new Error('no export of hubspot');
    const profile = good();
    fieldOf(profile, 'contacts', 'company').transform = {
      kind: 'reference',
      object: 'companies',
      by: { column: 'company name' },
    };
    const faults = linkFaults(await planExport(made, { profiles: [profile] }));
    expect(faults).toHaveLength(1);
    expect(faults[0]).toMatch(/contacts.*: company: no key is in .*companies.*: Company name$/);
  });

  it('broken: a README that says otherwise than the profile', () => {
    const profile = good();
    const exports = EXPORTS.filter((made) => made.profile === profile.id);
    const section = sectionOf(profile.id);
    const of = (damage: (section: Section) => void) => {
      const copy = structuredClone(section);
      damage(copy);
      return readmeFaults(profile, exports, copy);
    };
    const row = (copy: Section, name: string) => {
      const found = copy.tables.get('contacts')?.find(({ aliases }) => aliases[0] === name);
      if (!found) throw new Error(`no row ${name}`);
      return found;
    };
    expect(of(() => {})).toEqual([]);
    expect(of((copy) => copy.tables.get('leads')?.pop())).toEqual([
      'leads: create date: not in the README',
    ]);
    expect(
      of((copy) => {
        row(copy, 'Email').goesTo = '`phone`';
      }),
    ).toEqual(['contacts: Email: goes to "`phone`", the profile: email']);
    expect(
      of((copy) => {
        row(copy, 'Create date').goesTo = 'none: useless';
      }),
    ).toEqual(['contacts: Create date: goes to "none: useless", the profile: none']);
    expect(of((copy) => row(copy, 'Email').aliases.pop())).toEqual([
      'contacts: Email: other names than email, e post',
    ]);
    expect(of((copy) => copy.leftOut.pop())).toEqual([
      'left out: not the tables and reasons of the profile',
    ]);
    expect(of((copy) => copy.limits.shift())).toEqual(['limit not named: ids-joined']);
  });
});

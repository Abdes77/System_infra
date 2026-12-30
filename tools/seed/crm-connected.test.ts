// The profiles of the connected platforms (`templates/crm/intake/connected/`), checked as
// `crm-profiles.test.ts` checks those of the exports where the check fits: the format and the
// template, owners, options, one label for each new field, and the README. What they plan from the
// vendors' fakes is `packages/server/test/intake/connected/profiles.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  normalizeHeader,
  type PlanObject,
  type Profile,
  type ProfileTable,
  profileSchema,
} from '../../packages/intake/src/index.ts';
import { PROFILES } from '../../templates/crm/intake/connected.ts';
import { crmProfiles, crmTargets } from './crm-exports-run.ts';
import { groupIds, profileIssues, valueKey } from './profile-issues.ts';

type RecordTable = Extract<ProfileTable, { object: PlanObject }>;

const INTAKE = new URL('../../templates/crm/intake/', import.meta.url);
const README = readFileSync(new URL('README.md', INTAKE), 'utf8');
const SOURCES = readdirSync(new URL('connected/', INTAKE))
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.slice(0, -'.json'.length))
  .sort();
const written = (source: string): unknown =>
  JSON.parse(readFileSync(new URL(`connected/${source}.json`, INTAKE), 'utf8'));
const CONNECTED = SOURCES.map((source) => ({
  source,
  profile: profileSchema.parse(written(source)),
}));

const recordTables = ({ tables }: Profile) =>
  tables.filter((table): table is RecordTable => 'object' in table);
const fieldsOf = (type: string) => crmTargets().find(({ key }) => key === type)?.fields ?? [];

function typeKeyOf({ object: { target } }: RecordTable): string {
  if (!('typeKey' in target)) throw new Error('a profile makes no new type');
  return target.typeKey;
}

/** Group id -> the value keys it fills, `sourceId` and `currency` among them. */
function usesOf({ object, override = [] }: RecordTable): Map<string, Set<string>> {
  const uses = new Map<string, Set<string>>();
  const use = (group: string, key: string) =>
    uses.set(group, (uses.get(group) ?? new Set<string>()).add(key));
  if (object.sourceId !== undefined) use(object.sourceId, 'sourceId');
  for (const { to, from, transform } of object.fields) {
    const groups = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    for (const group of groups) use(group, valueKey(to));
    if (transform.kind === 'money' && 'column' in transform.currency) {
      use(transform.currency.column, 'currency');
    }
  }
  for (const { to, by } of override) use(by, to);
  return uses;
}

// ---------- owners ----------

/** A column that names a colleague: in charge of a row, or who wrote it. */
const OWNER = /^(?:owner|user|author|assignee) id$/;

function ownerFaults(profile: Profile): string[] {
  return recordTables(profile).flatMap((table) => {
    const users = fieldsOf(typeKeyOf(table)).flatMap((f) => (f.type === 'user' ? [f.key] : []));
    const wanted = [...users, 'ownerId'].sort().join();
    const uses = usesOf(table);
    const columns = groupIds(table.recognise).flatMap((id) =>
      !OWNER.test(id) || [...(uses.get(id) ?? [])].sort().join() === wanted
        ? []
        : [`${table.id}: ${id}`],
    );
    // A colleague is found by the vendor's id, never by a name or an address.
    const byName = table.object.fields.flatMap(({ to, transform }) =>
      transform.kind === 'user' && transform.by !== 'sourceId'
        ? [`${table.id}: ${valueKey(to)}: not by id`]
        : [],
    );
    const links = table.object.fields.flatMap(({ to, transform }) =>
      transform.kind === 'reference' && transform.by !== 'sourceId'
        ? [`${table.id}: ${valueKey(to)}: not by id`]
        : [],
    );
    return [...columns, ...byName, ...links];
  });
}

// ---------- options ----------

/** The words of a stage or an industry that fill an option with another label, won and lost apart. */
function joinedWords(profile: Profile): string[] {
  return recordTables(profile).flatMap((table) =>
    table.object.fields.flatMap(({ to, transform }) => {
      const key = valueKey(to);
      if (!['stage', 'industry'].includes(key) || transform.kind !== 'choice') return [];
      // A constant is our own word, no customer's.
      const options = fieldsOf(typeKeyOf(table)).find((f) => f.key === key)?.options ?? [];
      return Object.entries(transform.map).flatMap(([word, ref]) => {
        const id = 'optionId' in ref ? ref.optionId : '';
        if (key === 'stage' && (id === 'won' || id === 'lost')) return [];
        const labels = options.find((option) => option.id === id)?.labels ?? [];
        return labels.some((label) => normalizeHeader(label) === normalizeHeader(word))
          ? []
          : [`${profile.id}: ${table.id}: ${key}: ${word}`];
      });
    }),
  );
}

// ---------- the README ----------

const REASON = /^none: (system|duplicate|private|scale|no place|open)$/;
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, text]) => text ?? '');

/** The rows of the section `## <id>`, by the `###` table above them, and its limits. */
function sectionOf(id: string) {
  const text = README.split(/^## /m).find((section) => section.startsWith(`${id}\n`));
  if (text === undefined) throw new Error(`README.md has no section ## ${id}`);
  const rows: { table: string; cells: string[] }[] = [];
  const leftOut: string[] = [];
  const limits: string[] = [];
  let table = '';
  let head = '';
  let inLimits = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('### ')) table = line.slice(4).trim();
    if (line.trim() === 'Limits:') inLimits = true;
    if (inLimits && line.startsWith('- ')) limits.push(/^- ([a-z-]+): \S/.exec(line)?.[1] ?? line);
    if (!line.startsWith('|')) {
      head = '';
      continue;
    }
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (head === '') head = cells.join(' | ').toLowerCase();
    else if (cells.every((cell) => /^-+$/.test(cell))) continue;
    else if (head === 'left out | reason') leftOut.push(cells.join(' | '));
    else if (head === 'column | aliases | goes to | from') rows.push({ table, cells });
  }
  return { rows, leftOut, limits };
}

/** The limits a connected profile shows itself; its section must name them. */
function limitsOf(profile: Profile): string[] {
  const limits = new Set(['missing-required']); // every type has a required field
  for (const { object } of recordTables(profile)) {
    for (const { transform } of object.fields) {
      if (transform.kind === 'money') limits.add('currency');
      if (transform.kind === 'reference' && transform.object !== object.source) {
        limits.add('split-parent');
      }
    }
  }
  return [...limits].sort();
}

function readmeFaults(profile: Profile): string[] {
  const { rows, leftOut, limits } = sectionOf(profile.id);
  const faults: string[] = [];
  const ids = recordTables(profile).map(({ id }) => id);
  for (const { table } of rows) if (!ids.includes(table)) faults.push(`no such table: ${table}`);
  for (const table of recordTables(profile)) {
    const uses = usesOf(table);
    const named: string[] = [];
    for (const { cells } of rows.filter((row) => row.table === table.id)) {
      const [column = '', , goesTo = '', from = ''] = cells;
      const [name = ''] = quoted(column);
      const group = normalizeHeader(name);
      const at = `${table.id}: ${name}`;
      if (named.includes(group)) faults.push(`${at}: twice`);
      named.push(group);
      const keys = [...(uses.get(group) ?? [])].sort();
      const said =
        keys.length > 0 ? quoted(goesTo).sort().join() === keys.join() : REASON.test(goesTo);
      if (!said) faults.push(`${at}: goes to "${goesTo}", the profile: ${keys.join() || 'none'}`);
      if (!/^`sources\/[\w-]+\.ts`$/.test(from)) faults.push(`${at}: from "${from}"`);
    }
    for (const id of groupIds(table.recognise)) {
      if (!named.includes(id)) faults.push(`${table.id}: ${id}: not in the README`);
    }
    for (const name of named) {
      if (!groupIds(table.recognise).includes(name)) {
        faults.push(`${table.id}: ${name}: no group of the profile`);
      }
    }
  }
  const wanted = profile.tables.flatMap((table) =>
    'leaveOut' in table && table.leaveOut ? [`\`${table.id}\` | ${table.reason}`] : [],
  );
  if (leftOut.sort().join('\n') !== wanted.sort().join('\n')) {
    faults.push('left out: not the tables and reasons of the profile');
  }
  const unnamed = limitsOf(profile).filter((key) => !limits.includes(key));
  const unknown = limits.filter((key) => !limitsOf(profile).includes(key));
  return [
    ...faults,
    ...unnamed.map((key) => `limit not named: ${key}`),
    ...unknown.map((key) => `no such limit: ${key}`),
  ];
}

// ---------- the checks ----------

it('the files are those of the four platforms, and `connected.ts` names each by its source', () => {
  expect(SOURCES).toEqual(['google_contacts', 'jobber', 'microsoft_contacts', 'pipedrive']);
  const [template, ...others] = Object.values(PROFILES);
  expect(others).toEqual([]);
  expect(template?.connected).toEqual(
    Object.fromEntries(SOURCES.map((source) => [source, written(source)])),
  );
});

describe.each(CONNECTED)('$source', ({ source, profile }) => {
  it(`static: ${source}: the format and its limits, the template and the new fields`, () => {
    expect(profile.id).toBe(`${source}-connected`);
    expect(profileIssues(profile, crmTargets())).toEqual([]);
  });

  it(`objects: ${source}: each table is known by its object and by its own columns`, () => {
    for (const { id, recognise } of profile.tables) {
      expect(recognise.fileNames, id).toEqual([normalizeHeader(id)]);
      // The id and one or two standard columns beside it.
      expect([2, 3], id).toContain(recognise.required.length);
    }
    for (const { id, object } of recordTables(profile)) {
      expect(object.source).toBe(id);
      expect(object.sourceId, id).toBeDefined();
    }
  });

  it(`owner: ${source}: colleagues and links by the vendor’s ids`, () => {
    expect(ownerFaults(profile)).toEqual([]);
  });

  it(`options: ${source}: a stage or an industry joins no words that are not equal`, () => {
    expect(joinedWords(profile)).toEqual([]);
  });

  it(`readme: ${source}: every column, every table left out and every limit`, () => {
    expect(readmeFaults(profile)).toEqual([]);
  });
});

it('labels: one key of a new field has one label in every profile of the template', () => {
  const labels = new Map<string, Set<string>>();
  const all = [...crmProfiles(), ...CONNECTED.map(({ profile }) => profile)];
  for (const table of all.flatMap(recordTables)) {
    for (const { to } of table.object.fields) {
      if (!('newField' in to)) continue;
      const { key, label } = to.newField;
      labels.set(key, (labels.get(key) ?? new Set<string>()).add(label));
    }
  }
  expect([...labels].filter(([, said]) => said.size > 1)).toEqual([]);
});

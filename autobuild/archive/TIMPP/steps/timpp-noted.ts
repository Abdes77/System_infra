// Holds the fixtures and the profiles of track TIMPP against `timpp-noted.json`, the columns the
// vendors' notes know (TIMPP-DETAILS B4 and D2). No step changes this file or the list.
//   pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures <system>...
//   pnpm exec tsx autobuild/steps/timpp-noted.ts profiles <system>...
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { normalizeHeader, type PlanField, profileSchema } from '../../packages/intake/src/index.ts';
import { EXPORTS } from '../../templates/crm/intake/fixtures/index.ts';
import * as added from '../../tools/seed/crm-new-fields.ts';

type Noted = [to: string, en: string[], sv: string[], condition?: string];
interface List {
  newFields: Record<string, Record<string, string>>;
  newReferences: Record<string, Record<string, string>>;
  systems: Record<string, Record<string, { type: string; note: string; columns: Noted[] }>>;
}
const here = dirname(fileURLToPath(import.meta.url));
const crm = join(here, '..', '..', 'templates', 'crm', 'intake');
const list: List = JSON.parse(readFileSync(join(here, 'timpp-noted.json'), 'utf8'));
const faults: string[] = [];
const notes: string[] = [];
const keysOf = (to: string) => (to.startsWith('-') ? [] : to.split('+')).sort();
/** A column of the customer's own, which no profile names. */
const isOwn = (column: object) => 'own' in column && column.own === true;
const formsOf = ([, en, sv]: Noted) => new Set([...en, ...sv].map(normalizeHeader));

const [mode, ...systems] = process.argv.slice(2);
if ((mode !== 'fixtures' && mode !== 'profiles') || systems.length === 0) {
  console.error('usage: timpp-noted.ts fixtures|profiles <system>...');
  process.exit(2);
}
for (const system of systems) {
  const tables = list.systems[system];
  if (!tables) throw new Error(`no system ${system} in timpp-noted.json`);
  if (mode === 'fixtures') fixtures(system, tables);
  else profile(system, tables);
}
if (mode === 'fixtures') {
  if (!isDeepStrictEqual(added.NEW_FIELDS, list.newFields)) faults.push('NEW_FIELDS of tools/seed/crm-new-fields.ts are not `newFields` of the list');
  const references = (added as Record<string, unknown>).NEW_REFERENCES;
  if (!isDeepStrictEqual(references, list.newReferences)) faults.push('NEW_REFERENCES of tools/seed/crm-new-fields.ts are not `newReferences` of the list');
}
for (const note of notes) console.log(`note: ${note}`);
for (const fault of faults) console.error(fault);
if (faults.length > 0) process.exit(1);
console.log(`${mode} ${systems.join(' ')}: every noted column is there`);

/** Every column that is not conditional is in an export, and fills what the list says. */
function fixtures(system: string, tables: List['systems'][string]): void {
  const exports = EXPORTS.filter(({ profile: id }) => id === system);
  if (exports.length === 0) faults.push(`${system}: no fixture export`);
  for (const { id, tables: made } of exports)
    // The columns of a vCard are the reader's, so none is the customer's own.
    if (system !== 'vcard' && !made.some(({ columns }) => columns.some(isOwn))) faults.push(`${id}: no column is marked own`);
  for (const [id, { type, columns: noted }] of Object.entries(tables)) {
    const at = `${system} ${id}`;
    const found = exports.flatMap(({ language, tables: made }) =>
      made.filter((table) => table.profileTable === id).map((table) => ({ language, table })),
    );
    if (found.length === 0) faults.push(`${at}: in no fixture export`);
    for (const { table } of found) if (table.type !== type) faults.push(`${at}: gives ${table.type}, not ${type}`);
    const headers = (language?: 'en' | 'sv') =>
      new Set(
        found
          .filter((one) => language === undefined || one.language === language)
          .flatMap(({ table }) => table.columns.map(({ header }) => normalizeHeader(header))),
      );
    const everywhere = headers();
    const swedish = headers('sv');
    for (const [, en, sv, condition] of noted) {
      if (condition) continue;
      if (en.length > 0 && !en.some((name) => everywhere.has(normalizeHeader(name)))) faults.push(`${at}: no fixture has the column ${en.join(' or ')}`);
      if (sv.length > 0 && !sv.some((name) => swedish.has(normalizeHeader(name)))) faults.push(`${at}: no Swedish fixture has the column ${sv.join(' or ')}`);
    }
    for (const { table } of found) {
      for (const column of table.columns) {
        const { header, to } = column;
        const known = noted.find((entry) => formsOf(entry).has(normalizeHeader(header)));
        if (!known) {
          if (!isOwn(column)) notes.push(`${at}: ${header} is not in the list (from memory?)`);
          continue;
        }
        if (isOwn(column)) faults.push(`${at}: ${header} is a column of the system, not the customer's own`);
        const filled = to === null ? [] : typeof to === 'string' ? [to] : [...to].sort();
        const isUnused = known[3] === 'alternative' && to === null;
        if (!isUnused && !isDeepStrictEqual(filled, keysOf(known[0]))) faults.push(`${at}: ${header} has ${filled.join('+') || 'nothing'}, the list ${known[0]}`);
      }
    }
  }
}

/** Every name is an alias, those of one column in one group, and the group fills what the list says. */
function profile(system: string, tables: List['systems'][string]): void {
  const file = join(process.env.TIMPP_PROFILES ?? join(crm, 'profiles'), `${system}.json`);
  const read = profileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  for (const [id, { type, columns: noted }] of Object.entries(tables)) {
    const at = `${system} ${id}`;
    const table = read.tables.find((one) => one.id === id);
    if (!table || !('object' in table) || !table.object) {
      faults.push(`${at}: the profile has no such table with records`);
      continue;
    }
    const { object, override = [] } = table;
    if (!('typeKey' in object.target) || object.target.typeKey !== type) faults.push(`${at}: does not become ${type}`);
    const groups = [...table.recognise.required, ...(table.recognise.optional ?? [])];
    const uses = new Map<string, Set<string>>();
    const use = (group: string, key: string) => uses.set(group, (uses.get(group) ?? new Set()).add(key));
    const keyOf = (to: PlanField['to']) => 'fieldKey' in to ? to.fieldKey : 'newField' in to ? to.newField.key : 'ownerId';
    if (object.sourceId !== undefined) use(object.sourceId, 'sourceId');
    const times = new Map<string, number>();
    for (const { to, from, transform } of object.fields) {
      const key = keyOf(to);
      times.set(key, (times.get(key) ?? 0) + 1);
      if ('column' in from) use(from.column, key);
      if ('columns' in from) for (const column of from.columns) use(column, key);
      if (transform.kind === 'money' && 'column' in transform.currency) use(transform.currency.column, 'currency');
    }
    for (const { to, by } of override) use(by, to);
    for (const entry of noted) {
      const [to, en, sv, condition] = entry;
      const holding = groups.filter((group) => group.some((alias) => formsOf(entry).has(alias)));
      const [group] = holding;
      const missing = [...formsOf(entry)].filter((form) => !group?.includes(form));
      if (group === undefined || holding.length > 1 || missing.length > 0) {
        faults.push(`${at}: ${[...en, ...sv].join(' / ')} ${holding.length > 1 ? 'is spread over groups' : `lacks the alias ${missing.join(', ')}`}`);
        continue;
      }
      const wanted = keysOf(to);
      const filled = uses.get(group[0] ?? '') ?? new Set<string>();
      const lacks = condition === 'alternative' ? [] : wanted.filter((key) => !filled.has(key));
      // A further key is right only where several fields share it: the group is one of the alternatives.
      const extra = [...filled].filter((key) => !wanted.includes(key) && (times.get(key) ?? 0) < 2);
      if (lacks.length + extra.length > 0) faults.push(`${at}: ${group[0]} fills ${[...filled].join('+') || 'nothing'}, the list says ${to}`);
    }
  }
}

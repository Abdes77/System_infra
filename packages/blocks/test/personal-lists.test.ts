// `PERSONAL_LISTS` of @erp/config (docs/design/part-47.md section 5; track TUP1S01) beside the blocks
// themselves: every standard block has an entry or a sentence why it has none, and the numbers of an
// entry are those of the block's own schema.
import { PERSONAL_LISTS, type PersonalList } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  type AnyBlockDefinition,
  createRegistry,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../src';

const registry = createRegistry();
registerStandardBlocks(registry);

/**
 * The blocks without a list a person may arrange, and why. Each array in the settings of the block
 * stands in its sentence in backticks, and nothing else does.
 */
const WITHOUT: Record<string, string> = {
  button: 'A label and a style: no list.',
  calendar:
    'Its `sources` are record types with the fields that place an entry; a source has no id.',
  chart: 'One grouping and one measure; what it draws is computed, not listed.',
  chat: 'A heading and an input hint: no list.',
  'datasource.table':
    'Its `columns` are keys of an outside data source, not ids of fields of a record type.',
  'email.document':
    'The root of an e-mail template: a record type, a subject and a preheader, no list.',
  figure: 'One computed number: no list.',
  inboxConversation: 'It names the lead alone; the messages are data, not settings.',
  inboxLeads: 'An optional heading; the leads are data, not settings.',
  meetings: 'An optional heading and an optional booking; the meetings are data, not settings.',
  module_panels:
    'Its `order` and `hidden` hold keys of panels, neither fields nor tabs; they name only what differs from the panels the modules give at run time.',
  'print.button': 'A record, a template and a text for the button: no list.',
  'print.document':
    'The root of a print template: a record type, the paper, its margins and a file name, no list.',
  'report.chart': 'One measure by one or two groupings; what it draws is computed, not listed.',
  'report.compare': 'One measure over two periods: no list.',
  'report.export': 'Its `formats` are kinds of files to offer, neither fields nor tabs.',
  // A finding for TUP2: the one list here that is of the kind the design lets a person arrange.
  'report.list':
    'Its `columns` are ids of fields, as those of a list a person may arrange, but the design was made before this block and does not name it; its `sort` is the order of the rows.',
  'report.params':
    'Its `items` are inputs that set variables of the page; they have no id and are neither fields nor tabs.',
  'report.pivot':
    'One measure by a grouping for the rows and one for the columns; what it draws is computed, not listed.',
  'report.table':
    'Its `measures` and `calculated` are computed columns with keys of their own, not ids of fields.',
  settings:
    'Its `keys` are names of settings of a module, neither fields nor tabs; which are shown is the page’s.',
  text: 'One text for each language: no list.',
  timeline:
    'Its `related` are sources of records and its `add` are buttons, neither fields nor tabs, and both without an id; the entries are data, not settings.',
};

const uuid = (n: number) => `0190a2c4-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const typeId = uuid(0);
/** `count` ids that no other `from` gives; the ids of a tab are names of slots. */
const some = (count: number, from = 1) => Array.from({ length: count }, (_, i) => uuid(from + i));

/** Valid settings of each block but for its list, which holds `groups`. */
const WITH: Record<string, (groups: string[][]) => unknown> = {
  list: (groups) => ({ typeId, columns: groups.flat().map((field) => ({ field })) }),
  detail: (groups) => ({
    typeId,
    recordId: { var: 'page.id' },
    sections: groups.map((fields) => ({ title: { en: 'Section' }, fields })),
  }),
  form: (groups) => ({ typeId, mode: 'create', sections: groups.map((fields) => ({ fields })) }),
  board: (groups) => ({
    typeId,
    columnFieldId: uuid(0xa1),
    titleFieldId: uuid(0xa2),
    cardFieldIds: groups.flat(),
  }),
  tabs: (groups) => ({
    tabs: groups.flat().map((id) => ({ id, label: { en: 'Tab' } })),
    variable: 'tab',
  }),
};

const five = Object.entries(PERSONAL_LISTS).map(([type, list]) => {
  const def = registry.get(type) as AnyBlockDefinition;
  const idsOf = (count: number, from = 1) =>
    type === 'tabs' ? some(count, from).map((id) => `t${id}`) : some(count, from);
  const settings = (groups: string[][]) => (WITH[type] as (g: string[][]) => unknown)(groups);
  return { type, list, def, idsOf, settings };
});

/** `count` ids in as few groups as hold them. */
function filled(
  count: number,
  { groupMax }: PersonalList,
  idsOf: (n: number, from: number) => string[],
) {
  const groups: string[][] = [];
  for (let at = 0; at < count; at += groupMax) {
    groups.push(idsOf(Math.min(groupMax, count - at), at + 1));
  }
  return groups;
}

type Schema = Record<string, unknown>;

/** The names of the members of a JSON schema that are arrays, at any depth. */
function arraysOf(schema: Schema, name = '', found = new Set<string>()): Set<string> {
  if (schema.type === 'array') found.add(name);
  for (const [member, sub] of Object.entries((schema.properties ?? {}) as Record<string, Schema>)) {
    arraysOf(sub, member, found);
  }
  for (const key of ['items', 'prefixItems', 'additionalProperties', 'anyOf', 'oneOf', 'allOf']) {
    for (const sub of [schema[key]].flat()) {
      if (sub !== null && typeof sub === 'object') arraysOf(sub as Schema, name, found);
    }
  }
  return found;
}

describe('PERSONAL_LISTS and the standard blocks', () => {
  it('registry 1: every standard block has an entry or a sentence why it has none', () => {
    const types = registry.list().map((def) => def.type);
    const known = [...Object.keys(PERSONAL_LISTS), ...Object.keys(WITHOUT)];
    // Equal as sorted lists: none is missing, none is gone, none stands in both.
    expect(known.sort()).toEqual([...types].sort());
    for (const [type, why] of Object.entries(WITHOUT)) expect(why, type).toMatch(/^[A-Z].{10,}\.$/);
  });

  it('registry 2: the least and the largest numbers are those of the schema of the block', () => {
    expect(five.map((f) => f.type).sort()).toEqual(Object.keys(WITH).sort());
    for (const { type, list, def, idsOf, settings } of five) {
      const takes = (groups: string[][]) => def.settings.safeParse(settings(groups)).success;
      const count = (n: number) => filled(n, list, idsOf);
      expect(takes(count(list.min)), `${type}: ${list.min}`).toBe(true);
      expect(takes(count(list.max)), `${type}: ${list.max}`).toBe(true);
      expect(takes(count(list.max + 1)), `${type}: ${list.max + 1}`).toBe(false);
      if (list.min > 0) expect(takes(count(list.min - 1)), `${type}: ${list.min - 1}`).toBe(false);
      expect(list.read(settings(count(list.max)))?.flat()).toEqual(idsOf(list.max));

      expect(takes([idsOf(list.groupMax)]), `${type}: a group of ${list.groupMax}`).toBe(true);
      expect(takes([idsOf(list.groupMax + 1)]), `${type}: ${list.groupMax + 1}`).toBe(false);
      if (list.list === 'fields') {
        expect(takes([idsOf(1), idsOf(list.groupMax + 1, 2)]), `${type}: 2nd section`).toBe(false);
        expect(takes([idsOf(1), []]), `${type}: an empty section`).toBe(false);
      } else expect(list.groupMax).toBe(list.max);
    }
    // The schema of a list takes no column where a saved view stands; then there is no list to arrange.
    const viewed = { typeId, viewId: uuid(0xb1) };
    expect(registry.get('list')?.settings.safeParse(viewed).success).toBe(true);
    expect(PERSONAL_LISTS.list?.read(viewed)).toBeNull();
  });

  it('registry 3: what put makes passes the schema of the block', () => {
    for (const { type, list, def, idsOf, settings } of five) {
      const passes = (from: unknown, groups: string[][], what: string) => {
        const made = list.put(from, groups);
        const parsed = def.settings.safeParse(made);
        expect(parsed.error?.issues, `${type}: ${what}`).toBeUndefined();
        const left = groups.filter((ids) => ids.length > 0);
        expect(list.read(made), `${type}: ${what}`).toEqual(left.length > 0 ? left : null);
      };
      const full = settings(filled(list.max, list, idsOf));
      const groups = list.read(full) as string[][];
      const reversed = groups.map((ids) => [...ids].reverse());
      passes(full, reversed, 'reversed');
      const least = groups.map((ids, i) => (i === groups.length - 1 ? ids.slice(0, list.min) : []));
      passes(full, least, 'cut to the least');
      if (list.own) {
        const own = uuid(0xffff);
        const withOwn = groups.map((ids, i) => (i === 0 ? [own, ...ids.slice(1)] : ids));
        passes(full, withOwn, 'an own field');
      }
    }
  });

  it('registry 4: no array in the settings of a block without a list is overlooked', () => {
    // The search finds the list of each of the five, so it would find one elsewhere.
    for (const { type, list, def } of five) {
      expect([...arraysOf(settingsJsonSchema(def))], type).toContain(list.list);
    }
    for (const [type, why] of Object.entries(WITHOUT)) {
      const schema = settingsJsonSchema(registry.get(type) as AnyBlockDefinition);
      // The search follows no reference, so there may be none.
      expect(JSON.stringify(schema), type).not.toContain('"$ref"');
      const named = [...why.matchAll(/`([^`]+)`/g)].map(([, name]) => name);
      expect(named.sort(), type).toEqual([...arraysOf(schema)].sort());
    }
  });
});

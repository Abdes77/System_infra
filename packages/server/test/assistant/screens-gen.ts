// Screens made from a seed, and the judge of what `checkScreen` and `trimScreen` make of them. The
// generator mixes valid parts with planted ones and says itself what it planted. The judge knows
// that list, the tables `SEEN` and `READABLE` written by hand and the JSON of the results; the
// functions it judges are its argument, so a wrong one can be given to it (`the judge notices`).
import type { ScreenBlockType, ScreenDoc, ScreenDraftNode } from '@erp/api-contract/screen';
import type { ExprNode, Literal } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import { canon, deepFreeze, hashOf, Rng } from '../../../config/test/gen.ts';
import { SCREEN_REFS } from '../../src/assistant/screen-refs.ts';
import { SCREEN_OLDER_VERSIONS } from '../../src/assistant/screen-versions.ts';
import type { checkScreen, ScreenContext, trimScreen } from '../../src/assistant/screens.ts';
import {
  BIKE,
  contextOf,
  JOB,
  OPTION,
  PART,
  READABLE,
  RECORD,
  RIDER,
  SEEN,
  TYPE,
  VIEW,
  versionOf,
  WORLD_FEATURES,
  WORLD_ROLES,
  type WorldRole,
} from './screens-support.ts';

type Settings = Record<string, unknown>;
interface Node extends Omit<ScreenDraftNode, 'settings' | 'children' | 'slots'> {
  settings: Settings;
  children?: Node[];
  slots?: Record<string, Node[]>;
}

/** The places a marker is planted in that a screen accepts; as `variable name` it never does. */
export const MARKER_PLACES = [
  'title',
  'figure label',
  'chart label',
  'calendar label',
  'language key',
  'section title',
  'tab label',
  'tab id',
  'tab variable',
  'text',
  'filter text',
  'filter number',
  'filter money',
  'filter choice',
  'filter user',
] as const;
type MarkerPlace = (typeof MARKER_PLACES)[number] | 'variable name';

/** Every setting that refers to a record type or to something of it: `list sort[].field`. */
export const REFERENCE_PATHS = Object.entries(SCREEN_REFS).flatMap(([type, refs]) =>
  Object.entries(refs)
    .filter(([, ref]) => ['type', 'field', 'filter', 'record'].includes(ref.is))
    .map(([path]) => `${type} ${path}`),
);

/** Every version a screen may hold of a block that has an older one: `list 1`, `list 2`. */
export const BLOCK_VERSIONS = Object.entries(SCREEN_OLDER_VERSIONS).flatMap(([type, older]) =>
  [...older, versionOf(type)].map((v) => `${type} ${v}`),
);

export interface GeneratedScreen {
  seed: number;
  number: number;
  role: WorldRole;
  features: string[];
  input: ScreenDoc;
  planted: {
    /** Ids of types and fields in the screen that this role may not see, or that never existed. */
    hidden: string[];
    /** Ids of records in the screen that this role does not read, or that never existed. */
    records: string[];
    /** The reference paths something of `hidden` or `records` was put into, where it is judged. */
    paths: string[];
    markers: { place: MarkerPlace; value: string | number }[];
    /** A block off the list, with its feature off, of another version, or with a page variable or a view. */
    refused: boolean;
  };
  /** The blocks nothing was planted in, by `signature`, which the cut without and with `dropText` has. */
  stays: { plain: string[]; bare: string[] };
}

// ---------- the world, as the generator uses it ----------

const FIELDS_OF: Record<string, readonly string[]> = {
  [TYPE.job]: Object.values(JOB),
  [TYPE.bike]: Object.values(BIKE),
  [TYPE.rider]: Object.values(RIDER),
  [TYPE.part]: Object.values(PART),
};
export const WORLD_IDS = [...Object.keys(FIELDS_OF), ...Object.values(FIELDS_OF).flat()];
const FIELD = new Map(
  contextOf('full').schema.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)),
);
const seenBy = (role: WorldRole): ReadonlySet<string> =>
  new Set([...Object.keys(SEEN[role]), ...Object.values(SEEN[role]).flat()]);
const readBy = (role: WorldRole): ReadonlySet<string> =>
  new Set(Object.values(READABLE[role]).flat());

const UNIT_BLOCKS = ['figure', 'chart', 'list', 'board', 'calendar', 'detail'] as const;
type UnitBlock = (typeof UNIT_BLOCKS)[number];
const isUnit = (type: string): type is UnitBlock => UNIT_BLOCKS.includes(type as UnitBlock);

const DATE = '2026-03-02';
const TIME = '2026-03-02T08:00:00.000Z';
const ofTypes = (fields: readonly string[], ...types: FieldTypeKey[]) =>
  fields.filter((id) => types.includes(FIELD.get(id)?.type as FieldTypeKey));

/** `count` different entries of a list. */
function some<T>(rng: Rng, list: readonly T[], count: number): T[] {
  const left = [...list];
  return Array.from({ length: Math.min(count, left.length) }, () =>
    left.splice(rng.int(left.length), 1),
  ).flat();
}

// ---------- valid parts ----------

/** A record type with the fields and the records a unit of it may name. */
interface View {
  typeId: string;
  fields: readonly string[];
  records: Record<string, readonly string[]>;
}

/** A comparison whose literals are all of the kinds a shared screen may keep. */
function comparison(rng: Rng, { typeId, fields, records }: View): ExprNode {
  const own = records[typeId] ?? [];
  const makes: (() => ExprNode)[] = [
    () => ({ op: 'lt', left: { field: 'createdAt' }, right: { value: TIME } }),
    () => ({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } }),
  ];
  if (own.length > 0) {
    makes.push(() => ({ op: 'ne', left: { field: 'id' }, right: { value: rng.pick(own) } }));
  }
  for (const field of fields) {
    const { type, options = [], targetTypeId = '' } = FIELD.get(field) ?? { type: 'text' };
    const left = { field };
    const values = (ids: readonly string[]) => some(rng, ids, 2).map((value) => ({ value }));
    const optionIds = options.map((o) => o.id);
    const targets = records[targetTypeId] ?? [];
    makes.push(() => ({ op: 'not', arg: { op: 'empty', arg: left } }));
    if (type === 'boolean') {
      makes.push(() => ({ op: 'eq', left: { value: rng.chance(0.5) }, right: left }));
    }
    if (type === 'date') {
      makes.push(() => ({ op: 'gte', left, right: { value: DATE } }));
      makes.push(() => ({ op: 'lte', left, right: { var: 'today' } }));
    }
    if (type === 'dateTime') makes.push(() => ({ op: 'gt', left, right: { var: 'now' } }));
    if (type === 'user') makes.push(() => ({ op: 'eq', left, right: { var: 'user.id' } }));
    if (type === 'choice') makes.push(() => ({ op: 'in', left, right: values(optionIds) }));
    if (type === 'multiChoice') {
      makes.push(() => ({ op: 'hasAny', left, right: values(optionIds) }));
    }
    if (type === 'reference' && targets.length > 0) {
      makes.push(() => ({ op: 'eq', left, right: { value: rng.pick(targets) } }));
    }
    if (type === 'multiReference' && targets.length > 0) {
      makes.push(() => ({ op: 'hasAll', left, right: values(targets) }));
    }
  }
  return rng.pick(makes)();
}

/** `node` at some depth of a filter, among valid comparisons. */
function filterWith(rng: Rng, view: View, node: ExprNode): { v: 1; root: ExprNode } {
  let root = node;
  for (let depth = rng.int(3); depth > 0; depth--) {
    if (rng.chance(0.4)) root = { op: 'not', arg: root };
    else {
      const args = rng.chance(0.5) ? [comparison(rng, view), root] : [root, comparison(rng, view)];
      root = { op: rng.chance(0.5) ? 'and' : 'or', args };
    }
  }
  return { v: 1, root };
}

/** The settings of a block over one type (a calendar: of up to three entries of it). */
function unitSettings(rng: Rng, type: UnitBlock, view: View, caption: string): Settings | null {
  const { typeId, fields, records } = view;
  const maybe = (name: string, make: () => unknown) => (rng.chance(0.5) ? { [name]: make() } : {});
  const filter = () =>
    rng.chance(0.35) ? { filter: filterWith(rng, view, comparison(rng, view)) } : {};
  const label = () => maybe('label', () => ({ en: caption }));
  const numbers = [...ofTypes(fields, 'number', 'money'), 'version'];
  const measure = () =>
    rng.chance(0.5) ? { fn: 'count' } : { fn: rng.pick(['sum', 'avg']), field: rng.pick(numbers) };
  const choices = ofTypes(fields, 'choice');
  const columns = [...fields, 'id', 'createdAt', 'ownerId'];

  switch (type) {
    case 'figure':
      return { typeId, measure: measure(), ...filter(), ...label() };
    case 'chart': {
      const groupBy = rng.chance(0.5)
        ? { field: 'createdAt', period: rng.pick(['week', 'month']) }
        : { field: rng.pick([...ofTypes(fields, 'choice', 'reference', 'user'), 'ownerId']) };
      return { typeId, groupBy, measure: measure(), ...filter(), ...label() };
    }
    case 'list': {
      const sortable = [...ofTypes(fields, 'text', 'number', 'date', 'choice'), 'createdAt'];
      return {
        typeId,
        columns: some(rng, columns, 1 + rng.int(5)).map((field) => ({
          field,
          ...maybe('total', () => 'count'),
        })),
        ...filter(),
        ...maybe('sort', () =>
          some(rng, sortable, 1 + rng.int(2)).map((field) => ({
            field,
            dir: rng.pick(['asc', 'desc']),
          })),
        ),
        pageSize: 1 + rng.int(200),
      };
    }
    case 'board': {
      const money = ofTypes(fields, 'money');
      if (choices.length === 0) return null;
      return {
        typeId,
        columnFieldId: rng.pick(choices),
        titleFieldId: rng.pick(ofTypes(fields, 'text')),
        ...maybe('cardFieldIds', () => some(rng, fields, rng.int(4))),
        ...filter(),
        ...(money.length > 0 ? maybe('sumFieldId', () => rng.pick(money)) : {}),
      };
    }
    case 'calendar': {
      const dates = ofTypes(fields, 'date', 'dateTime');
      if (dates.length === 0) return null;
      const sources = Array.from({ length: 1 + rng.int(3) }, () => ({
        typeId,
        startFieldId: rng.pick(dates),
        ...maybe('endFieldId', () => rng.pick(dates)),
        ...maybe('titleFieldId', () => rng.pick(columns)),
        ...(choices.length > 0 ? maybe('colorFieldId', () => rng.pick(choices)) : {}),
        ...filter(),
      }));
      return { sources, view: rng.pick(['month', 'week', 'agenda']), ...label() };
    }
    case 'detail': {
      const shown = some(rng, columns, 2 + rng.int(4));
      const half = 1 + rng.int(shown.length - 1);
      const sections = [shown.slice(0, half), shown.slice(half)].map((part) => ({
        fields: part,
        ...maybe('title', () => ({ en: caption })),
      }));
      const own = records[typeId] ?? [];
      return own.length > 0 ? { typeId, recordId: { value: rng.pick(own) }, sections } : null;
    }
  }
}

// ---------- one screen ----------

/** What was done to a node, as far as its settings do not tell it. */
interface Mark {
  /** Refused as a whole; with `lost` nothing below it can stay either. */
  refused?: boolean;
  lost?: boolean;
  /** A literal in a filter that a shared screen may not keep. */
  free?: boolean;
}

function generateOne(rng: Rng, seed: number, number: number): GeneratedScreen {
  const role = WORLD_ROLES[number % WORLD_ROLES.length] as WorldRole;
  const seen = seenBy(role);
  const marks = new Map<Node, Mark>();
  const nodes: Node[] = [];
  const unknown: string[] = [];
  const unknownRecords: string[] = [];
  const paths = new Map<Node, string>();
  const markers: GeneratedScreen['planted']['markers'] = [];
  /** Another number for each marker of a screen, all of one length: none is a part of another. */
  const nextMark = () => number * 10 + marked++;
  let marked = 0;
  let named = 0;
  const caption = () => `Bicycles ${++named}`;
  const markOf = (node: Node): Mark => {
    const mark = marks.get(node) ?? {};
    marks.set(node, mark);
    return mark;
  };

  const views: View[] = Object.entries(SEEN[role]).map(([typeId, fields]) => ({
    typeId,
    fields,
    records: READABLE[role],
  }));
  /** The types this role may not see, as the role that sees everything would use them. */
  const hiddenViews: View[] = Object.entries(SEEN.full)
    .filter(([typeId]) => !(typeId in SEEN[role]))
    .map(([typeId, fields]) => ({ typeId, fields, records: READABLE.full }));
  const viewOf = (settings: Settings): View | undefined =>
    views.find((v) => v.typeId === settings.typeId);

  // ---------- the tree ----------

  /** Gives a node the settings of a block over one of `from`; a figure can be made of any type. */
  const setUnit = (node: Node, wanted: UnitBlock, from: readonly View[]) => {
    const order = some(rng, from, from.length);
    for (const type of [wanted, 'figure'] as const) {
      for (const view of order) {
        const settings = unitSettings(rng, type, view, caption());
        if (!settings) continue;
        // Of today or of an older version the check still reads.
        const v = rng.pick([versionOf(type), ...(SCREEN_OLDER_VERSIONS[type] ?? [])]);
        return Object.assign(node, { type, v, settings });
      }
    }
  };

  // Up to 12 blocks, small screens more often than large ones.
  let budget = 1 + Math.min(rng.int(12), rng.int(12));
  const make = (depth: number): Node => {
    budget--;
    const node: Node = { id: rng.id(), type: 'text', v: 1, settings: {} };
    nodes.push(node);
    const holds = budget > 0 && depth < 4 && rng.chance(depth === 1 ? 0.95 : 0.6);
    const units = views.length > 0 ? UNIT_BLOCKS : [];
    const type = rng.pick<ScreenBlockType>(
      holds
        ? views.length > 0
          ? ['figure', 'text', 'tabs']
          : ['text', 'tabs']
        : [...units, ...units, 'text', 'tabs'],
    );
    if (isUnit(type)) setUnit(node, type, views);
    else if (type === 'text') node.settings = { text: { en: caption() } };
    else {
      const names = ['first', 'second', 'tab1'].slice(0, 1 + rng.int(3));
      node.type = 'tabs';
      node.settings = {
        tabs: names.map((id) => ({ id, label: { en: caption() } })),
        variable: 'tab',
      };
      const slots: Record<string, Node[]> = {};
      for (const name of names) {
        // A tab without a slot, and one with an empty slot, are both empty from the start.
        if (rng.chance(0.1)) continue;
        slots[name] = [];
        while (budget > 0 && depth < 4 && slots[name].length < 3 && rng.chance(0.75)) {
          slots[name].push(make(depth + 1));
        }
      }
      if (Object.keys(slots).length > 0) node.slots = slots;
    }
    if (holds && node.type !== 'tabs') {
      node.children = [];
      do node.children.push(make(depth + 1));
      while (budget > 0 && node.children.length < 5 && rng.chance(0.8));
    }
    return node;
  };
  const root = make(1);

  // ---------- what is planted ----------

  /** The object of a unit block that holds the `typeId`: one of the entries of a calendar. */
  const unitOf = (node: Node): Settings =>
    node.type === 'calendar' ? rng.pick(node.settings.sources as Settings[]) : node.settings;

  const plantHidden = (node: Node) => {
    // Each path as often as any other: a node without children becomes the block it is of.
    const places = REFERENCE_PATHS.filter(
      (p) => p !== 'detail recordId.value' && (!node.children || p.startsWith(`${node.type} `)),
    );
    const [type, path] = rng.pick(places).split(' ') as [UnitBlock, string];
    if (type !== node.type) setUnit(node, type, views);
    if (type !== node.type) return;
    const at = unitOf(node);
    const typeId = at.typeId as string;
    const own = (FIELDS_OF[typeId] ?? []).filter((id) => !seen.has(id));
    const others = Object.values(FIELDS_OF)
      .flat()
      .filter((id) => !seen.has(id));
    let id: string;
    if (path.endsWith('typeId')) {
      id = hiddenViews.length > 0 ? rng.pick(hiddenViews).typeId : rng.id();
      at.typeId = id;
    } else {
      const known = own.length > 0 ? own : others;
      id = known.length > 0 ? rng.pick(known) : rng.id();
      if (JSON.stringify(at).includes(id)) return;
      const insert = (list: unknown[], entry: unknown, max: number) => {
        if (list.length < max) list.splice(rng.int(list.length + 1), 0, entry);
        else list[rng.int(max)] = entry;
      };
      const name = path.replace('sources[].', '');
      if (name === 'filter') at.filter = hiddenFilter(id, at);
      else if (name === 'columns[].field') {
        insert(
          at.columns as unknown[],
          { field: id, ...(rng.chance(0.3) && { total: 'sum' }) },
          30,
        );
      } else if (name === 'sort[].field') {
        at.sort ??= [];
        insert(at.sort as unknown[], { field: id, dir: 'asc' }, 3);
      } else if (name === 'cardFieldIds[]') {
        at.cardFieldIds ??= [];
        insert(at.cardFieldIds as unknown[], id, 3);
      } else if (name === 'sections[].fields[]') {
        const section = rng.pick(at.sections as { fields: string[] }[]);
        if (rng.chance(0.2)) section.fields = [id];
        else insert(section.fields, id, 60);
      } else if (name === 'measure.field') {
        at.measure = { fn: rng.pick(['count', 'sum', 'avg']), field: id };
      } else if (name === 'groupBy.field') (at.groupBy as Settings).field = id;
      else at[name] = id;
    }
    if (!WORLD_IDS.includes(id)) unknown.push(id);
    else paths.set(node, `${node.type} ${path}`);
  };
  /** A filter that names the field `id` in one of the places a field may stand. */
  const hiddenFilter = (id: string, unit: Settings) => {
    const field = { field: id };
    const created = { field: 'createdAt' };
    const eq: ExprNode = { op: 'eq', left: field, right: { value: DATE } };
    const node = rng.pick<ExprNode>([
      eq,
      { op: 'empty', arg: field },
      { op: 'not', arg: { op: 'or', args: [{ op: 'and', args: [eq] }] } },
      { op: 'not', arg: eq },
      { op: 'eq', left: { value: true }, right: field },
      { op: 'gt', left: created, right: field },
      { op: 'in', left: created, right: [{ value: TIME }, field] },
    ]);
    const view = viewOf(unit) ?? { typeId: '', fields: [], records: {} };
    return filterWith(rng, view, node);
  };

  const plantRecord = (node: Node) => {
    const at = unitOf(node);
    const view = viewOf(at);
    if (!view) return;
    const notRead = (typeId: string) => {
      const pool = (READABLE.full[typeId] ?? []).filter((id) => !readBy(role).has(id));
      if (pool.length > 0 && rng.chance(0.7)) return rng.pick(pool);
      const id = rng.id();
      unknownRecords.push(id);
      return id;
    };
    if (node.type === 'detail') {
      at.recordId = { value: notRead(view.typeId) };
      paths.set(node, 'detail recordId.value');
      return;
    }
    const field = rng.pick(['id', ...ofTypes(view.fields, 'reference', 'multiReference')]);
    const value = notRead(FIELD.get(field)?.targetTypeId ?? view.typeId);
    const many = FIELD.get(field)?.type === 'multiReference';
    const names: ExprNode = many
      ? { op: 'hasAny', left: { field }, right: [{ value }] }
      : rng.pick<ExprNode>([
          { op: 'eq', left: { field }, right: { value } },
          { op: 'ne', left: { value }, right: { field } },
          { op: 'in', left: { field }, right: [{ var: 'user.id' }, { value }] },
        ]);
    at.filter = filterWith(rng, view, names);
  };

  const plantRefused = (node: Node) => {
    const mark = markOf(node);
    if (rng.chance(0.5)) {
      node.type = rng.pick(['form', 'button', 'chat', 'invented']);
      mark.lost = true;
    } else if (node.type === 'tabs') return;
    else if (!(node.type in SCREEN_OLDER_VERSIONS) || rng.chance(0.5))
      node.v = versionOf(node.type) + 1;
    else node.settings.viewId = rng.pick([...Object.values(VIEW), rng.id()]);
    mark.refused = true;
  };
  const plantVariable = (node: Node) => {
    const at = unitOf(node);
    const name = `page.ZQ${nextMark()}` as const;
    if (node.type === 'detail') at.recordId = { var: name };
    else {
      at.filter = { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { var: name } } };
    }
    markOf(node).refused = true;
    markers.push({ place: 'variable name', value: name });
  };

  /** Puts a marker into one of the places a node has for it. */
  const plantMarker = (node: Node) => {
    const { type, settings } = node;
    const n = nextMark();
    const word = `ZQ${n}`;
    const digits = 7_710_000 + n;
    const text = (place: MarkerPlace, holder: Settings, key: string) => () => {
      const isKey = rng.chance(0.2);
      holder[key] = isKey ? { [`en-${word}`]: 'a' } : { en: 'a', nl: `b ${word}` };
      markers.push({ place: isKey ? 'language key' : place, value: isKey ? `en-${word}` : word });
    };
    const captions: (() => void)[] = [];
    if (type === 'figure' || type === 'chart' || type === 'calendar') {
      captions.push(text(`${type} label`, settings, 'label'));
    }
    if (type === 'detail') {
      captions.push(text('section title', rng.pick(settings.sections as Settings[]), 'title'));
    }
    if (type === 'text') captions.push(text('text', settings, 'text'));
    if (type === 'tabs') {
      const tab = rng.pick(settings.tabs as { id: string }[]);
      captions.push(text('tab label', tab as unknown as Settings, 'label'));
      captions.push(() => {
        const old = tab.id;
        tab.id = `t${word}`;
        if (node.slots?.[old]) {
          node.slots = Object.fromEntries(
            Object.entries(node.slots).map(([k, v]) => [k === old ? tab.id : k, v]),
          );
        }
        markers.push({ place: 'tab id', value: tab.id });
      });
      captions.push(() => {
        settings.variable = `t${word}`;
        markers.push({ place: 'tab variable', value: `t${word}` });
      });
    }
    const at = isUnit(type) ? unitOf(node) : {};
    const view = viewOf(at);
    const literals: (() => void)[] = [];
    // A detail has no filter.
    if (view && type !== 'detail') {
      const literal = (
        place: MarkerPlace,
        field: string | undefined,
        value: Exclude<Literal, boolean>,
      ) => {
        if (field === undefined) return;
        const root: ExprNode = { op: 'eq', left: { field }, right: { value } };
        literals.push(() => {
          at.filter = filterWith(rng, view, root);
          markers.push({ place, value: typeof value === 'object' ? value.amount : value });
          markOf(node).free = true;
        });
      };
      literal('filter text', ofTypes(view.fields, 'text')[0], word);
      literal('filter number', ofTypes(view.fields, 'number')[0] ?? 'version', digits);
      literal('filter money', ofTypes(view.fields, 'money')[0], {
        amount: digits,
        currency: 'EUR',
      });
      literal('filter choice', ofTypes(view.fields, 'choice')[0], word);
      literal('filter user', rng.pick(['ownerId', 'updatedBy']), rng.id());
    }
    const groups = [captions, literals].filter((makes) => makes.length > 0);
    rng.pick(rng.pick(groups))();
  };

  const mode = rng.next();
  const planted = mode < 0.28 ? 'nothing' : mode < 0.5 ? 'accepted' : 'anything';
  let title = `Screen ${number}`;
  if (planted !== 'nothing' && rng.chance(0.3)) {
    title = `Screen ZQ${nextMark()}`;
    markers.push({ place: 'title', value: title.slice(7) });
  }
  if (planted === 'accepted' && rng.chance(0.4)) {
    const units = nodes.filter((n) => isUnit(n.type));
    if (units.length > 0) plantRecord(rng.pick(units));
  }
  if (planted === 'accepted' || (planted === 'anything' && rng.chance(0.4))) {
    for (const node of some(rng, nodes, 1 + rng.int(4))) plantMarker(node);
  }
  let features: string[] = [...WORLD_FEATURES];
  if (planted === 'anything') {
    for (const node of some(rng, nodes, 1 + rng.int(5))) {
      const kind = rng.next();
      const isContainer = node.type === 'tabs' || (node.type === 'text' && node.children);
      if (isContainer && (node.type === 'tabs' || hiddenViews.length === 0)) {
        // Seldom: what stands below a block that goes whole proves nothing.
        if (rng.chance(0.2)) plantRefused(node);
      } else if (hiddenViews.length > 0 && (isContainer || views.length === 0 || kind < 0.15)) {
        // A whole block of a type the role may not see.
        setUnit(node, node.children ? 'figure' : rng.pick(UNIT_BLOCKS), hiddenViews);
        const type = node.type === 'calendar' ? 'sources[].typeId' : 'typeId';
        paths.set(node, `${node.type} ${type}`);
      } else if (kind < 0.8) plantHidden(node);
      else if (kind < 0.9) plantRecord(node);
      else if (kind < 0.95) plantRefused(node);
      else plantVariable(node);
    }
    if (rng.chance(0.1)) {
      features = features.filter((f) => f !== 'calendar.view');
      for (const node of nodes) if (node.type === 'calendar') markOf(node).refused = true;
    }
  }

  // ---------- what there is, told from the finished document ----------

  const input = { format: 1, title, root } as unknown as ScreenDoc;
  const json = JSON.stringify(input);
  const hidden = [...WORLD_IDS.filter((id) => !seen.has(id)), ...unknown].filter((id) =>
    json.includes(id),
  );
  const records = [
    ...Object.values(RECORD).filter((id) => !readBy(role).has(id)),
    ...unknownRecords,
  ].filter((id) => json.includes(id));
  const left = markers.filter(({ value }) =>
    json.includes(typeof value === 'number' ? `:${value}` : value),
  );

  /** The nodes judged by what is in them: not refused themselves, nor below one that is lost. */
  const reached = (node: Node): Node[] => {
    const mark = marks.get(node) ?? {};
    if (mark.lost) return [];
    const below = [node.children ?? [], ...Object.values(node.slots ?? {})].flat();
    return [...(mark.refused ? [] : [node]), ...below.flatMap(reached)];
  };
  /** The signatures of what stays of a node and below it. */
  const staysOf = (node: Node, bare: boolean): string[] => {
    const mark = marks.get(node) ?? {};
    if (mark.lost) return [];
    const lists = Object.values(node.slots ?? {});
    const below = [node.children ?? [], ...lists].flat().flatMap((n) => staysOf(n, bare));
    if (node.type === 'tabs') {
      const wasEmpty = (node.settings.tabs as { id: string }[]).some(
        (tab) => (node.slots?.[tab.id] ?? []).length === 0,
      );
      return wasEmpty || below.length > 0 ? [...below, 'tabs'] : below;
    }
    const own = JSON.stringify(node.settings);
    const goes =
      mark.refused ||
      [...hidden, ...records].some((id) => own.includes(id)) ||
      (bare && (mark.free || node.type === 'text'));
    return goes ? below : [...below, signature(node, bare)];
  };
  return deepFreeze({
    seed,
    number,
    role,
    features,
    input,
    planted: {
      hidden,
      records,
      paths: reached(root).flatMap((node) => paths.get(node) ?? []),
      markers: left,
      refused: [...marks.values()].some((mark) => mark.refused),
    },
    stays: { plain: staysOf(root, false), bare: staysOf(root, true) },
  });
}

/** The screens `from` to `from + count - 1` of a seed: the same whichever part is made. */
export const generateScreens = (seed: number, from: number, count: number): GeneratedScreen[] =>
  Array.from({ length: count }, (_, i) =>
    generateOne(new Rng(hashOf(`screen ${seed} ${from + i}`)), seed, from + i),
  );

// ---------- the judge ----------

/** The functions that are judged. */
export interface Judged {
  check: typeof checkScreen;
  trim: typeof trimScreen;
}
export interface Verdict {
  screens: number;
  roles: Set<WorldRole>;
  leaks: number;
  differences: number;
  hiddenSorts: number;
  freeTexts: number;
  /** Blocks nothing was planted in that a cut result does not have, and other needless cuts. */
  missing: number;
  /** Screens `checkScreen` accepts. */
  accepted: number;
  /** Screens with nothing planted that came back whole with `removed: 0`. */
  clean: number;
  /** How often something hidden was planted, by reference path. */
  paths: Map<string, number>;
  /**
   * The screens `checkScreen` accepts, by the place of a marker in them; for `variable name`, which
   * it never accepts, every screen that has one.
   */
  places: Map<string, number>;
  /** The blocks of the screens `checkScreen` accepts, by type and version. */
  versions: Map<string, number>;
  /** What is wrong, each with the seed and the number of its screen. */
  failures: string[];
}

export type AnyNode = Pick<Node, 'type' | 'v' | 'settings' | 'children' | 'slots'>;
export function nodesOf(node: AnyNode): AnyNode[] {
  return [node, ...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()].flatMap(
    (n, i) => (i === 0 ? [n] : nodesOf(n)),
  );
}
export const rootOf = (screen: ScreenDoc) => screen.root as unknown as AnyNode;

/** A block without what a cut may change of it though nothing in it was planted. */
export function signature({ type, v, settings }: AnyNode, bare: boolean): string {
  if (type === 'tabs') return 'tabs';
  if (!bare) return canon({ type, v, settings });
  const { label: _, ...rest } = settings;
  if (Array.isArray(rest.sections)) {
    rest.sections = rest.sections.map(({ title: _title, ...section }) => section);
  }
  return canon({ type, v, settings: rest });
}

/** A screen without the ids that are made: of its nodes, of its tabs with their slots, variables. */
export function withoutMade(screen: ScreenDoc | null): string {
  const plain = ({ type, settings, children, slots }: AnyNode): unknown => {
    const tabs = (type === 'tabs' ? settings.tabs : []) as Settings[];
    return {
      type,
      settings:
        type === 'tabs'
          ? { ...settings, variable: '', tabs: tabs.map((tab) => ({ ...tab, id: '' })) }
          : settings,
      children: children?.map(plain),
      slots: slots && tabs.map((tab) => slots[tab.id as string]?.map(plain) ?? 'none'),
    };
  };
  return screen ? canon({ title: screen.title, root: plain(rootOf(screen)) }) : 'null';
}

/** Every value below `value`, with the member it is in. */
export function* valuesIn(value: unknown, key = ''): Generator<[string, unknown]> {
  yield [key, value];
  if (typeof value !== 'object' || value === null) return;
  for (const [k, x] of Object.entries(value)) yield* valuesIn(x, Array.isArray(value) ? key : k);
}

const KEPT_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;

/** What `judged` does wrong with the screens; it reads no answer of `judged` as a truth. */
export async function judge(
  screens: readonly GeneratedScreen[],
  { check, trim }: Judged,
): Promise<Verdict> {
  const verdict: Verdict = {
    screens: 0,
    roles: new Set(),
    leaks: 0,
    differences: 0,
    hiddenSorts: 0,
    freeTexts: 0,
    missing: 0,
    accepted: 0,
    clean: 0,
    paths: new Map(),
    places: new Map(),
    versions: new Map(),
    failures: [],
  };
  const add = (counts: Map<string, number>, key: string) =>
    counts.set(key, (counts.get(key) ?? 0) + 1);

  for (const { seed, number, role, features, input, planted, stays } of screens) {
    const fail = (
      count: 'leaks' | 'differences' | 'hiddenSorts' | 'freeTexts' | 'missing',
      what: string,
    ) => {
      verdict[count]++;
      verdict.failures.push(`seed ${seed} number ${number} (${role}): ${count}, ${what}`);
    };
    const context = (): ScreenContext => ({ ...contextOf(role), features });
    verdict.screens++;
    verdict.roles.add(role);
    for (const path of planted.paths) add(verdict.paths, path);

    const seen = seenBy(role);
    const hidden = new Set([...WORLD_IDS.filter((id) => !seen.has(id)), ...planted.hidden]);
    const mustRefuse = planted.hidden.length > 0 || planted.refused;
    const checked = check(context(), input);
    const cut = await trim(context(), input);
    const bare = await trim(context(), input, { dropText: true });
    const accepted = 'screen' in checked ? checked.screen : null;
    const results = [
      ['checkScreen', accepted],
      ['trimScreen', cut.screen],
      ['trimScreen with dropText', bare.screen],
    ] as const;

    for (const place of new Set(planted.markers.map((m) => m.place))) {
      if (accepted || place === 'variable name') add(verdict.places, place);
    }
    if (accepted) {
      verdict.accepted++;
      for (const { type, v } of nodesOf(rootOf(accepted))) add(verdict.versions, `${type} ${v}`);
      if (mustRefuse) fail('leaks', 'checkScreen accepts what it must refuse');
    } else if (!mustRefuse) fail('missing', 'checkScreen refuses a valid screen');

    // ---------- leaks and hidden sorts ----------
    for (const [name, screen] of results) {
      const json = JSON.stringify(screen);
      const forbidden = name === 'checkScreen' ? hidden : [...hidden, ...planted.records];
      for (const id of forbidden) if (json.includes(id)) fail('leaks', `${id} in ${name}`);
      if (!screen) continue;
      if (name !== 'checkScreen' && 'issues' in check(context(), screen)) {
        fail('leaks', `checkScreen refuses the result of ${name}`);
      }
      for (const [key, entry] of valuesIn(screen)) {
        if (key !== 'sort' || Array.isArray(entry)) continue;
        const { field } = entry as { field: string };
        // The name of a system field is no id.
        if (field.includes('-') && !seen.has(field)) fail('hiddenSorts', `${field} in ${name}`);
      }
    }

    // ---------- free texts ----------
    if (bare.screen) {
      const json = JSON.stringify(bare.screen);
      const values = [...valuesIn(bare.screen)];
      const numbers = new Set(values.map(([, x]) => x).filter((x) => typeof x === 'number'));
      for (const { place, value } of planted.markers) {
        const there = typeof value === 'number' ? numbers.has(value) : json.includes(value);
        if (there) fail('freeTexts', `the marker of ${place}`);
      }
      const known: unknown[] = [...Object.values(OPTION), ...readBy(role)];
      for (const filter of values.filter(([key]) => key === 'filter').map(([, x]) => x)) {
        for (const [key, x] of valuesIn(filter)) {
          if (key !== 'value' || typeof x === 'boolean' || known.includes(x)) continue;
          if (typeof x === 'string' && KEPT_TIME.test(x)) continue;
          fail('freeTexts', `the literal ${JSON.stringify(x)}`);
        }
      }
    }

    // ---------- the twin ----------
    const rng = new Rng(hashOf(`twin ${seed} ${number}`));
    const fresh = [...planted.hidden, ...planted.records].map((id) => [id, rng.id()] as const);
    if (fresh.length > 0) {
      const renamed = (json: string) =>
        fresh.reduce((text, [id, other]) => text.replaceAll(id, other), json);
      const twin = JSON.parse(renamed(JSON.stringify(input))) as ScreenDoc;
      const answer = check(context(), twin);
      const said = (a: typeof checked) =>
        // An accepted screen still names the records nobody asked about yet.
        'issues' in a ? canon(a.issues) : renamed(withoutMade(a.screen));
      if (said(answer) !== said(checked)) fail('differences', 'checkScreen');
      const answers = [
        ['trimScreen', cut, await trim(context(), twin)],
        ['trimScreen with dropText', bare, await trim(context(), twin, { dropText: true })],
      ] as const;
      for (const [name, one, other] of answers) {
        if (one.removed !== other.removed) fail('differences', `removed of ${name}`);
        if (withoutMade(one.screen) !== withoutMade(other.screen)) fail('differences', name);
      }
    }

    // ---------- what must stay ----------
    const cuts = mustRefuse || planted.records.length > 0;
    if (cuts !== cut.removed > 0) fail('missing', `removed is ${cut.removed}`);
    const whole = cut.removed === 0 && withoutMade(cut.screen) === withoutMade(input);
    if (!cuts && !whole) fail('missing', 'a screen with nothing to cut is not whole');
    if (!cuts && whole && planted.markers.length === 0) verdict.clean++;
    for (const [name, screen, expected, isBare] of [
      ['trimScreen', cut.screen, stays.plain, false],
      ['trimScreen with dropText', bare.screen, stays.bare, true],
    ] as const) {
      const there = screen ? nodesOf(rootOf(screen)).map((n) => signature(n, isBare)) : [];
      for (const block of expected) {
        const at = there.indexOf(block);
        if (at < 0) fail('missing', `${name} has lost ${block}`);
        else there.splice(at, 1);
      }
    }
  }
  return verdict;
}

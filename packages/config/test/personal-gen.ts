// Generated apps, changes an admin makes to them, and layers of a user, for the proofs of the
// personal layer (track TUP1; KUP1, KUP9). All from an `Rng`, so a case is the same on every
// machine. What a layer may name is read here by the walk of personal-support.ts, never by the code
// the proofs judge; of that code only `applyPersonalOps` is called, to make a layer.
import {
  applyPersonalOps,
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  PERSONAL_LIMITS,
  type PersonalLayout,
  type PersonalOp,
  type PersonalOrder,
  type PersonalOwn,
  placesBehindLater,
  resolveConfig,
} from '../src/index.ts';
import { copy, type Rng } from './gen.ts';
import {
  type App,
  type Box,
  baseOf,
  ownIn,
  type Reading,
  readBase,
  targetsOf,
} from './personal-support.ts';

// ---------- the app of a company ----------

interface GenField {
  id: string;
  type: 'text' | 'number' | 'boolean' | 'date';
  required: boolean;
  /** The store numbers new records: a text field the form never asks for. */
  numbered: boolean;
}
interface GenType {
  id: string;
  fields: GenField[];
}
interface GenItem {
  id: string;
  roles?: string[];
  /** Absent on a group. */
  pageId?: string;
  children: GenItem[];
}
interface GenPage {
  id: string;
  roles?: string[];
  root: BlockNode;
}
interface GenRole {
  id: string;
  /** What the role says of a field: `hidden` or `readonly`. */
  fields: Record<string, 'hidden' | 'readonly'>;
}
/** An app as the company has it, before a role cuts it. */
export interface Company {
  types: GenType[];
  items: GenItem[];
  pages: GenPage[];
  roles: GenRole[];
}

type Json = BlockNode['settings'];
type Column = { field: string; total?: string };
type Section = { title?: { en: string }; fields: string[] };
type Tab = { id: string; label: { en: string }; feature?: string };

const several = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));
export function shuffled<T>(rng: Rng, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
const insert = <T>(rng: Rng, list: T[], one: T) => list.splice(rng.int(list.length + 1), 0, one);

function genField(rng: Rng): GenField {
  const type = rng.pick(['text', 'text', 'number', 'boolean', 'date'] as const);
  return {
    ...{ id: rng.id(), type, required: rng.chance(0.3) },
    numbered: type === 'text' && rng.chance(0.1),
  };
}

/** Some roles of the company, one at least. */
const someRoles = (rng: Rng, roles: readonly GenRole[]) =>
  shuffled(rng, roles)
    .slice(0, 1 + rng.int(roles.length))
    .map(({ id }) => id);

/** A literal a form takes for a field of the type, and what gives no sure value. */
export const LITERALS = { text: 'start', number: 5, date: '2030-01-31', boolean: true } as const;
const UNSURE = [{ value: 'no date, no number' }, { var: 'user.id' }, { field: 'given' }];

function genDefaults(rng: Rng, fields: readonly GenField[]): Json[] {
  return fields.flatMap(({ id, type }): Json[] => {
    if (rng.chance(0.5)) return [];
    const unsure = { ...rng.pick(type === 'text' ? UNSURE.slice(1) : UNSURE) };
    return [{ field: id, from: rng.chance(0.6) ? { value: LITERALS[type] } : unsure } as Json];
  });
}

/** `fields` in one to four sections, none empty. */
function inSections(rng: Rng, fields: readonly string[]): Section[] {
  const sections: Section[] = [];
  for (const [i, id] of fields.entries()) {
    const last = sections.at(-1);
    if (last && (sections.length === 4 || i < 60) && last.fields.length < 60 && !rng.chance(0.3)) {
      last.fields.push(id);
    } else if (last && sections.length === 4 && last.fields.length < 60) last.fields.push(id);
    else sections.push({ title: { en: `Section of ${id.slice(0, 8)}` }, fields: [id] });
  }
  return sections;
}

const newColumn = (rng: Rng, field: string): Column => ({
  field,
  ...(rng.chance(0.2) ? { total: 'count' } : {}),
});
const newTab = (rng: Rng): Tab => ({
  ...{ id: `t${rng.int(1e9)}`, label: { en: 'Tab' } },
  ...(rng.chance(0.3) ? { feature: 'views.core' } : {}),
});

/** A block of any kind with valid settings, and what it holds. */
function genBlock(rng: Rng, company: Pick<Company, 'types' | 'roles'>, depth: number): BlockNode {
  const { id: typeId, fields } = rng.pick(company.types);
  const mixed = shuffled(rng, fields);
  const some = (least: number, most: number) =>
    mixed.slice(0, least + rng.int(most - least + 1)).map(({ id }) => id);
  const wide = fields.length > 60;
  const inside = () => several(1 + rng.int(3), () => genBlock(rng, company, depth + 1));
  const node = (type: string, settings: unknown, more: Partial<BlockNode> = {}): BlockNode => ({
    ...{ id: rng.id(), type, v: 1, settings: settings as Json, ...more },
    ...(rng.chance(0.08) ? { roles: someRoles(rng, company.roles) } : {}),
  });
  const kinds = ['list', 'list', 'detail', 'detail', 'detail', 'form', 'form', 'board', 'text'];
  const kind = rng.pick(depth < 3 ? [...kinds, 'tabs', 'tabs', 'group', 'group', 'slot'] : kinds);
  switch (kind) {
    case 'list': {
      const columns = (wide && rng.chance(0.8) ? some(27, 30) : some(1, 6)).map((field) =>
        newColumn(rng, field),
      );
      if (columns.length < 30 && rng.chance(0.2)) insert(rng, columns, { field: 'createdAt' });
      const view = rng.chance(0.04) ? { viewId: rng.id() } : {};
      return node('list', { typeId, columns, pageSize: 50, ...view });
    }
    case 'detail': {
      const recordId = { var: 'page.id' };
      if (wide && rng.chance(0.8)) {
        const most = some(57, 60);
        const rest = mixed.slice(most.length).map(({ id }) => id);
        const sections = [{ fields: most }, ...(rest.length > 0 ? [{ fields: rest }] : [])];
        return node('detail', { typeId, recordId, sections: shuffled(rng, sections) });
      }
      return node('detail', { typeId, recordId, sections: inSections(rng, some(1, 8)) });
    }
    case 'form': {
      const mode = rng.chance(0.7) ? 'create' : 'edit';
      const taken = some(1, 8);
      const defaults = genDefaults(
        rng,
        fields.filter(({ id }) => taken.includes(id)),
      );
      const recordId = mode === 'edit' ? { recordId: { var: 'page.id' } } : {};
      return node('form', {
        ...{ typeId, mode, sections: inSections(rng, taken), ...recordId },
        ...(defaults.length > 0 ? { defaults } : {}),
      });
    }
    case 'board': {
      const [columnFieldId, titleFieldId] = [rng.pick(fields).id, rng.pick(fields).id];
      return node('board', { typeId, columnFieldId, titleFieldId, cardFieldIds: some(0, 3) });
    }
    case 'tabs': {
      const tabs = several(1 + rng.int(4), () => newTab(rng));
      const slots = Object.fromEntries(
        tabs.flatMap(({ id }) => (rng.chance(0.85) ? [[id, inside()]] : [])),
      );
      return node('tabs', { tabs, variable: 'tab' }, { slots });
    }
    case 'group':
      return node('text', { text: { en: 'Group' } }, { children: inside() });
    case 'slot':
      return node(
        'inboxConversation',
        { leadId: { var: 'page.id' } },
        { slots: { subject: inside() } },
      );
    default:
      return node('text', { text: { en: 'Text' } });
  }
}

/** An item of the menu; a group holds one to four. */
function genItem(rng: Rng, company: Pick<Company, 'pages' | 'roles'>, depth: number): GenItem {
  const holds = depth < 3 && rng.chance(0.4);
  return {
    id: rng.id(),
    ...(rng.chance(0.08) ? { roles: someRoles(rng, company.roles) } : {}),
    ...(holds && rng.chance(0.75) ? {} : { pageId: rng.pick(company.pages).id }),
    children: holds ? several(1 + rng.int(4), () => genItem(rng, company, depth + 1)) : [],
  };
}

function genPage(rng: Rng, company: Pick<Company, 'types' | 'roles'>, wide = false): GenPage {
  const children = several((wide ? 1 : 2) + rng.int(4), () => genBlock(rng, company, 1));
  return {
    id: rng.id(),
    ...(rng.chance(0.05) ? { roles: someRoles(rng, company.roles) } : {}),
    root: { id: rng.id(), type: 'text', v: 1, settings: { text: { en: 'Page' } }, children },
  };
}

/**
 * An app of a company: two record types, two or three roles, one to four pages, a menu. `giant`: one
 * page with so many long lists that their orders do not fit into a layout.
 */
export function genCompany(rng: Rng, giant = false): Company {
  const wide = giant || rng.chance(0.15);
  const types = [
    { id: rng.id(), fields: several(wide ? 64 : 4 + rng.int(8), () => genField(rng)) },
    { id: rng.id(), fields: several(3 + rng.int(6), () => genField(rng)) },
  ];
  const fields = types.flatMap((type) => type.fields);
  const roles = several(2 + rng.int(2), (): GenRole => {
    const hides = rng.chance(0.75) ? 1 + rng.int(4) : 0;
    const some = shuffled(rng, fields).slice(0, hides + rng.int(3));
    return {
      id: rng.id(),
      fields: Object.fromEntries(some.map(({ id }, i) => [id, i < hides ? 'hidden' : 'readonly'])),
    };
  });
  const pages = several(wide ? 1 : rng.pick([1, 1, 2, 2, 3, 4]), () =>
    genPage(rng, { types, roles }, wide),
  );
  if (giant) {
    const company = { types: types.slice(0, 1), roles };
    const blocks = several(300, () => genBlock(rng, company, 3));
    const listed = blocks.filter(({ type }) => type === 'list' || type === 'detail');
    (pages[0] as GenPage).root.children = listed.slice(0, 48);
  }
  const items = several(1 + rng.int(6), () => genItem(rng, { pages, roles }, 1));
  return { types, items, pages, roles };
}

/** The roles a person holds: one, or two. */
export const genHeld = (rng: Rng, { roles }: Company): string[] =>
  shuffled(rng, roles)
    .slice(0, rng.chance(0.7) ? 1 : 2)
    .map(({ id }) => id);

const USER = { id: '0190f1aa-0000-7000-8000-000000000001' };
const TEMPLATE = '0190f1aa-0000-7000-8000-000000000002';

/** The company's app as documents, as they are stored. */
export function inputOf({ types, items, pages, roles }: Company): ConfigInput {
  const objects: ConfigObject[] = [];
  const add = (kind: string, id: string, body: unknown) =>
    objects.push({ id, kind, key: `k${objects.length}`, rev: 1, body } as ConfigObject);
  for (const { id, fields } of types) {
    add('record_type', id, { name: { en: 'Type' }, pluralName: { en: 'Types' }, storage: 'json' });
    for (const [order, { id: fieldId, type, required, numbered }] of fields.entries()) {
      const more = {
        ...(required ? { required } : {}),
        ...(numbered ? { autoNumber: { prefix: 'N-', digits: 4 } } : {}),
      };
      add('field', fieldId, { typeId: id, type, name: { en: 'Field' }, order, ...more });
    }
  }
  const ALL = { allow: true };
  for (const { id, fields } of roles) {
    const rules = types.map((type) => {
      const said = type.fields.flatMap((f) => (fields[f.id] ? [[f.id, fields[f.id]]] : []));
      const actions = { read: ALL, create: ALL, update: ALL, delete: ALL };
      return [type.id, { ...actions, fields: Object.fromEntries(said) }];
    });
    add('role', id, { name: { en: 'Role' }, grants: {}, rules: Object.fromEntries(rules) });
  }
  const limited = (to: string[] | undefined) => (to === undefined ? {} : { roles: to });
  for (const { id, roles: to, root } of pages) {
    add('page', id, { title: { en: 'Page' }, params: [], vars: [], root, ...limited(to) });
  }
  const addItems = (list: readonly GenItem[], parentId?: string) => {
    for (const [order, { id, pageId, roles: to, children }] of list.entries()) {
      add('nav_item', id, {
        ...{ label: { en: 'Item' }, order, ...limited(to) },
        ...(pageId === undefined ? {} : { pageId }),
        ...(parentId === undefined ? {} : { parentId }),
      });
      addItems(children, id);
    }
  };
  addItems(items);
  return {
    layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
    doc: { schemaVersion: 2, objects: [] },
    features: ['core'],
  };
}

/** What a person with the roles `held` is given: by the real `resolveConfig`. */
export function resolved(company: Company, held: readonly string[]): App {
  const { navigation, pages, recordTypes } = resolveConfig(inputOf(company), held, USER);
  return { navigation, pages, recordTypes };
}

// ---------- what an admin changes ----------

/** Every list of blocks of a page. */
function blockLists(page: GenPage): BlockNode[][] {
  const lists: BlockNode[][] = [];
  const walk = (node: BlockNode) => {
    for (const list of [
      ...(node.children ? [node.children] : []),
      ...Object.values(node.slots ?? {}),
    ]) {
      lists.push(list);
      for (const child of list) walk(child);
    }
  };
  walk(page.root);
  return lists;
}
function itemLists(items: GenItem[]): GenItem[][] {
  return [items, ...items.flatMap((item) => itemLists(item.children))];
}
const heightOf = (node: BlockNode): number =>
  1 +
  Math.max(0, ...[node.children ?? [], ...Object.values(node.slots ?? {})].flat().map(heightOf));

/** Moves one member of a list to another place of it, or to another list that is not `within` it. */
function move<T extends object>(rng: Rng, lists: T[][], within: (one: T) => T[][]): void {
  const from = lists.filter((list) => list.length > 0);
  if (from.length === 0) return;
  const list = rng.pick(from);
  const [one] = list.splice(rng.int(list.length), 1) as [T];
  const inside = new Set(within(one));
  const others = lists.filter((other) => !inside.has(other));
  insert(rng, rng.chance(0.6) ? list : rng.pick(others), one);
}

/** The arrays of ids of a list, a detail, a form or a board, one for each section. */
function idLists(node: BlockNode): { ids: string[]; most: number }[] {
  const { sections, cardFieldIds } = node.settings as {
    sections?: Section[];
    cardFieldIds?: string[];
  };
  if (sections) return sections.map(({ fields }) => ({ ids: fields, most: 60 }));
  return cardFieldIds ? [{ ids: cardFieldIds, most: 3 }] : [];
}

/** A field of the type that is not in `taken`: one that is there, or a new one. */
function anotherField(rng: Rng, type: GenType, taken: readonly string[]): string {
  const free = type.fields.filter(({ id }) => !taken.includes(id));
  if (free.length > 0 && rng.chance(0.5)) return rng.pick(free).id;
  const made = genField(rng);
  type.fields.push(made);
  return made.id;
}

/** One change to the list inside a block. */
function changeList(rng: Rng, company: Company, node: BlockNode): void {
  const settings = node.settings as unknown as {
    typeId: string;
    columns?: Column[];
    sections?: Section[];
    tabs?: Tab[];
  };
  const what = rng.pick(['add', 'add', 'remove', 'move', 'move'] as const);
  const { tabs, columns, sections } = settings;
  if (tabs) {
    if (what === 'add' && tabs.length < 20) {
      const tab = newTab(rng);
      insert(rng, tabs, tab);
      (node.slots as Record<string, BlockNode[]>)[tab.id] = [genBlock(rng, company, 3)];
    } else if (what === 'remove' && tabs.length > 1) {
      const [gone] = tabs.splice(rng.int(tabs.length), 1) as [Tab];
      delete node.slots?.[gone.id];
    } else if (rng.chance(0.3)) {
      const tab = rng.pick(tabs);
      if (tab.feature) delete tab.feature;
      else tab.feature = 'views.core';
    } else move(rng, [tabs], () => []);
    return;
  }
  const type = company.types.find(({ id }) => id === settings.typeId) as GenType;
  if (columns) {
    if (what === 'add' && columns.length < 30) {
      const taken = columns.map(({ field }) => field);
      insert(rng, columns, newColumn(rng, anotherField(rng, type, taken)));
    } else if (what === 'remove' && columns.length > 1) columns.splice(rng.int(columns.length), 1);
    else move(rng, [columns], () => []);
    return;
  }
  const lists = idLists(node);
  const taken = lists.flatMap(({ ids }) => ids);
  if (sections && rng.chance(0.45)) {
    // A section added, with new fields or with those of others, or one removed, or put elsewhere.
    if (what === 'add' && sections.length < 20) {
      const last = sections.at(-1) as Section;
      const fields =
        rng.chance(0.3) && last.fields.length > 1
          ? last.fields.splice(0, 1 + rng.int(last.fields.length - 1))
          : [anotherField(rng, type, taken)];
      if (rng.chance(0.5)) fields.push(anotherField(rng, type, [...taken, ...fields]));
      insert(rng, sections, { title: { en: 'New' }, fields });
    } else if (what === 'remove' && sections.length > 1) {
      sections.splice(rng.int(sections.length), 1);
    } else move(rng, [sections], () => []);
    return;
  }
  const list = rng.pick(lists);
  if (what === 'add' && list.ids.length < list.most) {
    // First more often than by chance: there own fields can stand before it.
    const id = anotherField(rng, type, taken);
    if (rng.chance(0.3)) list.ids.unshift(id);
    else insert(rng, list.ids, id);
  } else if (what === 'remove' && (!sections || list.ids.length > 1)) {
    list.ids.splice(rng.int(Math.max(1, list.ids.length)), 1);
  } else {
    // Within the section, or to another one with room; none is left empty.
    const from = lists.filter(({ ids }) => ids.length > 1);
    if (from.length === 0) return;
    const { ids } = rng.pick(from);
    const [id] = ids.splice(rng.int(ids.length), 1) as [string];
    const others = lists.filter((other) => other.ids !== ids && other.ids.length < other.most);
    insert(rng, others.length > 0 && rng.chance(0.7) ? rng.pick(others).ids : ids, id);
  }
}

/** Mostly those the person arranged, where there are any: there a change meets a layer. */
function preferred(rng: Rng, nodes: BlockNode[], rather: ReadonlySet<string>): BlockNode[] {
  const some = nodes.filter(({ id }) => rather.has(id));
  return some.length > 0 && rng.chance(0.7) ? some : nodes;
}

/** Every held role hides all fields of a section that is not the only one of its block. */
function emptySection(
  rng: Rng,
  company: Company,
  held: readonly string[],
  rather: ReadonlySet<string>,
): void {
  const nodes = company.pages.flatMap(blockLists).flat();
  const sectioned = nodes.filter((node) => ((node.settings.sections as Json[])?.length ?? 0) > 1);
  if (sectioned.length === 0) return;
  const node = rng.pick(preferred(rng, sectioned, rather));
  const { fields } = rng.pick(node.settings.sections as unknown as Section[]);
  if (fields.length > 20) return;
  for (const role of company.roles.filter(({ id }) => held.includes(id))) {
    for (const id of fields) role.fields[id] = 'hidden';
  }
}

/**
 * The company's app after one to six changes of an admin, `rather` to these blocks; `company` stays
 * as it is.
 */
export function changed(
  rng: Rng,
  company: Company,
  held: readonly string[],
  rather: ReadonlySet<string> = new Set(),
): Company {
  const next = copy(company);
  const { pages, items, roles, types } = next;
  const oneOf = <T>(list: readonly T[], then: (one: T) => void) => {
    if (list.length > 0) then(rng.pick(list));
  };
  if (rng.chance(0.45)) emptySection(rng, next, held, rather);
  for (let count = 1 + rng.int(6); count > 0; count -= 1) {
    const page = rng.pick(pages);
    const lists = blockLists(page);
    const nodes = lists.flat();
    const kind = rng.int(20);
    if (kind < 3) insert(rng, rng.pick(itemLists(items)), genItem(rng, next, 2));
    else if (kind < 4) {
      oneOf(
        itemLists(items).filter((list) => list.length > 0),
        (list) => list.splice(rng.int(list.length), 1),
      );
    } else if (kind < 6) {
      move(rng, itemLists(items), (item) => itemLists(item.children));
    } else if (kind < 8) insert(rng, rng.pick(lists), genBlock(rng, next, 2));
    else if (kind < 9) {
      oneOf(
        lists.filter((list) => list.length > 0),
        (list) => list.splice(rng.int(list.length), 1),
      );
    } else if (kind < 11) {
      const before = copy(page.root);
      move(rng, lists, (node) => blockLists({ id: '', root: node }));
      if (heightOf(page.root) > 11) page.root = before;
    } else if (kind < 17) {
      // Details and forms more often: their sections are where the most can go wrong.
      const sectioned = nodes.filter(({ type }) => type === 'detail' || type === 'form');
      const listed = nodes.filter(({ type }) => ['list', 'board', 'tabs'].includes(type));
      const some = rng.chance(0.7) && sectioned.length > 0 ? sectioned : listed;
      oneOf(preferred(rng, some, rather), (node) => {
        for (let more = 1 + rng.int(2); more > 0; more -= 1) changeList(rng, next, node);
      });
    } else if (kind < 18) {
      oneOf(rng.pick(types).fields, ({ id }) => {
        const { fields } = rng.pick(roles);
        if (fields[id]) delete fields[id];
        else fields[id] = rng.chance(0.7) ? 'hidden' : 'readonly';
      });
    } else if (kind < 19) {
      const limited: { roles?: string[] }[] = [...itemLists(items).flat(), ...nodes];
      oneOf(limited, (one) => {
        if (one.roles) delete one.roles;
        else one.roles = someRoles(rng, roles);
      });
    } else {
      oneOf(rng.pick(types).fields, (field) => {
        field.required = !field.required;
      });
    }
  }
  return next;
}

// ---------- the user: own things and layers ----------

/** Own fields of both record types and own pages; more of them where a list is nearly full. */
export function genOwn(rng: Rng, { types }: Company): PersonalOwn {
  const fields = types.flatMap(({ id: typeId, fields: { length } }) =>
    several(length > 60 ? 3 + rng.int(5) : Math.max(0, rng.int(6) - 2), () => ({
      ...{ id: rng.id(), typeId },
    })),
  );
  const pages = several(Math.max(0, rng.int(5) - 2), () => ({ id: rng.id() }));
  return { fields: shuffled(rng, fields), pages };
}

/** What a hostile layer names beside ids: members every object has, and nothing. */
const NAMES = ['__proto__', 'constructor', 'toString', 'root', 'children', ''];

/** All that can be named in `on`: things, members of lists, own ones, and what nobody has. */
function namesIn(rng: Rng, on: Reading, own: PersonalOwn): string[] {
  const members = [...on.boxes.values()].flatMap(({ groups }) => groups.flat());
  const mine = [...own.fields, ...own.pages].map(({ id }) => id);
  return [...new Set([...on.things.keys(), ...members, ...mine, ...NAMES, rng.id(), rng.id()])];
}

const entryIn = (layout: PersonalLayout, key: string): PersonalOrder | undefined =>
  Object.hasOwn(layout, key) ? layout[key] : undefined;

/**
 * One request: up to six operations a person can do, and now and then one they cannot; most of them
 * in one container, `onto` if it is given.
 */
export function genOps(
  rng: Rng,
  on: Reading,
  own: PersonalOwn,
  layout: PersonalLayout,
  onto?: string,
): PersonalOp[] {
  const boxes = [...on.boxes.values()].filter((box) => box.groups.flat().length > 0);
  if (boxes.length === 0) return [];
  const lists = boxes.filter(({ kind }) => kind !== 'blocks' && kind !== 'items');
  // A list with little room left is filled up with own fields.
  const nearlyFull = lists.filter((box) => {
    const most = box.kind === 'columns' ? 26 : 56;
    return box.groups.some((ids) => ids.length > most) && ownIn(box, own, on).length > 0;
  });
  const filling = nearlyFull.length > 0 && rng.chance(0.7);
  const some = filling ? nearlyFull : lists.length > 0 && rng.chance(0.65) ? lists : boxes;
  const focus = boxes.find(({ key }) => key === onto) ?? rng.pick(some);
  if (rng.chance(0.12)) {
    // All of a section, or all there is.
    const all = rng.chance(0.5) ? rng.pick(focus.groups) : focus.groups.flat();
    return shuffled(rng, all)
      .slice(0, 50)
      .map((id) => ({ op: 'hide', container: focus.key, id }));
  }
  const strange = () => rng.pick(namesIn(rng, on, own));
  return several(1 + rng.int(6), (): PersonalOp => {
    const box = rng.chance(0.7) ? focus : rng.pick(boxes);
    const mine = ownIn(box, own, on);
    const isOwn = mine.length > 0 && rng.chance(filling ? 0.8 : 0.4);
    const group = rng.pick(box.groups.filter((ids) => ids.length > 0));
    let id = rng.pick(isOwn ? mine : group);
    if (rng.chance(0.02)) id = strange();
    const container = rng.chance(0.01) ? rng.pick([...on.boxes.keys(), ...NAMES]) : box.key;
    const what = filling ? 0.2 + 0.8 * rng.next() : rng.next();
    if (what < 0.3) return { op: 'hide', container, id };
    if (what < 0.42) {
      const hidden = entryIn(layout, container)?.hidden ?? [];
      return { op: 'show', container, id: hidden.length > 0 ? rng.pick(hidden) : id };
    }
    const neighbours = [...(isOwn ? box.groups.flat() : group), ...(rng.chance(0.3) ? mine : [])];
    const others = neighbours.filter((other) => other !== id);
    const after = others.length === 0 || rng.chance(0.25) ? null : rng.pick(others);
    return { op: 'place', container, id, after: rng.chance(0.02) ? strange() : after };
  });
}

/** What was asked of `applyPersonalOps`, and what it said. */
export interface Asked {
  /** Not sent: the contract refuses such a list (`placesBehindLater`). */
  refused: number;
  changed: number;
  issues: number;
}

/** The layouts of a user after up to `most` requests for each target, by target. */
export function genLayouts(
  rng: Rng,
  app: App,
  { own, keep, most }: { own: PersonalOwn; keep: ReadonlySet<string>; most: number },
  asked: Asked,
): Map<string, PersonalLayout> {
  const layouts = new Map<string, PersonalLayout>();
  for (const target of targetsOf(app)) {
    const base = baseOf(app, target);
    if (!base) continue;
    const on = readBase(base);
    let layout: PersonalLayout = {};
    for (let count = rng.int(most + 1); count > 0; count -= 1) {
      const ops = genOps(rng, on, own, layout);
      if (placesBehindLater(ops)) {
        asked.refused += 1;
        continue;
      }
      const answer = applyPersonalOps(base, layout, ops, own, keep);
      if ('layout' in answer) {
        layout = answer.layout;
        asked.changed += 1;
      } else asked.issues += 1;
    }
    layouts.set(target, layout);
  }
  return layouts;
}

/** A layer nobody made by operations: any key, any id, ids twice, everything hidden. */
export function hostileLayout(rng: Rng, on: Reading, own: PersonalOwn): PersonalLayout {
  const names = namesIn(rng, on, own);
  const real = [...on.boxes.keys()];
  const entries = several(1 + rng.int(6), (): [string, PersonalOrder] => {
    const key = rng.chance(0.75)
      ? rng.pick(real)
      : rng.pick([...NAMES, `${rng.pick(names)}#${rng.pick(['fields', 'columns', 'tabs'])}`]);
    const box = on.boxes.get(key);
    const here = [...(box?.groups.flat() ?? []), ...(box ? ownIn(box, own, on) : [])];
    // Ids of this box, some twice, between ids of other places.
    const some = (share: number) =>
      shuffled(rng, [
        ...here.filter(() => rng.chance(share)),
        ...here.filter(() => rng.chance(0.15)),
        ...several(rng.int(6), () => rng.pick(names)),
      ]);
    const hidden = rng.chance(0.3) ? [...here, ...some(0.2)] : some(0.3);
    return [key, { order: rng.chance(0.2) ? [] : some(0.7), hidden }];
  });
  // Not by assignment: a key may be `__proto__`.
  return Object.fromEntries(entries);
}

/**
 * `layout` near one of its limits, with ids that are gone: up to about the bytes a user may have, or
 * with a container in which one more id is too many. `focus`: the container to go on with.
 */
export function heavy(
  rng: Rng,
  on: Reading,
  layout: PersonalLayout,
): { layout: PersonalLayout; focus?: string } {
  const entries = new Map(Object.entries(copy(layout)));
  const gone = (count: number) => several(Math.max(0, count), () => rng.id());
  const boxes = [...on.boxes.values()].filter(({ groups }) => groups.flat().length > 1);
  if (rng.chance(0.6) && boxes.length > 0) {
    const { key, groups } = rng.pick(boxes);
    const ids = groups.flat();
    const known = ids.slice(0, ids.length - rng.int(3));
    // Full of marks, or a full order. Never both: together they pass half of the bytes, and then a
    // request cuts what is gone and nothing is full any more.
    const marked = rng.chance(0.4);
    const order = marked ? known : [...known, ...gone(500 - rng.int(3) - known.length)];
    const hidden = marked ? gone(500 - rng.int(2)) : [];
    return { layout: Object.fromEntries(entries.set(key, { order, hidden })), focus: key };
  }
  const most = 20_000 + rng.int(45_000);
  let bytes = JSON.stringify(layout).length;
  while (bytes < most) {
    const order = gone(Math.min(200, 1 + Math.floor((most - bytes) / 39)));
    entries.set(`${rng.id()}/children`, { order, hidden: [] });
    bytes += 39 * order.length + 70;
  }
  return { layout: Object.fromEntries(entries) };
}

/**
 * Whole orders of the containers of a giant page, and marks until not one more fits into the bytes
 * a user may have. Then `last`: one mark more, too much by less than its own length; or `focus`: a
 * container without an order yet.
 */
export function filledUp(
  rng: Rng,
  on: Reading,
): { layout: PersonalLayout; focus?: string; last?: PersonalOp[] } {
  const lists = shuffled(
    rng,
    [...on.boxes.values()].filter(({ kind }) => kind === 'columns' || kind === 'fields'),
  );
  const layout: PersonalLayout = {};
  let room = PERSONAL_LIMITS.layoutBytes - 2;
  const bytesOf = (key: string, entry: PersonalOrder) =>
    JSON.stringify({ [key]: entry }).length - 1;
  let next = 0;
  for (; next < lists.length; next += 1) {
    const { key, groups } = lists[next] as Box;
    const entry = { order: groups.flatMap((ids) => shuffled(rng, ids)), hidden: [] };
    if (bytesOf(key, entry) > room) break;
    layout[key] = entry;
    room -= bytesOf(key, entry);
  }
  const full = Object.keys(layout);
  for (const key of full.slice(1)) {
    const { order, hidden } = layout[key] as PersonalOrder;
    // Half of a list at most, so that none of the marks is of the last one.
    for (const id of order.slice(0, Math.floor(order.length / 2))) {
      const more = JSON.stringify(id).length + (hidden.length > 0 ? 1 : 0);
      if (more > room) break;
      hidden.push(id);
      room -= more;
    }
  }
  const [container] = full;
  const id = container === undefined ? undefined : layout[container]?.order[0];
  if (container !== undefined && id !== undefined && rng.chance(0.4)) {
    return { layout, last: [{ op: 'hide', container, id }] };
  }
  const focus = lists[next]?.key;
  return { layout, ...(focus === undefined ? {} : { focus }) };
}

/** Ids the company keeps visible: of the app, of what the user hid, and one that is gone. */
export function genKeepVisible(
  rng: Rng,
  app: App,
  layouts: ReadonlyMap<string, PersonalLayout>,
): string[] {
  if (rng.chance(0.45)) return [];
  const things = targetsOf(app).flatMap((target) => {
    const base = baseOf(app, target);
    return base ? [...readBase(base).things.keys()] : [];
  });
  const hidden = [...layouts.values()].flatMap((layout) =>
    Object.values(layout).flatMap((entry) => entry.hidden),
  );
  const some = several(1 + rng.int(3), () =>
    rng.pick(hidden.length > 0 && rng.chance(0.5) ? hidden : [...things, rng.id()]),
  );
  return [...new Set(some)];
}

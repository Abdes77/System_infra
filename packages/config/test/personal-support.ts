// Small menus, pages and layouts for the tests of the personal layer (track TUP1). The ids are
// plain words, so that an expected order can be read.
import {
  applyPersonalNav,
  applyPersonalPage,
  type BlockNode,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOrder,
  type PersonalOwn,
  type ResolvedConfig,
  type ResolvedNavItem,
  type ResolvedPage,
} from '../src/index.ts';
import { deepFreeze, hashOf, Rng } from './gen.ts';

/** The record type of the blocks below, and another one. */
export const TYPE = 'type-of-the-blocks';
export const OTHER_TYPE = 'another-type';

/** An item of the menu; with children it is a group, unless `pageId` gives it a page of its own. */
export const item = (
  id: string,
  children: ResolvedNavItem[] = [],
  pageId: string | undefined = children.length === 0 ? `page-of-${id}` : undefined,
): ResolvedNavItem => ({
  ...{ id, key: `key-${id}`, label: { en: id }, icon: 'home', children },
  ...(pageId === undefined ? {} : { pageId }),
});
export const items = (...ids: string[]) => ids.map((id) => item(id));

export const block = (id: string, more: Partial<BlockNode> = {}): BlockNode => ({
  ...{ id, type: 'text', v: 1, settings: { text: { en: id } } },
  ...more,
});
export const blocks = (...ids: string[]) => ids.map((id) => block(id));

export const page = (...children: BlockNode[]): ResolvedPage => ({
  ...{ id: 'page', key: 'page', title: { en: 'Page' }, params: [], vars: [] },
  root: block('top', { type: 'stack', settings: {}, children }),
});

export const list = (id: string, fields: string[]) =>
  block(id, {
    type: 'list',
    settings: { typeId: TYPE, columns: fields.map((field) => ({ field })), pageSize: 50 },
  });
const sectioned = (type: string) => (id: string, sections: Record<string, string[]>) =>
  block(id, {
    type,
    settings: {
      typeId: TYPE,
      sections: Object.entries(sections).map(([en, fields]) => ({ title: { en }, fields })),
    },
  });
/** A detail or a form; its sections by their title. */
export const detail = sectioned('detail');
export const form = sectioned('form');
export const board = (id: string, cardFieldIds: string[]) =>
  block(id, { type: 'board', settings: { typeId: TYPE, cardFieldIds, pageSize: 50 } });
/** Tabs with a block `in-<tab>` in the slot of each; `features` by the id of the tab. */
export const tabs = (id: string, ids: string[], features: Record<string, string> = {}) =>
  block(id, {
    type: 'tabs',
    settings: {
      tabs: ids.map((tab) => ({
        ...{ id: tab, label: { en: tab } },
        ...(Object.hasOwn(features, tab) ? { feature: features[tab] as string } : {}),
      })),
      variable: 'tab',
    },
    slots: Object.fromEntries(ids.map((tab) => [tab, blocks(`in-${tab}`)])),
  });

/** What a layout says of one container. */
export const said = (order: string[], hidden: string[] = []): PersonalOrder => ({ order, hidden });

export const NO_LAYOUT: PersonalLayout = {};
export const NOTHING_OWN: PersonalOwn = { fields: [], pages: [] };
export const ownPages = (...ids: string[]): PersonalOwn => ({
  ...{ fields: [], pages: ids.map((id) => ({ id })) },
});
export const ownFields = (ids: string[], typeId = TYPE): PersonalOwn => ({
  ...{ fields: ids.map((id) => ({ id, typeId })), pages: [] },
});

/** A menu as text: `a b(c d)`. */
export const menuText = (menu: readonly ResolvedNavItem[]): string =>
  menu
    .map(({ id, children }) => (children.length > 0 ? `${id}(${menuText(children)})` : id))
    .join(' ');

/** The block `id` among the children of the root of a page. */
export function blockOf(from: ResolvedPage, id: string): BlockNode {
  const found = from.root.children?.find((node) => node.id === id);
  if (!found) throw new Error(`no block ${id}`);
  return found;
}
export const childrenOf = (from: ResolvedPage) => from.root.children?.map(({ id }) => id);

type Settings = {
  columns: { field: string }[];
  sections: { title: { en: string }; fields: string[] }[];
  cardFieldIds: string[];
  tabs: { id: string }[];
};
const settingsOf = (from: ResolvedPage, id: string) =>
  blockOf(from, id).settings as unknown as Settings;
export const columnsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).columns.map(({ field }) => field);
export const cardsOf = (from: ResolvedPage, id: string) => settingsOf(from, id).cardFieldIds;
export const tabsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).tabs.map((tab) => tab.id);
/** The sections of a detail or a form as `[title, field, ..]`, in their order. */
export const sectionsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).sections.map(({ title, fields }) => [title.en, ...fields]);

// ---------- the reading of the proofs (KUP1, KUP9) ----------
//
// What stands where, by a walk written from the design (docs/design/part-47.md, section 5) and not
// from the code the proofs judge: it calls neither `PERSONAL_LISTS` nor anything of places.ts,
// apply.ts, ops.ts or stay.ts. Only `draw` calls the code that is judged.

/** What a person with their roles is given, as far as a layout is laid over it. */
export type App = Pick<ResolvedConfig, 'navigation' | 'pages' | 'recordTypes'>;
/** What one layout is for: the menu, or the page with this id. */
export type Target = string;
export const MENU: Target = 'nav';

/** One list of ids a person may arrange. */
export interface Box {
  key: string;
  kind: 'items' | 'blocks' | 'columns' | 'fields' | 'cardFieldIds' | 'tabs';
  /** The ids as they stand: one group for each section of `fields`, else one group. */
  groups: string[][];
  /** The item or the block the box belongs to; null for the top of the menu. */
  holder: string | null;
  /** The record type of the block, where the list is one of fields. */
  typeId?: string;
  /** The tabs that depend on a feature. */
  unsure?: string[];
}
/** An item or a block, and the key of the box it stands in; null for the root of a page. */
export interface Thing<T = ResolvedNavItem | BlockNode> {
  node: T;
  box: string | null;
}
export interface Reading {
  boxes: Map<string, Box>;
  things: Map<string, Thing>;
}

export const targetsOf = (app: App): Target[] => [MENU, ...app.pages.map(({ id }) => id)];
export function baseOf(app: App, target: Target): PersonalBase | null {
  if (target === MENU) return { nav: app.navigation };
  const page = app.pages.find(({ id }) => id === target);
  return page === undefined ? null : { page };
}

/** Largest numbers, as the blocks have them: in the whole block, and in one section. */
export const LARGEST = { columns: 30, cardFieldIds: 3, tabs: 20, section: 60, sections: 20 };
/** The lists that are never drawn empty. */
export const NEVER_EMPTY: ReadonlySet<Box['kind']> = new Set(['columns', 'fields', 'tabs']);

type Lists = {
  typeId?: string;
  viewId?: string;
  columns?: { field: string; total?: string }[];
  sections?: { title?: unknown; fields: string[] }[];
  cardFieldIds?: string[];
  tabs?: { id: string; feature?: string }[];
};
/** The settings of a block as the five blocks with a list have them. */
export const listsOf = (node: BlockNode) => node.settings as unknown as Lists;

/** The list inside the settings of a block; null where there is none, none now, or a saved view. */
function boxInside(node: BlockNode): Box | null {
  const { typeId, viewId, columns, sections, cardFieldIds, tabs } = listsOf(node);
  const box = (kind: Box['kind'], groups: string[][], more: Partial<Box> = {}): Box | null =>
    groups.flat().length === 0
      ? null
      : { key: `${node.id}#${kind}`, kind, groups, holder: node.id, ...more };
  const typed = typeId === undefined ? {} : { typeId };
  switch (node.type) {
    case 'list':
      if (viewId !== undefined) return null;
      return box('columns', [(columns ?? []).map(({ field }) => field)], typed);
    case 'detail':
    case 'form':
      return box(
        'fields',
        (sections ?? []).map(({ fields }) => fields),
        typed,
      );
    case 'board':
      return box('cardFieldIds', [cardFieldIds ?? []], typed);
    case 'tabs': {
      const unsure = (tabs ?? []).filter(({ feature }) => feature).map(({ id }) => id);
      return box('tabs', [(tabs ?? []).map(({ id }) => id)], { unsure });
    }
    default:
      return null;
  }
}

/** Every box and every thing of a menu or a page, each holder before what it holds. */
export function readBase(base: PersonalBase): Reading {
  const boxes: Reading['boxes'] = new Map();
  const things: Reading['things'] = new Map();
  if ('nav' in base) {
    const walk = (key: string, holder: string | null, list: readonly ResolvedNavItem[]) => {
      boxes.set(key, { key, kind: 'items', groups: [list.map(({ id }) => id)], holder });
      for (const node of list) {
        things.set(node.id, { node, box: key });
        walk(node.id, node.id, node.children);
      }
    };
    walk('root', null, base.nav);
    return { boxes, things };
  }
  const walk = (node: BlockNode, box: string | null) => {
    things.set(node.id, { node, box });
    const inside = boxInside(node);
    if (inside) boxes.set(inside.key, inside);
    const lists = [
      ...(node.children ? ([['children', node.children]] as const) : []),
      ...Object.entries(node.slots ?? {}),
    ];
    for (const [slot, list] of lists) {
      const key = `${node.id}/${slot}`;
      const groups = [list.map(({ id }) => id)];
      boxes.set(key, { key, kind: 'blocks', groups, holder: node.id });
      for (const child of list) walk(child, key);
    }
  };
  walk(base.page.root, null);
  return { boxes, things };
}

/** The user's own ids that may stand in a box, in their order. */
export function ownIn({ kind, key, holder, typeId }: Box, own: PersonalOwn, on: Reading): string[] {
  if (key === 'root' && kind === 'items') return own.pages.map(({ id }) => id);
  const block = on.things.get(holder ?? '')?.node as BlockNode | undefined;
  const takes = kind === 'columns' || (kind === 'fields' && block?.type === 'detail');
  return takes ? own.fields.filter((f) => f.typeId === typeId).map(({ id }) => id) : [];
}

/** One place: a member of a box. */
export const at = (key: string, id: string) => `${key} > ${id}`;

/** Values of `personal-gen.ts` a form takes as they are, by the type of the field. */
const TAKES: Record<string, (value: unknown) => boolean> = {
  text: (value) => typeof value === 'string' && value !== '',
  number: (value) => typeof value === 'number',
  date: (value) => typeof value === 'string' && /^2\d{3}-\d\d-\d\d$/.test(value),
};

/** The fields of a form that nobody can leave out: nothing else gives them a value. */
export function neededIn(node: BlockNode, recordTypes: App['recordTypes']): string[] {
  const settings = node.settings as {
    typeId: string;
    mode?: string;
    defaults?: { field: string; from: { value?: unknown } }[];
  };
  if (node.type !== 'form') return [];
  const fields = recordTypes.find(({ id }) => id === settings.typeId)?.fields ?? [];
  const given = settings.mode === 'create' ? (settings.defaults ?? []) : [];
  return fields
    .filter((f) => f.required && !f.readonly && f.type !== 'boolean' && !f.autoNumber)
    .filter(({ id, type }) => !given.some((d) => d.field === id && TAKES[type]?.(d.from.value)))
    .map(({ id }) => id);
}

/**
 * The places that must be drawn: of each id of `keepVisible` in the app, its own and those of all
 * that holds it, tabs too; and of each form the fields it needs.
 */
export function mustShow(
  on: Reading,
  app: App,
  keepVisible: readonly string[],
): { key: string; id: string }[] {
  const places = new Map<string, { key: string; id: string }>();
  const add = (key: string, id: string) => places.set(at(key, id), { key, id });
  for (const id of keepVisible) {
    let thing = on.things.get(id);
    let here = id;
    while (thing?.box) {
      add(thing.box, here);
      const holder = on.boxes.get(thing.box)?.holder;
      if (!holder) break;
      const slot = thing.box.slice(holder.length + 1);
      if (on.boxes.get(`${holder}#tabs`)?.groups[0]?.includes(slot)) {
        add(`${holder}#tabs`, slot);
      }
      here = holder;
      thing = on.things.get(holder);
    }
  }
  for (const { key, kind, groups, holder } of on.boxes.values()) {
    if (kind !== 'fields') continue;
    const needed = new Set(
      neededIn(on.things.get(holder ?? '')?.node as BlockNode, app.recordTypes),
    );
    for (const id of groups.flat()) if (needed.has(id)) add(key, id);
  }
  return [...places.values()];
}

/** The menu or the page with the layout laid over it: the code the proofs judge. */
export function draw(base: PersonalBase, layout: PersonalLayout, own: PersonalOwn): PersonalBase {
  return 'nav' in base
    ? { nav: applyPersonalNav(base.nav, layout, own) }
    : { page: applyPersonalPage(base.page, layout, own) };
}

/**
 * `value` with as many items of its arrays and members of its layouts taken away as `fails` allows:
 * what is left still fails. Only for the text of a failure.
 */
export function smallest<T>(value: T, fails: (value: T) => boolean): T {
  let now = structuredClone(value);
  let tries = 4000;
  const without = (path: readonly (string | number)[]): T => {
    const next = structuredClone(now);
    let parent = next as Record<string | number, unknown>;
    for (const key of path.slice(0, -1)) parent = parent[key] as typeof parent;
    const last = path.at(-1) as string | number;
    if (Array.isArray(parent)) parent.splice(last as number, 1);
    else delete parent[last];
    return next;
  };
  const visit = (path: (string | number)[]) => {
    const read = () =>
      path.reduce<unknown>((v, key) => (v as Record<string | number, unknown>)[key], now);
    const node = read();
    if (typeof node !== 'object' || node === null) return;
    const removable = Array.isArray(node) || path.at(-1) === 'layout';
    for (const key of Object.keys(node).reverse()) {
      const step = Array.isArray(node) ? Number(key) : key;
      if (removable && tries > 0) {
        tries -= 1;
        const next = without([...path, step]);
        if (fails(next)) {
          now = next;
          continue;
        }
      }
      visit([...path, step]);
    }
  };
  visit([]);
  return now;
}

/** What a proof found: by the number of its rule the text of the first case that breaks it. */
export type Findings = Map<number, string>;

/**
 * Judges `count` cases, each made from the seed and its own number alone, so that any one is found
 * again by the two. `judge` gives by rule what is wrong in a case; what it or `make` throws counts
 * for the rule `thrown`. The text holds the seed, the number and the smallest inputs that still fail.
 */
export function prove<C>(
  { seed, count, thrown }: { seed: number; count: number; thrown: number },
  make: (rng: Rng, number: number) => C,
  judge: (made: C) => Findings,
): Findings {
  const judged = (made: C): Findings => {
    try {
      return judge(made);
    } catch (error) {
      return new Map([
        [thrown, `threw ${(error as Error).stack?.split('\n').slice(0, 3).join(' ')}`],
      ]);
    }
  };
  const found: Findings = new Map();
  for (let number = 0; number < count; number += 1) {
    const name = `seed ${seed}, case ${number}`;
    let made: C;
    try {
      made = deepFreeze(make(new Rng(hashOf(`${seed}:${number}`)), number));
    } catch (error) {
      if (!found.has(thrown))
        found.set(thrown, `${name}: making it threw ${(error as Error).stack}`);
      continue;
    }
    for (const rule of judged(made).keys()) {
      if (found.has(rule)) continue;
      const least = smallest(made, (one) => judged(one).has(rule));
      found.set(rule, `${name}: ${judged(least).get(rule)}\nsmallest: ${JSON.stringify(least)}`);
    }
  }
  return found;
}

/** Tallies of what the cases reached: a proof over cases that never meet a rule proves nothing. */
export class Tally {
  readonly counts: Record<string, number> = {};
  add(name: string, count = 1) {
    this.counts[name] = (this.counts[name] ?? 0) + count;
  }
}

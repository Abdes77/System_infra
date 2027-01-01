// The largest page and menu a layer is laid over, for KUP5 (docs/design/part-47.md section 12), in
// a process of its own because the functions are TypeScript. No database and no network. It prints
// one line of JSON, what `kup5Reading` of kup5.mjs judges, and ends.
import { isDeepStrictEqual } from 'node:util';
import {
  applyPersonalNav,
  applyPersonalPage,
  type BlockNode,
  DEFAULT_CONFIG_LIMITS,
  PERSONAL_LIMITS,
  type PersonalLayout,
  type ResolvedNavItem,
  type ResolvedPage,
} from '../../../packages/config/src/index.ts';
import { newId } from '../../../packages/db/src/id.ts';

const several = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));
/** As they reach the browser: read from JSON, so no text of the layer is the very one of the app. */
const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// ---------- the app ----------

/** The blocks in the largest container. */
const WIDE = 320;
const MENU = { groups: 10, each: 19 };

const node = (type: string, settings: unknown, more: Partial<BlockNode> = {}): BlockNode => ({
  ...{ id: newId(), type, v: 1, settings: settings as BlockNode['settings'] },
  ...more,
});
const text = (children?: BlockNode[]) =>
  node('text', { text: { en: 'Text' } }, children && { children });
const texts = (count: number) => several(count, () => text());
const ids = (count: number) => several(count, () => newId());

/** A block that holds a list, a detail, two tabs with twelve blocks in each, and ten leaves: 38 blocks. */
function group(): BlockNode {
  const typeId = newId();
  const tabs = several(2, (i) => ({ id: `tab${i}`, label: { en: `Tab ${i}` } }));
  const slots = Object.fromEntries(tabs.map(({ id }) => [id, texts(12)]));
  return text([
    node('list', { typeId, pageSize: 50, columns: ids(8).map((field) => ({ field })) }),
    node('detail', {
      ...{ typeId, recordId: { var: 'page.id' } },
      sections: several(3, (i) => ({ title: { en: `Section ${i}` }, fields: ids(5) })),
    }),
    node('tabs', { tabs, variable: 'tab' }, { slots }),
    ...texts(10),
  ]);
}

function largestPage(): ResolvedPage {
  const wide = text(texts(WIDE));
  // The root and the wide block with what it holds are there already.
  const left = DEFAULT_CONFIG_LIMITS.pageNodes - WIDE - 2;
  const groups = several(Math.floor(left / 38), group);
  const root = text([wide, ...groups, ...texts(left % 38)]);
  return { id: newId(), key: 'largest', title: { en: 'Largest' }, params: [], vars: [], root };
}

function largestMenu(): ResolvedNavItem[] {
  const item = (children: ResolvedNavItem[]): ResolvedNavItem => ({
    ...{ id: newId(), key: 'item', label: { en: 'Item' }, icon: 'home', children },
    ...(children.length === 0 ? { pageId: newId() } : {}),
  });
  return several(MENU.groups, () => item(several(MENU.each, () => item([]))));
}

// ---------- the layer, and what it must give: written from the design, not from the code ----------

type Settings = {
  columns: { field: string }[];
  sections: { title: { en: string }; fields: string[] }[];
  tabs: { id: string }[];
};
/** The members of each list a person may arrange, by the key of a layout: a group for each section. */
type Lists = Map<string, string[][]>;

const idsOf = (members: readonly { id: string }[]) => members.map(({ id }) => id);
const held = ({ children, slots = {} }: BlockNode): [string, BlockNode[]][] => [
  ...(children ? [['children', children] as [string, BlockNode[]]] : []),
  ...Object.entries(slots),
];

function listsOfPage(root: BlockNode): { lists: Lists; blocks: BlockNode[] } {
  const lists: Lists = new Map();
  const blocks = [root];
  for (const block of blocks) {
    const { columns, sections, tabs } = block.settings as unknown as Partial<Settings>;
    if (columns) lists.set(`${block.id}#columns`, [columns.map(({ field }) => field)]);
    if (sections) {
      const fields = sections.map((section) => section.fields);
      lists.set(`${block.id}#fields`, fields);
    }
    if (tabs) lists.set(`${block.id}#tabs`, [idsOf(tabs)]);
    for (const [slot, inside] of held(block)) {
      lists.set(`${block.id}/${slot}`, [idsOf(inside)]);
      blocks.push(...inside);
    }
  }
  return { lists, blocks };
}
function listsOfMenu(menu: ResolvedNavItem[]): Lists {
  const lists: Lists = new Map([['root', [idsOf(menu)]]]);
  for (const { id, children } of menu) lists.set(id, [idsOf(children)]);
  return lists;
}

/** Each list turned round, and of the lists without a holder in them the second member hidden. */
function layerOf(lists: Lists, holders: ReadonlySet<string>): PersonalLayout {
  return Object.fromEntries(
    [...lists].map(([key, groups]) => {
      const all = groups.flat();
      const hidden = all.length > 1 && !all.some((id) => holders.has(id)) ? [all[1] as string] : [];
      return [key, { order: all.reverse(), hidden }];
    }),
  );
}
function turned<T>(members: T[], idOf: (one: T) => string, key: string, layer: PersonalLayout) {
  const hidden = layer[key]?.hidden ?? [];
  return members.filter((one) => !hidden.includes(idOf(one))).reverse();
}

function expectedBlock(block: BlockNode, layer: PersonalLayout): BlockNode {
  const inside = (slot: string, blocks: BlockNode[]) =>
    turned(blocks, ({ id }) => id, `${block.id}/${slot}`, layer).map((one) =>
      expectedBlock(one, layer),
    );
  const { columns, sections, tabs } = block.settings as unknown as Partial<Settings>;
  const listed = {
    ...(columns && { columns: turned(columns, (c) => c.field, `${block.id}#columns`, layer) }),
    ...(sections && {
      sections: sections.map(({ title, fields }) => ({
        ...{ title, fields: turned(fields, (id) => id, `${block.id}#fields`, layer) },
      })),
    }),
    ...(tabs && { tabs: turned(tabs, ({ id }) => id, `${block.id}#tabs`, layer) }),
  };
  return {
    ...block,
    settings: { ...block.settings, ...listed } as BlockNode['settings'],
    ...(block.children && { children: inside('children', block.children) }),
    ...(block.slots && {
      slots: Object.fromEntries(
        Object.entries(block.slots).map(([slot, blocks]) => [slot, inside(slot, blocks)]),
      ),
    }),
  };
}
const expectedMenu = (menu: ResolvedNavItem[], layer: PersonalLayout, key = 'root') =>
  turned(menu, ({ id }) => id, key, layer).map((item): ResolvedNavItem => {
    const children = turned(item.children, ({ id }) => id, item.id, layer);
    return { ...item, children };
  });

// ---------- the measure ----------

const [warm, rounds] = process.argv.slice(2).map(Number) as [number, number];
const own = { fields: [], pages: [] };
const [page, menu] = [largestPage(), largestMenu()];
const base = listsOfPage(page.root);
const holders = new Set(idsOf(base.blocks.filter((block) => held(block).length > 0)));
const layers = {
  page: sent(layerOf(base.lists, holders)),
  menu: sent(layerOf(listsOfMenu(menu), new Set(idsOf(menu)))),
};

const ms: number[] = [];
/** The fewest blocks and items of any result. */
const least = { blocks: Number.POSITIVE_INFINITY, items: Number.POSITIVE_INFINITY };
let last = { menu, page };
for (let round = -warm; round < rounds; round += 1) {
  const started = performance.now();
  last = {
    menu: applyPersonalNav(menu, layers.menu, own),
    page: applyPersonalPage(page, layers.page, own),
  };
  const took = performance.now() - started;
  if (round < 0) continue;
  ms.push(took);
  least.blocks = Math.min(least.blocks, listsOfPage(last.page.root).blocks.length);
  const items = last.menu.reduce((sum, { children }) => sum + 1 + children.length, 0);
  least.items = Math.min(least.items, items);
}

const listed = (of: typeof last) =>
  new Map([...listsOfPage(of.page.root).lists, ...listsOfMenu(of.menu)]);
const [before, after] = [listed({ menu, page }), listed(last)];
const changed = [...before].filter(([key, was]) => !isDeepStrictEqual(after.get(key), was)).length;
const expected = {
  menu: expectedMenu(menu, layers.menu),
  page: { ...page, root: expectedBlock(page.root, layers.page) },
};
console.log(
  JSON.stringify({
    ms,
    base: { blocks: base.blocks.length, items: MENU.groups * (MENU.each + 1) },
    least,
    lists: { all: before.size, changed },
    asExpected: isDeepStrictEqual(last, expected),
    bytes: Buffer.byteLength(JSON.stringify(layers.page) + JSON.stringify(layers.menu)),
    mayStore: PERSONAL_LIMITS.layoutBytes,
  }),
);

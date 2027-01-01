// The rows of `personal` (packages/api-contract/src/contract/personal): what the user makes of the
// app for themselves. Nothing of it is ever saved unasked. Each `layout.*` changes only the user's
// own view and can be taken back; what changes or deletes an own page, and `admin.reset`, which
// takes away what a colleague arranged for good, is asked every time.
//
// No word of a row here is one that finds a row of `records` ("open a deal", "move a deal"), and no
// title says "company" (packages/server/test/assistant/rules.test.ts).
import type { TenantContext } from '../../middleware/context.ts';
import { defineRules } from './registry.ts';
import type { CardOf, CardRow, CardTools } from './types.ts';

type Members = Record<string, unknown>;
type Label = Record<string, string>;

const CARD = 'assistant:card';
/** The words for `hide`, `show` and `place`. */
const WAYS = ['hide', 'show', 'place'];

const isMembers = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown): Members[] => (Array.isArray(value) ? value.filter(isMembers) : []);

/** The menu, a page of the caller's app by its title, or with null all of it. */
async function targetRow(target: unknown, tools: CardTools): Promise<CardRow> {
  const value =
    target === null
      ? tools.own('everything')
      : target === 'navigation'
        ? tools.own('arrangedMenu')
        : await tools.name('page', target);
  return { labelKey: `${CARD}.target`, value };
}

/**
 * The labels of what stands in a target of the caller's own app: the entries of the menu; the
 * blocks that have a label or a title, and the tabs, of a page. A column or a field is not here:
 * it is named as a field.
 */
function labelsOf({ config }: TenantContext, target: unknown): ReadonlyMap<string, Label> {
  const labels = new Map<string, Label>();
  const name = ({ id }: Members, label: unknown) => {
    if (typeof id === 'string' && isMembers(label)) labels.set(id, label as Label);
  };
  if (target === 'navigation') {
    const items = [...config.navigation];
    // The list grows while it is walked.
    for (const item of items) {
      labels.set(item.id, item.label);
      items.push(...item.children);
    }
    return labels;
  }
  const nodes = config.pages.filter(({ id }) => id === target).map(({ root }) => root);
  for (const node of nodes) {
    name({ id: node.id }, node.settings.label ?? node.settings.title);
    for (const tab of listOf(node.settings.tabs)) name(tab, tab.label);
    nodes.push(...(node.children ?? []), ...Object.values(node.slots ?? {}).flat());
  }
  return labels;
}

/** What each operation does with what, by name; what has no name ends the card. */
const changeCard: CardOf = async (ctx, input, tools) => {
  const { target, ops } = input as Members;
  if (!Array.isArray(ops) || !ops.every(isMembers)) return 'hidden';
  const labels = labelsOf(ctx, target);
  /** The label of an entry; empty without one, and for one nobody can read. */
  const labelAt = (id: unknown): string => tools.text(labels.get(String(id)) ?? {}).trim();
  // What has no label: in the menu an own page, on a page a column or a field.
  const kind = target === 'navigation' ? 'ownPage' : 'field';
  const nameOf = async (id: unknown): Promise<string> => labelAt(id) || tools.name(kind, id);
  const rows = [await targetRow(target, tools)];
  for (const [index, { op, container, id, after }] of ops.entries()) {
    if (!WAYS.includes(String(op)) || typeof container !== 'string') return 'hidden';
    if (ops.length > 1) rows.push({ labelKey: `${CARD}.item`, value: index + 1 });
    // The top of the menu, a group of it by its name, or the key of a list of the page as it is.
    const root = target === 'navigation' && container === 'root';
    const list = root ? tools.own('arrangedTop') : labelAt(container) || container;
    rows.push(
      { labelKey: `${CARD}.arrangedHow`, value: tools.own(`arrangedWays.${op}`) },
      { labelKey: `${CARD}.arrangedWhat`, value: await nameOf(id) },
      ...(op === 'place'
        ? [
            {
              labelKey: `${CARD}.arrangedAfter`,
              value: after === null ? tools.own('arrangedFirst') : await nameOf(after),
            },
          ]
        : []),
      { labelKey: `${CARD}.arrangedIn`, value: list },
    );
  }
  return { rows, used: ['target', 'ops'] };
};

const targetCard: CardOf = async (_ctx, input, tools) => ({
  rows: [await targetRow((input as Members).target, tools)],
  used: ['target'],
});

/** Every block and setting of the page as it would be kept; its title and place get lines too. */
const pageCard: CardOf = async (_ctx, input, tools) => {
  const { root } = input as { root?: unknown };
  if (root === undefined) return { rows: [], used: [] };
  return { rows: await tools.screen({ format: 1, title: '', root }), used: ['root'] };
};

defineRules('personal', {
  // A second call takes away what the member arranged after the first one.
  'admin.reset': {
    class: 'always',
    about:
      "Puts one member's own arrangement of the app back to the workspace's. Use it only when the user asks.",
    words: ['restore', 'default', 'colleague', 'member', 'arrange', 'layout'],
    repeat: 'once',
    ids: { userId: 'member' },
  },
  'layout.change': {
    class: 'write',
    about: "Hides, shows or moves entries of the menu or of a page, in the user's own view only.",
    // Nor "order", which a workspace says of its orders: `about` holds it, at the lowest weight, as
    // "move" and "show".
    words: ['arrange', 'reorder', 'hide', 'hidden', 'unhide', 'my menu', 'columns', 'layout'],
    repeat: 'safe',
    // The card names each id itself: an entry of the menu, a block or a tab by its label, an own
    // page by its title, else a field.
    ids: { target: 'page', 'ops.**': 'field' },
    card: changeCard,
  },
  // A second call brings the change back that the first one took away.
  'layout.undo': {
    class: 'write',
    about: "Takes back the user's last change of their own arrangement of the menu or a page.",
    words: ['revert', 'back', 'arrange', 'layout'],
    repeat: 'once',
    ids: { target: 'page' },
    card: targetCard,
  },
  'layout.reset': {
    class: 'write',
    about:
      "Gives the user the workspace's order of the menu, a page or everything back, for themselves only.",
    words: ['restore', 'default', 'standard', 'arrange', 'layout'],
    repeat: 'safe',
    ids: { target: 'page' },
    card: targetCard,
  },
  // A title is the user's own words and can hold what a record says.
  'pages.list': {
    class: 'read',
    about: "Lists the user's own pages in their order: title, place and version.",
    words: ['my pages', 'menu', 'dashboard', 'screens'],
    grounds: 'overflow',
  },
  // Its texts are the user's own words too; what its blocks show is read by other procedures.
  'pages.get': {
    class: 'read',
    about: "Opens one of the user's own pages: its title and the blocks the user may see now.",
    words: ['my page', 'dashboard', 'screen'],
    grounds: 'overflow',
  },
  'pages.create': {
    class: 'always',
    about: "Keeps a screen made of blocks as a page in the user's own menu; nobody else sees it.",
    // Not `command`: the page is the only memory of its command (part 47), so the same one again makes
    // a second page once the user has removed the first. Nor can the code of a proposal look for the
    // page: it may not read a personal row.
    repeat: 'once',
    words: ['save', 'keep', 'my page', 'menu', 'dashboard', 'screen'],
    ids: { 'root.**': 'block' },
    card: pageCard,
  },
  'pages.update': {
    class: 'always',
    about:
      "Renames or changes one of the user's own pages: its title, blocks or place in the menu.",
    repeat: 'once',
    words: ['reorder', 'my page', 'menu', 'dashboard'],
    ids: { id: 'ownPage', 'root.**': 'block' },
    card: pageCard,
  },
  'pages.remove': {
    class: 'always',
    about: "Deletes one of the user's own pages for good.",
    repeat: 'safe',
    words: ['my page', 'menu', 'dashboard'],
    ids: { id: 'ownPage' },
  },
});

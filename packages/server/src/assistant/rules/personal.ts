// The rows of `personal` (packages/api-contract/src/contract/personal): what the user made of the
// app for themselves. Nothing of it is ever saved unasked.
import { defineRules } from './registry.ts';
import type { CardOf } from './types.ts';

/** Every block and setting of the page as it would be kept; its title and place get lines too. */
const pageCard: CardOf = async (_ctx, input, tools) => {
  const { root } = input as { root?: unknown };
  if (root === undefined) return { rows: [], used: [] };
  return { rows: await tools.screen({ format: 1, title: '', root }), used: ['root'] };
};

defineRules('personal', {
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
    words: ['open', 'my page', 'dashboard', 'screen'],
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
    about: "Changes one of the user's own pages: its title, its blocks or its place in the menu.",
    repeat: 'once',
    words: ['rename', 'reorder', 'my page', 'menu', 'dashboard'],
    ids: { id: 'ownPage', 'root.**': 'block' },
    card: pageCard,
  },
  'pages.remove': {
    class: 'always',
    about: "Deletes one of the user's own pages for good.",
    repeat: 'safe',
    words: ['delete', 'my page', 'menu', 'dashboard'],
    ids: { id: 'ownPage' },
  },
});

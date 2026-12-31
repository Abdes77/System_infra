// The rows of track TUP1: the order and hiding of the signed-in user, and an admin's reset of it.
// Both workspaces of the world are on one template, so the owner's page ids are the attacker's own
// page ids too: what an attacker gets for one is their own arrangement, and what must not be in it
// is what the owner did there.
import type { PersonalLayout } from '@erp/config';
import { newId } from '@erp/db/id';
import {
  columnListsOf,
  layoutRows,
  type PersonalWorld,
  setLayout,
  type WireAnswer,
} from '../support.ts';
import type { Differs, PersonalIds, PersonalRow, PersonalRows } from './types.ts';

/** What the owner has hidden already in the list `list` of the page `target`, and one more of it. */
async function seedPage(world: PersonalWorld, at: number): Promise<PersonalIds> {
  const { config } = await world.contextOf(world.owner);
  // A page of its own for each row, so that none finds what another left with the colleague.
  const found = columnListsOf(config)[at];
  if (found === undefined) throw new Error('the template has too few pages with a list');
  const { page: target, key: list } = found;
  const [hidden, more] = found.ids as [string, string];
  const { db } = world.a;
  await setLayout(db, world.owner.userId, target, null);
  await setLayout(db, world.owner.userId, target, { [list]: { order: [], hidden: [hidden] } });
  return { target, list, hidden, more };
}

const layoutIn = ({ status, data }: WireAnswer) =>
  status === 200 ? (data as { layout: PersonalLayout }).layout : null;
/** What an answer says is hidden in the list, in one text; empty without anything. */
const hiddenIn = (answer: WireAnswer, list = '') => layoutIn(answer)?.[list]?.hidden.join() ?? '';

const state = ({ a, owner }: PersonalWorld) => layoutRows(a.db, owner.userId);

/** Their own page, which has the same id, with what they sent alone. */
const theirOwn: Differs = {
  why: 'the page comes from the template, so it is their own page too: they arrange their own app',
  holds: (answer, { list, more }) => {
    const layout = layoutIn(answer);
    return (
      layout !== null &&
      JSON.stringify(layout) === JSON.stringify({ [list as string]: { order: [], hidden: [more] } })
    );
  },
};

/** All that a reset by an admin ever answers. */
const isOk = ({ status, data }: WireAnswer) =>
  status === 200 && JSON.stringify(data) === '{"ok":true}';

const layout = { part: 'layout', kind: 'change', state } as const;

const change: PersonalRow = {
  ...layout,
  seed: (world) => seedPage(world, 0),
  input: ({ target, list, more }) => ({ target, ops: [{ op: 'hide', container: list, id: more }] }),
  wrongId: ({ list, more }) => ({
    target: newId(),
    ops: [{ op: 'hide', container: list, id: more }],
  }),
  control: (answer, { list, hidden, more }) =>
    hiddenIn(answer, list) === [hidden, more].sort().join(),
  differs: { colleague: theirOwn, otherTenant: theirOwn },
};

const undo: PersonalRow = {
  ...layout,
  async seed(world) {
    const ids = await seedPage(world, 1);
    const { target, list, hidden, more } = ids as Record<string, string>;
    const now = { [list as string]: { order: [], hidden: [hidden, more].sort() as string[] } };
    await setLayout(world.a.db, world.owner.userId, target as string, now);
    return ids;
  },
  input: ({ target }) => ({ target }),
  wrongId: () => ({ target: newId() }),
  // Back at what stood there before.
  control: (answer, { list, hidden }) => hiddenIn(answer, list) === hidden,
};

const reset: PersonalRow = {
  ...layout,
  seed: (world) => seedPage(world, 2),
  input: ({ target }) => ({ target }),
  wrongId: () => ({ target: newId() }),
  control: (answer) => JSON.stringify(layoutIn(answer)) === '{}',
  sameAnswer: 'a reset answers the empty layout to everybody, whether or not there was one',
};

/** The colleague is an admin too; the owner sends their own id, which is a member's like another. */
const adminReset: PersonalRow = {
  ...layout,
  async seed(world) {
    await seedPage(world, 0);
    return { userId: world.owner.userId };
  },
  input: ({ userId }) => ({ userId }),
  wrongId: () => ({ userId: newId() }),
  control: isOk,
  sameAnswer:
    'the answer tells neither whether something was arranged nor whether the id is a member’s',
  differs: {
    colleague: {
      why: 'they hold the grant manageMembers, with which a member may be reset',
      changesOwner: true,
      holds: isOk,
    },
  },
};

export const rows: PersonalRows = {
  'personal.admin.reset': adminReset,
  'personal.layout.change': change,
  'personal.layout.undo': undo,
  'personal.layout.reset': reset,
};

// The rows of track TUP3: the procedures of a member's own pages (docs/design/part-47.md section 9,
// rows 1, 2, 11 and 16). The owner has one page, whose title and text nobody else may ever get.
import type { ScreenDoc } from '@erp/api-contract/screen';
import { type Actor, personalUser } from '@erp/db';
import { newId } from '@erp/db/id';
import { forgetPersonal } from '../../../src/personal/forget.ts';
import { createOwnPage, updateOwnPage } from '../../../src/personal/pages.ts';
import { rowsOf } from '../../notifications/support.ts';
import type { PersonalWorld, WireAnswer } from '../support.ts';
import type { PersonalIds, PersonalRow, PersonalRows } from './types.ts';

const SECRET = 'own page of the next desk';

const textBlock = (text: string) => ({
  id: newId(),
  type: 'text',
  v: 1,
  settings: { text: { en: text } },
});
const screen = (): ScreenDoc => ({ format: 1, title: '', root: textBlock(SECRET) });

/** One page of the owner and no other, written past the switches some cases have off. */
async function seed({ a, owner }: PersonalWorld): Promise<PersonalIds> {
  await forgetPersonal(owner.tenantId, owner.userId);
  const who = personalUser(owner.tenantId, owner.userId);
  const actor: Actor = { userId: owner.userId, staffId: null, requestId: 'pages-rows' };
  const page = { title: SECRET, screen: screen() };
  const pageId = await createOwnPage(a.db, actor, who, newId(), page);
  return { pageId, commandId: newId() };
}

/**
 * The same page with a block of a record type that does not exist, so that nothing of it is left:
 * every answer with a screen has new block ids, and the matrix compares two of them.
 */
async function seedNothingLeft(world: PersonalWorld): Promise<PersonalIds> {
  const ids = await seed(world);
  const { a, owner } = world;
  const settings = { typeId: newId(), measure: { fn: 'count' } };
  const root = { id: newId(), type: 'figure', v: 1, settings };
  const actor: Actor = { userId: owner.userId, staffId: null, requestId: 'pages-rows' };
  await updateOwnPage(
    a.db,
    actor,
    personalUser(owner.tenantId, owner.userId),
    ids.pageId as string,
    { title: null, screen: { format: 1, title: '', root } },
    { expectedVersion: 1 },
  );
  return ids;
}

const state = ({ owner }: PersonalWorld) =>
  rowsOf(
    owner.tenantId,
    `select id, title, screen, position, version from tenant.personal_pages
      where tenant_id = $1::uuid and user_id = $2::uuid order by id`,
    [owner.tenantId, owner.userId],
  );

const row = (
  kind: PersonalRow['kind'],
  rest: Omit<PersonalRow, 'part' | 'kind' | 'seed' | 'state'>,
) => ({ part: 'pages', kind, seed, state, ...rest }) satisfies PersonalRow;

/** The id of a page that was made and is not the owner's, in an answer without the owner's texts. */
const madeAnother = ({ status, data }: WireAnswer, { pageId }: PersonalIds): boolean => {
  const made = (data as { pageId?: unknown }).pageId;
  return (
    status === 200 &&
    typeof made === 'string' &&
    made !== pageId &&
    !JSON.stringify(data).includes(SECRET)
  );
};
const servedTheirOwn = {
  why: 'whoever makes a page gets one of their own, also with the command id the owner uses',
  holds: madeAnother,
};

export const rows: PersonalRows = {
  'personal.pages.create': row('change', {
    input: ({ commandId }) => ({ title: 'own page', root: textBlock('new'), commandId }),
    // No id of a thing in the input but those on the page: a record type nobody has.
    wrongId: () => ({
      title: 'own page',
      root: {
        type: 'figure',
        settings: { typeId: newId(), measure: { fn: 'count' } },
      },
      commandId: newId(),
    }),
    control: madeAnother,
    differs: { colleague: servedTheirOwn, otherTenant: servedTheirOwn },
  }),
  'personal.pages.update': row('change', {
    input: ({ pageId }) => ({ id: pageId, title: 'own page renamed', expectedVersion: 1 }),
    wrongId: () => ({ id: newId(), title: 'own page renamed', expectedVersion: 1 }),
    control: ({ status, data }) => status === 200 && (data as { version?: unknown }).version === 2,
  }),
  'personal.pages.remove': row('change', {
    input: ({ pageId }) => ({ id: pageId }),
    wrongId: () => ({ id: newId() }),
    control: ({ status, data }) => status === 200 && (data as { ok?: unknown }).ok === true,
  }),
  'personal.pages.get': {
    ...row('read', {
      input: ({ pageId }) => ({ id: pageId }),
      wrongId: () => ({ id: newId() }),
      control: ({ status, data }) => {
        const { title, screen, removed } = data as Record<string, unknown>;
        return status === 200 && title === SECRET && screen === null && removed === 1;
      },
    }),
    seed: seedNothingLeft,
  },
  'personal.pages.list': row('read', {
    input: () => ({}),
    wrongId: () => ({}),
    control: ({ status, data }, { pageId }) =>
      status === 200 &&
      (data as { pages?: { id: string; title: string }[] }).pages?.some(
        ({ id, title }) => id === pageId && title === SECRET,
      ) === true,
  }),
};

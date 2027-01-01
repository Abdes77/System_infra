// Whose rows (docs/design/part-47.md section 4): the personal tables hold what one user made for
// themselves. Row-level security separates tenants, not the users of one tenant, so for these
// tables the wall between two colleagues is code, and it is built here and nowhere else:
// - `PersonalUser` is the only thing that says whose rows are meant. `personalUser` makes it, and
//   only `packages/server/src/personal/makers.ts` and tests may import that function.
// - `ownRows` builds the condition of every read, update and delete, `ownColumns` the owner of
//   every insert. Both take a `PersonalUser` alone, so no statement gets an id from an input.
// They reach no database: their texts go to `tx.query(text, params)`. `markPersonal`,
// `countLeavingAnew` and `markNameLater` alone send a statement, in the transaction they are given.

import type { TenantWriteTx } from './contract.ts';

/** The personal tables. */
export type PersonalTable =
  | 'personal_users'
  | 'personal_layouts'
  | 'personal_fields'
  | 'personal_values'
  | 'personal_pages'
  | 'personal_page_shares';

/** The column that names the owner of a row, by table: a closed map. */
const OWNER_COLUMN: Readonly<Record<PersonalTable, 'user_id' | 'owner_id'>> = Object.freeze({
  personal_users: 'user_id',
  personal_layouts: 'user_id',
  personal_fields: 'user_id',
  personal_values: 'user_id',
  personal_pages: 'user_id',
  personal_page_shares: 'owner_id',
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALIAS = /^[a-z][a-z0-9_]*$/;

declare const BRAND: unique symbol;

/** One user of one tenant whose personal rows may be read or written; made by `personalUser`. */
export interface PersonalUser {
  readonly tenantId: string;
  readonly userId: string;
  readonly [BRAND]: true;
}

/** Every value `personalUser` made: the brand at run time. A copy of one is not in it. */
const MADE = new WeakSet<object>();

/** The parameters of an own-rows text: always the first two of the statement. */
export type OwnParams = readonly [tenantId: string, userId: string];

function uuid(value: unknown, name: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new TypeError(`personalUser: the ${name} must be a UUID`);
  }
  return value.toLowerCase();
}

/**
 * The one constructor of a `PersonalUser`. It checks the form of the two ids, not whose they are:
 * that is what the makers of `packages/server/src/personal/makers.ts`, its only callers, stand for.
 */
export function personalUser(tenantId: string, userId: string): PersonalUser {
  const who = Object.freeze({
    tenantId: uuid(tenantId, 'tenant id'),
    userId: uuid(userId, 'user id'),
  }) as PersonalUser;
  MADE.add(who);
  return who;
}

/** The owner's column of `table` and the parameters of `who`; refuses what is not one of each. */
function ownerOf(
  fn: string,
  table: PersonalTable,
  who: PersonalUser,
): { column: string; params: OwnParams } {
  if (!Object.hasOwn(OWNER_COLUMN, table)) {
    throw new TypeError(`${fn}: the table is not a personal table`);
  }
  if (!MADE.has(who)) {
    throw new TypeError(`${fn}: the user must be a PersonalUser made by personalUser`);
  }
  return {
    column: OWNER_COLUMN[table],
    params: Object.freeze([who.tenantId, who.userId] as const),
  };
}

/**
 * The condition that keeps a statement on `table` to the rows of `who`, with `alias.` before each
 * column when given. Its parameters are `$1` and `$2`, so the statement's own start at `$3`:
 * `where ${own.text} and id = $3` with `[...own.params, id]`.
 */
export function ownRows(
  table: PersonalTable,
  who: PersonalUser,
  alias?: string,
): { text: string; params: OwnParams } {
  const { column, params } = ownerOf('ownRows', table, who);
  if (alias !== undefined && (typeof alias !== 'string' || !ALIAS.test(alias))) {
    throw new TypeError('ownRows: the alias must be a plain lower-case name');
  }
  const at = alias === undefined ? '' : `${alias}.`;
  return { text: `${at}tenant_id = $1::uuid and ${at}${column} = $2::uuid`, params };
}

/**
 * The owner of a row that is inserted into `table`: the two columns, their values and parameters.
 * They are `$1` and `$2` too: `insert into … (${own.columns}, id) values (${own.values}, $3)` with
 * `[...own.params, id]`.
 */
export function ownColumns(
  table: PersonalTable,
  who: PersonalUser,
): { columns: string; values: string; params: OwnParams } {
  const { column, params } = ownerOf('ownColumns', table, who);
  return { columns: `tenant_id, ${column}`, values: '$1::uuid, $2::uuid', params };
}

/** The parts of the layer that `personal_users` has a mark for. */
export type PersonalPart = 'layout' | 'fields' | 'pages';

/** The mark of each part: a closed map, so no text of a caller becomes a column. */
const PART_COLUMN: Readonly<Record<PersonalPart, string>> = Object.freeze({
  layout: 'has_layout',
  fields: 'has_fields',
  pages: 'has_pages',
});

/**
 * Says in `tenant.personal_users` whether `who` has rows of `part`, in the change of the part. It
 * sets that one mark, never the others or `swept_at`, and takes `gone_since` off: whoever changes
 * something is a member, so when they are removed again their days are counted anew, although no run
 * of the sweep saw them in between (TUP5-F6). A row whose three marks are false stays (the sweep and
 * `forgetPersonal` handle rows).
 *
 * EVERY change that writes a row of a part calls this, AS ITS FIRST WRITE, also when the mark
 * stands already: the upsert takes the lock of the user's row that `forgetPersonal` waits on. A
 * change that left it out could write rows behind an erasure; one that called it after the part's
 * own rows and the erasure would wait on each other (deadlock). So the statement is always
 * `do update`, never `do nothing`, which takes no lock, and its condition is the row's own key
 * and nothing else.
 */
export async function markPersonal(
  tx: TenantWriteTx,
  who: PersonalUser,
  part: PersonalPart,
  on: boolean,
): Promise<void> {
  if (!Object.hasOwn(PART_COLUMN, part)) {
    throw new TypeError('markPersonal: the part is not a part of the personal layer');
  }
  const mark = PART_COLUMN[part];
  const own = ownColumns('personal_users', who);
  await tx.query(
    `insert into tenant.personal_users as mine (${own.columns}, ${mark})
     values (${own.values}, $3::boolean)
     on conflict (${own.columns}) do update set ${mark} = excluded.${mark}, gone_since = null
      where ${ownRows('personal_users', who, 'mine').text}`,
    [...own.params, on],
  );
}

/**
 * Takes the note `gone_since` off the row of `userId` in the transaction's tenant, so that their 30
 * days are counted from when they leave next (TUP5-F6). For the changes that make somebody a member,
 * and for a restore, which says anew who is one: no run of the sweep need have seen them in between.
 * Answers whether there was a note.
 *
 * It takes a user id and no `PersonalUser`, as those changes hold no more, and it gives nothing of
 * the user's away: it reads none of their rows, sets no mark, leaves `swept_at`, and makes no row for
 * somebody who has none. Without a note it changes nothing and waits for nobody; with one it waits
 * for the lock of that row, which a forgetting holds for its last, short transaction. It takes no
 * other lock of the personal tables, so the two never wait on each other.
 */
export async function countLeavingAnew(tx: TenantWriteTx, userId: string): Promise<boolean> {
  const own = ownRows('personal_users', personalUser(tx.tenantId, userId));
  const noted = await tx.query(
    `update tenant.personal_users set gone_since = null
      where ${own.text} and gone_since is not null returning 1 as noted`,
    [...own.params],
  );
  return noted.length > 0;
}

/**
 * Says in `tenant.personal_users` that `who` was asked for their own name in this workspace and
 * said "Later" (migration 5941). It is no part of the layer: no rows stand behind it, so it is the
 * whole change. It is never taken back; the row goes when the person leaves or is erased.
 */
export async function markNameLater(tx: TenantWriteTx, who: PersonalUser): Promise<void> {
  const own = ownColumns('personal_users', who);
  await tx.query(
    `insert into tenant.personal_users as mine (${own.columns}, name_later)
     values (${own.values}, true)
     on conflict (${own.columns}) do update set name_later = true
      where ${ownRows('personal_users', who, 'mine').text}`,
    [...own.params],
  );
}

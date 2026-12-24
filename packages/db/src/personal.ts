// Whose rows (docs/design/part-47.md section 4): the personal tables hold what one user made for
// themselves. Row-level security separates tenants, not the users of one tenant, so for these
// tables the wall between two colleagues is code, and it is built here and nowhere else:
// - `PersonalUser` is the only thing that says whose rows are meant. `personalUser` makes it, and
//   only `packages/server/src/personal/makers.ts` and tests may import that function.
// - `ownRows` builds the condition of every read, update and delete, `ownColumns` the owner of
//   every insert. Both take a `PersonalUser` alone, so no statement gets an id from an input.
// Nothing here reaches a database: the texts go to `tx.query(text, params)`.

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

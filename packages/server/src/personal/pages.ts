// A user's own pages, `tenant.personal_pages` (autobuild/SPEC.md Q47.301, Q47.305; docs/design/part-47.md
// section 4). Every statement goes by a `PersonalUser` and never by a request's context: whoever holds
// one made it with a maker of makers.ts. A page of somebody else answers like one that does not exist.
//
// Two rules keep the changes of this part from waiting on each other and on `forgetPersonal`:
// - `markPersonal(tx, who, 'pages', …)` is the FIRST write of every change, also when the mark
//   stands (`changePages`): it takes the lock of the user's row. Later than another write it
//   deadlocks with forgetting; left out, an erasure can miss rows. Behind it a user's changes run
//   one after another, so what one of them counted or did not find still holds when it writes.
//   `forgetPages` alone does without: forget.ts holds the user's row in its last transaction, and
//   its batches before that hold none.
// - Whoever changes or deletes more than one page of a user first reads them
//   `order by id for update`: the batches of forgetting do not hold the user's row, so without one
//   order they and a renumbering would wait on each other.
//
// What a change leaves behind names the user and nothing of the page (design D11), and neither does
// an error.
import { type ScreenDoc, screenSchema } from '@erp/api-contract/screen';
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Actor,
  COMMAND_ID,
  commitChange,
  type Json,
  markPersonal,
  ownColumns,
  ownRows,
  type PersonalUser,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { type ScreenContext, trimScreen } from '../assistant/screens.ts';
import type { TenantContext } from '../middleware/context.ts';

/** An own page as the start of the app names it; what is on it is read when it is opened. */
export interface OwnPage {
  id: string;
  title: string;
  position: number;
}

/** An own page as its owner's list names it: with the number a change of it has to send back. */
export interface ListedPage extends OwnPage {
  version: number;
}

/** The pages of `who` in the order of their menu, without what is on them. */
export async function listOwnPages(tx: TenantReadTx, who: PersonalUser): Promise<ListedPage[]> {
  const own = ownRows('personal_pages', who);
  const rows = await tx.query<{ id: string; title: string; position: number; version: number }>(
    `select id, title, position, version from tenant.personal_pages
      where ${own.text} order by position, id`,
    [...own.params],
  );
  return rows.map(({ id, title, position, version }) => ({ id, title, position, version }));
}

/** The same for the start of the app. */
export async function ownPages(tx: TenantReadTx, who: PersonalUser): Promise<OwnPage[]> {
  const pages = await listOwnPages(tx, who);
  return pages.map(({ id, title, position }) => ({ id, title, position }));
}

/**
 * Deletes a batch of the pages of `who`: how many were read `for update`, and how many of exactly
 * those went. The caller compares the two numbers, and asks again until nothing is read.
 */
export async function forgetPages(
  tx: TenantWriteTx,
  who: PersonalUser,
): Promise<{ read: number; deleted: number }> {
  const own = ownRows('personal_pages', who);
  const found = await tx.query<{ id: string }>(
    `select id from tenant.personal_pages where ${own.text} order by id limit $3 for update`,
    [...own.params, PERSONAL_LIMITS.batchRows],
  );
  if (found.length === 0) return { read: 0, deleted: 0 };
  const gone = await tx.query(
    `delete from tenant.personal_pages where ${own.text} and id = any($3::uuid[])
     returning 1 as deleted`,
    [...own.params, found.map(({ id }) => id)],
  );
  return { read: found.length, deleted: gone.length };
}

/** The page was changed since the version the caller named. It says nothing of the page. */
export class StalePageError extends Error {
  constructor() {
    super('the page was changed meanwhile');
    this.name = 'StalePageError';
  }
}

/** What a request puts on a page, as judged for `who`; or what is wrong with it. */
type Judged<T> = T | { issues: readonly ValidationIssue[] };

const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);

function accepted<T extends object>(page: Judged<T>): T {
  if ('issues' in page) throw new ValidationError([...page.issues]);
  return page;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id of a page as the database gives it; what is no id names no page. */
function pageIdOf(id: string): string {
  if (!UUID.test(id)) throw new NotFoundError();
  return id.toLowerCase();
}

/** A page as it is kept: its screen is what the owner might see when it was saved, not now. */
interface StoredPage {
  title: string;
  screen: unknown;
  version: number;
}

/**
 * The page `id` of `who` as it is kept; `NotFoundError` when they have no such page. No request may
 * be answered with it: `openOwnPage` is what makes an answer of it.
 */
async function readOwnPage(tx: TenantReadTx, who: PersonalUser, id: string): Promise<StoredPage> {
  const own = ownRows('personal_pages', who);
  const [page] = await tx.query<{ title: string; screen: unknown; version: number }>(
    `select title, screen, version from tenant.personal_pages
      where ${own.text} and id = $3::uuid`,
    [...own.params, pageIdOf(id)],
  );
  if (page === undefined) throw new NotFoundError();
  return { title: page.title, screen: page.screen, version: page.version };
}

/**
 * A stored screen cut to what the person of `ctx` may see at this moment, and the number of what
 * went; `screen: null` when nothing of it is left. The texts stay: they are the person's own. What
 * is no screen any more (damaged, an older form) is null with one part gone, and `damaged` is told
 * why; that error may hold what is stored. An error of the record store is thrown on: an empty page
 * would say that a right is gone. Nothing of an answer is kept for the next call.
 */
export async function cutOwnPage(
  ctx: ScreenContext,
  screen: unknown,
  damaged: (error: Error) => void = () => {},
): Promise<{ screen: ScreenDoc | null; removed: number }> {
  const stored = screenSchema.safeParse(screen);
  if (!stored.success) {
    damaged(stored.error);
    return { screen: null, removed: 1 };
  }
  return trimScreen(ctx, stored.data);
}

/** An own page as its owner may see it now. */
export interface OpenedPage extends StoredPage {
  screen: ScreenDoc | null;
  removed: number;
}

/**
 * The page `id` of `who`, cut to the rights of the person of `ctx`, who is `who`: the only way a
 * stored screen leaves the server. The row is not changed, so what went comes back with the right.
 */
export async function openOwnPage(
  ctx: TenantContext,
  who: PersonalUser,
  id: string,
): Promise<OpenedPage> {
  const { title, screen, version } = await ctx.db.read((tx) => readOwnPage(tx, who, id));
  const cut = await cutOwnPage(ctx, screen, (error) => {
    console.error('personal.page_damaged', { tenantId: who.tenantId, error: error.name });
  });
  return { title, ...cut, version };
}

/** One change of the pages of `who`: the mark, and with it the lock of their row, comes first. */
function changePages<T>(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  apply: (tx: TenantWriteTx) => Promise<T>,
  audit: (result: T) => Json = () => ({}),
): Promise<T> {
  return commitChange(db, {
    actor,
    action: 'personal.changed',
    object: { kind: 'personal', id: who.userId },
    // Whoever holds a `PersonalUser` may change that user's pages: its maker judged it.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await markPersonal(tx, who, 'pages', true);
      return apply(tx);
    },
    audit,
    events: () => [
      {
        topic: 'personal.changed',
        payload: { userId: who.userId },
        feed: { subject: 'personal', userId: who.userId },
      },
    ],
  });
}

/**
 * Runs a statement that stores a title or a page. A refusal of the data by PostgreSQL (SQLSTATE
 * class 22 or 23) carries the whole row in its `detail`, so only its code and the constraint's name
 * go on. A page can be short as JSON and too long for the column: `1e+300` has 301 digits there.
 */
async function storing<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const { code, constraint_name: constraint } = error as Record<string, unknown>;
    if (typeof code !== 'string' || !/^2[23][0-9A-Z]{3}$/.test(code)) throw error;
    if (constraint === 'personal_pages_screen_size') throw refuse('root', 'too_large');
    throw new Error(
      `personal: the page was refused (${code}${constraint ? ` ${String(constraint)}` : ''})`,
    );
  }
}

/** Ends a change whose command made a page before: it rolls back, and that page is the answer. */
class MadeBefore extends Error {
  constructor(readonly pageId: string) {
    super('personal: the command made its page before');
    this.name = 'MadeBefore';
  }
}

/**
 * Makes a page of `who`, last in their menu, and answers its id. A command that made a page which
 * is still there answers that one and writes nothing, whatever `page` is now; only then what is
 * wrong with `page` is reported, and then the limit (`{ path: 'pages', code: 'too_many' }`).
 */
export async function createOwnPage(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  commandId: string,
  page: Judged<{ title: string; screen: ScreenDoc }>,
): Promise<string> {
  if (!COMMAND_ID.test(commandId)) throw refuse('commandId', 'invalid_format');
  const own = ownRows('personal_pages', who);
  const id = newId();
  try {
    return await changePages(db, actor, who, async (tx) => {
      const [made] = await tx.query<{ id: string }>(
        `select id from tenant.personal_pages where ${own.text} and command_id = $3::uuid`,
        [...own.params, commandId],
      );
      if (made !== undefined) throw new MadeBefore(made.id);
      const { title, screen } = accepted(page);
      const [has] = await tx.query<{ pages: number; next: number }>(
        `select count(*)::int as pages, coalesce(max(position) + 1, 0)::int as next
           from tenant.personal_pages where ${own.text}`,
        [...own.params],
      );
      const { pages, next } = has as { pages: number; next: number };
      if (pages >= PERSONAL_LIMITS.pages) throw refuse('pages', 'too_many');
      const owner = ownColumns('personal_pages', who);
      await storing(() =>
        tx.query(
          `insert into tenant.personal_pages
             (${owner.columns}, id, title, screen, position, command_id)
           values (${owner.values}, $3::uuid, $4, $5::jsonb, $6::int, $7::uuid)`,
          [...owner.params, id, title, JSON.stringify(screen), next, commandId],
        ),
      );
      return id;
    });
  } catch (error) {
    if (error instanceof MadeBefore) return error.pageId;
    throw error;
  }
}

/**
 * Changes the page `id` of `who` and answers its new version: the title and the screen that are not
 * null, and its place among the pages of `who` when `position` is given. `NotFoundError` when they
 * have no such page, then `StalePageError` for another version, then what is wrong with `page`.
 */
export async function updateOwnPage(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  id: string,
  page: Judged<{ title: string | null; screen: ScreenDoc | null }>,
  { expectedVersion, position }: { expectedVersion: number; position?: number | undefined },
): Promise<number> {
  const pageId = pageIdOf(id);
  const own = ownRows('personal_pages', who);
  return changePages(db, actor, who, async (tx) => {
    // All of them for a new place, in the one order of the locks (the head of this file).
    const rows = await tx.query<{ id: string; position: number; version: number }>(
      `select id, position, version from tenant.personal_pages
        where ${own.text} and ($3::uuid is null or id = $3::uuid)
        order by id for update`,
      [...own.params, position === undefined ? pageId : null],
    );
    const found = rows.find((row) => row.id === pageId);
    if (found === undefined) throw new NotFoundError();
    if (found.version !== expectedVersion) throw new StalePageError();
    const { title, screen } = accepted(page);
    if (position !== undefined) {
      // They came in the order of their ids, which decides between two in one place, as in the menu.
      const order = rows
        .toSorted((a, b) => a.position - b.position)
        .flatMap((row) => (row.id === pageId ? [] : [row.id]));
      order.splice(position, 0, pageId);
      await tx.query(
        `update tenant.personal_pages p set position = placed.place - 1
           from unnest($3::uuid[]) with ordinality as placed (id, place)
          where ${ownRows('personal_pages', who, 'p').text}
            and p.id = placed.id and p.position <> placed.place - 1`,
        [...own.params, order],
      );
    }
    const [changed] = await storing(() =>
      tx.query<{ version: number }>(
        `update tenant.personal_pages
            set title = coalesce($4::text, title), screen = coalesce($5::jsonb, screen),
                version = version + 1, updated_at = now()
          where ${own.text} and id = $3::uuid
          returning version`,
        [...own.params, pageId, title, screen === null ? null : JSON.stringify(screen)],
      ),
    );
    return (changed as { version: number }).version;
  });
}

/**
 * Deletes the page `id` of `who` for good. `NotFoundError`, and nothing written, when they have no
 * such page. The audit row carries the last version of the page and nothing else: a restore that
 * brings it back reads it there (`REMOVALS` of the restore) and gives it a higher one, so that no
 * browser holds the number of another state. The number names no page, and neither the log nor the
 * export of the workspace shows the row (`hiddenFromTenant`).
 */
export async function removeOwnPage(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  id: string,
): Promise<void> {
  const pageId = pageIdOf(id);
  const own = ownRows('personal_pages', who);
  await changePages(
    db,
    actor,
    who,
    async (tx) => {
      const [page] = await tx.query<{ version: number }>(
        `select version from tenant.personal_pages where ${own.text} and id = $3::uuid for update`,
        [...own.params, pageId],
      );
      if (page === undefined) throw new NotFoundError();
      await tx.query(`delete from tenant.personal_pages where ${own.text} and id = $3::uuid`, [
        ...own.params,
        pageId,
      ]);
      // Nobody adds one meanwhile: every change of the part holds the user's row.
      const left = await tx.query(
        `select 1 as one from tenant.personal_pages where ${own.text} limit 1`,
        [...own.params],
      );
      if (left.length === 0) await markPersonal(tx, who, 'pages', false);
      return page.version;
    },
    (version) => ({ version }),
  );
}

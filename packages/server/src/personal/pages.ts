// A user's own pages, `tenant.personal_pages` (autobuild/SPEC.md Q47.301, Q47.305; docs/design/part-47.md
// section 4). Every function takes a `PersonalUser` and never a request's context: whoever holds one
// made it with a maker of makers.ts. A page of somebody else answers like one that does not exist.
//
// Two rules keep the changes of this part from waiting on each other and on `forgetPersonal`:
// - `markPersonal(tx, who, 'pages', …)` is the FIRST write of every change, also when the mark
//   stands: it takes the lock of the user's row. Later than another write it deadlocks with
//   forgetting; left out, an erasure can miss rows. `forgetPages` alone does without: forget.ts
//   holds the user's row in its last transaction, and its batches before that hold none.
// - Whoever changes or deletes more than one page of a user first reads them
//   `order by id for update`: the batches of forgetting do not hold the user's row, so without one
//   order they and a renumbering would wait on each other.
//
// What a change leaves behind names the user and nothing of the page (design D11).
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Actor,
  commitChange,
  markPersonal,
  ownRows,
  type PersonalUser,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { NotFoundError } from '@erp/records';

/** An own page as the start of the app names it; what is on it is read when it is opened. */
export interface OwnPage {
  id: string;
  title: string;
  position: number;
}

/** The pages of `who` in the order of their menu, without what is on them. */
export async function ownPages(tx: TenantReadTx, who: PersonalUser): Promise<OwnPage[]> {
  const own = ownRows('personal_pages', who);
  const rows = await tx.query<{ id: string; title: string; position: number }>(
    `select id, title, position from tenant.personal_pages where ${own.text} order by position, id`,
    [...own.params],
  );
  return rows.map(({ id, title, position }) => ({ id, title, position }));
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
  const own = ownRows('personal_pages', who);
  await commitChange(db, {
    actor,
    action: 'personal.changed',
    object: { kind: 'personal', id: who.userId },
    // Whoever holds a `PersonalUser` may change that user's pages: its maker judged it.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await markPersonal(tx, who, 'pages', true);
      const [page] = await tx.query<{ version: number }>(
        `select version from tenant.personal_pages where ${own.text} and id = $3::uuid for update`,
        [...own.params, id],
      );
      if (page === undefined) throw new NotFoundError();
      await tx.query(`delete from tenant.personal_pages where ${own.text} and id = $3::uuid`, [
        ...own.params,
        id,
      ]);
      // Nobody adds one meanwhile: every change of the part holds the user's row.
      const left = await tx.query(
        `select 1 as one from tenant.personal_pages where ${own.text} limit 1`,
        [...own.params],
      );
      if (left.length === 0) await markPersonal(tx, who, 'pages', false);
      return page.version;
    },
    audit: (version) => ({ version }),
    events: () => [
      {
        topic: 'personal.changed',
        payload: { userId: who.userId },
        feed: { subject: 'personal', userId: who.userId },
      },
    ],
  });
}

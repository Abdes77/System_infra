// Every statement on `tenant.personal_layouts` (migration 4710; docs/design/part-47.md, section 4):
// how one user arranged the app, a row per target. Each takes the transaction it runs in and a
// `PersonalUser`, whose rows alone it reaches (`ownRows`, `ownColumns`).
//
// Every function that changes something calls `markPersonal` as its first write. That takes the lock
// of the user's row and holds it to the end of the transaction, so two requests of one user come one
// after the other: the limits are counted, and the keys deleted, without a race. `forgetLayouts`
// alone marks nobody: it runs under that lock already (`forgetLast`), and the mark would take
// `gone_since` off a leaver who is being forgotten, or leave a row of `personal_users` behind.
import { personalSchema } from '@erp/api-contract';
import { PERSONAL_LIMITS, type PersonalLayout } from '@erp/config';
import {
  markPersonal,
  ownColumns,
  ownRows,
  type PersonalUser,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';

/** The target that is no page. */
export const NAVIGATION = 'navigation';

/** The form of one layout, as the answer of `config.resolved` has it. */
const layoutSchema = personalSchema.shape.layouts.valueType;

/** What a row holds as a layout; null when it is not one (a row somebody damaged). */
export function layoutOf(stored: unknown): PersonalLayout | null {
  const read = layoutSchema.safeParse(stored);
  return read.success ? read.data : null;
}

/** Every target `who` arranged, with what the row holds: judge it by `layoutOf`. */
export async function readLayouts(
  tx: TenantReadTx,
  who: PersonalUser,
): Promise<{ target: string; layout: unknown }[]> {
  const own = ownRows('personal_layouts', who);
  return tx.query<{ target: string; layout: unknown }>(
    `select target, layout from tenant.personal_layouts where ${own.text} order by target`,
    [...own.params],
  );
}

/** Whether `who` has a layout of `target` now: a look, which holds no lock and marks nobody. */
export async function hasLayout(
  tx: TenantReadTx,
  who: PersonalUser,
  target: string,
): Promise<boolean> {
  const own = ownRows('personal_layouts', who);
  const found = await tx.query(
    `select 1 from tenant.personal_layouts where ${own.text} and target = $3`,
    [...own.params, target],
  );
  return found.length > 0;
}

/**
 * The layout of one target and the one before it, locked for a change; null without a row. What is
 * no layout counts as an empty one, so that a damaged row can be arranged anew.
 */
export async function lockLayout(
  tx: TenantWriteTx,
  who: PersonalUser,
  target: string,
): Promise<{ layout: PersonalLayout; previous: PersonalLayout | null } | null> {
  await markPersonal(tx, who, 'layout', true);
  const own = ownRows('personal_layouts', who);
  const [row] = await tx.query<{ layout: unknown; previous: unknown }>(
    `select layout, previous from tenant.personal_layouts
      where ${own.text} and target = $3 for update`,
    [...own.params, target],
  );
  if (row === undefined) return null;
  return { layout: layoutOf(row.layout) ?? {}, previous: layoutOf(row.previous) };
}

const tooLarge = (path: 'target' | 'ops') => new ValidationError([{ path, code: 'too_large' }]);
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/**
 * Throws when `who` has more than they may: rows, or bytes, for which a row counts as the larger of
 * its two layouts. So an undo never passes the limit, and a change to a smaller layout never makes
 * a row count more. Called after the write, which the throw takes back with the transaction.
 */
async function holdLimits(tx: TenantWriteTx, who: PersonalUser): Promise<void> {
  const own = ownRows('personal_layouts', who);
  const rows = await tx.query<{ layout: unknown; previous: unknown }>(
    `select layout, previous from tenant.personal_layouts where ${own.text}`,
    [...own.params],
  );
  if (rows.length > PERSONAL_LIMITS.layoutTargets) throw tooLarge('target');
  let bytes = 0;
  for (const { layout, previous } of rows) {
    bytes += Math.max(bytesOf(layout), bytesOf(previous ?? {}));
  }
  if (bytes > PERSONAL_LIMITS.layoutBytes) throw tooLarge('ops');
}

/**
 * Stores the layout of a target; what stood there becomes `previous`. One equal to the stored one
 * writes nothing, so a request sent twice keeps what undo goes back to.
 */
export async function writeLayout(
  tx: TenantWriteTx,
  who: PersonalUser,
  target: string,
  layout: PersonalLayout,
): Promise<void> {
  await markPersonal(tx, who, 'layout', true);
  const own = ownColumns('personal_layouts', who);
  const written = await tx.query(
    `insert into tenant.personal_layouts as mine (${own.columns}, target, layout)
     values (${own.values}, $3, $4::jsonb)
     on conflict (${own.columns}, target) do update
        set previous = mine.layout, layout = excluded.layout,
            version = mine.version + 1, updated_at = now()
      where ${ownRows('personal_layouts', who, 'mine').text} and mine.layout <> excluded.layout
     returning 1 as written`,
    [...own.params, target, JSON.stringify(layout)],
  );
  if (written.length > 0) await holdLimits(tx, who);
}

/**
 * Undo: the layout and the one before it change places, so that undoing twice is where it began. No
 * layout before counts as an empty one, the company's order. Answers the layout that stands now;
 * null without a row, and then the caller takes the transaction back with the mark it set.
 */
export async function swapLayout(
  tx: TenantWriteTx,
  who: PersonalUser,
  target: string,
): Promise<PersonalLayout | null> {
  await markPersonal(tx, who, 'layout', true);
  const own = ownRows('personal_layouts', who);
  const [row] = await tx.query<{ layout: unknown }>(
    `update tenant.personal_layouts
        set layout = coalesce(previous, '{}'::jsonb), previous = layout,
            version = version + 1, updated_at = now()
      where ${own.text} and target = $3
     returning layout`,
    [...own.params, target],
  );
  if (row === undefined) return null;
  await holdLimits(tx, who);
  return layoutOf(row.layout) ?? {};
}

/** Deletes the rows of exactly these targets; answers how many went. */
async function deleteTargets(
  tx: TenantWriteTx,
  who: PersonalUser,
  targets: readonly string[],
): Promise<number> {
  const own = ownRows('personal_layouts', who);
  const gone = await tx.query(
    `delete from tenant.personal_layouts
      where ${own.text} and target = any($3::text[]) returning 1 as deleted`,
    [...own.params, targets],
  );
  return gone.length;
}

/**
 * Reset: deletes the layout of a target, or with null all of them; answers how many went. The same
 * writing statements are sent whether or not there was one: the mark, one delete, and the one that
 * takes the mark off when no row is left.
 */
export async function dropLayouts(
  tx: TenantWriteTx,
  who: PersonalUser,
  target: string | null,
): Promise<number> {
  await markPersonal(tx, who, 'layout', true);
  const own = ownRows('personal_layouts', who);
  const found = await tx.query<{ target: string }>(
    `select target from tenant.personal_layouts
      where ${own.text} and ($3::text is null or target = $3::text) order by target for update`,
    [...own.params, target],
  );
  const deleted = await deleteTargets(
    tx,
    who,
    found.map((row) => row.target),
  );
  if (deleted !== found.length) {
    throw new Error('personal: a reset did not delete exactly the rows it read');
  }
  const mine = ownRows('personal_users', who, 'mine');
  await tx.query(
    `update tenant.personal_users as mine set has_layout = false
      where ${mine.text} and not exists (
        select 1 from tenant.personal_layouts as rest
         where ${ownRows('personal_layouts', who, 'rest').text})`,
    [...mine.params],
  );
  return deleted;
}

/** One batch of forgetting `who`: how many rows were read, and how many of exactly those deleted. */
export async function forgetLayouts(
  tx: TenantWriteTx,
  who: PersonalUser,
): Promise<{ read: number; deleted: number }> {
  const own = ownRows('personal_layouts', who);
  const found = await tx.query<{ target: string }>(
    `select target from tenant.personal_layouts
      where ${own.text} order by target limit $3 for update`,
    [...own.params, PERSONAL_LIMITS.batchRows],
  );
  if (found.length === 0) return { read: 0, deleted: 0 };
  const deleted = await deleteTargets(
    tx,
    who,
    found.map((row) => row.target),
  );
  return { read: found.length, deleted };
}

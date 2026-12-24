// The place catalogue in use as a change that can be undone (kind `catalogue`, subject `places`).
// The switch itself, its lock and the order of the states are the function
// `platform_api.finder_catalogue_activate` (migration 3900).
import type { SqlRunner } from '@erp/db';
import { noteFinderChange } from './note.ts';
import type { FinderChangeKind } from './types.ts';

const KIND = 'catalogue';
const SUBJECT = 'places';

const ACTIVATE = 'select platform_api.finder_catalogue_activate($1::text, $2::text)';

/** The value as the record holds it: `{ release }`, or null when none is in use. */
const inUse = (release: string | null) => (release === null ? null : { release });

/** The release of such a value; undefined for anything else. */
function releaseOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  const release = (value as { release?: unknown } | undefined)?.release;
  return typeof release === 'string' ? release : undefined;
}

/** The code the function refused with (`CATALOGUE_CHANGED`, ...); null for any other error. */
function refusalOf(error: unknown): string | null {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'P0001' && typeof e.message === 'string' ? e.message : null;
}

/**
 * Puts `release` in use for every tenant and notes the change, both in `tx`; answers the release
 * that was in use before. One that is in use already stays, and nothing is noted. A refusal of the
 * function is thrown as it is (`code` P0001, the message is the code): `CATALOGUE_NOT_FOUND`,
 * `CATALOGUE_NOT_READY` (still importing, or its files are gone), `CATALOGUE_CHANGED` (somebody else
 * switched at the same time). `tx` cannot be committed after it.
 */
export async function activateCatalogue(
  tx: SqlRunner,
  change: { release: string; reason: string; by: string },
): Promise<{ previous: string | null }> {
  const [row] = await tx.query<{ release: string | null }>(
    'select platform_api.finder_catalogue_active() as release',
  );
  const previous = row?.release ?? null;
  await tx.query(ACTIVATE, [change.release, previous]);
  if (previous !== change.release) {
    await noteFinderChange(tx, {
      kind: KIND,
      subject: SUBJECT,
      before: inUse(previous),
      after: inUse(change.release),
      reason: change.reason,
      by: change.by,
    });
  }
  return { previous };
}

/** The line of `FINDER_CHANGE_KINDS`. */
export const catalogueChange: FinderChangeKind = {
  permission: 'advertising.manage',
  async undo(tx, { subject, before, after }) {
    const back = releaseOf(before);
    const present = releaseOf(after);
    if (subject !== SUBJECT || back === undefined || present === undefined) return 'not_undoable';
    try {
      await tx.query(ACTIVATE, [back, present]);
      return 'undone';
    } catch (error) {
      switch (refusalOf(error)) {
        case 'CATALOGUE_CHANGED':
          return 'changed_since';
        // The files of the release were removed, or it is no longer known at all.
        case 'CATALOGUE_NOT_READY':
        case 'CATALOGUE_NOT_FOUND':
          return 'not_undoable';
        default:
          throw error;
      }
    }
  },
};

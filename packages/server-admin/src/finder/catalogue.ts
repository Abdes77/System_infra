// The place catalogue in use as a change that can be undone (kind `catalogue`, subject `places`).
// The switch itself, its lock and the order of the states are the function
// `platform_api.finder_catalogue_activate` (migration 3900).
//
// A release is only switched on when its index files are the ones that were imported: they are read
// from the store before the transaction (`checkCatalogueFiles`), and under the lock of the switch the
// row must still name what was compared.
import { authDb, type SqlRunner } from '@erp/db';
import { objectStore } from '@erp/server/adapters';
import { indexesAreRight, type SharedStore } from '@erp/server/finder/catalogue';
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

/** What was compared of a release: the hash its row named per country, and whether each file had it. */
export interface CheckedFiles {
  hashes: Record<string, unknown>;
  right: boolean;
}

/** Its files are not those of the row, cannot be read, or were not compared. Nothing was changed. */
export class CatalogueFilesError extends Error {
  constructor(release: string) {
    super(`finder: the index files of ${release} are not those that were imported`);
    this.name = 'CatalogueFilesError';
  }
}

/** The hash the row names for each of its countries, null for one without; undefined: no such row. */
async function hashesOf(
  db: SqlRunner,
  release: string,
): Promise<{ hashes: Record<string, unknown>; mayGo: boolean } | undefined> {
  const [row] = await db.query<{ countries: Record<string, unknown>; may_go: boolean }>(
    `select countries, state <> 'importing' and cleaned_at is null as may_go
       from platform.finder_catalogues where release = $1::text`,
    [release],
  );
  if (!row) return undefined;
  const hashes = Object.entries(row.countries).map(([country, noted]) => [
    country,
    (noted as { index?: unknown } | null)?.index ?? null,
  ]);
  return { hashes: Object.fromEntries(hashes), mayGo: row.may_go };
}

/**
 * Reads the index file of every country of `release` once and compares it with its row. To be called
 * outside a transaction. Nothing is read of a release that cannot be switched on anyway: the switch
 * says why. One that names no country has no file to compare.
 */
export async function checkCatalogueFiles(
  release: string,
  store: SharedStore | null = objectStore(),
): Promise<CheckedFiles> {
  const known = await hashesOf(authDb('admin'), release);
  if (!known?.mayGo) return { hashes: known?.hashes ?? {}, right: false };
  const { hashes } = known;
  const texts = Object.fromEntries(
    Object.entries(hashes).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  return {
    hashes,
    right: await indexesAreRight(store, { release, index: texts }, Object.keys(hashes)),
  };
}

/** Under the lock of the switch, which nobody else's `finder_catalogue_put` passes. */
async function filesAreRight(
  tx: SqlRunner,
  release: string,
  checked: CheckedFiles,
): Promise<boolean> {
  const now = (await hashesOf(tx, release))?.hashes ?? {};
  const countries = Object.keys(now);
  return (
    checked.right &&
    countries.length === Object.keys(checked.hashes).length &&
    countries.every(
      (country) =>
        Object.hasOwn(checked.hashes, country) && checked.hashes[country] === now[country],
    )
  );
}

/** Nothing was compared: enough only for a release that names no country. */
const NOT_CHECKED: CheckedFiles = { hashes: {}, right: true };

/**
 * Puts `release` in use for every tenant and notes the change, both in `tx`; answers the release
 * that was in use before. One that is in use already stays, and nothing is noted. A refusal of the
 * function is thrown as it is (`code` P0001, the message is the code): `CATALOGUE_NOT_FOUND`,
 * `CATALOGUE_NOT_READY` (still importing, or its files are gone), `CATALOGUE_CHANGED` (somebody else
 * switched at the same time). `tx` cannot be committed after it. `checked` is what
 * `checkCatalogueFiles` answered before `tx` began; without it, or when the row names something else by
 * now, `CatalogueFilesError`, and `tx` must be rolled back.
 */
export async function activateCatalogue(
  tx: SqlRunner,
  change: { release: string; reason: string; by: string },
  checked: CheckedFiles = NOT_CHECKED,
): Promise<{ previous: string | null }> {
  const [row] = await tx.query<{ release: string | null }>(
    'select platform_api.finder_catalogue_active() as release',
  );
  const previous = row?.release ?? null;
  await tx.query(ACTIVATE, [change.release, previous]);
  if (!(await filesAreRight(tx, change.release, checked)))
    throw new CatalogueFilesError(change.release);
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
  async prepare({ before }) {
    const back = releaseOf(before);
    return back ? checkCatalogueFiles(back) : NOT_CHECKED;
  },
  async undo(tx, { subject, before, after }, _by, prepared = NOT_CHECKED) {
    const back = releaseOf(before);
    const present = releaseOf(after);
    if (subject !== SUBJECT || back === undefined || present === undefined) return 'not_undoable';
    try {
      await tx.query(ACTIVATE, [back, present]);
      // Back to no release needs no file.
      return back === null || (await filesAreRight(tx, back, prepared as CheckedFiles))
        ? 'undone'
        : 'not_undoable';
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

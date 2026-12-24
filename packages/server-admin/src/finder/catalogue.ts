// The place catalogue in use as a change that can be undone (kind `catalogue`, subject `places`).
// The switch itself, its lock and the order of the states are the function
// `platform_api.finder_catalogue_activate` (migration 3900).
//
// A release is only switched on when its index files are the ones that were imported: they are read
// from the store before the transaction (`checkCatalogueFiles`), and under the lock of the switch the
// row must still name what was compared. And it is switched on for what it holds, not for its name: the
// caller gives the `content` it looked at, the record of the change keeps it, and both are compared
// under that lock. A release that was imported again in the meantime has another one.
import { createHash } from 'node:crypto';
import { authDb, type SqlRunner } from '@erp/db';
import { objectStore } from '@erp/server/adapters';
import { indexesAreRight, type SharedStore } from '@erp/server/finder/catalogue';
import { noteFinderChange } from './note.ts';
import type { FinderChangeKind } from './types.ts';

const KIND = 'catalogue';
const SUBJECT = 'places';

const ACTIVATE = 'select platform_api.finder_catalogue_activate($1::text, $2::text)';

/** A release, and what it holds (`contentOf`). */
interface Held {
  release: string;
  content: string;
}

/** The value as the record holds it, null for no release; undefined for anything else. */
function heldOf(value: unknown): Held | null | undefined {
  if (value === null) return null;
  const { release, content } = (value ?? {}) as Record<string, unknown>;
  return typeof release === 'string' && typeof content === 'string'
    ? { release, content }
    : undefined;
}

/** The code the function refused with (`CATALOGUE_CHANGED`, ...); null for any other error. */
function refusalOf(error: unknown): string | null {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'P0001' && typeof e.message === 'string' ? e.message : null;
}

/** What was compared of a release: what its row named, and whether each file was that. */
export interface CheckedFiles {
  /** Null: there was no such release. */
  content: string | null;
  right: boolean;
}

/** Its files are not those of the row, cannot be read, or were not compared. Nothing was changed. */
export class CatalogueFilesError extends Error {
  constructor(release: string) {
    super(`finder: the index files of ${release} are not those that were imported`);
    this.name = 'CatalogueFilesError';
  }
}

/** The release holds something else than what was looked at. Nothing was changed. */
export class CatalogueChangedError extends Error {
  constructor(release: string) {
    super(`finder: ${release} was imported again since it was looked at`);
    this.name = 'CatalogueChangedError';
  }
}

/** The hash the import noted for the index of a country; null when it noted none. */
const hashOf = (noted: unknown): unknown => (noted as { index?: unknown } | null)?.index ?? null;

/**
 * Stands for what a release holds: 32 hex digits made of its name and the hash of the index of each
 * country (`countries` of the row). An index names the hash of every other file, so a release of
 * another content has another value.
 */
export function contentOf(release: string, countries: Readonly<Record<string, unknown>>): string {
  const hashes = Object.keys(countries)
    .sort()
    .map((country) => [country, hashOf(countries[country])]);
  return createHash('sha256')
    .update(JSON.stringify([release, hashes]))
    .digest('hex')
    .slice(0, 32);
}

interface Noted {
  countries: Record<string, unknown>;
  content: string;
  mayGo: boolean;
}

async function rowOf(db: SqlRunner, release: string): Promise<Noted | undefined> {
  const [row] = await db.query<{ countries: Record<string, unknown>; may_go: boolean }>(
    `select countries, state <> 'importing' and cleaned_at is null as may_go
       from platform.finder_catalogues where release = $1::text`,
    [release],
  );
  return (
    row && {
      countries: row.countries,
      content: contentOf(release, row.countries),
      mayGo: row.may_go,
    }
  );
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
  const known = await rowOf(authDb('admin'), release);
  if (!known?.mayGo) return { content: known?.content ?? null, right: false };
  const hashes = Object.fromEntries(
    Object.entries(known.countries)
      .map(([country, noted]) => [country, hashOf(noted)])
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
  return {
    content: known.content,
    right: await indexesAreRight(store, { release, index: hashes }, Object.keys(known.countries)),
  };
}

/** Under the lock of the switch, which nobody else's `finder_catalogue_put` passes. */
const contentNow = async (tx: SqlRunner, release: string): Promise<string> =>
  (await rowOf(tx, release))?.content ?? '';

/**
 * Whether `checked` is of what the release holds now. Nothing compared is enough only for a release
 * that names no country.
 */
const isRight = (release: string, now: string, checked: CheckedFiles | undefined): boolean =>
  checked ? checked.right && checked.content === now : now === contentOf(release, {});

/**
 * Puts `release` in use for every tenant and notes the change, both in `tx`; answers the release
 * that was in use before. One that is in use already stays, and nothing is noted. A refusal of the
 * function is thrown as it is (`code` P0001, the message is the code): `CATALOGUE_NOT_FOUND`,
 * `CATALOGUE_NOT_READY` (still importing, or its files are gone), `CATALOGUE_CHANGED` (somebody else
 * switched at the same time). `CatalogueChangedError`: it does not hold `content` (`contentOf`), which
 * the caller looked at. `checked` is what `checkCatalogueFiles` answered before `tx` began; without it,
 * or when the row names something else by now, `CatalogueFilesError`. After any of them `tx` must be
 * rolled back.
 */
export async function activateCatalogue(
  tx: SqlRunner,
  change: { release: string; content: string; reason: string; by: string },
  checked?: CheckedFiles,
): Promise<{ previous: string | null }> {
  const { release, content } = change;
  const [row] = await tx.query<{ release: string | null }>(
    'select platform_api.finder_catalogue_active() as release',
  );
  const previous = row?.release ?? null;
  await tx.query(ACTIVATE, [release, previous]);
  const now = await contentNow(tx, release);
  if (now !== content) throw new CatalogueChangedError(release);
  if (!isRight(release, now, checked)) throw new CatalogueFilesError(release);
  if (previous !== release) {
    const before: Held | null =
      previous === null ? null : { release: previous, content: await contentNow(tx, previous) };
    const after: Held = { release, content };
    await noteFinderChange(tx, {
      kind: KIND,
      subject: SUBJECT,
      before,
      after,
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
    const back = heldOf(before);
    return back ? checkCatalogueFiles(back.release) : undefined;
  },
  async undo(tx, { subject, before, after }, _by, prepared) {
    const back = heldOf(before);
    const present = heldOf(after);
    if (subject !== SUBJECT || back === undefined || present === undefined) return 'not_undoable';
    try {
      await tx.query(ACTIVATE, [back?.release ?? null, present?.release ?? null]);
      // Either of them may have been cleaned and imported again under its old name.
      for (const held of [present, back])
        if (held && (await contentNow(tx, held.release)) !== held.content) return 'changed_since';
      // Back to no release needs no file.
      return back === null ||
        isRight(back.release, back.content, prepared as CheckedFiles | undefined)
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

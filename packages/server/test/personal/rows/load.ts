// The rows of every track of the part: each file of this folder but types.ts and this one, loaded
// whole, so that a track adds its file and edits nothing else.
import type { FeatureKey } from '@erp/config';
import type { PersonalRow, PersonalRows, PersonalRowsFile } from './types.ts';

const files = import.meta.glob<Partial<PersonalRowsFile>>(['./*.ts', '!./types.ts', '!./load.ts'], {
  eager: true,
});

/** The rows of several files as one; a file without `rows` or a path in two files is a mistake. */
export function mergeRows(
  from: Readonly<Record<string, Partial<PersonalRowsFile>>>,
): Record<string, PersonalRow> {
  const all: Record<string, PersonalRow> = {};
  for (const [file, { rows }] of Object.entries(from)) {
    if (rows === undefined) throw new Error(`${file} exports no rows`);
    for (const [path, row] of Object.entries(rows)) {
      if (Object.hasOwn(all, path)) throw new Error(`${path} has rows in two files (${file})`);
      all[path] = row;
    }
  }
  return all;
}

/** The rows of the procedures, by path. */
export const personalRows: PersonalRows = mergeRows(files);

/** The features the rows need beside the four of the part. */
export const personalRowFeatures: readonly FeatureKey[] = [
  ...new Set(Object.values(files).flatMap((file) => file.features ?? [])),
];

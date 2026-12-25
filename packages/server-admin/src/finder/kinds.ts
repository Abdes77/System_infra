// Every kind of change that holds for all tenants of lead finding, one line a kind. A constant and
// no registration at run time: a kind that one process does not know could not be undone there.
// The file of a kind takes `noteFinderChange` from `note.ts`, not from `changes.ts`, which reads
// this record.
import { catalogueChange } from './catalogue.ts';
import { removalChange } from './removals.ts';
import type { FinderChangeKind } from './types.ts';

export const FINDER_CHANGE_KINDS: Readonly<Record<string, FinderChangeKind>> = {
  catalogue: catalogueChange,
  removal: removalChange,
};

/** The kind of that name; undefined for one nobody knows (`constructor` is a name too). */
export const finderChangeKind = (kind: string): FinderChangeKind | undefined =>
  Object.hasOwn(FINDER_CHANGE_KINDS, kind) ? FINDER_CHANGE_KINDS[kind] : undefined;

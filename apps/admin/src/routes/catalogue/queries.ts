// The queries of `/catalogue` (`finder.*` of the staff API), and what the server said when it
// refused a change. Every key begins with `CATALOGUE_KEY`: a change of one part shows in the others.
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, errorCode, issuesOf } from '../../api';
import { conflictReason } from '../../views/page-parts';

export const CATALOGUE_KEY = ['catalogue'];

export const releasesQuery = () =>
  queryOptions({
    queryKey: [...CATALOGUE_KEY, 'releases'],
    queryFn: () => api.finder.catalogue.list({}),
  });

export const changesQuery = (kind: string | null) =>
  infiniteQueryOptions({
    queryKey: [...CATALOGUE_KEY, 'changes', kind],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.finder.changes.list({
        ...(kind === null ? {} : { kind }),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.next ?? undefined,
  });

export const removalsQuery = () =>
  infiniteQueryOptions({
    queryKey: [...CATALOGUE_KEY, 'removals'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.finder.removals.list(pageParam ? { cursor: pageParam } : {}),
    getNextPageParam: (last) => last.next ?? undefined,
  });

/** The rows of all pages; a new row moves the pages along, and one can then stand on two of them. */
export const rowsOf = <T extends { id: string }>(rows: readonly T[]): T[] => [
  ...new Map(rows.map((row) => [row.id, row])).values(),
];

/** One thing the server refused: a field with its code, or the code of the whole call (`field` null). */
export interface Refusal {
  field: string | null;
  code: string;
}

/**
 * Why the server refused, and so that it changed nothing. Null when it gave no such answer (the
 * connection broke, an error of its own): then nobody knows here whether the change was made.
 */
export function refusalsOf(error: unknown): Refusal[] | null {
  const code = errorCode(error);
  if (code === 'CONFLICT') return [{ field: null, code: conflictReason(error) ?? 'unknown' }];
  if (code === 'VALIDATION') {
    const issues = issuesOf(error).map((issue) => ({ field: issue.path, code: issue.code }));
    return issues.length > 0 ? issues : [{ field: null, code: 'unknown' }];
  }
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') {
    return [{ field: null, code: code.toLowerCase() }];
  }
  return null;
}

/**
 * The keys of the sentence for a refused change of a kind. The refusals of `useSameStaff`, which
 * sent nothing, have theirs with the shared parts.
 */
export const refusedKeys = (kind: 'add' | 'use' | 'undo', code: string): string[] => [
  `catalogue.${kind}.refused.${code}`,
  ...(code === 'other_staff' || code === 'who_unread' ? [`pageParts.issue.${code}`] : []),
  'catalogue.refused',
];

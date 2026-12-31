// The reads of the page of the public links, in the app's query client (where the page's `loadData`
// puts the first of them). An address of a link is never in one of them.
import { infiniteQueryOptions, keepPreviousData, queryOptions } from '@tanstack/react-query';
import { api } from '../../../api';

export type PortalLinkRow = Awaited<ReturnType<typeof api.portalLinks.list>>['links'][number];
export type LinkOptions = Awaited<ReturnType<typeof api.portalLinks.options>>;

/** Both questions of the list begin with it. */
export const LINKS_KEY = ['portal-links'] as const;
const LINKS_PAGE = 50;
/** The most ids one `people.list` takes (the contract's limit). */
const PEOPLE_IDS_MAX = 100;

/** The links, newest first; those that ended or were revoked only with `ended`. */
export const linksQuery = (ended: boolean) =>
  infiniteQueryOptions({
    queryKey: [...LINKS_KEY, { ended }],
    queryFn: ({ pageParam }) =>
      api.portalLinks.list({
        limit: LINKS_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
        ...(ended ? { includeEnded: true } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
    // Without a connection it fails at once, and the page says so.
    networkMode: 'always',
  });

/** The names of who made the links, by user id; one who is no member any more is not in it. */
export const makersQuery = (ids: readonly string[]) =>
  queryOptions({
    queryKey: ['portal-link-makers', ids],
    queryFn: async (): Promise<Record<string, string>> => {
      const calls = [];
      for (let at = 0; at < ids.length; at += PEOPLE_IDS_MAX) {
        calls.push(api.people.list({ ids: ids.slice(at, at + PEOPLE_IDS_MAX) }));
      }
      const answers = await Promise.all(calls);
      return Object.fromEntries(answers.flatMap(({ people }) => people.map((p) => [p.id, p.name])));
    },
    placeholderData: keepPreviousData,
    networkMode: 'always',
  });

/**
 * What one record can be shared through. An entry of its own for each record, so an answer never
 * stands under another one, and none is kept: what may be shared is asked again each time.
 */
export const optionsQuery = (typeId: string, recordId: string) =>
  queryOptions({
    queryKey: ['portal-link-options', typeId, recordId],
    queryFn: () => api.portalLinks.options({ typeId, recordId }),
    staleTime: 0,
    gcTime: 0,
    networkMode: 'always',
  });

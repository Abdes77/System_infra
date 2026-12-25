// What the imports page reads, shared by the page, its parts and the route's loader.
import { api } from '../../../api';

export type Schedule = Awaited<ReturnType<typeof api.importSchedules.list>>['items'][number];
export type Run = Schedule['runs'][number];

/** The most ids one `people.list` takes (the contract's limit). */
const PEOPLE_IDS_MAX = 100;

export const SCHEDULES_KEY = ['importSchedules'] as const;
export const schedulesQuery = () => ({
  queryKey: SCHEDULES_KEY,
  queryFn: () => api.importSchedules.list(),
});

/** The same key and call as the connections page. */
export const connectionsQuery = () => ({
  queryKey: ['connections'] as const,
  queryFn: () => api.connections.list(),
  retry: false,
});

export const ownerIds = (items: readonly Schedule[]): string[] =>
  [...new Set(items.map((s) => s.ownerUserId))].sort();

/** The names of the owners by user id, asked for at most `PEOPLE_IDS_MAX` at a time. */
export const namesQuery = (ids: readonly string[]) => ({
  queryKey: ['importSchedules', 'people', ids] as const,
  queryFn: async (): Promise<Record<string, string>> => {
    const calls = [];
    for (let at = 0; at < ids.length; at += PEOPLE_IDS_MAX) {
      calls.push(api.people.list({ ids: ids.slice(at, at + PEOPLE_IDS_MAX) }));
    }
    const answers = await Promise.all(calls);
    return Object.fromEntries(answers.flatMap((a) => a.people.map((p) => [p.id, p.name])));
  },
  retry: false,
});

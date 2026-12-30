// What the page "Bring in data" reads, in the app's own query client, and its address. The two shared
// keys (`projectKey`, `planKey`) are read by the frame and by every step: no step makes another one
// for the same answer.
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../../../api';
import type { OwnWork } from '../../../own-api';

export type Project = Awaited<ReturnType<typeof api.intake.projects.get>>;
export type Plan = Awaited<ReturnType<typeof api.intake.plan.get>>;
export type Options = Project['options'];
export type Run = Project['runs'][number];
export type RunKind = Run['kind'];
export type Listed = Awaited<ReturnType<typeof api.intake.projects.list>>['projects'][number];

/** The page's address, for its links. */
export const PAGE = '/settings/data-imports' as string;

const ROOT = 'intake';
export const LIST_KEY = [ROOT, 'projects'] as const;
export const projectKey = (id: string) => [ROOT, 'project', id] as const;
export const planKey = (id: string) => [ROOT, 'plan', id] as const;

/** An answer the route's loader has just put in the cache is not asked for once more. */
export const FRESH_MS = 5_000;
/** For a component that draws what the page has read already. */
const AS_READ = { refetchOnMount: false, retryOnMount: false } as const;

/** One import (`projects.get`). */
export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: projectKey(id),
    queryFn: () => api.intake.projects.get({ projectId: id }),
    ...AS_READ,
  });
/** Its plan (`plan.get`). */
export const planQuery = (id: string) =>
  queryOptions({
    queryKey: planKey(id),
    queryFn: () => api.intake.plan.get({ projectId: id }),
    ...AS_READ,
  });

/** A run the address names and `projects.get`, which has the newest 50, does not. */
export const runQuery = (projectId: string, runId: string) =>
  queryOptions({
    queryKey: [ROOT, 'run', projectId, runId] as const,
    queryFn: () => api.intake.runs.get({ projectId, runId }),
    ...AS_READ,
  });

/** The person's own imports, last touched first, 25 at a time. */
export const listQuery = () =>
  infiniteQueryOptions({
    queryKey: LIST_KEY,
    queryFn: ({ pageParam }) => api.intake.projects.list(pageParam ? { cursor: pageParam } : {}),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** All open ones of the person: the list has no filter, so every page of it is read. */
export const openQuery = ({ api: own }: OwnWork) =>
  queryOptions({
    queryKey: [...LIST_KEY, 'open'] as const,
    queryFn: async (): Promise<Listed[]> => {
      const open: Listed[] = [];
      let cursor: string | null = null;
      do {
        const page: Awaited<ReturnType<typeof api.intake.projects.list>> =
          await own.intake.projects.list({ limit: 100, ...(cursor ? { cursor } : {}) });
        open.push(...page.projects.filter((p) => p.state === 'open'));
        cursor = page.nextCursor;
      } while (cursor !== null);
      return open;
    },
  });

// ---------- the address ----------

export interface Address {
  project?: string;
  step?: string;
  run?: string;
  table?: number;
}

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const STEP = /^[a-z][a-z0-9_-]{0,39}$/;

/** The parts of the address, each left out when it is not of its form. */
export function readAddress(search: unknown): Address {
  const given = (typeof search === 'object' && search !== null ? search : {}) as Record<
    string,
    unknown
  >;
  const { project, step, run } = given;
  const table = Number(given.table);
  const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
  return {
    ...(isId(project) ? { project: project.toLowerCase() } : {}),
    ...(typeof step === 'string' && STEP.test(step) ? { step } : {}),
    ...(isId(run) ? { run: run.toLowerCase() } : {}),
    ...(/^[1-9]\d*$/.test(String(given.table)) && Number.isSafeInteger(table) ? { table } : {}),
  };
}

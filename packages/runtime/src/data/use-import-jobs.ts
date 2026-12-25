// The imports of the signed-in user as `CsvTransfer.jobs`. Showing one needs the cache alone;
// starting and following them (`import-jobs.ts`) is loaded once something shows imports (the toolbar
// of a list), so that it is not in the first load of a page (K6). Only that module writes the cache's entries: as
// long as it is not here there is nothing to follow, cancel or dismiss.
import type { CsvImportJob, CsvImportJobs } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { type OwnCache, watchImportJobs } from './cache.ts';
import { RuntimeDataError } from './errors.ts';
import type { ImportJobsAccess } from './import-jobs.ts';
import { importJobKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

export type ImportApi = Required<
  Pick<RuntimeApi['records'], 'importStart' | 'importStatus' | 'importCancel'>
>;

/** What the cache holds for one type, under `importJobKey`. */
export interface ImportJobEntry {
  /** The import as last read; null while the first one of the type is being started. */
  job: CsvImportJob | null;
  /** When the server took the import of `job`, in milliseconds. */
  startedAt: number;
  /** The mark of the start under way; its answer is taken only while the mark is still here. */
  starting: string | null;
}

type Follower = typeof import('./import-jobs.ts');
let follower: Follower | undefined;

/** Loads the module once; the next call tries again when it did not come. */
export const loadImportJobs = async (): Promise<Follower> => {
  follower ??= await import('./import-jobs.ts');
  return follower;
};

/** Whose imports, and through what. */
export interface ImportJobsOf {
  records: ImportApi;
  client: QueryClient;
  /**
   * `client` for this user, made by the provider while it was theirs. One made here or in the module
   * that comes later could already be the next user's.
   */
  cache: OwnCache;
  tenantId: string;
  userId: string;
}

export function importJobsOf(of: ImportJobsOf): { jobs: CsvImportJobs; follow(): () => void } {
  const { client, cache, tenantId, userId } = of;
  let access: ImportJobsAccess | undefined;
  /** Set while the imports are to be followed; `stop` ends it once it has begun. */
  let following: { stop?: () => void } | undefined;
  const open = (): ImportJobsAccess | undefined => {
    if (follower) access ??= follower.createImportJobs(of);
    if (access && following) following.stop ??= access.follow();
    return access;
  };
  return {
    /** Reads every running import of this tenant and user until the returned function is called. */
    follow() {
      const mine: { stop?: () => void } = {};
      following = mine;
      open();
      return () => {
        following = undefined;
        mine.stop?.();
      };
    },
    jobs: {
      async start(request) {
        const late = !follower;
        if (late) await loadImportJobs().catch(() => undefined);
        // Nothing was sent: the code did not come, the page went meanwhile, or somebody else signed
        // in, in whose name the file must not go out.
        if (!follower || (late && !following) || !cache.mine()) {
          throw new RuntimeDataError('IMPORT_NOT_STARTED', 'The import was not started');
        }
        return (open() as ImportJobsAccess).jobs.start(request);
      },
      cancel: async (typeId) => open()?.jobs.cancel(typeId),
      dismiss: (typeId) => open()?.jobs.dismiss(typeId),
      current: (typeId) =>
        cache.getQueryData<ImportJobEntry>(importJobKey(tenantId, userId, typeId))?.job ?? null,
      subscribe(listener) {
        // Who shows imports can start one: the code is here before a file was chosen.
        void loadImportJobs().catch(() => undefined);
        return watchImportJobs(client, tenantId, userId, listener);
      },
    },
  };
}

/**
 * The imports of the signed-in user, followed while the caller is mounted; undefined without the
 * feature (`offered`), before `me` is known, or with a client that lacks one of the three calls.
 * The memo hangs on `api`: an oRPC client answers each property read with a new proxy. Nothing is
 * cleaned up here for the next user: `followOwner` has emptied the client before they are drawn.
 */
export function useImportJobs({
  api,
  client,
  cache,
  offered,
  tenantId,
  userId,
}: {
  api: RuntimeApi;
  client: QueryClient;
  cache: OwnCache;
  offered: boolean;
  tenantId: string | undefined;
  userId: string | undefined;
}): CsvImportJobs | undefined {
  const access = useMemo(() => {
    const { records } = api;
    if (!offered || !tenantId || !userId) return undefined;
    if (!records.importStart || !records.importStatus || !records.importCancel) return undefined;
    return importJobsOf({ records: records as ImportApi, client, cache, tenantId, userId });
  }, [api, client, cache, offered, tenantId, userId]);
  useEffect(() => access?.follow(), [access]);
  return access?.jobs;
}

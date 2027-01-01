// What the member `recordFiles` of the runtime does (TUI23): the files of one `attachment` field, from
// `files.info` and `files.download`. In a chunk of its own, loaded when the first field with a file
// is drawn (`later` in `RuntimeDataProvider.tsx`).
import { followIn, openTab, type RecordFile, type RecordFilesAccess } from '@erp/blocks';
import { useQuery } from '@tanstack/react-query';
import { RuntimeDataError, toDataError } from './errors.ts';
import type { Ask } from './own.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

const NO_FILES: readonly RecordFile[] = [];

/** One that is still being stored or checked changes by itself; the others do not. */
const isSettled = (file: RecordFile): boolean =>
  file.status !== 'uploading' && file.status !== 'scanning';

/**
 * Called only with an `api` that has `files`; whose they are is known with the features. What a press
 * asks for goes through `ask`: for the user who pressed, and for nobody after them.
 */
export function createRecordFiles(
  api: RuntimeApi,
  tenantId: string | undefined,
  userId: string | undefined,
  ask: Ask,
): RecordFilesAccess {
  const files = api.files as NonNullable<RuntimeApi['files']>;
  return {
    useFiles(typeId, recordId, fieldId, ids) {
      const { status, data, error, refetch } = useQuery<readonly RecordFile[]>({
        // The ids are part of the key, so another value of the field is read anew. The tenant is not
        // its second part: the change feed then never reads the list again. Not under `records`: the
        // device copy never stores the names of files.
        queryKey: [
          'recordFiles',
          { tenantId, userId, typeId, recordId, fieldId, ids: [...new Set(ids)].sort() },
        ],
        queryFn: async () => (await files.info({ typeId, recordId, fieldId })).files,
        // Without a connection it fails at once, and the person can try again.
        networkMode: 'always',
        refetchInterval: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        // Kept while the app is open. Read at each opening: a list with an unchecked file, and one
        // that lacks a file of the field, for the record may have been read before the list or after.
        staleTime: ({ state: { data: read } }) =>
          read?.every(isSettled) && ids.every((id) => read.some((file) => file.id === id))
            ? Number.POSITIVE_INFINITY
            : 0,
      });
      return {
        // A repeat that failed keeps what is shown.
        status: data === undefined ? status : 'success',
        files: data ?? NO_FILES,
        error: error ? toDataError(error) : null,
        refetch: () => void refetch({ cancelRefetch: false }),
      };
    },

    async open(typeId, recordId, fieldId, fileId) {
      // Now, while the browser still counts it as the person's doing.
      const tab = openTab();
      if (!tab) throw new RuntimeDataError('TAB_BLOCKED', 'The browser opened no tab');
      try {
        const { url } = await ask(() => files.download({ typeId, recordId, fieldId, fileId }));
        followIn(tab, url);
      } catch (error) {
        tab.close();
        throw toDataError(error);
      }
    },
  };
}

// `assistantFiles.add`, `.get` and `.remove` (TAS9): thin handlers over
// `../assistant/files/store.ts`, which holds the rules and every write. While staff have switched the
// assistant off for everyone, `add` takes no file; in `read_only` it does (nothing of the workspace
// changes), and `get` and `remove` answer in every mode: the file is the user's own.
import { ValidationError } from '@erp/db';
import { addFile, fileStatus, type OwnFile, removeFile } from '../assistant/files/store.ts';
import { FilesNotConfiguredError } from '../assistant/files/stored.ts';
import { assistantMode } from '../assistant/mode.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

/** `mapped`, with the refusal of a missing object store as `files.*` answers it. */
export function answered<T>(errors: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  return mapped(errors, run).catch((error: unknown) => {
    if (!(error instanceof FilesNotConfiguredError)) throw error;
    const raise = errors as unknown as Record<string, (options?: { data?: unknown }) => Error>;
    throw raise.CONFLICT?.({ data: { reason: 'files_not_configured' } }) ?? error;
  });
}

const statusOf = ({ state, kind, code }: OwnFile) => ({ state, kind, ...(code ? { code } : {}) });

export const assistantFiles = {
  add: impl.assistantFiles.add.handler(({ input, context, errors }) =>
    answered(errors, async () => {
      if ((await assistantMode()) === 'off') {
        throw new ValidationError([{ path: '', code: 'assistant_off' }]);
      }
      return statusOf(await addFile(tenantContext(context), input.fileId));
    }),
  ),
  get: impl.assistantFiles.get.handler(({ input, context, errors }) =>
    answered(errors, async () => {
      const file = await fileStatus(tenantContext(context), input.fileId);
      const { name, pages, notices } = file;
      return { ...statusOf(file), name, pages, notices };
    }),
  ),
  remove: impl.assistantFiles.remove.handler(({ input, context, errors }) =>
    answered(errors, async () => {
      await removeFile(tenantContext(context), input.fileId);
      return { removed: true as const };
    }),
  ),
};

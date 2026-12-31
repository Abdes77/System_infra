// What the files of a message show (TUI17, QU17.13), without React: what every file shows is
// `../../files-model.ts`; here is the sentence of a refused link in the words of the inbox.
import { LINK_REFUSALS } from '../../files-model.ts';
import { codeOf, refusalKey } from '../../inbox/refusals.ts';
import type { InboxRefusal } from '../../inbox.ts';

export {
  fileSize,
  followIn,
  hasRunOut,
  heldKey,
  isFinal,
  isPicture,
} from '../../files-model.ts';

/** The key of the sentence of a link, or a list of files, that was refused. */
export function fileRefusalKey(error: InboxRefusal): string {
  const own = LINK_REFUSALS[codeOf(error)];
  if (own) return own;
  // "Sign in again" and the like say more than "could not be opened".
  const general = refusalKey(error, { write: false });
  return general === 'error.general' ? 'files.linkFailed' : general;
}

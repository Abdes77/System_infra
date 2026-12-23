// The title a shared screen goes by (docs/design/part-46.md 4.6): what the sender typed, else the
// catalog text, for the list of own shares, the mail and the shared page alike.
import { emailText } from './text.ts';

/** The title of a share in `lang`; a missing or blank one is the catalog's "Shared screen". */
export function shareTitle(title: string | null, lang = 'en'): string {
  return title?.trim() ? title : emailText('sharedScreen.defaultTitle', lang);
}

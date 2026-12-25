// The title a shared screen goes by (docs/design/part-46.md 4.6): what the sender typed, else the
// catalog text, for the list of own shares, the mail and the shared page alike.
import { hasSomethingToSee } from '../share/plain-line.ts';
import { emailText } from './text.ts';

/** The title of a share in `lang`; one that is missing or shows nothing is the catalog's. */
export function shareTitle(title: string | null, lang = 'en'): string {
  return title !== null && hasSomethingToSee(title)
    ? title
    : emailText('sharedScreen.defaultTitle', lang);
}

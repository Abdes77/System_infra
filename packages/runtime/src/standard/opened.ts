// What a page file became, kept for the session: the file once, and its pages once per language, so
// that a page opened again is drawn at once from the same objects (`personalRoot` knows a page by
// its object). A failure is kept too, for the page to say so; the next `openStandard` tries again.
import type { LocalizedText } from '@erp/config';
import type { getI18n } from '@erp/i18n';
import { awaitsPeriods, loadPeriods } from '../render/periods.ts';
import {
  type FilePages,
  importOf,
  pagesOf,
  type StandardPages,
  type TextOf,
  textNamespaces,
  titleOf,
} from './file.ts';

type I18n = ReturnType<typeof getI18n>;

/** The pages of a file; null when they could not be opened. */
export type Opened = FilePages | null;

interface Kept {
  file?: unknown;
  /** While the file is on its way; answers what went wrong, and never rejects. */
  fetching?: Promise<{ error: unknown } | undefined> | undefined;
  /** By language. */
  opened: Map<string, Opened>;
  opening: Map<string, Promise<Opened>>;
}

const kept = new WeakMap<StandardPages, Map<string, Kept>>();

function keptOf(pages: StandardPages, name: string): Kept {
  const byName = kept.get(pages) ?? new Map<string, Kept>();
  kept.set(pages, byName);
  const held = byName.get(name) ?? { opened: new Map(), opening: new Map() };
  byName.set(name, held);
  return held;
}

/** The language on screen, with those that stand in for it behind it. */
interface Shown {
  language: string;
  languages: readonly string[];
}
const shownBy = ({ language, languages }: I18n): Shown => ({ language, languages: [...languages] });

/** The texts the catalog holds now, in `en` and the language on screen. */
const textsOf =
  (i18n: I18n, { language, languages }: Shown): TextOf =>
  (namespace, path): LocalizedText | undefined => {
    const textIn = (of: string) => {
      const found: unknown = i18n.getResource(of, namespace, path);
      return typeof found === 'string' ? found : undefined;
    };
    const en = textIn('en');
    if (en === undefined) return undefined;
    const own = languages.map(textIn).find((found) => found !== undefined);
    return { [language]: own ?? en, en };
  };

/** The parts of the catalog the file names that are not there in every language shown. */
const missingOf = (i18n: I18n, { languages }: Shown, file: unknown) =>
  textNamespaces(file).filter((ns) => languages.some((of) => !i18n.hasResourceBundle(of, ns)));

/**
 * Loads those parts. `reloadResources`, and not what `useNamespacesOf` does alone: i18next never
 * asks again for a part that failed once, and *Try again* has to. The catalog has one file for each
 * language, which is asked for once whatever is read from it.
 */
async function loadTexts(i18n: I18n, shown: Shown, file: unknown): Promise<void> {
  const missing = missingOf(i18n, shown, file);
  if (missing.length === 0) return;
  await i18n.reloadResources([...shown.languages], missing);
  // From now on a change of language loads them with the others.
  await i18n.loadNamespaces(missing);
}

async function fetchFile(pages: StandardPages, name: string, held: Kept) {
  try {
    const load = importOf(pages, name);
    if (!load) throw new Error(`no page that ships with the app is called "${name}"`);
    held.file = (await load()).default;
    return undefined;
  } catch (error) {
    return { error };
  }
}

async function openAll(pages: StandardPages, name: string, held: Kept, i18n: I18n, shown: Shown) {
  if (held.file === undefined) {
    held.fetching ??= fetchFile(pages, name, held);
    const failed = await held.fetching;
    held.fetching = undefined;
    if (failed) throw failed.error;
  }
  const { file } = held;
  await loadTexts(i18n, shown, file);
  const made = pagesOf(file, name, textsOf(i18n, shown));
  // A page with a bar of periods starts from them: without their code it could not be drawn.
  if (made.some((page) => awaitsPeriods(page.root))) await loadPeriods();
  return made;
}

/** Opens the page in the language on screen, again when that failed before; never rejects. */
export function openStandard(pages: StandardPages, name: string, i18n: I18n): Promise<Opened> {
  const held = keptOf(pages, name);
  const shown = shownBy(i18n);
  const { language } = shown;
  const before = held.opened.get(language);
  if (before) return Promise.resolve(before);
  const running = held.opening.get(language);
  if (running) return running;
  const opening = openAll(pages, name, held, i18n, shown)
    .catch((error: unknown) => {
      console.warn(`the page "${name}" could not be opened`, error);
      // The next try begins with the file: what is wrong may be in it.
      held.file = undefined;
      return null;
    })
    .then((opened) => {
      held.opened.set(language, opened);
      held.opening.delete(language);
      return opened;
    });
  held.opening.set(language, opening);
  return opening;
}

/** What is known without waiting; undefined while something of the page is still to come. */
export function openedNow(
  pages: StandardPages,
  name: string,
  i18n: I18n,
): { opened: Opened } | { title: LocalizedText } | { wait: Promise<unknown> } {
  const held = keptOf(pages, name);
  const known = held.opened.get(i18n.language);
  if (known !== undefined) return { opened: known };
  const opening = openStandard(pages, name, i18n);
  // The title may have its text before the others have theirs: the file comes first.
  if (held.file === undefined) return { wait: held.fetching ?? opening };
  const title = titleOf(held.file, textsOf(i18n, shownBy(i18n)));
  return title ? { title } : { wait: opening };
}

// Which page is a template (design part 10, 2.3, 2.4 and 2.6). A print template is a page whose
// root block is `print.document`, an e-mail template one whose root is `email.document`. Pages
// are looked up only in the caller's resolved configuration (`access.config`), so a page the
// caller's roles do not reach is absent; the root must be of the asked type with settings that
// migrate through the definition of `@erp/print/blocks` and are valid. Anything else is null,
// which callers answer `NOT_FOUND`. The pages are those of `pagesAsStored` (step TS10AS15): the
// caller's pages before configuration.md §5.9 took out what names a field hidden from the caller,
// so such a field in a template is still blanked, or refused in strict mode (2.15); the template
// itself is never sent to the browser from here. Its title is: `titleOfPage` reads it from the
// pages of `config.resolved`, so no print answer names a page that answer does not (TS10AS18).
import type { BlockNode, ResolvedConfig, ResolvedPage } from '@erp/config';
import { pagesAsStored } from '@erp/config/server';
import { emailDocument, pickText, printDocument } from '@erp/print/blocks';
import type { DocumentSettings, EmailSettings } from '@erp/print/blocks/settings';
import type { PrintDef } from '@erp/print/walk';

export type TemplateRoot = 'print.document' | 'email.document';

interface RootSettings {
  'print.document': DocumentSettings;
  'email.document': EmailSettings;
}

export interface FoundTemplate<R extends TemplateRoot> {
  page: ResolvedPage;
  settings: RootSettings[R];
}

const DEFS: { [R in TemplateRoot]: PrintDef<RootSettings[R]> } = {
  'print.document': printDocument,
  'email.document': emailDocument,
};

/** The settings of `node` at the definition's version and valid; null when they cannot be. */
function settingsOf<S>(def: PrintDef<S>, node: BlockNode): S | null {
  if (!Number.isInteger(node.v) || node.v < 1 || node.v > def.version) return null;
  let settings: unknown = node.settings;
  if (node.v < def.version) {
    try {
      settings = def.migrate(structuredClone(node.settings), node.v);
    } catch {
      return null;
    }
  }
  const parsed = def.settings.safeParse(settings);
  return parsed.success ? parsed.data : null;
}

/**
 * The page `pageId` of the caller's configuration when its root is `root` with valid settings;
 * null for a page the caller does not reach, another root type or settings that do not parse.
 */
export function findTemplate<R extends TemplateRoot>(
  config: ResolvedConfig,
  pageId: string,
  root: R,
): FoundTemplate<R> | null {
  const page = pagesAsStored(config).find((p) => p.id === pageId);
  if (!page || page.root.type !== root) return null;
  const settings = settingsOf(DEFS[root], page.root);
  return settings === null ? null : { page, settings };
}

/**
 * The title of page `pageId` in `lang`, as `config.resolved` gives it to the caller; empty for a
 * page it does not give them (not theirs, or dropped because it names a hidden field in its title
 * or elsewhere, configuration.md §5.9). Every title print answers or writes into a file is this one.
 */
export function titleOfPage(config: ResolvedConfig, pageId: string, lang: string): string {
  return pickText(config.pages.find((p) => p.id === pageId)?.title, lang);
}

export interface TemplateItem {
  pageId: string;
  title: string;
}

/**
 * The print templates of the caller's configuration for records of `typeId`: pages whose root is
 * `print.document` with valid settings naming `typeId`, with the title in `lang` (`titleOfPage`),
 * by title.
 */
export function listTemplates(
  config: ResolvedConfig,
  typeId: string,
  lang: string,
): TemplateItem[] {
  const items: TemplateItem[] = [];
  for (const page of pagesAsStored(config)) {
    const found = findTemplate(config, page.id, 'print.document');
    if (!found || found.settings.typeId !== typeId) continue;
    items.push({ pageId: page.id, title: titleOfPage(config, page.id, lang) });
  }
  const collator = collatorOf(lang);
  return items.sort((a, b) => collator.compare(a.title, b.title) || (a.pageId < b.pageId ? -1 : 1));
}

/** A collator of `lang`, else of English (a language tag `Intl` refuses is no error here). */
function collatorOf(lang: string): Intl.Collator {
  try {
    return new Intl.Collator(lang);
  } catch {
    return new Intl.Collator('en');
  }
}

/** Whether any block of the page, the root included, at any depth, is a `report.*` block. */
export function hasReportBlocks(page: ResolvedPage): boolean {
  const stack: BlockNode[] = [page.root];
  while (stack.length > 0) {
    const node = stack.pop() as BlockNode;
    if (node.type.startsWith('report.')) return true;
    if (node.children) stack.push(...node.children);
    if (node.slots) for (const list of Object.values(node.slots)) stack.push(...list);
  }
  return false;
}

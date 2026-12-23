// The rules that need more than one value of a document. They read a document its schema accepted.
import { type Inline, type MarkdownBlock, parseMarkdown } from '@erp/blocks/blocks/text/markdown';
import { readAddress } from '../address.ts';
import { weakPairs } from '../colors.ts';
import type { SiteDoc, SitePage, SiteSection, Text } from '../doc.ts';
import { fieldsOf } from '../fields.ts';
import type { PartDef } from '../part.ts';
import type { Found, NoteCode, Path, ProblemCode } from './problems.ts';
import { contentProblems } from './shape.ts';

export interface SiteCheckOptions {
  features: readonly string[];
  entitlements: readonly string[];
  imageIds: ReadonlySet<string>;
}

// Anything but white space, what Unicode says is not shown, and four that show nothing all the same
// (interlinear marks, the empty Braille pattern, the musical null note).
const VISIBLE =
  /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\u{fff9}-\u{fffb}\u{2800}\u{1d159}]/u;
const isBlank = (text: string): boolean => !VISIBLE.test(text);
const lacks = (text: Text, language: string): boolean =>
  !Object.hasOwn(text, language) || isBlank(text[language] ?? '');

const PATH = /^\/[a-z0-9/-]{0,120}$/;
/** Without `//`, which a browser reads as another site's address, and without a `/` at the end. */
const isPath = (path: string): boolean =>
  PATH.test(path) && !path.includes('//') && (path === '/' || !path.endsWith('/'));

/** Every address a Markdown text links to, each once, at any depth. */
function linksOf(markdown: string): Set<string> {
  const out = new Set<string>();
  const walk = (nodes: readonly Inline[]): void => {
    for (const node of nodes) {
      if (node.kind === 'link') out.add(node.href);
      if ('children' in node) walk(node.children);
    }
  };
  const blocks: MarkdownBlock[] = parseMarkdown(markdown, () => true);
  for (const block of blocks) {
    if (block.kind === 'list') block.items.forEach(walk);
    else walk(block.children);
  }
  return out;
}

/** The texts of a content: what its part names, and every text field the part left out. */
function slotsOf(part: PartDef<unknown>, content: unknown, fields: ReturnType<typeof fieldsOf>) {
  const slots = new Map<string, { text: Text; max: number; markdown: boolean }>();
  for (const { kind, path, value, max } of fields) {
    if (kind !== 'text' && kind !== 'markdown') continue;
    slots.set(path, { text: value as Text, max, markdown: kind === 'markdown' });
  }
  for (const { path, text, max, markdown } of part.texts(content)) {
    const field = slots.get(path);
    slots.set(path, {
      text: field?.text ?? text,
      max: Math.min(max, field?.max ?? max),
      markdown: markdown === true || field?.markdown === true,
    });
  }
  return slots;
}

/** What the rules find in a document of the right shape. */
export function judge(
  doc: SiteDoc,
  parts: ReadonlyMap<string, PartDef<unknown>>,
  options: SiteCheckOptions,
): { problems: Found[]; notes: Found<NoteCode>[] } {
  const problems: Found[] = [];
  const notes: Found<NoteCode>[] = [];
  const problem = (path: Path, code: ProblemCode) => problems.push({ path, code });
  const note = (path: Path, code: NoteCode) => notes.push({ path, code });

  const [main = '', ...others] = doc.languages;
  const languages = new Set(doc.languages);
  const features = new Set(options.features);
  const entitlements = new Set(options.entitlements);
  const pageKeys = new Set(doc.pages.map((page) => page.key));
  /** The pages that the navigation, the footer or another page leads to. */
  const linked = new Set<string>([...doc.nav, ...doc.footer]);

  function judgeText(path: Path, text: Text, max: number, missing: ProblemCode) {
    for (const [language, value] of Object.entries(text)) {
      if (!languages.has(language)) problem([...path, language], 'language_unknown');
      if (value.length > max) problem([...path, language], 'text_too_long');
    }
    if (lacks(text, main)) problem([...path, main], missing);
    for (const language of others) {
      if (lacks(text, language)) note([...path, language], 'translation_missing');
    }
  }

  function judgeAddress(path: Path, value: string, page: SitePage) {
    const address = readAddress(value);
    if (address === null) problem(path, 'address_unsafe');
    else if (address.kind === 'page') {
      if (!pageKeys.has(address.key)) problem(path, 'page_unknown');
      else if (address.key !== page.key) linked.add(address.key);
    }
  }

  function judgeSection(path: Path, section: SiteSection, page: SitePage) {
    if (section.part === 'quotes' && section.facts.length === 0) {
      note([...path, 'facts'], 'quotes_without_fact');
    }
    const part = parts.get(section.part);
    if (!part) {
      problem([...path, 'part'], 'unknown_part');
      return;
    }
    if (!part.variants.includes(section.variant)) problem([...path, 'variant'], 'unknown_variant');
    if (part.feature !== null && !features.has(part.feature)) {
      problem([...path, 'part'], 'feature_missing');
    }
    if (part.entitlement !== null && !entitlements.has(part.entitlement)) {
      problem([...path, 'part'], 'entitlement_missing');
    }
    const within = (inner: Path): Path => [...path, 'content', ...inner];
    const refused = contentProblems(part.schema, section.content);
    if (refused.length > 0) {
      for (const found of refused) problem(within(found.path), found.code);
      return;
    }

    const fields = fieldsOf(part.schema, section.content);
    const slots = slotsOf(part, section.content, fields);
    const alts = new Set<string>();
    for (const { kind, path: field, value } of fields) {
      const place = within(field.split('.'));
      if (kind === 'address') judgeAddress(place, value as string, page);
      if (kind !== 'image') continue;
      if (!options.imageIds.has(value as string)) problem(place, 'image_unknown');
      const alt = `${field.slice(0, -'image'.length)}alt`;
      alts.add(alt);
      if (!slots.has(alt)) problem(within(alt.split('.')), 'image_alt_missing');
    }
    for (const [slot, { text, max, markdown }] of slots) {
      const place = within(slot.split('.'));
      judgeText(place, text, max, alts.has(slot) ? 'image_alt_missing' : 'language_missing');
      if (!markdown) continue;
      for (const [language, value] of Object.entries(text)) {
        for (const href of linksOf(value)) judgeAddress([...place, language], href, page);
      }
    }
  }

  // `/en/about` is the English address of `/about`, and the server answers `/_s/…` and `/api/…`.
  const prefixes = new Set(doc.languages.map((language) => language.toLowerCase()));
  function isReserved(path: string): boolean {
    const first = path.split('/')[1] ?? '';
    return path.startsWith('/_s') || first === 'api' || prefixes.has(first.toLowerCase());
  }

  for (const { front } of weakPairs(doc.design.colors)) {
    problem(['design', 'colors', front], 'contrast_low');
  }
  for (const name of ['companyName', 'address', 'email'] as const) {
    if (isBlank(doc.legal[name])) problem(['legal', name], 'legal_missing');
  }
  for (const list of ['nav', 'footer'] as const) {
    const seen = new Set<string>();
    for (const [i, key] of doc[list].entries()) {
      if (seen.has(key)) problem([list, i], 'duplicate_key');
      else if (!pageKeys.has(key)) problem([list, i], 'page_unknown');
      seen.add(key);
    }
  }

  const seen = { keys: new Set<string>(), paths: new Set<string>(), ids: new Set<string>() };
  for (const [i, page] of doc.pages.entries()) {
    const place = ['pages', i];
    if (seen.keys.has(page.key)) problem([...place, 'key'], 'duplicate_key');
    seen.keys.add(page.key);

    const path = [...place, 'path'];
    if (isReserved(page.path)) problem(path, 'path_reserved');
    else if (!isPath(page.path)) problem(path, 'path_invalid');
    else if (seen.paths.has(page.path)) problem(path, 'path_duplicate');
    seen.paths.add(page.path);

    // Their longest lengths are in the schema.
    const max = Number.POSITIVE_INFINITY;
    judgeText([...place, 'title'], page.title, max, 'language_missing');
    judgeText([...place, 'description'], page.description, max, 'language_missing');
    for (const [j, section] of page.sections.entries()) {
      const at = [...place, 'sections', j];
      if (seen.ids.has(section.id)) problem([...at, 'id'], 'duplicate_id');
      seen.ids.add(section.id);
      judgeSection(at, section, page);
    }
  }

  const legal = new Set(
    doc.pages.flatMap((p) => p.sections.filter((s) => s.part === 'legal').map((s) => s.variant)),
  );
  if (!legal.has('imprint') && !legal.has('full')) problem(['pages'], 'legal_page_missing');
  if (!legal.has('privacy') && !legal.has('full')) problem(['pages'], 'privacy_missing');

  if (!seen.paths.has('/')) note(['pages'], 'front_page_missing');
  for (const [i, page] of doc.pages.entries()) {
    // The name of the site in the header leads to the front page.
    if (page.path !== '/' && !linked.has(page.key)) note(['pages', i], 'page_not_linked');
  }
  return { problems, notes };
}

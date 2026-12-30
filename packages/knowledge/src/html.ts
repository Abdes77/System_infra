// Reading a web page: its visible text, its links and the structured data it publishes about the
// business (JSON-LD). Scripts, styles and anything marked as hidden are skipped: hidden text is
// where a page would put words meant for a machine and not for a visitor. Beside them the few
// things the business profile is read from: the `mailto:` and `tel:` links, the language of the page
// and the name of its site.
//
// Limits: reading stops when `MAX_OPEN_ELEMENTS` are open, because the parser searches its open
// elements at every tag and takes the square of the depth; what was read until then counts. A
// title, a description, a site's name and the text of a link are cut to `MAX_RAW` characters
// before they are cleaned. Of a page's text no more is gathered than `maxChars` needs.
// Adapted from packages/knowledge/src/crawl/html.ts of the owner's repository (THIRD_PARTY.md).
import { Parser } from 'htmlparser2';

import type { PageContact } from './profile/found.ts';
import { cleanLine, cleanText } from './text.ts';

export interface PageContent {
  readonly title: string | null;
  readonly description: string | null;
  /** The visible text, one block per line, cut to `maxChars`. */
  readonly text: string;
  /** True when `maxChars` cut the text, or reading stopped before the page's end. */
  readonly truncated: boolean;
  /** Absolute http(s) links, without fragments, in page order, each once. */
  readonly links: readonly string[];
  /** Parsed JSON-LD blocks (schema.org), as the page published them. */
  readonly structured: readonly unknown[];
  /** The visible `mailto:` and `tel:` links, decoded and without their query, at most 40. */
  readonly contacts: readonly PageContact[];
  /** The `lang` attribute of `<html>`. */
  readonly lang: string | null;
  /** The `og:site_name`, at most 200 characters. */
  readonly siteName: string | null;
}

const SKIP = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'object',
  'embed',
  'select',
  'textarea',
  'button',
  'form',
]);
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'td',
  'th',
  'tr',
  'ul',
]);
const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'area', 'base', 'col', 'wbr']);

const MAX_JSON_LD_CHARS = 100_000;
const MAX_LINKS = 400;
const MAX_CONTACTS = 40;
/** `mailto:` and `tel:` links of a page that are looked at. */
const MAX_CONTACT_LINKS = 2_000;
/** Characters of a title, a description, a name, a link's text or its address that are read. */
const MAX_RAW = 2_000;
/** Reading stops when this many elements are open, as in `profile/brand-page.ts`. */
const MAX_OPEN_ELEMENTS = 512;
/** The text is made compact each time this many characters were added, and then as many as it has. */
const COMPACT_EVERY = 65_536;
/** With `maxDepths` the page is read in pieces of this size, and the end tags counted after each. */
const PIECE = 65_536;

/** A zero as CSS writes it: `0`, `00`, `0.0`, `.0`. */
const ZERO = String.raw`(?:0+(?:\.0*)?|\.0+)`;
/** A number below zero: CSS clamps a negative `opacity` to zero. */
const NEGATIVE = String.raw`-(?:\d+(?:\.\d*)?|\.\d+)`;
/**
 * `opacity` and `font-size` of zero, as whole declarations of a style without white space: with
 * or without a unit and `!important` (`opacity:0!important`, `opacity:0.0`, `font-size:0px`), but
 * not a value that merely starts with a zero (`font-size:0.9em`, `opacity:0.5`); a negative
 * `opacity` too.
 */
const ZERO_OPACITY = new RegExp(
  String.raw`(?:^|;)opacity:(?:\+?${ZERO}|${NEGATIVE})%?(?:!important)?(?:;|$)`,
);
const ZERO_FONT_SIZE = new RegExp(
  String.raw`(?:^|;)font-size:\+?${ZERO}(?:[a-z]+|%)?(?:!important)?(?:;|$)`,
);

function isHidden(attributes: Readonly<Record<string, string>>): boolean {
  if ('hidden' in attributes) return true;
  if ((attributes['aria-hidden'] ?? '').toLowerCase() === 'true') return true;
  // Most elements have no style: nothing to read then.
  if (!attributes['style']) return false;
  const style = attributes['style'].toLowerCase().replaceAll(/\s+/g, '');
  return (
    style.includes('display:none') ||
    style.includes('visibility:hidden') ||
    ZERO_FONT_SIZE.test(style) ||
    ZERO_OPACITY.test(style)
  );
}

/** A `mailto:` or `tel:` address without its scheme and query, decoded; null for any other link. */
function contactOf(href: string): Pick<PageContact, 'kind' | 'value'> | null {
  const found = /^(mailto|tel):([^?]*)/i.exec(href.trim().slice(0, MAX_RAW));
  if (found === null) return null;
  let raw = found[2] ?? '';
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // Not percent-encoded: as it stands there.
  }
  const value = cleanLine(raw);
  if (value === '') return null;
  return { kind: found[1]?.toLowerCase() === 'tel' ? 'phone' : 'mail', value };
}

/** Runs of blanks as one, no blank beside a line end and no empty line. */
function compact(text: string): string {
  return text
    .replaceAll(/[ \t\u00a0]+/g, ' ')
    .replaceAll(/ ?\n ?/g, '\n')
    .replaceAll(/\n{2,}/g, '\n');
}

export interface ExtractOptions {
  /** Characters of the text that are given; 12,000 when left out. */
  readonly maxChars?: number;
  /**
   * Reading also stops when the depths at which the page's tags stand come to this sum, which
   * holds a page that stays just under the 512 open elements. A real page comes to two millions.
   */
  readonly maxDepths?: number;
  /** Reading also stops after this many elements. */
  readonly maxElements?: number;
}

export function extractPage(
  html: string,
  pageUrl: string,
  options: ExtractOptions = {},
): PageContent {
  const maxChars = options.maxChars ?? 12_000;
  let base = pageUrl;
  let title = '';
  let description: string | null = null;
  let parts: string[] = [];
  /** Characters in `parts`, and how many there may be before they are made compact. */
  let gathered = 0;
  let compactAt = COMPACT_EVERY;
  /** The text of `parts` as it is given, when it was worked out since the last one was added. */
  let cleaned: string | null = null;
  /** `cleaned` holds all the text that is given: later text changes nothing. */
  let enough = false;
  const links: string[] = [];
  const seenLinks = new Set<string>();
  const structured: unknown[] = [];
  const contacts = new Map<string, PageContact>();
  let lang: string | null = null;
  let siteName: string | null = null;
  let contactLinks = 0;
  /** The `mailto:` or `tel:` link that is open, with the text read in it so far. */
  let openLink: { kind: PageContact['kind']; value: string; label: string } | null = null;
  /** The page nests too deep, or a limit of `options` is reached: nothing more of it is read. */
  let stopped = false;
  let depths = 0;
  let elements = 0;
  const { maxDepths = Number.POSITIVE_INFINITY, maxElements = Number.POSITIVE_INFINITY } = options;

  const addText = (text: string) => {
    if (enough) return;
    parts.push(text);
    cleaned = null;
    gathered += text.length;
    if (gathered < compactAt) return;
    const joined = compact(parts.join(''));
    // What `cleanText` leaves ends on a visible character, and nothing after one changes what
    // stands before it.
    if (joined.length > maxChars) cleaned = cleanText(joined);
    enough = cleaned !== null && cleaned.length > maxChars;
    parts = [joined];
    gathered = joined.length;
    compactAt = gathered * 2 + COMPACT_EVERY;
  };

  /** Depth inside an element whose content is skipped (0: not skipping). */
  let skipDepth = 0;
  let inTitle = false;
  let jsonLd: string | null = null;
  /** Open elements, so that the close of a hidden one ends the skipping. */
  const stack: { name: string; skipping: boolean }[] = [];

  const addLink = (href: string) => {
    if (links.length >= MAX_LINKS) return;
    const trimmed = href.trim();
    if (trimmed.length === 0 || /^(?:#|mailto:|tel:|sms:|javascript:|data:)/i.test(trimmed)) return;
    let url: URL;
    try {
      url = new URL(trimmed, base);
    } catch {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    url.hash = '';
    const absolute = url.toString();
    if (seenLinks.has(absolute)) return;
    seenLinks.add(absolute);
    links.push(absolute);
  };

  /** A block starts or ends: a line end in the text, and in the link it stands in. */
  const endLine = () => {
    addText('\n');
    addLabel('\n');
  };
  const addLabel = (text: string) => {
    if (openLink !== null && openLink.label.length < MAX_RAW) openLink.label += text;
  };
  const endContact = () => {
    if (openLink === null) return;
    const { kind, value } = openLink;
    const label = cleanLine(openLink.label.slice(0, MAX_RAW)) || null;
    // The same link twice says more when its words differ: they tell whose number it is.
    contacts.set(JSON.stringify([kind, value, label]), { kind, value, label });
    openLink = null;
  };

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (stopped) return;
        if (name === 'html') lang ??= (attributes['lang'] ?? '').trim().slice(0, 100) || null;
        const starts = skipDepth === 0 && (SKIP.has(name) || isHidden(attributes));
        depths += stack.length;
        if (!VOID.has(name)) stack.push({ name, skipping: starts });
        elements += 1;
        if (stack.length >= MAX_OPEN_ELEMENTS || elements > maxElements) {
          stopped = true;
          parser.pause();
          return;
        }
        if (name === 'script' && skipDepth === 0) {
          const type = (attributes['type'] ?? '').toLowerCase();
          if (type === 'application/ld+json') jsonLd = '';
        }
        if (starts && !VOID.has(name)) skipDepth = 1;
        else if (skipDepth > 0 && !VOID.has(name)) skipDepth += 1;
        if (skipDepth > 0) return;

        if (name === 'title') inTitle = true;
        if (name === 'base' && attributes['href'] !== undefined) {
          try {
            base = new URL(attributes['href'], pageUrl).toString();
          } catch {
            // An unusable <base> is ignored.
          }
        }
        if (name === 'meta') {
          const key = (attributes['name'] ?? attributes['property'] ?? '').toLowerCase();
          const value = attributes['content'];
          if ((key === 'description' || key === 'og:description') && value !== undefined) {
            description ??= cleanLine(value.slice(0, MAX_RAW)).slice(0, 500);
          }
          if (key === 'og:site_name' && value !== undefined) {
            const site = cleanLine(value.slice(0, MAX_RAW)).slice(0, 200);
            siteName ??= site.replace(/[\ud800-\udbff]$/, '').trim() || null;
          }
        }
        if (name === 'a') {
          endContact();
          const href = attributes['href'];
          if (href !== undefined) {
            addLink(href);
            const isContact = contacts.size < MAX_CONTACTS && /^\s*(?:mailto|tel):/i.test(href);
            if (isContact && contactLinks < MAX_CONTACT_LINKS) {
              contactLinks += 1;
              const found = contactOf(href);
              if (found !== null) openLink = { ...found, label: '' };
            }
          }
        }
        if (BLOCK.has(name)) endLine();
      },
      ontext(text) {
        if (stopped) return;
        if (jsonLd !== null) {
          if (jsonLd.length + text.length <= MAX_JSON_LD_CHARS) jsonLd += text;
          return;
        }
        if (skipDepth > 0) return;
        if (inTitle) {
          title += text;
          return;
        }
        addText(text);
        addLabel(text);
      },
      onclosetag(name) {
        if (stopped || VOID.has(name)) return;
        if (name === 'script' && jsonLd !== null) {
          try {
            const value: unknown = JSON.parse(jsonLd);
            if (Array.isArray(value)) structured.push(...(value as unknown[]));
            else structured.push(value);
          } catch {
            // Not JSON: the page's problem, not ours.
          }
          jsonLd = null;
        }
        if (name === 'title') inTitle = false;
        const open = stack.pop();
        if (skipDepth > 0) {
          skipDepth -= 1;
          // Unbalanced markup: the element that started the skipping is the authority.
          if (open?.skipping === true) skipDepth = 0;
          return;
        }
        if (name === 'a') endContact();
        if (BLOCK.has(name)) endLine();
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  const size = maxDepths === Number.POSITIVE_INFINITY ? html.length : PIECE;
  for (let at = 0; at < html.length && !stopped; at += size) {
    const piece = html.slice(at, at + size);
    parser.write(piece);
    if (size === html.length) break;
    // An end tag without a start is not reported, and costs as much as one that has it.
    for (let end = piece.indexOf('</'); end !== -1; end = piece.indexOf('</', end + 2)) {
      depths += stack.length;
    }
    if (depths >= maxDepths) stopped = true;
  }
  if (!stopped) parser.end();
  endContact();

  const text = cleaned ?? cleanText(compact(parts.join('')));
  const cleanTitle = cleanLine(title.slice(0, MAX_RAW)).slice(0, 200);
  return {
    title: cleanTitle.length > 0 ? cleanTitle : null,
    description,
    text: text.length > maxChars ? text.slice(0, maxChars) : text,
    truncated: stopped || text.length > maxChars,
    links,
    structured,
    contacts: [...contacts.values()],
    lang,
    siteName,
  };
}

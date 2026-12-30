// One walk over a page for `brand.ts`: its elements with what holds for everything inside them
// (hidden, part of the header, inside a link), and addresses made absolute.
import { Parser } from 'htmlparser2';

import { sameSite, toHttps } from '../frontier.ts';

/** Reading stops when this many elements are open: the parser takes the square of the depth. */
export const MAX_OPEN_ELEMENTS = 512;
/** Reading stops after this many elements, */
export const MAX_ELEMENTS = 100_000;
/**
 * or when the depths at which its elements open and its end tags stand come to this sum. The parser
 * searches its open elements at every tag; a real page comes to a quarter of this at the most.
 */
export const MAX_DEPTHS = 8_000_000;
/** The page is given to the parser in pieces of this size, and the end tags counted after each. */
const PIECE = 65_536;
/** A longer address is none. */
export const MAX_ADDRESS = 2_048;
/** Characters of a `class`, an `id` and the like that are looked at. */
export const MAX_NAMES = 4_096;

export type Attributes = Readonly<Record<string, string>>;

/** A part of the page in which a picture may be the logo. */
export interface Region {
  /** The visible pictures in it, those of others aside. */
  pictures: number;
}
export interface HomeLink extends Region {
  readonly href: string;
  /** Worked out when a picture stands in it. */
  isHome: boolean | null;
}

/** An open element. What is said of it holds for all it contains. */
export interface Element {
  readonly name: string;
  readonly attributes: Attributes;
  readonly classes: readonly string[];
  readonly hidden: boolean;
  /** Inside `noscript`, `template`, `svg` and the like: nothing there is a picture of the page. */
  readonly inert: boolean;
  /** Inside a cookie banner. */
  readonly consent: boolean;
  /** Inside a list of partners, customers, certificates or ways to pay, as its class says. */
  readonly others: boolean;
  /** Inside an article, the footer and so on: a `<header>` there is not the page's. */
  readonly content: boolean;
  /** Inside a link or a button. */
  readonly control: boolean;
  readonly link: HomeLink | null;
  readonly header: Region | null;
  readonly nav: Region | null;
}

export interface Visitor {
  open?(element: Element, page: Walk): void;
  /** `parent` is null for text outside every element. */
  text?(text: string, parent: Element | null, page: Walk): void;
  close?(element: Element, page: Walk): void;
}
export interface Walk {
  /** The address relative ones start from: that of `<base>`, else the page's. */
  readonly base: string;
  /** Ends the reading. */
  stop(): void;
}

const INERT = new Set([
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'object',
  'script',
  'style',
]);
const CONTENT = new Set(['article', 'aside', 'main', 'blockquote', 'footer', 'dialog']);
const CONSENT = /cookie|consent/;
/**
 * A word a class starts with when a list shows the marks of others. It ends at the first sign after
 * the word: read on to the end, an `id` with a line break took the square of its length.
 */
const OTHERS_CLASS =
  /^(?:our-|vara-)?(?:partners?|clients?|customers?|kunder|kundlogo\w*|sponsors?|certifi\w*|certs?|payments?|betal\w*|trust-?badges?|suppliers?|social)(?:[-_]|$)/;

/**
 * The three signs of an element nobody sees. The rule of `../html.ts` is private to it and knows
 * more signs; for a picture these are enough.
 */
export function isHidden(attributes: Attributes): boolean {
  if (Object.hasOwn(attributes, 'hidden')) return true;
  if (attributes['aria-hidden']?.trim().toLowerCase() === 'true') return true;
  const style = attributes.style;
  return style !== undefined && /display:none/i.test(style.replaceAll(/\s+/g, ''));
}

/** The words of an attribute, of its first `MAX_NAMES` characters. */
export function wordsOf(value: string | undefined): string[] {
  if (value === undefined) return [];
  return value
    .slice(0, MAX_NAMES)
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/** An address of a page as an absolute `https:` one without a fragment; null when it is none. */
export function absolute(raw: string | undefined, base: string): string | null {
  const trimmed = raw?.trim() ?? '';
  if (trimmed.length === 0 || trimmed.length > MAX_ADDRESS || trimmed.startsWith('#')) return null;
  if (/^(?:data|blob|about|javascript|mailto|tel):/i.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed, base);
    if (url.protocol === 'http:') url = new URL(toHttps(url.toString()));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  url.hash = '';
  const address = url.toString();
  return address.length > MAX_ADDRESS ? null : address;
}

/** The start page in a language (`/sv/`); `/om` is the page "about us" in Swedish, Danish and Norwegian. */
const HOME_PATH = /^\/(?!om\/?$)(?:[a-z]{2}(?:-[a-z]{2})?\/?)?(?:index\.\w{1,5})?$/i;
/** What may follow the start page's address: `/?p=12` is another page, `/?lang=sv` is not. */
const HOME_QUERY = /^(?:lang|language|locale|hl|utm_\w{1,20})$/i;
/** A place further down the page (`/#services`), not its top. */
const PLACE = /#(?!(?:\/|top|home|start)?$)/i;

/** True when a link leads to the start page of the site (`/`, `/index.html`, `/sv/`). */
export function leadsHome(link: HomeLink, base: string, pageUrl: string): boolean {
  if (link.isHome === null) {
    const address = absolute(link.href, base);
    if (address === null || !sameSite(address, pageUrl) || PLACE.test(link.href.trim())) {
      link.isHome = false;
    } else {
      const { pathname, searchParams } = new URL(address);
      link.isHome =
        HOME_PATH.test(pathname) && [...searchParams.keys()].every((key) => HOME_QUERY.test(key));
    }
  }
  return link.isHome;
}

/** Reads a page from its start until its end, `stop()` or an element too deep. */
export function walk(html: string, pageUrl: string, visitor: Visitor): Walk {
  const stack: Element[] = [];
  let base = pageUrl;
  let hasBase = false;
  let hasNav = false;
  let stopped = false;
  let elements = 0;
  let depths = 0;
  const page: Walk = {
    get base() {
      return base;
    },
    stop() {
      stopped = true;
      parser.pause();
    },
  };
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        // A form within a form comes without a name and is never closed.
        if (stopped) return;
        depths += stack.length;
        if (name === '') return;
        const parent = stack.at(-1);
        const classes = wordsOf(attributes.class);
        const isRoot = name === 'html' || name === 'body';
        const names = isRoot ? [] : [...classes, (attributes.id ?? '').slice(0, MAX_NAMES)];
        const hidden = parent?.hidden === true || isHidden(attributes);
        const inert = parent?.inert === true || INERT.has(name);
        const content = parent?.content === true || CONTENT.has(name);
        const isLink = name === 'a' && attributes.href !== undefined;
        const visible = !hidden && !inert;
        const isFirstNav = name === 'nav' && !hasNav && visible;
        if (isFirstNav) hasNav = true;
        const element: Element = {
          name,
          attributes,
          classes,
          hidden,
          inert,
          content,
          consent:
            parent?.consent === true || names.some((word) => CONSENT.test(word.toLowerCase())),
          others:
            parent?.others === true || names.some((word) => OTHERS_CLASS.test(word.toLowerCase())),
          control: parent?.control === true || name === 'a' || name === 'button',
          link: isLink
            ? { href: attributes.href ?? '', isHome: null, pictures: 0 }
            : (parent?.link ?? null),
          header:
            name === 'header' && !content && visible ? { pictures: 0 } : (parent?.header ?? null),
          nav: isFirstNav ? { pictures: 0 } : (parent?.nav ?? null),
        };
        if (name === 'base' && !hasBase && visible) {
          const address = absolute(attributes.href, pageUrl);
          if (address !== null) {
            base = address;
            hasBase = true;
          }
        }
        stack.push(element);
        visitor.open?.(element, page);
        elements += 1;
        if (stack.length >= MAX_OPEN_ELEMENTS || elements >= MAX_ELEMENTS || depths >= MAX_DEPTHS) {
          page.stop();
        }
      },
      ontext(text) {
        if (!stopped) visitor.text?.(text, stack.at(-1) ?? null, page);
      },
      onclosetag(name) {
        // An element without an end (`<img>`) is closed right after it was opened.
        const element = stack.at(-1);
        if (stopped || element?.name !== name) return;
        stack.pop();
        visitor.close?.(element, page);
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  for (let at = 0; at < html.length && !stopped; at += PIECE) {
    const piece = html.slice(at, at + PIECE);
    parser.write(piece);
    // An end tag without a start is not reported, and costs as much as one that has it.
    for (let end = piece.indexOf('</'); end !== -1; end = piece.indexOf('</', end + 2)) {
      depths += stack.length;
    }
    if (depths >= MAX_DEPTHS) page.stop();
  }
  if (!stopped) parser.end();
  return page;
}

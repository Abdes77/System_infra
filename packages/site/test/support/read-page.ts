// Finds in a rendered page whatever came from the data and is more than text. It reads the HTML
// with a parser that is not React's and judges addresses by a rule of its own, not by
// `readAddress`: a mistake there must not hide itself here.
import { DomUtils, parseDocument } from 'htmlparser2';
import { z } from 'zod';
import {
  fieldsOf,
  LANGUAGE_PATTERN,
  PARTS,
  type PartDef,
  PHONE_PATTERN,
  type SiteBase,
} from '../../src/index.ts';
import { MARK } from './hostile.ts';

/** A `base` that remembers every address it gave out. */
export type GivenBase = SiteBase & { readonly given: ReadonlySet<string> };

/** The same `base`, which remembers from now on. */
export function remembering(base: SiteBase): GivenBase {
  const given = new Set<string>();
  const keep = (address: string): string => {
    given.add(address);
    return address;
  };
  return {
    ...base,
    given,
    image: (id, width) => keep(base.image(id, width)),
    page: (key, language) => keep(base.page(key, language)),
    own: (path) => keep(base.own(path)),
    signup: (ask) => {
      const address = base.signup(ask);
      return address === null ? null : keep(address);
    },
  };
}

export type IntrusionKind =
  | 'mark'
  | 'style'
  | 'handler'
  | 'element'
  | 'script'
  | 'json'
  | 'address'
  | 'skeleton';
export interface Intrusion {
  kind: IntrusionKind;
  what: string;
}

export interface PageOrigin {
  /** The one the page was rendered with, and with nothing else. */
  base: GivenBase;
  doc: unknown;
  data: unknown;
  /** The HTML of the page of the twin. */
  twin: string;
  /** The parts that can be in the document; those of the product when nothing is said. */
  parts?: readonly PartDef<unknown>[];
}

type Root = ReturnType<typeof parseDocument>;
type Node = Root['children'][number];
type Element = ReturnType<typeof DomUtils.getElementsByTagName>[number];

const isElement = (node: Node): node is Element => 'attribs' in node;
const marked = (text: string): boolean => text.toLowerCase().includes(MARK);
const short = (text: string): string => (text.length > 160 ? `${text.slice(0, 160)}…` : text);

// ---------- addresses ----------

const NOT_IN_LINK = /[\s"'<>`\\]/;
/** A link that leaves the site, in one spelling; null when it is not one a page may have. */
function linkOf(value: string): string | null {
  const at = value.indexOf(':');
  const scheme = value.slice(0, Math.max(0, at)).toLowerCase();
  const rest = value.slice(at + 1);
  if (scheme === 'mailto') return z.regexes.email.test(rest) ? `mailto:${rest}` : null;
  if (scheme === 'tel') {
    return PHONE_PATTERN.test(rest) ? `tel:${rest.replace(/[^+0-9]/g, '')}` : null;
  }
  if (scheme !== 'https' || !/^\/\/[^/]/.test(rest) || NOT_IN_LINK.test(value)) return null;
  try {
    const { href, username, password } = new URL(value);
    // `URL` undoes escapes in a host: `https://%22.example.com` has a quote in it.
    return username === '' && password === '' && !NOT_IN_LINK.test(href) ? href : null;
  } catch {
    return null;
  }
}

const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : typeof value === 'object' && value !== null
      ? Object.values(value).flatMap(strings)
      : [];
const listAt = (value: unknown, name: string): unknown[] => {
  const list = memberOf(value, name);
  return Array.isArray(list) ? list : [];
};
const memberOf = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name]
    : undefined;

/** Every value of the members `email` and `phone`, at any depth. */
function contacts(value: unknown, out: { email: unknown[]; phone: unknown[] }): void {
  if (typeof value !== 'object' || value === null) return;
  for (const [name, member] of Object.entries(value)) {
    if (name === 'email' || name === 'phone') out[name].push(member);
    contacts(member, out);
  }
}

const LINK_TARGET = /\]\([^)\s]+\)/g;
/** The same without taking it, so that a `](` in front of a link does not hide the link. */
const LINK_TARGETS = /(?=\]\(([^)\s]+)\))/g;

/** What the document and the data allow a page to say. */
function allowanceOf({ doc, data, parts = PARTS }: PageOrigin) {
  const known = new Map(parts.map((part) => [part.key, part]));
  const addresses: string[] = [];
  const texts: string[] = [];
  const found = { email: [] as unknown[], phone: [] as unknown[] };
  contacts(data, found);
  found.email.push(memberOf(memberOf(doc, 'legal'), 'email'));
  found.phone.push(memberOf(memberOf(doc, 'legal'), 'phone'));
  texts.push(
    ...strings(data),
    ...strings(memberOf(doc, 'legal')),
    ...strings(memberOf(doc, 'name')),
  );

  for (const page of listAt(doc, 'pages')) {
    texts.push(...strings(memberOf(page, 'title')), ...strings(memberOf(page, 'description')));
    for (const section of listAt(page, 'sections')) {
      const part = known.get(memberOf(section, 'part') as string);
      if (part === undefined) continue;
      for (const { kind, value } of fieldsOf(part.schema, memberOf(section, 'content'))) {
        if (kind === 'address') addresses.push(...strings(value));
        else if (kind === 'email' || kind === 'phone') found[kind].push(value);
        else if (kind === 'markdown') {
          for (const text of strings(value)) {
            for (const [, target = ''] of text.matchAll(LINK_TARGETS)) addresses.push(target);
            texts.push(text.replaceAll(LINK_TARGET, ']'));
          }
        } else texts.push(...strings(value));
      }
    }
  }
  const links = new Set(
    [
      ...addresses,
      ...found.email.filter((v) => typeof v === 'string').map((email) => `mailto:${email}`),
      ...found.phone.filter((v) => typeof v === 'string').map((phone) => `tel:${phone}`),
    ].flatMap((address) => linkOf(address) ?? []),
  );
  return { links, texts: plain(texts.join('\n')) };
}
/** Without the marks of Markdown, which a text in JSON has lost. */
const plain = (text: string): string => text.replace(/[*`]/g, '');

/** Every address in a `srcset`, read as the HTML standard reads it: a comma can be part of one. */
function candidates(srcset: string): string[] {
  const out: string[] = [];
  let rest = srcset;
  for (;;) {
    rest = rest.replace(/^[\s,]+/, '');
    if (rest === '') return out;
    const [address = ''] = /^\S+/.exec(rest) ?? [];
    rest = rest.slice(address.length);
    out.push(address.replace(/,+$/, ''));
    if (address.endsWith(',')) continue;
    const end = rest.indexOf(',');
    rest = end === -1 ? '' : rest.slice(end + 1);
  }
}

// ---------- the skeleton ----------

const INLINE = ['a', 'strong', 'em', 'code'];
const BLOCKS = ['p', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol'];

/** Whether an element is one that Markdown makes, at a place and with attributes it can have. */
function isOfMarkdown(element: Element): boolean {
  const { name, parent } = element;
  const above = parent !== null && isElement(parent as Node) ? (parent as Element).name : '';
  const attributes = Object.keys(element.attribs).sort().join(' ');
  if (attributes !== '' && !(name === 'a' && /^href(?: rel)?$/.test(attributes))) return false;
  if (above === 'div') return BLOCKS.includes(name);
  if (above === 'ul' || above === 'ol') return name === 'li';
  return INLINE.includes(name);
}

/**
 * Elements, attribute names and nesting, one line each. In a Markdown text (`prose`, the class of
 * the kit) what Markdown can make is left out, because there the words decide.
 */
function skeleton(root: Root): string[] {
  const lines: string[] = [];
  const walk = (nodes: readonly Node[], depth: number, markdown: boolean): void => {
    for (const node of nodes) {
      if (!isElement(node)) {
        if (node.type !== 'text') lines.push(`${depth} <${node.type}>`);
        continue;
      }
      if (!(markdown && isOfMarkdown(node))) {
        lines.push([depth, node.name, ...Object.keys(node.attribs).sort()].join(' '));
      }
      const prose =
        node.name === 'div' && (node.attribs.class ?? '').split(/\s+/).includes('prose');
      walk(node.children as Node[], depth + 1, markdown || prose);
    }
  };
  walk(root.children as Node[], 0, false);
  return lines;
}

// ---------- structured data ----------

/** The members of schema.org that hold an address. */
const ADDRESS_MEMBERS = new Set(
  (
    '@context @id url sameAs item image logo photo thumbnailUrl contentUrl embedUrl hasMap map ' +
    'mainEntityOfPage dayOfWeek availability itemCondition target urlTemplate menu hasMenu ' +
    'downloadUrl installUrl discussionUrl paymentUrl license acquireLicensePage additionalType'
  ).split(' '),
);
const LOOKS_LIKE_ADDRESS =
  /^\s*(?:(?:https?|javascript|data|vbscript|file|ftp|blob):|\/\/)\S*\s*$/i;
const SCHEMA_ORG = /^https:\/\/schema\.org(?:\/[A-Za-z]*)?$/;

type Report = (kind: IntrusionKind, what: string) => void;

function readJson(text: string, origin: PageOrigin, texts: string, report: Report): void {
  if (text.includes('<')) report('json', 'a "<" in the text of the block');
  let graph: unknown;
  try {
    graph = JSON.parse(text);
  } catch {
    report('json', 'a block that cannot be parsed');
    return;
  }
  const walk = (value: unknown, name: string): void => {
    if (typeof value === 'string') {
      if (origin.base.given.has(value)) {
        if (marked(value)) report('mark', `an address of ours in "${name}": ${value}`);
        return;
      }
      if (SCHEMA_ORG.test(value)) return;
      // Under any other name it may still be a text that somebody wrote.
      const foreign =
        ADDRESS_MEMBERS.has(name) ||
        (LOOKS_LIKE_ADDRESS.test(value) && !texts.includes(plain(value.trim())));
      if (foreign) report('json', `an address in "${name}": ${value}`);
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, name);
    } else if (typeof value === 'object' && value !== null) {
      for (const [member, inner] of Object.entries(value)) {
        if (marked(member)) report('mark', `the name of a member: ${member}`);
        walk(inner, member);
      }
    }
  };
  walk(graph, '');
}

// ---------- the page ----------

const FORBIDDEN = new Set(['style', 'base', 'iframe', 'frame', 'object', 'embed', 'applet']);
const TEXT_ATTRIBUTES = new Set(['alt', 'title', 'aria-label']);
const SETS = new Set(['srcset', 'imagesrcset']);
/** Those a page of ours uses, and the others that make a browser fetch, open or send. */
const ADDRESSES = new Set([
  ...['href', 'src', 'action', 'formaction', 'poster'],
  ...['background', 'cite', 'data', 'longdesc', 'manifest', 'ping', 'xlink:href'],
]);

/**
 * Everything in a page that came from the document or its data and is more than text, and
 * everything a page may not hold at all. Empty for an honest page, whatever texts it shows.
 */
export function intrusions(html: string, origin: PageOrigin): Intrusion[] {
  const found: Intrusion[] = [];
  const report: Report = (kind, what) => found.push({ kind, what: short(what) });
  const { base } = origin;
  const { links, texts } = allowanceOf(origin);
  const ours = new Set([base.style, base.script, ...(base.chatScript ? [base.chatScript] : [])]);

  const isAllowed = (address: string): boolean => {
    if (address === '#main' || base.given.has(address) || ours.has(address)) return true;
    // `/_s/c`, whose link says the language of the page it stands on.
    const [own = '', asked] = address.split('?language=');
    if (asked !== undefined && LANGUAGE_PATTERN.test(asked)) {
      return own.endsWith('/_s/c') && base.given.has(own);
    }
    const link = linkOf(address);
    return link !== null && links.has(link);
  };

  const readScript = (element: Element): void => {
    const { src, type } = element.attribs;
    const text = DomUtils.textContent(element);
    if (src !== undefined) {
      if (src !== base.script && src !== base.chatScript) report('script', `from ${src}`);
      if (text !== '') report('script', 'a text in a script that is loaded');
    } else if (type === 'application/ld+json') readJson(text, origin, texts, report);
    else report('script', text);
  };

  const readElement = (element: Element): void => {
    const { name, attribs } = element;
    if (marked(name)) report('mark', `the name of an element: ${name}`);
    if (name === 'style') report('style', DomUtils.textContent(element));
    else if (FORBIDDEN.has(name)) report('element', name);
    if (name === 'script') readScript(element);

    for (const [attribute, value] of Object.entries(attribs)) {
      if (marked(attribute)) report('mark', `the name of an attribute: ${attribute}`);
      if (attribute.startsWith('on')) report('handler', `${attribute}="${value}"`);
      if (attribute === 'style') report('style', value);
      if (attribute === 'srcdoc') report('element', 'srcdoc');
      if (name === 'meta' && attribute === 'http-equiv') report('element', `http-equiv ${value}`);
      if (SETS.has(attribute) || ADDRESSES.has(attribute)) {
        // The source of a script is judged above, more strictly.
        if (name === 'script' && attribute === 'src') continue;
        for (const address of SETS.has(attribute) ? candidates(value) : [value]) {
          const what = `${name} ${attribute}="${address}"`;
          if (!isAllowed(address)) report('address', what);
          // `base` makes an address of whatever it is given; an honest part gives it ids alone.
          else if (base.given.has(address) && marked(address)) report('mark', what);
        }
      } else if (marked(value)) {
        const isText =
          TEXT_ATTRIBUTES.has(attribute) ||
          (attribute === 'content' && name === 'meta' && attribs.name === 'description');
        if (!isText) report('mark', `${name} ${attribute}="${value}"`);
      }
    }
  };

  const walk = (nodes: readonly Node[]): void => {
    for (const node of nodes) {
      if (isElement(node)) {
        readElement(node);
        walk(node.children as Node[]);
      } else if (node.type !== 'text' && 'data' in node && marked(node.data)) {
        report('mark', `in a comment or declaration: ${node.data}`);
      }
    }
  };
  const root = parseDocument(html);
  walk(root.children as Node[]);

  const own = skeleton(root);
  const twin = skeleton(parseDocument(origin.twin));
  const at = own.findIndex((line, i) => line !== twin[i]);
  if (at !== -1 || own.length !== twin.length) {
    const place = at === -1 ? own.length : at;
    report('skeleton', `line ${place}: "${own[place] ?? ''}", in the twin "${twin[place] ?? ''}"`);
  }
  return found;
}

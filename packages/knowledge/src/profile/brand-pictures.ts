// The pictures of a page and which of them may be its logo, for `brand.ts`.
import { sameSite } from '../frontier.ts';
import { cleanLine } from '../text.ts';
import {
  type Attributes,
  absolute,
  type Element,
  leadsHome,
  MAX_ADDRESS,
  MAX_NAMES,
  type Region,
  type Walk,
  wordsOf,
} from './brand-page.ts';
import type { Sure } from './found.ts';
import { personalFact } from './people.ts';

/** Pictures of a page that are looked at. */
export const MAX_PICTURES_READ = 2_000;
/** Characters of the text alternative that are read, and that are kept. */
const MAX_RAW_ALT = 2_000;
export const MAX_ALT = 300;
/** Characters of one JSON-LD block, and blocks and entries of a page that are read. */
export const MAX_JSON_LD = 100_000;
export const MAX_JSON_LD_BLOCKS = 20;
const MAX_JSON_LD_ENTRIES = 200;
/** Icons of a page that are looked at, and the smallest side of one. */
const MAX_ICONS_READ = 50;
const MIN_ICON = 96;
/** An `apple-touch-icon` without `sizes` has this side. */
const TOUCH_ICON = 180;
/** Characters of a line that is compared with the headings of lists of others. */
const MAX_HEADING = 60;

/** A logo before it has the address of its page. */
export interface LogoFound {
  readonly value: string;
  readonly alt: string | null;
  readonly kind: 'structured' | 'header' | 'icon';
  readonly sure: Sure;
}

/** Fits no picture the platform makes safe. An address that carries one (`?url=%2Flogo.svg&w=640`) too. */
const SVG = /\.svgz?(?:$|[?#&])/i;
/** A file that only holds the place of a picture that is loaded later. */
const PLACEHOLDER =
  /^(?:.{0,40}[_.-])?(?:placeholder|blank|spacer|lazy(?:load)?|loading|loader|pixel|transparent|1x1|empty)(?:[_.-].{0,40})?$/i;
const EMPTY_FILE = /^(?:blank|spacer|pixel|transparent|1x1|empty)\.(?:gif|png)$/i;

/** `logo` in a name ("weblogo", "MontanaLogo"), not in "catalogo", "dialogo", "blogotheque", "logout" or "logoped". */
const LOGO = /(?<!(?<![a-z])(?:cat[aá]|di[aá]|an[aá]|b))logo(?!ut|n(?![a-z])|ped|p[aä]d)/i;
/** Marks of others by name: ways to pay, networks, certificates. */
const MARKS =
  /(?<![a-z])(?:visa|master-?card|maestro|amex|american[ _-]?express|klarna|swish|pay-?pal|apple[ _-]?pay|google[ _-]?pay|vipps|mobile-?pay|bank-?id|trustly|bancontact|trustpilot|facebook|instagram|linkedin|twitter|youtube|tiktok|whatsapp|pinterest|iso[ _-]?\d{4,5})(?![a-z])/gi;
const OTHERS_FOLDER =
  /\/(?:partners?|clients?|customers?|kunder|sponsors?|certifi[a-z]{0,12}|payments?|betalning[a-z]{0,8}|suppliers?)\//i;
/** A line above a list of others. */
const OTHERS_HEADING =
  /^(?:(?:our|some of our|selected|vår[at]?|några av våra|våre|vores|unsere|nos|nuestros) )?(?:partners?|(?:business|samarbets|samarbeids|samarbejds)[ -]?partner[es]{0,2}|clients?|customers?|kunder|kunden|klanten|clientes|socios|partenaires|sponsors?|sponsorer|suppliers|leverantörer|certifi(?:cations?|cates?|ed by|eringar|kat|caciones|cados)|zertifikate|accreditations?|memberships?|members? of|medlem i|trusted by|as seen in|payments?|payment (?:methods?|options?)|we accept|betalsätt|betalning|شركاؤنا|عملاؤنا)[\s:.!]{0,3}$/i;
/** Elements whose start and end finish a list of others. */
const SECTIONS = new Set([
  'section',
  'article',
  'aside',
  'main',
  'header',
  'footer',
  'nav',
  'body',
]);

/** Characters behind the kept ones that are judged with them: a number that the end cuts in two. */
const MAX_CUT = 40;

/**
 * At most `MAX_ALT` characters, on one line; null when nothing is left. It is a text about people
 * too (TWS11-S07b-8): "Anna Berg, 070-..." is judged like a fact of the team, and a picture whose
 * text is refused has none.
 */
export function altOf(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const line = cleanLine(raw.slice(0, MAX_RAW_ALT));
  const text = line
    .slice(0, MAX_ALT)
    .replace(/[\ud800-\udbff]$/, '')
    .trim();
  if (text.length === 0) return null;
  const said = {
    category: 'team',
    title: '',
    content: line.slice(0, MAX_ALT + MAX_CUT),
    quote: '',
  };
  return personalFact(said, 'website') === null ? text : null;
}

/** The last part of an address' path. */
function fileOf(address: string): string {
  const path = address.slice(0, MAX_ADDRESS).replace(/[?#].*$/s, '');
  return path.slice(path.lastIndexOf('/') + 1);
}

const isBlank = (code: number) =>
  code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d;

/** The address of the widest entry of a `srcset` that can be used. One pass. */
export function widestOf(srcset: string | undefined): string | undefined {
  if (srcset === undefined) return undefined;
  let best: string | undefined;
  let bestSize = -1;
  let index = 0;
  while (index < srcset.length) {
    while (index < srcset.length && (isBlank(srcset.charCodeAt(index)) || srcset[index] === ',')) {
      index += 1;
    }
    const start = index;
    while (index < srcset.length && !isBlank(srcset.charCodeAt(index))) index += 1;
    let end = index;
    while (end > start && srcset[end - 1] === ',') end -= 1;
    let size = 1;
    if (end === index) {
      const comma = srcset.indexOf(',', index);
      const stop = comma === -1 ? srcset.length : comma;
      const given = /^\s{0,20}(\d{1,6}(?:\.\d{1,6})?)[wx]/.exec(srcset.slice(index, index + 40));
      if (given !== null && index < stop) size = Number(given[1]);
      index = stop;
    }
    if (size <= bestSize || end === start || end - start > MAX_ADDRESS) continue;
    const address = srcset.slice(start, end);
    if (/^data:/i.test(address) || SVG.test(address)) continue;
    best = address;
    bestSize = size;
  }
  return best;
}

/** The address of a picture: the widest, the one that is loaded later, or its `src`. */
export function sourceOf(attributes: Attributes, base: string): string | null {
  const src = attributes.src?.trim() ?? '';
  const file = fileOf(src);
  const isLater =
    attributes['data-src'] !== undefined ||
    attributes['data-lazy-src'] !== undefined ||
    attributes['data-srcset'] !== undefined ||
    attributes['data-lazy-srcset'] !== undefined;
  const isPlaceholder =
    src.length === 0 ||
    /^(?:data|about):/i.test(src) ||
    EMPTY_FILE.test(file) ||
    (isLater && file.length <= 100 && PLACEHOLDER.test(file));
  const choices = isPlaceholder
    ? [
        () => widestOf(attributes['data-srcset']),
        () => widestOf(attributes['data-lazy-srcset']),
        () => attributes['data-src'],
        () => attributes['data-lazy-src'],
        () => widestOf(attributes.srcset),
      ]
    : [() => widestOf(attributes.srcset), () => src];
  for (const choice of choices) {
    const address = absolute(choice(), base);
    if (address !== null && !SVG.test(decoded(address))) return address;
  }
  return null;
}

function decoded(address: string): string {
  return address.replaceAll(/%2e/gi, '.').replaceAll(/%26/g, '&').replaceAll(/%3f/gi, '?');
}

/** A picture of one point, by its size attributes or its style: it counts visitors. */
export function isTracking(attributes: Attributes): boolean {
  const tiny = (value: string | undefined) =>
    value !== undefined && value.length < 20 && /^\s*0*[01](?:\.0*)?(?:px)?\s*$/i.test(value);
  if (tiny(attributes.width) || tiny(attributes.height)) return true;
  const style = attributes.style;
  return (
    style !== undefined &&
    /(?:^|;)(?:width|height):0*[01](?:px)?(?:!important)?(?:;|$)/i.test(
      style.replaceAll(/\s+/g, ''),
    )
  );
}

interface Candidate {
  readonly address: string;
  readonly alt: string | null;
  readonly named: boolean;
  readonly regions: readonly Region[];
}

/** The host of an address, empty for none. (Not `URL.canParse`: check `url-can-parse`.) */
function hostOf(address: string): string {
  try {
    return new URL(address).hostname;
  } catch {
    return '';
  }
}

/** Gathers the logo candidates while the page is walked. */
export class Logos {
  readonly #pageUrl: string;
  readonly #host: string;
  #read = 0;
  readonly #pictures: Candidate[] = [];
  readonly #icons: { address: string; side: number }[] = [];
  #iconsRead = 0;
  readonly #blocks: string[] = [];
  #block: string | null = null;
  /** The text since the last tag, and whether it named a list of others. */
  #line = '';
  #others = false;

  constructor(pageUrl: string) {
    this.#pageUrl = pageUrl;
    this.#host = hostOf(pageUrl);
  }

  open(element: Element, page: Walk): void {
    this.#endLine(null);
    if (element.hidden) return;
    if (SECTIONS.has(element.name)) this.#others = false;
    if (element.name === 'script') {
      const type = element.attributes.type?.trim().toLowerCase() ?? '';
      if (type.startsWith('application/ld+json') && this.#blocks.length < MAX_JSON_LD_BLOCKS) {
        this.#block = '';
      }
    } else if (element.name === 'link' && !element.inert) this.#icon(element.attributes, page.base);
    else if (element.name === 'img' && !element.inert) this.#picture(element, page.base);
    else if (element.name === 'svg') this.#drawing(element, page.base);
  }

  text(text: string, parent: Element | null): void {
    if (this.#block !== null) {
      if (this.#block.length <= MAX_JSON_LD) this.#block += text;
    } else if (parent !== null && !parent.hidden && !parent.inert && !parent.control) {
      if (this.#line.length <= MAX_HEADING) this.#line += text.slice(0, MAX_HEADING + 1);
    }
  }

  close(element: Element): void {
    if (this.#block !== null && element.name === 'script') {
      if (this.#block.length <= MAX_JSON_LD) this.#blocks.push(this.#block);
      this.#block = null;
    }
    this.#endLine(element);
    if (SECTIONS.has(element.name)) this.#others = false;
  }

  #endLine(closed: Element | null): void {
    if (this.#line === '') return;
    const line = this.#line.length > MAX_HEADING ? '' : cleanLine(this.#line);
    if (line.length > 0 && OTHERS_HEADING.test(line)) this.#others = true;
    else if (closed !== null && /^h[1-6]$/.test(closed.name)) this.#others = false;
    this.#line = '';
  }

  #picture(element: Element, base: string): void {
    this.#read += 1;
    const { attributes, header, nav, link } = element;
    if (this.#read > MAX_PICTURES_READ || element.consent || isTracking(attributes)) return;
    if (header === null && nav === null && link === null) return;
    const regions: Region[] = [];
    if (header !== null) regions.push(header);
    if (nav !== null) regions.push(nav);
    if (link !== null && leadsHome(link, base, this.#pageUrl)) regions.push(link);
    if (regions.length === 0) return;
    const address = sourceOf(attributes, base);
    const path = address === null ? '' : new URL(address).pathname;
    const alt = (attributes.alt ?? '').slice(0, MAX_NAMES);
    if (
      this.#others ||
      element.others ||
      OTHERS_FOLDER.test(path) ||
      this.#isMark(`${path} ${alt}`)
    ) {
      return;
    }
    for (const region of regions) region.pictures += 1;
    if (address === null) return;
    this.#pictures.push({
      address,
      alt: altOf(attributes.alt),
      named: [
        path,
        alt,
        ...wordsOf(attributes.class),
        (attributes.id ?? '').slice(0, MAX_NAMES),
      ].some((text) => LOGO.test(text)),
      regions,
    });
  }

  /** A drawing in the link to the start page is the logo itself: no picture beside it is "the only one". */
  #drawing({ link, header, nav }: Element, base: string): void {
    this.#read += 1;
    if (this.#read > MAX_PICTURES_READ || link === null) return;
    if (!leadsHome(link, base, this.#pageUrl)) return;
    for (const region of [link, header, nav]) if (region !== null) region.pictures += 1;
  }

  /** A mark that is in the name of the site itself is its own. */
  #isMark(text: string): boolean {
    for (const [mark] of text.matchAll(MARKS)) {
      if (!this.#host.includes(mark.toLowerCase().replaceAll(/[ _]/g, ''))) return true;
    }
    return false;
  }

  #icon(attributes: Attributes, base: string): void {
    const rel = wordsOf(attributes.rel?.toLowerCase());
    const isTouch = rel.some((word) => word.startsWith('apple-touch-icon'));
    if ((!isTouch && !rel.includes('icon')) || this.#iconsRead >= MAX_ICONS_READ) return;
    this.#iconsRead += 1;
    const sizes = wordsOf(attributes.sizes);
    const sides = sizes.map((size) => {
      const [, width, height] = /^(\d{1,5})x(\d{1,5})$/i.exec(size) ?? [];
      return Math.min(Number(width ?? 0), Number(height ?? 0));
    });
    const side = sizes.length === 0 && isTouch ? TOUCH_ICON : Math.max(0, ...sides);
    const address = side < MIN_ICON ? null : absolute(attributes.href, base);
    if (address !== null && !SVG.test(decoded(address))) this.#icons.push({ address, side });
  }

  /** The candidates, best first, each address once. */
  found(base: string): LogoFound[] {
    const all: LogoFound[] = [];
    for (const value of this.#structured(base)) {
      all.push({ value, alt: null, kind: 'structured', sure: 3 });
    }
    const pictures = this.#pictures;
    for (const { address, alt } of pictures.filter(({ named }) => named)) {
      all.push({ value: address, alt, kind: 'header', sure: 3 });
    }
    for (const { address, alt, named, regions } of pictures) {
      if (named || !regions.some((region) => region.pictures === 1)) continue;
      all.push({ value: address, alt, kind: 'header', sure: 2 });
    }
    for (const { address } of this.#icons.sort((a, b) => b.side - a.side)) {
      all.push({ value: address, alt: null, kind: 'icon', sure: 1 });
    }
    const seen = new Set<string>();
    return all.filter(({ value }) => !seen.has(value) && seen.add(value));
  }

  /** The `logo` of each business in the JSON-LD of the page. */
  #structured(base: string): string[] {
    const out: string[] = [];
    let left = MAX_JSON_LD_ENTRIES;
    for (const block of this.#blocks) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(block);
      } catch {
        continue;
      }
      const top = Array.isArray(parsed) ? (parsed as unknown[]) : [parsed];
      for (const entry of top.slice(0, left)) {
        const graph = field(entry, '@graph');
        const nodes = Array.isArray(graph)
          ? [entry, ...(graph as unknown[]).slice(0, left)]
          : [entry];
        for (const node of nodes) {
          left -= 1;
          if (left < 0) return out;
          if (!isBusiness(node) || this.#isElsewhere(node)) continue;
          const logo = field(node, 'logo');
          for (const one of (Array.isArray(logo) ? (logo as unknown[]) : [logo]).slice(0, 3)) {
            const raw = [one, field(one, 'url'), field(one, 'contentUrl')].find(
              (value) => typeof value === 'string',
            );
            const address = absolute(raw as string | undefined, base);
            if (address !== null && !SVG.test(decoded(address))) out.push(address);
          }
        }
      }
    }
    return out;
  }

  /** An organisation whose own address is on another site is a partner or a publisher. */
  #isElsewhere(node: unknown): boolean {
    const url = field(node, 'url');
    return typeof url === 'string' && /^https?:/i.test(url) && !sameSite(url, this.#pageUrl);
  }
}

function field(node: unknown, name: string): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
  return Object.hasOwn(node, name) ? (node as Record<string, unknown>)[name] : undefined;
}

function isBusiness(node: unknown): boolean {
  const type = field(node, '@type');
  const types = Array.isArray(type) ? (type as unknown[]).slice(0, 10) : [type];
  return types.some(
    (one) =>
      typeof one === 'string' &&
      /(?:Organization|Business|Store|Restaurant)$/.test(one.slice(-100)),
  );
}

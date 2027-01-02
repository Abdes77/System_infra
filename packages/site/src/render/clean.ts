// Reading a document the renderer does not trust: it may have been checked by an older version, or
// not at all. Whatever has the wrong type, breaks a pattern or stands there twice counts as absent;
// nothing here throws on a value that came from JSON.
import type { SiteLegal, Text } from '../doc.ts';
import { fieldsOf } from '../fields.ts';
import {
  ID_PATTERN,
  isBlank,
  isCleanText,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  SITE_LIMITS,
  withFewMarks,
} from '../limits.ts';
import type { PartDef, PartSite } from '../part.ts';

/** An own member of an object, else undefined: also for a name every object has. */
export function member(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, name)) return undefined;
  return (value as Record<string, unknown>)[name];
}

export const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** A string without the characters `isCleanText` refuses; of anything but a string, ''. */
export function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  if (isCleanText(value)) return value;
  // By code point, so that a pair of surrogates stays and a half alone goes.
  let out = '';
  for (const c of value) if (isCleanText(c)) out += c;
  return withFewMarks(out);
}

const matching = (values: readonly unknown[], pattern: RegExp): string[] => [
  ...new Set(values.filter((v): v is string => typeof v === 'string' && pattern.test(v))),
];

function textIn(value: unknown, languages: readonly string[]): Text {
  const out: Record<string, string> = {};
  for (const language of languages) {
    const text = cleanText(member(value, language));
    if (!isBlank(text)) out[language] = text;
  }
  return out;
}

function legalOf(value: unknown): SiteLegal {
  const orNull = (name: keyof SiteLegal): string | null => {
    const text = cleanText(member(value, name));
    return isBlank(text) ? null : text;
  };
  const orEmpty = (name: keyof SiteLegal): string => orNull(name) ?? '';
  return {
    companyName: orEmpty('companyName'),
    address: orEmpty('address'),
    email: orEmpty('email'),
    phone: orNull('phone'),
    registerName: orNull('registerName'),
    registerNumber: orNull('registerNumber'),
    vatNumber: orNull('vatNumber'),
    supervisor: orNull('supervisor'),
  };
}

export interface ShownSection {
  id: string;
  part: PartDef<unknown>;
  variant: string;
  content: unknown;
  /** Whether its content has a picture; its variant may show none. */
  hasPicture: boolean;
}

/** The sections of a page that can be shown: a part and a variant of ours, a content it accepts. */
export function sectionsOf(
  page: unknown,
  parts: ReadonlyMap<string, PartDef<unknown>>,
): ShownSection[] {
  const out: ShownSection[] = [];
  const ids = new Set<string>();
  for (const section of listOf(member(page, 'sections'))) {
    const id = member(section, 'id');
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || ids.has(id)) continue;
    const part = parts.get(member(section, 'part') as string);
    const variant = part?.variants.find((name) => name === member(section, 'variant'));
    if (part === undefined || variant === undefined) continue;
    const read = part.schema.safeParse(member(section, 'content'));
    if (!read.success) continue;
    ids.add(id);
    const hasPicture = fieldsOf(part.schema, read.data).some((field) => field.kind === 'image');
    out.push({ id, part, variant, content: read.data, hasPicture });
  }
  return out;
}

/** What the frame of a page shows of the site; every page key in it is one of `site.pages`. */
export interface ShownSite {
  site: PartSite;
  /** The page at `/`. */
  front: string | null;
  nav: readonly string[];
  footer: readonly string[];
  /** The first page with the legal details, and the first with the privacy text. */
  imprint: string | null;
  privacy: string | null;
}

export function siteOf(doc: unknown, parts: ReadonlyMap<string, PartDef<unknown>>): ShownSite {
  // Each language is a link and an address on every page, so there are never more than the limit.
  const listed = matching(listOf(member(doc, 'languages')), LANGUAGE_PATTERN);
  const found = listed.slice(0, SITE_LIMITS.languages);
  const languages = found.length > 0 ? found : ['en'];

  // A page is known by its key: of two with the same key the second cannot be reached.
  const pages = new Map<string, unknown>();
  for (const page of listOf(member(doc, 'pages'))) {
    const key = member(page, 'key');
    if (typeof key === 'string' && KEY_PATTERN.test(key) && !pages.has(key)) pages.set(key, page);
  }
  const first = (is: (page: unknown) => boolean): string | null => {
    for (const [key, page] of pages) if (is(page)) return key;
    return null;
  };
  // Only a section that is shown counts, so that a broken one in front hides nothing.
  const firstLegal = (variant: string) =>
    first(
      (page) =>
        listOf(member(page, 'sections')).some((s) => member(s, 'part') === 'legal') &&
        sectionsOf(page, parts).some(
          (s) => s.part.key === 'legal' && (s.variant === variant || s.variant === 'full'),
        ),
    );
  const known = (list: unknown) =>
    matching(listOf(list), KEY_PATTERN).filter((key) => pages.has(key));

  const legal = legalOf(member(doc, 'legal'));
  const name = cleanText(member(doc, 'name'));
  const privacy = firstLegal('privacy');
  return {
    site: {
      name: isBlank(name) ? legal.companyName : name,
      languages,
      legal,
      pages: [...pages].map(([key, page]) => ({
        key,
        title: textIn(member(page, 'title'), languages),
      })),
      privacy,
      forms:
        first(
          (page) =>
            listOf(member(page, 'sections')).some((s) => member(s, 'part') === 'form') &&
            sectionsOf(page, parts).some((s) => s.part.key === 'form'),
        ) !== null,
    },
    front: first((page) => member(page, 'path') === '/'),
    nav: known(member(doc, 'nav')),
    footer: known(member(doc, 'footer')),
    imprint: firstLegal('imprint'),
    privacy,
  };
}

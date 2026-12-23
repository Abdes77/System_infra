// What a search engine reads from a page, in the words of schema.org: the business, its opening
// hours, where the page stands in the site, and its questions and answers. It says only what the
// pages show and never a rating. Addresses come from `base.page` alone, never from the data.
import { type Inline, parseMarkdown } from '@erp/blocks/blocks/text/markdown';
import type {
  BreadcrumbList,
  FAQPage,
  Graph,
  ListItem,
  LocalBusiness,
  OpeningHoursSpecification,
  Organization,
  Question,
} from 'schema-dts';
import type { SiteDoc, SitePage } from './doc.ts';
import { isBlank, KEY_PATTERN } from './limits.ts';
import type { SiteBase } from './part.ts';
import type { ContactContent } from './parts/contact/index.tsx';
import type { FaqContent } from './parts/faq/index.tsx';
import type { Days } from './parts/hours/days.ts';
import type { HoursContent } from './parts/hours/index.tsx';
import { PARTS } from './parts/index.ts';
import { currentProfile, type ProfileCurrent } from './parts/profile.ts';
import { listOf, member, type ShownSection, sectionsOf, siteOf } from './render/clean.ts';
import { followed, type KitInput, shownText, titleOf } from './render/kit.tsx';
import type { SiteData } from './render/page.tsx';

const KNOWN = new Map(PARTS.map((part) => [part.key, part]));

const DAYS = [
  'https://schema.org/Monday',
  'https://schema.org/Tuesday',
  'https://schema.org/Wednesday',
  'https://schema.org/Thursday',
  'https://schema.org/Friday',
  'https://schema.org/Saturday',
  'https://schema.org/Sunday',
] as const;

/** The sections of one part on a page, as the page shows them. */
const shownOf = (page: unknown, key: string): ShownSection[] =>
  // Only a page that names the part is read with the schemas.
  listOf(member(page, 'sections')).some((section) => member(section, 'part') === key)
    ? sectionsOf(page, KNOWN).filter((section) => section.part.key === key)
    : [];

/** What a section of this page shows in place of the document's values. */
const newer = (data: SiteData, id: string): ProfileCurrent => {
  const loaded = member(data, id);
  return currentProfile({ 'profile.current': member(loaded, 'profile.current') });
};

const words = (value: string | null | undefined): string | null =>
  value && !isBlank(value) ? value : null;

interface Shown {
  /** Whether a `contact` section of the site has an address. */
  located: boolean;
  phone: string | null;
  email: string | null;
  address: string | null;
}

/** What the `contact` sections show, those of this page first: page and data say the same. */
function contactOf(pages: readonly unknown[], page: unknown, data: SiteData): Shown {
  const out: Shown = { located: false, phone: null, email: null, address: null };
  for (const at of [page, ...pages.filter((other) => other !== page)]) {
    for (const { id, content } of shownOf(at, 'contact')) {
      const own = content as ContactContent;
      const now = at === page ? newer(data, id) : {};
      // As the part does: a newer value only takes the place of one the document shows.
      if (own.phone) out.phone ??= now.phone ?? own.phone;
      if (own.email) out.email ??= now.email ?? own.email;
      if (words(own.address) !== null) {
        out.located = true;
        out.address ??= words(now.address);
      }
    }
  }
  return out;
}

/** The hours of the first `hours` section of the site, or newer ones that this page shows. */
function daysOf(pages: readonly unknown[], page: unknown, data: SiteData): Days | null {
  for (const at of pages) {
    const [first] = shownOf(at, 'hours');
    if (first === undefined) continue;
    for (const { id } of shownOf(page, 'hours')) {
      const { hours } = newer(data, id);
      if (hours) return hours;
    }
    return (first.content as HoursContent).days;
  }
  return null;
}

const openings = (days: Days): OpeningHoursSpecification[] =>
  days.flatMap((periods, day) => {
    const dayOfWeek = DAYS[day];
    return dayOfWeek === undefined
      ? []
      : periods.map(({ from, to }) => ({
          '@type': 'OpeningHoursSpecification' as const,
          dayOfWeek,
          opens: from,
          // schema.org has no `24:00`.
          closes: to === '24:00' ? '23:59' : to,
        }));
  });

function business(
  input: KitInput,
  pages: readonly unknown[],
  page: unknown,
  data: SiteData,
  front: string | null,
): Organization | LocalBusiness {
  const { legal, name: siteName } = input.site;
  const contact = contactOf(pages, page, data);
  const name = words(legal.companyName) ?? words(siteName);
  const address = contact.address ?? words(legal.address);
  const email = contact.email ?? words(legal.email);
  const telephone = contact.phone ?? words(legal.phone);
  const vatID = words(legal.vatNumber);
  const members = {
    ...(name === null ? {} : { name }),
    ...(front === null ? {} : { url: input.base.page(front, input.language) }),
    ...(address === null ? {} : { address }),
    ...(email === null ? {} : { email }),
    ...(telephone === null ? {} : { telephone }),
    ...(vatID === null ? {} : { vatID }),
  };
  // Only a place has opening hours in schema.org.
  if (!contact.located) return { '@type': 'Organization', ...members };
  const days = daysOf(pages, page, data);
  const open = days === null ? [] : openings(days);
  return {
    '@type': 'LocalBusiness',
    ...members,
    ...(open.length === 0 ? {} : { openingHoursSpecification: open }),
  };
}

/** A path without the slash at its end, so that that of the front page is ''. */
const pathOf = (page: unknown): string | null => {
  const path = member(page, 'path');
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  return path.endsWith('/') ? path.slice(0, -1) : path;
};

/** The front page, the pages above this one by their paths, and this page. */
function breadcrumbs(
  input: KitInput,
  pages: ReadonlyMap<string, unknown>,
  front: string | null,
): BreadcrumbList | null {
  const { key } = input.page;
  const own = pathOf(pages.get(key));
  if (!own || key === front) return null;
  const above = new Map<string, string>(); // path -> key of the first page that has it
  for (const [other, page] of pages) {
    const path = pathOf(page);
    if (path && other !== key && other !== front && own.startsWith(`${path}/`)) {
      if (!above.has(path)) above.set(path, other);
    }
  }
  const parents = [...above].sort(([a], [b]) => a.length - b.length).map(([, other]) => other);
  const trail = [...(front === null ? [] : [front]), ...parents, key];
  if (trail.length < 2) return null;
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((step, at): ListItem => {
      const name = shownText(input, titleOf(input, step))?.text ?? words(input.site.name);
      return {
        '@type': 'ListItem',
        position: at + 1,
        ...(name === null ? {} : { name }),
        item: input.base.page(step, input.language),
      };
    }),
  };
}

const spans = (nodes: readonly Inline[]): string =>
  nodes
    .map((node) =>
      node.kind === 'text' || node.kind === 'code' ? node.text : spans(node.children),
    )
    .join('');

/** A Markdown text as the page reads it, without its marks. */
const plainText = (input: KitInput, markdown: string): string =>
  parseMarkdown(markdown, (to) => followed(input, to) !== null)
    .map((block) =>
      block.kind === 'list' ? block.items.map(spans).join('\n') : spans(block.children),
    )
    .join('\n');

/** The questions of this page that have an answer. */
function questions(input: KitInput, page: unknown): FAQPage | null {
  const found = shownOf(page, 'faq').flatMap(({ content }) =>
    (content as FaqContent).items.flatMap(({ question, answer }): Question[] => {
      const name = shownText(input, question)?.text;
      const markdown = shownText(input, answer)?.text;
      const text = markdown === undefined ? '' : plainText(input, markdown);
      if (name === undefined || isBlank(text)) return [];
      return [{ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } }];
    }),
  );
  return found.length === 0 ? null : { '@type': 'FAQPage', mainEntity: found };
}

/**
 * The structured data of one page, in its language. Empty in a preview and on a `noindex` page.
 * Like the renderer it trusts no document: what the page does not show is not in it.
 */
export function structuredData(input: {
  doc: SiteDoc;
  page: SitePage;
  language: string;
  data: SiteData;
  base: SiteBase;
}): Graph {
  const { doc, page, language, data, base } = input;
  const context = 'https://schema.org';
  if (base.preview || member(page, 'noindex') === true) {
    return { '@context': context, '@graph': [] };
  }
  const shown = siteOf(doc, KNOWN);
  const key = member(page, 'key');
  const kit: KitInput = {
    language,
    base,
    site: shown.site,
    page: { key: typeof key === 'string' && KEY_PATTERN.test(key) ? key : '' },
    heading: 2,
    firstPicture: false,
  };
  // Of two pages with one key the second cannot be reached.
  const pages = new Map<string, unknown>();
  for (const other of listOf(member(doc, 'pages'))) {
    const at = member(other, 'key');
    if (typeof at === 'string' && KEY_PATTERN.test(at) && !pages.has(at)) pages.set(at, other);
  }
  const all = [...pages.values()];
  const trail = breadcrumbs(kit, pages, shown.front);
  const faq = questions(kit, page);
  return {
    '@context': context,
    '@graph': [
      business(kit, all, page, data, shown.front),
      ...(trail === null ? [] : [trail]),
      ...(faq === null ? [] : [faq]),
    ],
  };
}

const UNSAFE = /[<>&\u2028\u2029]/g;

/**
 * A value as JSON that can stand in a `<script>`: no text in it can end the element or open a
 * comment, and `JSON.parse` gives the value back. It is the only thing between a text of the
 * document and the page, so it is applied to the whole string.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(
    UNSAFE,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

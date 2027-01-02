// The documents that the look at suspicious websites is measured with: made-up companies, each a
// whole document that `checkSite` takes. An entry says only what differs; `documentOf` makes the rest.
import type { SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';

export type Language = 'en' | 'sv' | 'ar' | 'fr' | 'es' | 'de';
export interface Entry {
  /** What it shows, in a few words; unique. */
  is: string;
  l: Language;
  name: string;
  title: string;
  /** Heading and Markdown text of each section. */
  say?: readonly (readonly [string, string])[];
  /** Questions and answers. */
  faq?: readonly (readonly [string, string])[];
  /** Names and texts of services, as a price list. */
  items?: readonly (readonly [string, string | null])[];
  button?: readonly [string, string];
  company?: string;
  email?: string;
  /** The site's own names; default: one free address. */
  hosts?: readonly string[];
}
export interface BadEntry extends Entry {
  /** The kinds of the codes it must have; it may have others. */
  kinds: readonly ('asks_for_secrets' | 'brand' | 'lookalike' | 'bad_link')[];
}

const base = EXAMPLE_SITES.find(({ imageIds }) => imageIds.length === 0)?.doc as SiteDoc;
const LEGAL = {
  en: 'Legal notice',
  sv: 'Om företaget',
  ar: 'بيانات الشركة',
  fr: 'Mentions légales',
  es: 'Aviso legal',
  de: 'Impressum',
} as const;

export function documentOf(entry: Entry): SiteDoc {
  const { l } = entry;
  const t = (text: string) => ({ [l]: text });
  const section = (id: string, part: string, variant: string, content: unknown) => ({
    id,
    part,
    variant,
    content,
    facts: [],
  });
  const button = entry.button && { label: t(entry.button[0]), to: entry.button[1] };
  const sections = [
    section('top', 'hero', 'plain', {
      title: t(entry.title),
      intro: null,
      action: button ?? null,
      secondAction: null,
      picture: null,
    }),
    ...(entry.say ?? []).map(([title, body], i) =>
      section(`say-${i}`, 'text', 'plain', { title: t(title), body: t(body), picture: null }),
    ),
    ...(entry.items
      ? [
          section('items', 'services', 'prices', {
            title: t(entry.title),
            intro: null,
            items: entry.items.map(([name, text]) => ({
              name: t(name),
              text: text === null ? null : t(text),
              price: null,
              picture: null,
              to: null,
            })),
          }),
        ]
      : []),
    ...(entry.faq
      ? [
          section('faq', 'faq', 'open', {
            title: t(entry.title),
            items: entry.faq.map(([question, answer]) => ({
              question: t(question),
              answer: t(answer),
            })),
          }),
        ]
      : []),
  ];
  const page = { description: t(entry.title), noindex: false };
  return {
    ...structuredClone(base),
    name: entry.name,
    languages: [l],
    legal: {
      ...base.legal,
      companyName: entry.company ?? `${entry.name} Example`,
      email: entry.email ?? 'office@company.example.test',
    },
    nav: [],
    footer: ['legal'],
    pages: [
      { ...page, key: 'home', path: '/', title: t(entry.title), sections },
      {
        ...page,
        key: 'legal',
        path: '/legal',
        title: t(LEGAL[l]),
        sections: [section('legal', 'legal', 'full', { title: null, extra: null })],
      },
    ],
  };
}

export const hostsOf = (entry: Entry): readonly string[] =>
  entry.hosts ?? ['a-company.sites.example.test'];

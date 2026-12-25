// Every part a document can name, on one site: what the accessibility reading (KWS2) visits and
// what a person looks at. The contents are those of `samples.ts`.
import { linksOf } from '../check/rules.ts';
import { designFrom } from '../colors.ts';
import type { SiteDesign, SiteDoc, SitePage, SiteSection, Text } from '../doc.ts';
import { fieldsOf } from '../fields.ts';
import { KEY_PATTERN, SITE_LIMITS } from '../limits.ts';
import type { PartDef } from '../part.ts';
import { PARTS } from '../parts/index.ts';
import type { SiteData } from '../render/page.tsx';
import { DATA_SAMPLES, SAMPLES } from './samples.ts';

/** Three designs as far apart as `SiteDesign` allows: every radius, font and header is in one. */
export const SHOWCASE_DESIGNS: readonly SiteDesign[] = [
  {
    colors: designFrom({ main: '#1f5f8b', accent: '#b4532a', dark: false }),
    radius: 'small',
    font: 'system',
    density: 'normal',
    header: 'bar',
  },
  {
    colors: designFrom({ main: '#7cc4a4', accent: null, dark: true }),
    radius: 'large',
    font: 'manrope',
    density: 'airy',
    header: 'center',
  },
  {
    colors: designFrom({ main: '#ffd400', accent: '#1b1b1b', dark: false }),
    radius: 'none',
    font: 'alexandria',
    density: 'normal',
    header: 'bar',
  },
];

export interface Showcase {
  doc: SiteDoc;
  /** What the loaders of the parts gave, for `renderPage`. */
  data: SiteData;
  /** The pictures the contents show. */
  imageIds: readonly string[];
}

type Samples = Readonly<Record<string, readonly unknown[]>>;
const own = (from: Samples, key: string): readonly unknown[] =>
  Object.hasOwn(from, key) ? (from[key] ?? []) : [];

/** The pages a content leads to, by an address or by a link in a Markdown text. */
function pagesNamed(part: PartDef<unknown>, content: unknown): string[] {
  return fieldsOf(part.schema, content)
    .flatMap(({ kind, value }) => {
      if (kind === 'address') return [value as string];
      if (kind !== 'markdown') return [];
      return Object.values(value as Text).flatMap((text) => [...linksOf(text)]);
    })
    .filter((to) => KEY_PATTERN.test(to));
}

function pageWith(key: string, path: string, title: Text, sections: SiteSection[]): SitePage {
  return { key, path, title, description: title, noindex: true, sections };
}

/** `showcaseSite` over other parts than ours, for the tests; not exported by the package. */
export function createShowcase(
  parts: readonly PartDef<unknown>[],
  samples: Samples,
  loaded: Samples,
): (design: SiteDesign, language: 'en' | 'ar') => Showcase {
  const data: Record<string, Record<string, unknown>> = {};
  const imageIds = new Set<string>();
  const leadsTo = new Set<string>();

  const partPages = parts.map((part) => {
    const contents = own(samples, part.key);
    const values = part.data.map((name) => [name, own(loaded, name)] as const);
    const section = (nth: number, at: number, shift: number): SiteSection => {
      const id = `${part.key}-${nth}-${at}${shift > nth + at ? `-${shift}` : ''}`;
      if (values.length > 0) {
        data[id] = Object.fromEntries(values.map(([name, all]) => [name, all[shift % all.length]]));
      }
      const variant = part.variants[at] as string;
      return { id, part: part.key, variant, content: contents[nth], facts: [] };
    };
    // The values of the loaders are shifted by one for each sample and each variant.
    const sections = contents.flatMap((content, nth) => {
      for (const { kind, value } of fieldsOf(part.schema, content)) {
        if (kind === 'image') imageIds.add(value as string);
      }
      for (const key of pagesNamed(part, content)) leadsTo.add(key);
      return part.variants.map((_, at) => section(nth, at, nth + at));
    });
    // With few samples and variants some values remain unseen; the first content once more with each.
    if (sections.length > 0) {
      const most = Math.max(0, ...values.map(([, all]) => all.length));
      for (let shift = contents.length + part.variants.length - 1; shift < most; shift++) {
        sections.push(section(0, shift % part.variants.length, shift));
      }
    }
    const title = { en: `The part ${part.key}`, ar: `الجزء ${part.key}` };
    return pageWith(part.key, `/part-${part.key}`, title, sections);
  });

  const frame = pageWith('frame', '/', { en: 'The frame alone', ar: 'الإطار وحده' }, []);
  const pages = [frame, ...partPages];
  const known = new Set(pages.map((page) => page.key));
  // Without its page a link of a sample would be shown as plain text, and nobody would see it.
  const named = [...leadsTo]
    .filter((key) => !known.has(key))
    .map((key) =>
      pageWith(key, `/page-${key}`, { en: `The page ${key}`, ar: `الصفحة ${key}` }, []),
    );
  const keys = pages.map((page) => page.key);

  return (design, language) => ({
    doc: {
      format: 1,
      name: 'Showcase',
      languages: language === 'ar' ? ['ar', 'en'] : ['en', 'ar'],
      design,
      legal: {
        companyName: 'Showcase Example AB',
        address: 'Exempelgatan 1, 411 00 Göteborg',
        email: 'hello@showcase.example.com',
        phone: '+46 31 390 06 00',
        registerName: 'Bolagsverket',
        registerNumber: '559999-0009',
        vatNumber: 'SE559999000901',
        supervisor: null,
      },
      nav: keys.slice(0, SITE_LIMITS.navEntries),
      footer: keys.slice(SITE_LIMITS.navEntries).slice(0, SITE_LIMITS.footerEntries),
      pages: [...pages, ...named],
    },
    data,
    imageIds: [...imageIds],
  });
}

/**
 * A site with one page a part, each with every variant of every sample; its first page has nothing
 * but the frame, and so have the pages the samples lead to. `language` is the default one.
 */
export const showcaseSite = createShowcase(PARTS, SAMPLES, DATA_SAMPLES);

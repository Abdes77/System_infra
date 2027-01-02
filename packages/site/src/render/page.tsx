// A document, a page and a language become a whole HTML page: a document and not an application, so
// there is no React in the browser. The same input gives the same bytes.
import { renderToStaticMarkup } from 'react-dom/server';
import type { SiteDoc, SitePage } from '../doc.ts';
import type { PartDef, SiteBase } from '../part.ts';
import { PARTS } from '../parts/index.ts';
import { jsonForScript, structuredData } from '../structured.ts';
import { listOf, member, type ShownSection, sectionsOf, siteOf } from './clean.ts';
import { ConsentPageBody, type ConsentState } from './consent.tsx';
import { Frame } from './frame.tsx';
import { type KitInput, shownText } from './kit.tsx';

/** Section id -> loader key -> value. The values are foreign: a part reads them with a schema. */
export type SiteData = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

export interface RenderPageInput {
  doc: SiteDoc;
  pageKey: string;
  language: string;
  data: SiteData;
  base: SiteBase;
}

const dataOf = (data: SiteData, id: string): Readonly<Record<string, unknown>> => {
  const loaded = member(data, id);
  return typeof loaded === 'object' && loaded !== null ? (loaded as Record<string, unknown>) : {};
};

/** `renderPage` over other parts than ours, for the tests; not exported by the package. */
export function createRenderer(
  parts: readonly PartDef<unknown>[],
): (input: RenderPageInput) => string {
  const known = new Map(parts.map((part) => [part.key, part]));
  return ({ doc, pageKey, language: asked, data, base }) => {
    const page = listOf(member(doc, 'pages')).find((p) => member(p, 'key') === pageKey);
    if (page === undefined) throw new RangeError('the site has no page with this key');
    if (!listOf(member(doc, 'languages')).includes(asked)) {
      throw new RangeError('the site does not list this language');
    }

    const shown = siteOf(doc, known);
    const { site } = shown;
    const sections = sectionsOf(page, known);
    const heroFirst = sections[0]?.part.key === 'hero';
    const input: KitInput = {
      // One that is listed and yet no language code is the document's fault, not the caller's.
      language: site.languages.includes(asked) ? asked : (site.languages[0] ?? asked),
      base,
      site,
      page: { key: pageKey },
      heading: 2,
      firstPicture: false,
    };
    const rendered = (section: ShownSection, firstPicture: boolean) =>
      section.part.render({
        ...input,
        content: section.content,
        variant: section.variant,
        data: dataOf(data, section.id),
        sectionId: section.id,
        heading: heroFirst && section === sections[0] ? 1 : 2,
        firstPicture,
      });
    // A variant may leave out the picture of its content, and only the part knows: so it is asked.
    const pictured = sections.find(
      (section) =>
        section.hasPicture && renderToStaticMarkup(rendered(section, false)).includes('<img'),
    );
    const description = shownText(
      input,
      member(page, 'description') as SiteDoc['pages'][0]['description'],
    );

    const graph = structuredData({
      doc,
      page: page as SitePage,
      language: input.language,
      data,
      base,
    });

    return `<!DOCTYPE html>${renderToStaticMarkup(
      <Frame
        input={input}
        shown={shown}
        addressed={site.pages.some((p) => p.key === pageKey)}
        description={description?.text ?? ''}
        noindex={member(page, 'noindex') === true}
        script={sections.some((section) => section.part.script !== null)}
        title={!heroFirst}
        structured={graph['@graph'].length === 0 ? null : jsonForScript(graph)}
      >
        {sections.map((section) => {
          const { id, part, variant } = section;
          return (
            <section
              key={id}
              id={`s-${id}`}
              className={`part part-${part.key} v-${variant}`}
              data-module={part.script ?? undefined}
            >
              {rendered(section, section === pictured)}
            </section>
          );
        })}
      </Frame>,
    )}`;
  };
}

export interface ConsentPageInput extends ConsentState {
  doc: SiteDoc;
  language: string;
  base: SiteBase;
}

/**
 * The page `/_s/c` as HTML: the site's frame around the present answer, what became of the one just
 * sent, and the form, or the question of the door. It is different for each visitor and is kept by
 * nobody. As with `renderPage`, `doc` has only the sections that are switched on, and a language the
 * site does not list is a `RangeError`.
 */
export function renderConsentPage(given: ConsentPageInput): string {
  const { doc, language, base, ...state } = given;
  if (!listOf(member(doc, 'languages')).includes(language)) {
    throw new RangeError('the site does not list this language');
  }
  const shown = siteOf(doc, new Map(PARTS.map((part) => [part.key, part])));
  const { site } = shown;
  const input: KitInput = {
    language: site.languages.includes(language) ? language : (site.languages[0] ?? language),
    base,
    site,
    // No page of a document has this key.
    page: { key: '' },
    heading: 2,
    firstPicture: false,
  };
  return `<!DOCTYPE html>${renderToStaticMarkup(
    <Frame
      input={input}
      shown={shown}
      addressed={false}
      consent
      description=""
      noindex
      script={false}
      title
      structured={null}
    >
      <ConsentPageBody
        {...state}
        input={input}
        privacy={shown.privacy}
        pageKey={shown.front ?? site.pages[0]?.key ?? ''}
      />
    </Frame>,
  )}`;
}

/**
 * A page of a site as HTML. It does not trust `checkSite`: what of the document cannot be shown is
 * left out, and nothing in it causes an exception. An unknown page or a language the site does not
 * list is the mistake of the caller and a `RangeError`.
 */
export const renderPage = createRenderer(PARTS);

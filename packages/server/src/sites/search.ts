// What a website tells the search engines (track TWS1; autobuild/SPEC.md Q45.106): `robots.txt` and
// `sitemap.xml`, for the version visitors see. They pass the same order as a page (`aroundPage`), are
// kept as one, and lie at the main address: the free address sends on to it.
import type { SiteDoc } from '@erp/site';
import type { Context } from 'hono';
import { contentHash, pagePath, siteOrigin } from './addresses.ts';
import { KEPT_HEADERS, keptAnswer, notFound, sentOn } from './headers.ts';
import { readDoc } from './pages.ts';
import type { LiveSite } from './serve.ts';

/** `text` as an answer of `type`; from the free address of a site with an own domain, sent on. */
async function atMainAddress(
  c: Context,
  site: LiveSite,
  path: string,
  type: string,
  text: () => Promise<string | null>,
): Promise<Response> {
  if (site.kind === 'subdomain' && site.mainHost !== site.host) {
    return sentOn(302, `${siteOrigin(site.mainHost)}${path}`, true);
  }
  const body = await text();
  if (body === null) return notFound();
  const headers = { 'Content-Type': type, ...KEPT_HEADERS };
  return keptAnswer(c.req.raw, `"${contentHash(body)}"`, body, headers);
}

/**
 * A search engine must see a page as people do, with its style, script and pictures; and only one
 * that may fetch a private link sees its `noindex` (`sealAnswer`) and does not list the address with
 * the token. `Allow` first, for readers that take the first match instead of the longest.
 */
const robotsOf = (origin: string): string => `User-agent: *
Allow: /_s/style/
Allow: /_s/script/
Allow: /_s/i/
Allow: /_s/preview/
Disallow: /_s/

Sitemap: ${origin}/sitemap.xml
`;

export const robotsAnswer = (c: Context, site: LiveSite): Promise<Response> =>
  atMainAddress(c, site, '/robots.txt', 'text/plain; charset=utf-8', async () =>
    robotsOf(siteOrigin(site.mainHost)),
  );

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
const xml = (text: string): string => text.replace(/[&<>"']/g, (sign) => ENTITIES[sign] ?? '');

/**
 * Every page that may be found, in every language of the site, each with its other languages under
 * the names the page itself gives them (`hreflang`, `x-default` for the first language).
 */
export function sitemapOf(doc: SiteDoc, origin: string): string {
  const { languages } = doc;
  const urls = doc.pages
    .filter(({ noindex }) => noindex !== true)
    .flatMap((page) => {
      const address = (language: string) => xml(origin + pagePath(languages, page, language));
      const others = [
        ...languages.map((l) => [l, l] as const),
        ['x-default', languages[0]] as const,
      ]
        .map(
          ([name, language]) =>
            `<xhtml:link rel="alternate" hreflang="${xml(name)}" href="${address(language ?? '')}"/>`,
        )
        .join('');
      return languages.map((language) => `<url><loc>${address(language)}</loc>${others}</url>\n`);
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('')}</urlset>
`;
}

export const sitemapAnswer = (c: Context, site: LiveSite): Promise<Response> =>
  atMainAddress(c, site, '/sitemap.xml', 'application/xml; charset=utf-8', async () => {
    const doc = await readDoc(site, site.versionId);
    return doc && sitemapOf(doc, siteOrigin(site.mainHost));
  });

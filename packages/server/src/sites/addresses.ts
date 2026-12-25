// The addresses of a website as its pages name them (track TWS1; autobuild/SPEC.md Q45.106,
// Q45.107), and the way back from an address to a page. What lies under `/_s/` is served by the
// routes of the same app.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { SiteBase, SiteDoc, SitePage } from '@erp/site';

/** `https`; on a local stack (`localhost`) `http` with the port of `SITES_DOMAIN`. */
export function siteOrigin(host: string): string {
  if (!host.endsWith('.localhost')) return `https://${host}`;
  const port = (process.env.SITES_DOMAIN ?? '').trim().match(/:\d+$/)?.[0] ?? '';
  return `http://${host}${port}`;
}

/** An address of ours, for forms and scripts. */
export const ownAddress = (path: string): string => `/_s/${path}`;

/** `hash` is of the style sheet: a new release may make another one of the same version. */
export const styleAddress = (versionId: string, hash: string): string =>
  ownAddress(`style/${versionId}-${hash}.css`);

export const scriptAddress = (hash: string): string => ownAddress(`script/${hash}.js`);

export const pictureAddress = (id: string, width: number): string =>
  ownAddress(`i/${id}/${width}.webp`);

/** The hash in the name of a file that never changes under its name. */
export const contentHash = (content: string | Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 16);

/** The browser script: beside the bundle of a hosted function, else as the build wrote it. */
const SCRIPT_FILES = ['./site/site.js', '../../../site/dist/site.js'].map(
  (path) => new URL(path, import.meta.url),
);

/** The hash of the browser script; `none` while it was not built: a page works without it. */
export function scriptHash(files: readonly URL[] = SCRIPT_FILES): string {
  for (const file of files) {
    try {
      return contentHash(readFileSync(file));
    } catch {
      // Not there: the next one.
    }
  }
  return 'none';
}

/** The path of a page: the site's first language has no prefix, another one its own in lower case. */
export function pagePath(
  languages: readonly string[],
  page: Pick<SitePage, 'path'>,
  language: string,
): string {
  if (language === languages[0]) return page.path;
  return `/${language.toLowerCase()}${page.path === '/' ? '' : page.path}`;
}

/** The page and the language at `path`. `moved`: it stands there without the slash at the end. */
export function findPage(
  doc: SiteDoc,
  path: string,
): { page: SitePage; language: string; moved: boolean } | null {
  const moved = path !== '/' && path.endsWith('/');
  const asked = moved ? path.slice(0, -1) : path;
  const [main, ...others] = doc.languages;
  if (main === undefined) return null;
  const prefix = asked.split('/')[1];
  const other = others.find((language) => language.toLowerCase() === prefix);
  const rest = other === undefined ? asked : asked.slice(other.length + 1) || '/';
  const page = doc.pages.find((one) => one.path === rest);
  return page === undefined ? null : { page, language: other ?? main, moved };
}

/** The addresses a page of the site is rendered with. */
export function siteBase(
  site: { mainHost: string; versionId: string },
  doc: SiteDoc,
  hashes: { style: string; script: string },
): SiteBase {
  const origin = siteOrigin(site.mainHost);
  const pages = new Map(doc.pages.map((page) => [page.key, page]));
  return {
    style: styleAddress(site.versionId, hashes.style),
    script: scriptAddress(hashes.script),
    chatScript: null,
    version: site.versionId,
    image: pictureAddress,
    // The renderer asks for pages of the document only.
    page: (key, language) =>
      `${origin}${pagePath(doc.languages, pages.get(key) ?? { path: '/' }, language)}`,
    own: ownAddress,
    preview: false,
    footerSlot: null,
  };
}

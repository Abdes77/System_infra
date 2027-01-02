// The addresses of a website as its pages name them (track TWS1; autobuild/SPEC.md Q45.106,
// Q45.107), and the way back from an address to a page. What lies under `/_s/` is served by the
// routes of the same app.
import { createHash } from 'node:crypto';
import { SITE_IMAGE_WIDTHS, type SiteBase, type SiteDoc, type SitePage } from '@erp/site';
import { deployMode, platformAppHost } from '../domain.ts';

/** `https`; on a local stack (`localhost`) `http` with the port of `SITES_DOMAIN`. */
export const siteOrigin = (host: string): string => originAt(host, process.env.SITES_DOMAIN);

/** The origin of `host`, which lies under the domain of the setting: its port counts locally. */
function originAt(host: string, setting: string | undefined): string {
  if (!host.endsWith('.localhost')) return `https://${host}`;
  return `http://${host}${(setting ?? '').trim().match(/:\d+$/)?.[0] ?? ''}`;
}

/**
 * The address of signup in the client app, as its `askedOf` (apps/client, signup/asked.ts) reads it;
 * null while `APP_DOMAIN` is not set, and on a test deployment (`DEPLOY_MODE`), whose signup refuses
 * everybody. One user is what signup begins with, so it is not said.
 */
export const signupAddress: SiteBase['signup'] = (ask) => {
  const host = platformAppHost();
  if (host === '' || deployMode() !== '') return null;
  const query = new URLSearchParams();
  if (ask) {
    query.set('plan', ask.plan);
    if (ask.offer !== null) query.set('offer', ask.offer);
    if (ask.seats > 1) query.set('seats', String(ask.seats));
  }
  return `${originAt(host, process.env.APP_DOMAIN)}/signup${query.size > 0 ? `?${query}` : ''}`;
};

/** An address of ours, for forms and scripts. */
const ownAddress = (path: string): string => `/_s/${path}`;

/** `hash` is of the style sheet: a new release may make another one of the same version. */
export const styleAddress = (versionId: string, hash: string): string =>
  ownAddress(`style/${versionId}-${hash}.css`);

export const scriptAddress = (hash: string): string => ownAddress(`script/${hash}.js`);

/** The widest a picture is served in. */
const WIDEST = Math.max(...SITE_IMAGE_WIDTHS);

/**
 * A picture in the smallest width of `SITE_IMAGE_WIDTHS` at least `width` wide, else in the widest:
 * no other width is answered, and `width` is what a document claims, which nobody checked.
 */
export const pictureAddress = (id: string, width: number): string =>
  ownAddress(`i/${id}/${SITE_IMAGE_WIDTHS.find((one) => one >= width) ?? WIDEST}.webp`);

/** The hash in the name of a file that never changes under its name. */
export const contentHash = (content: string | Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 16);

/** A file under `/_s/` that belongs to a page. */
export type OwnFile =
  | { kind: 'style'; versionId: string; hash: string }
  | { kind: 'script'; hash: string }
  | { kind: 'font'; file: string }
  | { kind: 'picture'; id: string; width: number };

/** The name of the script on a page that was made while the script was not built. */
export const NO_SCRIPT = 'none';

const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const HASH = '[0-9a-f]{16}';
const STYLE = new RegExp(`^/_s/style/(${ID})-(${HASH})\\.css$`);
const SCRIPT = new RegExp(`^/_s/script/(${HASH}|${NO_SCRIPT})\\.js$`);
const FONT = /^\/_s\/style\/fonts\/([a-z0-9-]+\.woff2)$/;
const PICTURE = new RegExp(`^/_s/i/(${ID})/([1-9][0-9]{0,3})\\.webp$`);

/** The file an address of the four above means, or null; the fonts lie beside the style sheet. */
export function ownFileAt(path: string): OwnFile | null {
  const [, versionId, styleHash] = STYLE.exec(path) ?? [];
  if (versionId && styleHash) return { kind: 'style', versionId, hash: styleHash };
  const [, hash] = SCRIPT.exec(path) ?? [];
  if (hash) return { kind: 'script', hash };
  const [, file] = FONT.exec(path) ?? [];
  if (file) return { kind: 'font', file };
  const [, id, width] = PICTURE.exec(path) ?? [];
  if (id && width) return { kind: 'picture', id, width: Number(width) };
  return null;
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

/** The addresses a page of the site is rendered with, and what it says about keeping visits. */
export function siteBase(
  site: { mainHost: string; versionId: string },
  doc: SiteDoc,
  hashes: { style: string; script: string },
  visits: SiteBase['visits'] = null,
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
    signup: signupAddress,
    visits,
    preview: false,
    footerSlot: null,
  };
}

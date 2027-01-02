// What a private link shows (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md Q45.109): the
// one version it was made for, at `/_s/preview/<token>` and below it. The site's pages lie there under
// their own paths, and its style, fonts, script and pictures under the addresses the public site has
// for them (`/_s/preview/<token>/_s/i/…`): those of a paused site are gone, those of its preview are
// not. Every answer asks `openPreview` anew, is kept by nobody and says `noindex`; what does not
// open is the plain 404.
//
// A page made here is made with `makePage` alone: the memory of the public pages (pages.ts) neither
// sees it nor is asked. The token stands in the addresses of the page and nowhere else, so nothing
// here sends a visitor on: a `Location` would hold it.
import { newId } from '@erp/db/id';
import { PARTS, type SiteBase, type SiteDoc, siteCss } from '@erp/site';
import { getPath } from 'hono/utils/url';
import { reportError as defaultReporter, type ErrorReporter } from '../middleware/report.ts';
import {
  contentHash,
  findPage,
  NO_SCRIPT,
  ownFileAt,
  pagePath,
  siteBase,
  siteOrigin,
} from './addresses.ts';
import { type SiteAssets, siteAssets } from './assets.ts';
import { notFound } from './headers.ts';
import { siteImage } from './images.ts';
import { HTML_TYPE, makePage, type SitePart } from './pages.ts';
import { openPreview, PREVIEW_PATH } from './preview.ts';
import type { OpenSite, SiteRoute } from './serve.ts';

export interface PreviewDeps {
  parts?: readonly SitePart[];
  assets?: () => SiteAssets;
  /** Told of a loader that failed. */
  reportError?: ErrorReporter;
}

/**
 * The most answers below private links one address gets at one site in a minute: every one asks the
 * database whether the link still opens, and nobody keeps any. A page with its files is some 40.
 */
export const PREVIEW_LIMIT = { windowSeconds: 60, max: 600 } as const;

/** How many parts the path of a private link has: '', `_s`, `preview`, the token. */
const PARTS_BEFORE = PREVIEW_PATH.split('/').length;

const shown = (body: BodyInit, type: string, more: Record<string, string> = {}): Response =>
  new Response(body, {
    headers: {
      ...more,
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });

/** The addresses of a page of the version, every one below the link but that of signup. */
function previewBase(
  site: OpenSite,
  token: string,
  opened: { versionId: string; doc: SiteDoc },
  hashes: { style: string; script: string },
): SiteBase {
  const { versionId, doc } = opened;
  const link = `${PREVIEW_PATH}${token}`;
  const base = siteBase({ mainHost: site.host, versionId }, doc, hashes);
  const pages = new Map(doc.pages.map((page) => [page.key, page]));
  return {
    ...base,
    style: `${link}${base.style}`,
    script: `${link}${base.script}`,
    image: (id, width) => `${link}${base.image(id, width)}`,
    // On the host that was asked: the link may have been opened at the free or at an own address.
    page: (key, language) => {
      const path = pagePath(doc.languages, pages.get(key) ?? { path: '/' }, language);
      return `${siteOrigin(site.host)}${link}${path === '/' ? '' : path}`;
    },
    // Nothing answers below the link, should a part send something from a preview after all.
    own: (path) => `${link}${base.own(path)}`,
    preview: true,
  };
}

export function previewRoute(deps: PreviewDeps = {}): SiteRoute {
  const { assets = siteAssets, reportError = defaultReporter } = deps;
  const making = {
    parts: new Map((deps.parts ?? PARTS).map((part) => [part.key, part])),
    // Never waited for; a reporter that fails takes no page with it.
    report: (error: unknown) =>
      void (async () => reportError(error, { requestId: newId() }))().catch(() => {}),
  };

  /** A file of the version's pages, or null. A picture the version does not name is none of it. */
  async function fileOf(
    site: OpenSite,
    { versionId, doc }: { versionId: string; doc: SiteDoc },
    path: string,
  ): Promise<Response | null> {
    const asked = ownFileAt(path);
    if (asked === null) return null;
    if (asked.kind === 'style') {
      const css = siteCss(doc.design);
      const right = asked.versionId === versionId && asked.hash === contentHash(css);
      return right ? shown(css, 'text/css; charset=utf-8') : null;
    }
    if (asked.kind === 'script') {
      const { script } = assets();
      return script && shown(script.bytes, 'text/javascript; charset=utf-8');
    }
    if (asked.kind === 'font') {
      const font = assets().fonts.get(asked.file);
      return font === undefined ? null : shown(font, 'font/woff2');
    }
    if (!JSON.stringify(doc).includes(`"${asked.id}"`)) return null;
    const picture = await siteImage(site, asked.id, asked.width);
    return picture && shown(new Uint8Array(picture.bytes), 'image/webp');
  }

  return {
    method: 'GET',
    // The link itself too: a `*` at the end also stands for nothing.
    path: `${PREVIEW_PATH}:token/*` as `/_s/${string}`,
    needs: 'open',
    feature: null,
    limit: PREVIEW_LIMIT,
    async handle(request, site, params) {
      const token = params.token ?? '';
      const opened = await openPreview(site, token);
      if (opened === null) return notFound();
      const path = `/${getPath(request).split('/').slice(PARTS_BEFORE).join('/')}`;
      if (path.startsWith('/_s/')) return (await fileOf(site, opened, path)) ?? notFound();

      const { versionId, doc } = opened;
      // With a slash at the end too: the page is shown there, for nothing here sends on.
      const there = findPage(doc, path);
      if (there === null) return notFound();
      const base = previewBase(site, token, opened, {
        style: contentHash(siteCss(doc.design)),
        script: assets().script?.hash ?? NO_SCRIPT,
      });
      const page = await makePage(making, { ...site, versionId }, doc, there, base);
      return shown(page.html, HTML_TYPE, { 'Content-Security-Policy': page.policy });
    },
  };
}

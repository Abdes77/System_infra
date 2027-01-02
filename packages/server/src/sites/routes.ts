// The addresses under `/_s/` that every website has (track TWS1; autobuild/SPEC.md Q45.106, Q45.107,
// Q45.109, Q45.110): its style, the one script, the fonts, its pictures, the door's ticket and the
// private links. The app puts `aroundSite` around each, so a site that is off has none of them.
//
// Browsers keep a file for a year, for its address names its content. The hosting network keeps what
// is the tenant's (style, pictures) for 60 s only: an "off" takes it away as fast as a page. A
// picture is answered only while a version that visitors may see names it (shown-pictures.ts). The
// script and the fonts are ours and the same for every site. A page the network still keeps after a
// release names the style and the script of the one before: such a name gives today's file, which is
// kept for a minute only, for the next release changes what lies there.
import { getTenantDb } from '@erp/db';
import { type SiteDoc, siteCss } from '@erp/site';
import { getPath } from 'hono/utils/url';
import { onceAtATime, ttlCache } from '../middleware/cache.ts';
import { contentHash, type OwnFile, ownFileAt } from './addresses.ts';
import { type SiteAssets, siteAssets } from './assets.ts';
import type { DoorDeps } from './door/index.ts';
import { ticketAnswer } from './door/index.ts';
import {
  KEPT_HEADERS,
  KEPT_MINUTE_HEADERS,
  keptAnswer,
  NETWORK_CACHE,
  notFound,
} from './headers.ts';
import { siteImage } from './images.ts';
import { mayBeShown } from './pages.ts';
import { type PreviewDeps, previewRoute } from './preview-pages.ts';
import type { LiveSite, SiteRoute } from './serve.ts';
import { shownPictures } from './shown-pictures.ts';

const FOR_A_YEAR = { 'Cache-Control': 'public, max-age=31536000, immutable' };
/** The tenant's: a year in the browser, in the network as a page. */
const OF_THE_SITE = { ...KEPT_HEADERS, ...FOR_A_YEAR };
/** Ours: the same bytes for every site, an hour in the network. */
const OF_OURS = { ...FOR_A_YEAR, [NETWORK_CACHE]: 'max-age=3600' };

/** The most tickets one address gets at one site in a minute: an office of a hundred people. */
export const TICKET_LIMIT = { windowSeconds: 60, max: 120 } as const;

/**
 * The most style sheets one address gets at one site in a minute. Each is made of the version in the
 * database, and the network keeps none under a name that was made up. A page needs one.
 */
export const STYLE_LIMIT = { windowSeconds: 60, max: 600 } as const;

/** How long and for how many versions a process keeps that a site has none of this id. */
const NO_VERSION_TTL_MS = 5_000;
const NO_VERSION_MAX = 1_000;

/**
 * The design of a version visitors may see: the live one, or one with a yes that still holds. Kept is
 * only that there is no such version, which no yes changes: a draft is asked about each time, for its
 * page may go out right after its yes and names its style. Who asks while the version is read waits
 * for that reading, for a version never changes, but never for somebody else's question about a yes.
 */
function designs(now: () => number = Date.now) {
  const none = ttlCache<true>(NO_VERSION_TTL_MS, now, NO_VERSION_MAX);
  const once = onceAtATime<SiteDoc['design'] | null>(NO_VERSION_TTL_MS, now);
  return async (site: LiveSite, versionId: string): Promise<SiteDoc['design'] | null> => {
    const key = `${site.tenantId}:${site.siteId}:${versionId}`;
    if (none.get(key)) return null;
    const design = await once(key, async () => {
      const asked = now();
      const [row] = await getTenantDb(site.tenantId).read((tx) =>
        tx.query<{ design: SiteDoc['design'] }>(
          `select v.doc -> 'design' as design from tenant.site_versions v
            where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid`,
          [tx.tenantId, site.siteId, versionId],
        ),
      );
      if (!row) none.set(key, true, NO_VERSION_TTL_MS - (now() - asked));
      return row?.design ?? null;
    });
    if (design === null) return null;
    if (versionId !== site.versionId && !(await mayBeShown(site, versionId))) return null;
    return design;
  };
}

type FileOf<K extends OwnFile['kind']> = Extract<OwnFile, { kind: K }>;

/**
 * What no address that is made has: a query, a `#`, a letter written as `%41`. The network keeps an
 * answer under the address as it was sent, so each other writing of one would read the file again.
 */
const WRITTEN_OTHERWISE = /[?#%]/;

/**
 * A `GET` of the files of one kind; every other name below `path` is the plain 404, and so is a
 * right one that is written otherwise than our pages write it.
 */
const fileRoute = <K extends OwnFile['kind']>(
  path: SiteRoute['path'],
  kind: K,
  answer: (request: Request, site: LiveSite, file: FileOf<K>) => Promise<Response | null>,
  limit?: SiteRoute['limit'],
): SiteRoute => ({
  method: 'GET',
  path,
  needs: 'live',
  feature: null,
  ...(limit && { limit }),
  async handle(request, site) {
    if (WRITTEN_OTHERWISE.test(request.url)) return notFound();
    const file = ownFileAt(getPath(request));
    if (file?.kind !== kind) return notFound();
    return (await answer(request, site as LiveSite, file as FileOf<K>)) ?? notFound();
  },
});

/** The style, the fonts, the script and the pictures; `mayShow` decides about a picture, `designOf` about a style. */
const fileRoutes = (
  assets: () => SiteAssets,
  mayShow: ReturnType<typeof shownPictures>,
  designOf: ReturnType<typeof designs>,
): readonly SiteRoute[] => [
  fileRoute(
    '/_s/style/:file',
    'style',
    async (request, site, { versionId, hash }) => {
      const design = await designOf(site, versionId);
      if (design === null) return null;
      const css = siteCss(design);
      const today = contentHash(css);
      // No table knows the hash of an earlier release, so a made-up one is answered like an old one.
      const keep = hash === today ? OF_THE_SITE : KEPT_MINUTE_HEADERS;
      const headers = { 'Content-Type': 'text/css; charset=utf-8', ...keep };
      return keptAnswer(request, `"${today}"`, css, headers);
    },
    STYLE_LIMIT,
  ),
  fileRoute('/_s/style/fonts/:file', 'font', async (request, _site, { file }) => {
    const bytes = assets().fonts.get(file);
    if (bytes === undefined) return null;
    const headers = { 'Content-Type': 'font/woff2', ...OF_OURS };
    return keptAnswer(request, `"${contentHash(bytes)}"`, bytes, headers);
  }),
  fileRoute('/_s/script/:file', 'script', async (request, _site, { hash }) => {
    const { script } = assets();
    if (script === null) return null;
    const keep = hash === script.hash ? OF_OURS : KEPT_MINUTE_HEADERS;
    const headers = { 'Content-Type': 'text/javascript; charset=utf-8', ...keep };
    return keptAnswer(request, `"${script.hash}"`, script.bytes, headers);
  }),
  fileRoute('/_s/i/:id/:file', 'picture', async (request, site, { id, width }) => {
    if (!(await mayShow(site, id))) return null;
    const picture = await siteImage(site, id, width);
    // Once more, for the store may take long, and the network keeps the answer from its end.
    if (picture === null || !(await mayShow(site, id))) return null;
    const headers = { 'Content-Type': 'image/webp', ...OF_THE_SITE };
    return keptAnswer(request, picture.etag, new Uint8Array(picture.bytes), headers);
  }),
];

/** The ticket for a sending of the page's script (Q45.1802); the door reads what is asked. */
const ticketRoute = (deps?: DoorDeps): SiteRoute => ({
  method: 'GET',
  path: '/_s/ticket',
  needs: 'live',
  feature: null,
  limit: TICKET_LIMIT,
  handle: async (request, { tenantId, siteId, host }) =>
    ticketAnswer(request, { tenantId, siteId, host }, deps),
});

/** The routes with other files, rules, parts or another clock than ours, for the tests. */
export const siteRoutes = (
  deps: PreviewDeps & { door?: DoorDeps; now?: () => number } = {},
): readonly SiteRoute[] => [
  ...fileRoutes(
    deps.assets ?? siteAssets,
    shownPictures(deps.now ? { now: deps.now } : {}),
    designs(deps.now),
  ),
  ticketRoute(deps.door),
  previewRoute(deps),
];

/** The routes of every website; the tracks add theirs after these. */
export const BASE_SITE_ROUTES: readonly SiteRoute[] = siteRoutes();

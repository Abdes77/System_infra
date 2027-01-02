// The pages of a website (track TWS1, docs/design/part-45.md 5; autobuild/SPEC.md Q45.106,
// Q45.107, Q45.115, Q45.116): which page an address means, what the tenant's data adds to it, and
// what of it is kept in memory. Whether the site may be shown was decided before (serve.ts).
//
// A kept page is handed to everybody, so all it was made of is in its key: tenant, site, version,
// page, language, mode, main address, what it says about keeping visits, the parts it may show; for
// one with a loader also what the loader could tell of the site. The rest is the same for the whole
// process: the parts, the script, the settings of the domain.
import { createHash } from 'node:crypto';
import { getTenantDb } from '@erp/db';
import {
  type PartDef,
  renderPage,
  type SiteBase,
  type SiteDoc,
  type SitePage,
  type SiteSection,
  siteCss,
} from '@erp/site';
import type { Context } from 'hono';
import { onceAtATime } from '../middleware/cache.ts';
import { contentHash, findPage, pagePath, siteBase, siteOrigin } from './addresses.ts';
import { entitlementsOf } from './entitlements.ts';
import { contentPolicy, KEPT_HEADERS, keptAnswer, notFound, sentOn } from './headers.ts';
import type { SiteRef } from './host.ts';
import { type SiteLoader, siteLoader } from './loaders.ts';
import { pickerSet, pickVersion } from './pick.ts';
import { reportLink } from './report-page.tsx';
import { type LiveSite, type OpenSite, type ShownSite, siteMode } from './serve.ts';
import { WAITS_FOR_STAFF } from './store.ts';
import { visitorOf } from './visitor.ts';

/** How long a page is kept whose parts show the tenant's data: that changes without a version. */
export const SITE_LOADED_TTL_MS = 60_000;

/** The most bytes one process keeps of documents and pages. */
export const SITE_KEPT_BYTES = 64 * 1024 * 1024;

/** How long a page waits for its loaders; the database's own limit is 2 s. */
export const SITE_LOADER_WAIT_MS = 3_000;

/** Where a part finds `siteMode` in its data (Q45.115); no loader can have this name. */
export const SITE_MODE_KEY = 'site.mode';

/** The feature that keeps the visits of a website. */
export const SITES_TRACKING_FEATURE = 'sites.tracking';

/**
 * What the pages of a site say about keeping visits (Q45.318). In the mode `pages` nothing new is
 * kept, and an answer can still be taken back. A preview never asks for this.
 */
export function visitsOf(site: OpenSite): SiteBase['visits'] {
  if (!site.features.has(SITES_TRACKING_FEATURE)) return null;
  return siteMode(site) === 'pages' ? 'link' : 'on';
}

/** What this file reads of a part. */
export type SitePart = Pick<PartDef<unknown>, 'key' | 'feature' | 'entitlement' | 'data'>;

export interface ByteMemory<V> {
  get(key: string): V | undefined;
  /** Keeps `value` for `ttlMs`, or for as long as there is room; one larger than all room never. */
  set(key: string, value: V, bytes: number, ttlMs?: number): void;
  /** The bytes kept now. */
  bytes(): number;
}

/** What an entry costs beside its value and its key. */
const ENTRY_BYTES = 200;

/** A memory of at most `max` bytes; what was not asked for the longest goes first. */
export function byteMemory<V>(max: number, now: () => number = Date.now): ByteMemory<V> {
  const entries = new Map<string, { value: V; bytes: number; until: number }>();
  let total = 0;
  const drop = (key: string): void => {
    total -= entries.get(key)?.bytes ?? 0;
    entries.delete(key);
  };
  return {
    get(key) {
      const found = entries.get(key);
      if (found === undefined) return undefined;
      if (now() >= found.until) {
        drop(key);
        return undefined;
      }
      // A `Map` keeps the order of adding, so the first is the one not asked for the longest.
      entries.delete(key);
      entries.set(key, found);
      return found.value;
    },
    set(key, value, size, ttlMs = Number.POSITIVE_INFINITY) {
      drop(key);
      const bytes = size + key.length * 2 + ENTRY_BYTES;
      if (bytes > max || ttlMs <= 0) return;
      entries.set(key, { value, bytes, until: now() + ttlMs });
      total += bytes;
      for (const oldest of entries.keys()) {
        if (total <= max) break;
        drop(oldest);
      }
    },
    bytes: () => total,
  };
}

interface KeptDoc {
  doc: SiteDoc;
  /** The hash of its style sheet. */
  style: string;
}

/** The type of a page's answer. */
export const HTML_TYPE = 'text/html; charset=utf-8';

export interface MadePage {
  html: Uint8Array<ArrayBuffer>;
  etag: string;
  policy: string;
  /** Every loader its parts name gave its value. */
  whole: boolean;
}

/** The document of a version of this site, or null. Its content never changes. */
export async function readDoc(site: SiteRef, versionId: string): Promise<SiteDoc | null> {
  const [row] = await getTenantDb(site.tenantId).read((tx) =>
    tx.query<{ doc: SiteDoc }>(
      `select v.doc from tenant.site_versions v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid`,
      [tx.tenantId, site.siteId, versionId],
    ),
  );
  return row?.doc ?? null;
}

/**
 * A condition on `tenant.site_approvals a` and `tenant.site_versions v`: a yes to exactly the content
 * of this version, for whatever purpose, that was not taken back since. It answers as `YES_HOLDS`
 * (holds.ts), which is for one given yes.
 *
 * Nothing limits how often one version is agreed to, and comparing every yes with every later row
 * takes 3 s for 6,000 of them. So the last withdrawal is looked up by the version alone, and
 * whoever uses this does so below an aggregate (`max(a.at)`): PostgreSQL then looks it up once,
 * where it would do so for every yes below an `exists`.
 */
export const YES_HOLDS_IN_MAX = `a.tenant_id = v.tenant_id and a.site_id = v.site_id and a.version_id = v.id
  and a.sha256 = v.sha256 and a.decision = 'yes'
  and a.at > coalesce((
    select max(w.at) from tenant.site_approvals w
     where w.tenant_id = v.tenant_id and w.version_id = v.id and w.decision = 'withdrawn'), '-infinity')`;

/**
 * Whether visitors may see a version that is not the live one: a person said yes to exactly its
 * content, for whatever purpose, has not taken it back since, and it does not wait for staff.
 */
export async function mayBeShown(site: SiteRef, versionId: string): Promise<boolean> {
  const rows = await getTenantDb(site.tenantId).read((tx) =>
    tx.query(
      `select 1 from tenant.site_versions v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid
          and not ${WAITS_FOR_STAFF}
          and (select max(a.at) from tenant.site_approvals a where ${YES_HOLDS_IN_MAX}) is not null`,
      [tx.tenantId, site.siteId, versionId],
    ),
  );
  return rows.length > 0;
}

/** What a loader gave, or an error when it takes too long: nobody waits for it without an end. */
async function loaded(
  key: string,
  loader: SiteLoader,
  site: ShownSite,
  section: SiteSection,
  language: string,
): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`sites: the loader ${key} took too long`)),
      SITE_LOADER_WAIT_MS,
    );
  });
  try {
    // A copy of the section: the document it stands in is kept for every visitor.
    return await Promise.race([loader.load(site, structuredClone(section), language), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** What a page is made with, whoever sees it. */
export interface PageMaking {
  parts: ReadonlyMap<string, SitePart>;
  /** Told of a loader that failed; the page is shown without its value. */
  report: (error: unknown) => void;
}

/** Whether a company with these features may show the part: it is switched on, and the company has what it asks for. */
const mayShow = (
  { feature, entitlement }: Pick<SitePart, 'feature' | 'entitlement'>,
  features: ReadonlySet<string>,
): boolean =>
  (feature === null || features.has(feature)) &&
  (entitlement === null || entitlementsOf(features).includes(entitlement));

/** The sections whose part the company may show; one of no part is left out by `renderPage`. */
const shownOf = (
  { parts }: Pick<PageMaking, 'parts'>,
  page: SitePage,
  features: ReadonlySet<string>,
): SiteSection[] =>
  page.sections.filter((section) => {
    const part = parts.get(section.part);
    return part === undefined || mayShow(part, features);
  });

/** The document with these sections alone: the frame links to pages by what stands on them. */
export const shownDoc = (
  making: Pick<PageMaking, 'parts'>,
  doc: SiteDoc,
  features: ReadonlySet<string>,
): SiteDoc => ({
  ...doc,
  pages: doc.pages.map((page) => ({ ...page, sections: shownOf(making, page, features) })),
});

/** The loaders the parts of these sections name; null: nobody registered it. */
const wantedOf = ({ parts }: PageMaking, sections: readonly SiteSection[]) =>
  sections.flatMap((section) =>
    (parts.get(section.part)?.data ?? []).map((key) => ({ section, key, loader: siteLoader(key) })),
  );

/**
 * Makes the page `there` of `doc`, for visitors and for private previews alike; it keeps nothing.
 * `site` is what its loaders are told, `base` the addresses it names.
 */
export async function makePage(
  making: PageMaking,
  site: ShownSite,
  doc: SiteDoc,
  there: { page: SitePage; language: string },
  base: SiteBase,
): Promise<MadePage> {
  const { language } = there;
  const sections = shownOf(making, there.page, site.features);
  const data: Record<string, Record<string, unknown>> = {};
  for (const section of sections) data[section.id] = {};
  let whole = true;
  await Promise.all(
    wantedOf(making, sections).map(async ({ section, key, loader }) => {
      if (loader === null) {
        whole = false;
        return;
      }
      try {
        const value = await loaded(key, loader, site, section, language);
        (data[section.id] as Record<string, unknown>)[key] = value;
      } catch (error) {
        whole = false;
        making.report(error);
      }
    }),
  );
  // Last, so that no loader can say it.
  for (const values of Object.values(data)) values[SITE_MODE_KEY] = siteMode(site);
  const pageKey = there.page.key;
  const shown = shownDoc(making, doc, site.features);
  const framed = { ...base, footerSlot: reportLink(language, base) };
  const text = renderPage({ doc: shown, pageKey, language, data, base: framed });
  const html = new TextEncoder().encode(text);
  return {
    html,
    etag: `"${createHash('sha256').update(html).digest('hex').slice(0, 32)}"`,
    policy: contentPolicy(sections.map((section) => section.part)),
    whole,
  };
}

export interface SitePagesDeps {
  parts: readonly SitePart[];
  /** The hash of the browser script. */
  script: string;
  report: PageMaking['report'];
  now?: () => number;
  maxBytes?: number;
}

/** What answers a page of a site the gate let through, with a memory of its own. */
export function sitePages(deps: SitePagesDeps): (c: Context, site: LiveSite) => Promise<Response> {
  const now = deps.now ?? Date.now;
  const memory = byteMemory<{ doc: KeptDoc } | { page: MadePage }>(
    deps.maxBytes ?? SITE_KEPT_BYTES,
    now,
  );
  const docOnce = onceAtATime<KeptDoc | null>();
  const pageOnce = onceAtATime<MadePage>();
  const making: PageMaking = {
    parts: new Map(deps.parts.map((part) => [part.key, part])),
    report: deps.report,
  };

  async function document(site: LiveSite, versionId: string): Promise<KeptDoc | null> {
    const key = JSON.stringify(['doc', site.tenantId, site.siteId, versionId]);
    const kept = memory.get(key);
    if (kept !== undefined && 'doc' in kept) return kept.doc;
    return docOnce(key, async () => {
      const doc = await readDoc(site, versionId);
      if (doc === null) return null;
      const made = { doc, style: contentHash(siteCss(doc.design)) };
      // Read into objects it takes about twice the room of its text.
      memory.set(key, { doc: made }, JSON.stringify(doc).length * 2);
      return made;
    });
  }

  /** The version this visitor sees at `path`, and what stands there. */
  async function choose(request: Request, site: LiveSite, path: string) {
    const live = await document(site, site.versionId);
    if (live === null) return null;
    const there = findPage(live.doc, path);
    const visitor = pickerSet() ? await visitorOf(request, site) : null;
    const { versionId, keep } = await pickVersion(site, there?.page.key ?? '', visitor);
    if (versionId !== site.versionId && (await mayBeShown(site, versionId))) {
      const picked = await document(site, versionId);
      if (picked !== null) {
        return { ...picked, versionId, keep, there: findPage(picked.doc, path) };
      }
    }
    return { ...live, versionId: site.versionId, keep, there };
  }

  type Chosen = NonNullable<Awaited<ReturnType<typeof choose>>>;
  type There = NonNullable<Chosen['there']>;

  /** Makes the page, or takes the kept one. `keep`: whether the network and browsers may keep it. */
  async function pageOf(
    site: LiveSite,
    chosen: Chosen,
    there: There,
  ): Promise<{ page: MadePage; keep: boolean }> {
    const wanted = wantedOf(making, shownOf(making, there.page, site.features));
    // A loader gets the site by its main address: the page is one for all its addresses.
    const asked: LiveSite = { ...site, host: site.mainHost, versionId: chosen.versionId };
    const hashes = { style: chosen.style, script: deps.script };
    const visits = visitsOf(site);
    const make = (): Promise<MadePage> =>
      makePage(making, asked, chosen.doc, there, siteBase(asked, chosen.doc, hashes, visits));

    if (!chosen.keep || wanted.some(({ loader }) => loader?.live)) {
      return { page: await make(), keep: false };
    }
    const key = JSON.stringify([
      'page',
      site.tenantId,
      site.siteId,
      chosen.versionId,
      there.page.key,
      there.language,
      siteMode(site),
      site.mainHost,
      visits,
      deps.parts
        .filter((part) => part.feature !== null || part.entitlement !== null)
        .filter((part) => mayShow(part, site.features))
        .map((part) => part.key),
      wanted.length === 0
        ? null
        : contentHash(JSON.stringify([site.approvalId, [...site.features].sort()])),
    ]);
    const kept = memory.get(key);
    if (kept !== undefined && 'page' in kept) return { page: kept.page, keep: true };
    const page = await pageOnce(key, async () => {
      const started = now();
      const made = await make();
      if (made.whole) {
        // The time runs from the question to the loaders, not from their answer.
        const ttlMs = wanted.length === 0 ? undefined : SITE_LOADED_TTL_MS - (now() - started);
        memory.set(key, { page: made }, made.html.byteLength, ttlMs);
      }
      return made;
    });
    return { page, keep: page.whole };
  }

  return async (c, site) => {
    const request = c.req.raw;
    const chosen = await choose(request, site, c.req.path);
    if (chosen === null) return notFound();
    const { doc, there, keep: mayKeep } = chosen;
    if (there === null) return notFound(mayKeep);

    // Made of the document's own path, never of the one that was sent.
    const path = pagePath(doc.languages, there.page, there.language);
    const { search } = new URL(request.url);
    if (site.kind === 'subdomain' && site.mainHost !== site.host) {
      return sentOn(302, `${siteOrigin(site.mainHost)}${path}${search}`, mayKeep);
    }
    if (there.moved) return sentOn(308, `${path}${search}`, mayKeep);

    const { page, keep } = await pageOf(site, chosen, there);
    const policy = { 'Content-Security-Policy': page.policy };
    const headers = { ...policy, 'Content-Type': HTML_TYPE };
    if (!keep) return new Response(page.html, { headers });
    return keptAnswer(request, page.etag, page.html, { ...headers, ...KEPT_HEADERS });
  };
}

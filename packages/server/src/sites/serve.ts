// May a website be shown, and which version (track TWS1, docs/design/part-45.md 5; autobuild/SPEC.md
// Q45.106, Q45.107, Q45.115, Q45.116). One order for every address of a site: host, switch, region,
// feature, billing stage, the site's status, the version. Every "off" has to be seen everywhere
// within 90 s and the hosting network keeps a page for 60 s, so what is kept here is kept shorter
// than elsewhere: features and stage 20 s, the switch and the site's row 10 s. The host's 30 s decide
// no "off" but a removed name; whether a tenant is closed is asked of the runtime, never of the kept
// host.
//
// A company that does not pay: `restricted` shows its sites as a presentation, `shut` takes them off,
// unless staff chose otherwise for its plan or for it (`settings.ts`, order 977). The choice is asked
// after `closed` and before the site's own status, so it brings back neither a closed company nor a
// paused or stopped site, and only when the stage is one of these two. No choice keeps the website of
// a company that cancelled: once its paid time is over it is as closed (orders 974 and 976). Whether
// it is over because it cancelled says the database (`workspace_end`), asked only where `keep` would
// show the site of a company that is `shut`.
//
// An "off" is an answer; an error is none. A database that does not answer throws, is not kept, and
// the caller answers 5xx, so that the network goes on showing the page it has.
import {
  getTenantDb,
  platformApi,
  setTenantWorkLimit,
  type TenantReadTx,
  tenantWorkSettingsOf,
} from '@erp/db';
import { resolveSetting } from '@erp/settings-registry';
import type { Context } from 'hono';
import { applyReadOnly, applyTrial, LOCK_EXEMPT_FEATURES } from '../middleware/allowance.ts';
import { onceAtATime, ttlCache } from '../middleware/cache.ts';
import { clientIp } from '../middleware/client-ip.ts';
import { hostnameOf } from '../middleware/host.ts';
import { addressKey, createMemoryRateLimiter } from '../middleware/route-limiter.ts';
import { type AllowanceOf, runtimeReaderWith } from '../middleware/runtime.ts';
import { databaseElsewhere } from '../regions/guard.ts';
import { presetNameOf } from '../settings-module/preset.ts';
import { wantsPage } from './entries/answer-page.ts';
import { refusalPage } from './entries/refusal-page.ts';
import { NETWORK_CACHE, notFound, plainAnswer } from './headers.ts';
import { YES_HOLDS } from './holds.ts';
import { processSiteHosts, type SiteHostResolver, type SiteRef } from './host.ts';
import { SITES_MODULE, type UnpaidWebsite, unpaidWebsite } from './settings.ts';

/** The feature without which a tenant has no websites. */
export const SITES_FEATURE = 'sites.core';

/** The feature that opens a website on the tenant's own domains; the free address goes without. */
export const SITES_DOMAINS_FEATURE = 'sites.domains';

/**
 * How long a tenant's features, limits and billing stage are kept, what staff chose for a company that
 * does not pay, and whether one that is shut is over because it cancelled.
 */
export const SITE_RUNTIME_TTL_MS = 20_000;

/** How long the switch of every website is kept. */
export const SITE_SWITCH_TTL_MS = 10_000;

/** How long a site's status and live version are kept. */
export const SITE_POINTER_TTL_MS = 10_000;

/** What a site takes; see `siteMode`. */
export type SiteMode = 'open' | 'presentation' | 'pages';

/** A site that may be looked at: by a visitor when it is live, else by a private preview only. */
export interface OpenSite extends SiteRef {
  kind: 'subdomain' | 'custom';
  /** The address visitors are sent to: one that is on. */
  mainHost: string;
  mode: SiteMode;
  features: ReadonlySet<string>;
  status: 'new' | 'live' | 'paused';
}

/** A site visitors see, with the version a person said yes to. */
export interface LiveSite extends OpenSite {
  status: 'live';
  versionId: string;
  approvalId: string;
  sha256: string;
}

/** A site with the version shown to whoever asks: the live one, or that of a private preview. */
export interface ShownSite extends OpenSite {
  versionId: string;
}

/** `why` is for logs and tests, never for the visitor. */
export type GateAnswer<S> =
  | { answer: 'unknown' }
  | {
      answer: 'off';
      why:
        | 'switch'
        | 'feature'
        | 'closed'
        | 'restricted'
        | 'shut'
        | 'paused'
        | 'stopped'
        | 'new'
        | 'no_version';
    }
  | { answer: 'open'; site: S };

export interface SiteGate {
  /** Up to the status, and refuses only `stopped`: a preview of a `new` or `paused` site works. */
  open(hostname: string): Promise<GateAnswer<OpenSite>>;
  /**
   * What visitors get: also not `new`, not `paused`, and with the live version. Whoever asks inside
   * an open transaction gives it as `within`: the site is read in it, for with a connection of its
   * own the question waits for those that hold all of them and wait for the same. A site of another
   * tenant than the transaction's is unknown then.
   */
  live(hostname: string, within?: TenantReadTx): Promise<GateAnswer<LiveSite>>;
}

/**
 * What the billing state does to a tenant's features here: a read-only policy takes no `sites.` key.
 * Also for whoever tells the tenant where its visitors are led.
 */
export const siteAllowance: AllowanceOf = (current, billing, bought) => {
  const trial = applyTrial(current, billing, bought);
  const exempt = [
    ...LOCK_EXEMPT_FEATURES,
    ...trial.features.filter((key) => key.startsWith('sites.')),
  ];
  return { features: applyReadOnly(trial.features, billing, exempt), limits: trial.limits };
};

type SiteRow = {
  status: 'new' | 'live' | 'paused' | 'stopped';
  approval_id: string | null;
  version_id: string | null;
  sha256: string | null;
};

/**
 * A site's status with its live version in one statement: the version of the approval that
 * `live_approval_id` names, when that is a `yes` of this site for exactly the content the version
 * has, and was not withdrawn as late or later. Null: the tenant has no such site. The document is
 * not read.
 */
async function readSite(tx: TenantReadTx, siteId: string): Promise<SiteRow | null> {
  const [row] = await tx.query<SiteRow>(
    `select s.status, live.approval_id, live.version_id, live.sha256
         from tenant.sites s
         left join lateral (
           select a.id as approval_id, v.id as version_id, v.sha256
             from tenant.site_approvals a
             join tenant.site_versions v
               on v.tenant_id = a.tenant_id and v.site_id = a.site_id and v.id = a.version_id
            where a.tenant_id = s.tenant_id and a.site_id = s.id and a.id = s.live_approval_id
              and ${YES_HOLDS}
         ) live on true
        where s.tenant_id = $1::uuid and s.id = $2::uuid`,
    [tx.tenantId, siteId],
  );
  return row ?? null;
}

/**
 * What staff chose for this company, or for its plan. Platform data only: a visitor of a site that is
 * off must not wake the tenant's database, and no row of the tenant's counts. A stored value that is
 * no choice is the default, with a line in the log that does not say it.
 */
async function readUnpaidWebsite(tenantId: string, planKey: string): Promise<UnpaidWebsite> {
  const platform = platformApi();
  const preset = await presetNameOf(tenantId, planKey, platform);
  const { setting, issues } = resolveSetting(unpaidWebsite, {
    preset: (await platform.module_setting_presets_of(preset))
      .filter(({ module }) => module === SITES_MODULE)
      .map(({ key, value }) => ({ key, value, version: null, updatedAt: null })),
  });
  for (const { key, reason } of issues) {
    console.warn('settings.module.invalid_value', { tenantId, module: SITES_MODULE, key, reason });
  }
  return setting.value;
}

/**
 * The gate of one app, with its own caches on `now`; `resolver` defaults to the one of this process
 * (on the real clock).
 */
export function createSiteGate(
  deps: { now?: () => number; resolver?: SiteHostResolver } = {},
): SiteGate {
  const hosts = deps.resolver ?? processSiteHosts();
  const runtimes = runtimeReaderWith(
    async (_tenantId, runtime) => runtime.limits,
    deps.now,
    siteAllowance,
    SITE_RUNTIME_TTL_MS,
  );
  const switches = ttlCache<{ on: boolean }>(SITE_SWITCH_TTL_MS, deps.now);
  const rows = ttlCache<{ row: SiteRow | null }>(SITE_POINTER_TTL_MS, deps.now);
  const unpaid = ttlCache<UnpaidWebsite>(SITE_RUNTIME_TTL_MS, deps.now);
  const ends = ttlCache<{ cancelled: boolean }>(SITE_RUNTIME_TTL_MS, deps.now);
  // Who asks while one of these two is read waits for it. Both are kept from the question on.
  const now = deps.now ?? Date.now;
  const switchOnce = onceAtATime<boolean>(SITE_SWITCH_TTL_MS, now);
  const rowOnce = onceAtATime<SiteRow | null>(SITE_POINTER_TTL_MS, now);

  async function switchedOn(): Promise<boolean> {
    const kept = switches.get('');
    if (kept) return kept.on;
    return switchOnce('', async () => {
      const asked = now();
      const { on } = await platformApi().site_switch();
      switches.set('', { on }, SITE_SWITCH_TTL_MS - (now() - asked));
      return on;
    });
  }

  /**
   * The key holds the tenant: two tenants may have a site of the same id. What a caller's own
   * transaction reads is not kept: it may see a change that is never stored. Nor does it wait for
   * somebody else's reading, which may wait for the connection it holds.
   */
  async function siteRow(
    tenantId: string,
    siteId: string,
    within: TenantReadTx | undefined,
  ): Promise<SiteRow | null> {
    const key = `${tenantId}/${siteId}`;
    const kept = rows.get(key);
    if (kept) return kept.row;
    if (within) return readSite(within, siteId);
    return rowOnce(key, async () => {
      const asked = now();
      const row = await getTenantDb(tenantId).read((tx) => readSite(tx, siteId));
      rows.set(key, { row }, SITE_POINTER_TTL_MS - (now() - asked));
      return row;
    });
  }

  /** The key holds the plan too: a company on another plan has that one's choice at once. */
  async function unpaidOf(tenantId: string, planKey: string): Promise<UnpaidWebsite> {
    const key = `${tenantId}/${planKey}`;
    const kept = unpaid.get(key);
    if (kept) return kept;
    const choice = await readUnpaidWebsite(tenantId, planKey);
    unpaid.set(key, choice);
    return choice;
  }

  /** Whether a company that is `shut` is over because it cancelled, whether it owes or not. */
  async function cancelledOf(tenantId: string): Promise<boolean> {
    const kept = ends.get(tenantId);
    if (kept) return kept.cancelled;
    const { cancelled } = await platformApi().workspace_end(tenantId);
    ends.set(tenantId, { cancelled });
    return cancelled;
  }

  /** The order up to the status, with the row the version is taken from. */
  async function pass(
    hostname: string,
    within?: TenantReadTx,
  ): Promise<
    | Exclude<GateAnswer<OpenSite>, { answer: 'open' }>
    | { answer: 'open'; site: OpenSite; row: SiteRow }
  > {
    const host = await hosts.get(hostname);
    if (host === null) return { answer: 'unknown' };
    if (within && within.tenantId !== host.site.tenantId) return { answer: 'unknown' };
    if (!(await switchedOn())) return { answer: 'off', why: 'switch' };
    const { tenantId, siteId } = host.site;
    const runtime = await runtimes.get(tenantId);
    // The tenant's own cap on database work, before its first transaction (as `portalStateStage`).
    setTenantWorkLimit(tenantId, tenantWorkSettingsOf(runtime?.limits ?? {}));
    if (runtime === null) return { answer: 'off', why: 'closed' };
    // A tenant another region's deployment serves is an unknown host here (part 31, 2.18), before
    // anything of it is read; `site_host` tells no region, its database does.
    if (await databaseElsewhere(runtime.databaseId)) return { answer: 'unknown' };
    const features: ReadonlySet<string> = new Set(runtime.features);
    if (!features.has(SITES_FEATURE)) return { answer: 'off', why: 'feature' };
    const ownDomains = features.has(SITES_DOMAINS_FEATURE);
    if (host.kind === 'custom' && !ownDomains) return { answer: 'off', why: 'feature' };
    if (runtime.status !== 'active') return { answer: 'off', why: 'closed' };
    const { stage } = runtime.billing;
    let mode: SiteMode = 'open';
    if (stage === 'restricted' || stage === 'shut') {
      const choice = await unpaidOf(tenantId, runtime.planKey);
      const online = stage === 'shut' ? choice === 'keep' : choice !== 'until_restricted';
      if (!online) return { answer: 'off', why: stage };
      if (stage === 'shut' && (await cancelledOf(tenantId))) {
        return { answer: 'off', why: 'closed' };
      }
      mode = stage === 'shut' ? 'pages' : 'presentation';
    }
    const row = await siteRow(tenantId, siteId, within);
    if (row === null) return { answer: 'unknown' };
    const { status } = row;
    if (status === 'stopped') return { answer: 'off', why: 'stopped' };
    return {
      answer: 'open',
      row,
      site: {
        ...host.site,
        kind: host.kind,
        // Without `sites.domains` an own domain is off, and nobody is sent on to it.
        mainHost: ownDomains ? host.mainHost : (host.freeHost ?? host.site.host),
        mode,
        features,
        status,
      },
    };
  }

  return {
    async open(hostname) {
      const passed = await pass(hostname);
      return passed.answer === 'open' ? { answer: 'open', site: passed.site } : passed;
    },
    async live(hostname, within) {
      const passed = await pass(hostname, within);
      if (passed.answer !== 'open') return passed;
      const { site, row } = passed;
      if (site.status !== 'live') return { answer: 'off', why: site.status };
      if (row.version_id === null || row.approval_id === null || row.sha256 === null) {
        return { answer: 'off', why: 'no_version' };
      }
      return {
        answer: 'open',
        site: {
          ...site,
          status: 'live',
          versionId: row.version_id,
          approvalId: row.approval_id,
          sha256: row.sha256,
        },
      };
    },
  };
}

let processGate: SiteGate | undefined;
/**
 * The gate of this process, on the real clock: the one of its site app, and of whoever asks whether
 * an address is a website that is online.
 */
export const processSiteGate = (): SiteGate => {
  processGate ??= createSiteGate();
  return processGate;
};

/**
 * What the site takes (Q45.115). `open`: everything. `presentation`, while the tenant is
 * `restricted`: the site is served, but takes nothing new that its owner could not serve. `pages`,
 * after access was shut and staff kept the site online: it is only looked at, for nobody of the
 * company can read or answer what is sent (`aroundSite` refuses it).
 */
export function siteMode(site: OpenSite): SiteMode {
  return site.mode;
}

/** What answers a request once the order let it through. */
type Answers<S> = (c: Context, site: S) => Promise<Response>;

/**
 * The one order: a request the gate refuses gets the plain 404, and `answer` never sees it.
 *
 * The network keeps an answer for its 60 s from the end, but the gate was asked before it was made,
 * which may wait for the database, a loader or the object store: a name taken away would be shown
 * for longer than the host's 30 s and those 60 s. So the gate is asked once more, out of its memory
 * unless that ran out meanwhile, before an answer the network may keep. It keeps none to a `POST`,
 * which is done once.
 */
const inOrder =
  <S extends OpenSite>(ask: (hostname: string) => Promise<GateAnswer<S>>, answer: Answers<S>) =>
  async (c: Context): Promise<Response> => {
    const hostname = hostnameOf(c.req.raw);
    const got = await ask(hostname);
    if (got.answer !== 'open') return notFound();
    const { tenantId, siteId, mainHost } = got.site;
    const first = await answer(c, got.site);
    if (!first.headers.has(NETWORK_CACHE) || c.req.raw.method === 'POST') return first;
    const again = await ask(hostname);
    if (again.answer !== 'open') return notFound();
    const now = again.site;
    const same = tenantId === now.tenantId && siteId === now.siteId && mainHost === now.mainHost;
    return same ? first : answer(c, now);
  };

/** The order around the pages of the sites, and around what the network keeps as one. */
export const aroundPage = (
  gate: SiteGate,
  page: Answers<LiveSite>,
): ((c: Context) => Promise<Response>) => inOrder((hostname) => gate.live(hostname), page);

/** An address of ours on every site. */
export interface SiteRoute {
  /** `GET` answers `HEAD` too. */
  method: 'GET' | 'POST';
  path: `/_s/${string}`;
  /** `live`: what visitors get. `open`: a private preview, also of a new or paused site. */
  needs: 'live' | 'open';
  /** The part's own key; null: the address belongs to no part that can be switched off. */
  feature: string | null;
  /** The most requests of one address to one host, counted in this process. */
  limit?: { windowSeconds: number; max: number };
  /**
   * A `POST` that only ends something or gives it back (a withdrawal, a visitor's cancelling): it goes
   * on when the site is only looked at (`siteMode` `pages`), where every other one is refused.
   */
  goesOn?: true;
  handle(
    request: Request,
    site: LiveSite | OpenSite,
    params: Record<string, string>,
  ): Promise<Response>;
}

/**
 * The answer to what is sent to a site that takes nothing any more: in the mode `pages` only, never
 * in the mode `presentation`. The code is what the website's script knows it by, so it keeps its name;
 * a person without script gets the same refusal as a page of the site.
 */
const onlyLookedAt = async (request: Request, site: LiveSite | OpenSite): Promise<Response> =>
  wantsPage(request)
    ? refusalPage(request, site, 'closed')
    : Response.json(
        { code: 'site_presentation_only' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );

/**
 * A route with the order around it, the only way into the app: host, switch, feature, billing stage,
 * status and version as for a page, then the part's own key, then whether the site still takes what
 * is sent (`403`), then the limit (`429`, to a person who sent something a page of the site).
 */
export function aroundSite(
  route: SiteRoute,
  gate: SiteGate,
  now: () => number = Date.now,
): (c: Context) => Promise<Response> {
  const limiter = route.limit && createMemoryRateLimiter({ ...route.limit, now });
  return inOrder<LiveSite | OpenSite>(
    (hostname) => (route.needs === 'open' ? gate.open(hostname) : gate.live(hostname)),
    async (c, site) => {
      if (route.feature !== null && !site.features.has(route.feature)) return notFound();
      const request = c.req.raw;
      if (siteMode(site) === 'pages' && request.method === 'POST' && route.goesOn !== true) {
        return onlyLookedAt(request, site);
      }
      const hit = limiter?.hit(`${addressKey(clientIp(request) ?? 'none')}|${site.host}`);
      if (hit?.allowed === false) {
        const later = { 'Retry-After': String(hit.retryAfterSeconds) };
        return request.method === 'POST' && wantsPage(request)
          ? refusalPage(request, site, 'too_many', later)
          : plainAnswer(429, later);
      }
      return route.handle(request, site, c.req.param());
    },
  );
}

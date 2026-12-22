# Spec of track TWS1: the server of sites

Part 45 (`docs/design/part-45.md`, sections 2, 4, 5, 11, 13). Stores sites and their versions, puts one online after the tenant's yes and only then, and serves it fast on a subdomain or an own domain from an app of its own, `apps/site`.

Step ids are `TWS1S01` and so on; requirement ids `Q45.<n>`. Migrations 4500 to 4509. Feature keys `sites.core`, `sites.domains`, `sites.edit`. Branch `claude/final-build-tws1`.
Needs: TWS7 in `main`. Steps S01 to S06 do not touch it and may start before (`claim --early`); merge TWS7 before S07. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- Domains: `packages/server/src/custom-domains.ts` has `DomainSurface` with two surfaces, `WORKSPACE_DOMAINS` and `PORTAL_DOMAINS`; `requestDomainOn`,
  `verifyDomainOn`, `removeDomainOn` and `domainRecheckJob` work for any surface. `platform.portal_domains` (`2002_portal_domains.sql`) and its functions are the pattern.
- Host: `resolvePortalHost` (`packages/server/src/portal/host.ts`) is the pattern; `isReservedSubdomain` (`packages/db/src/reserved-subdomains.ts`).
- App: `apps/portal` is the smallest hosted app: Hono, built by `tools/build/functions.mjs` from `server/hosted.ts`, headers in `vercel.json`.
- Tokens: `newPortalToken`, `isPortalToken`, `portalTokenHash` (`packages/server/src/portal/session.ts`): 32 random bytes, SHA-256. Files: `objectStore()`.
- App configuration has one draft and one published pointer per tenant and parses only `ConfigDoc`: not usable for sites.
- Vercel's documents (read 22 December 2026): `Vercel-CDN-Cache-Control` is honoured, answers with `Set-Cookie` are not kept, the key holds the host, `stale-if-error` works.
- There is no switch for all tenants in the feature keys; one tenant's change takes effect within 30 s (`RUNTIME_TTL_MS`).

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (kind, recordId); event site.outcome.recorded { id }
```

`packages/server/src/sites/visitor.ts` (TWS1; everyone is `null` until TWS3 sets a reader):

```ts
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
```

`packages/server/src/sites/pick.ts` (until TWS6 sets a picker: the live version, `keep: true`):

```ts
export type VersionPicker = (site: LiveSite, page: string, visitor: SiteVisitor | null) => Promise<{ versionId: string; keep: boolean }>;
export function setVersionPicker(pick: VersionPicker): void;
```

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.101 Platform tables.** 4500 `platform.site_domains`: `hostname` primary key, `tenant_id`, `site_id`, `kind` (`subdomain`, `custom`), `status` (`pending`, `active`),
  `requested_at`, `verified_at`, `checked_at`, `failing_since`; functions `platform_api.site_domain_list|request|activate|deactivate` and `platform_api.site_host(hostname)` →
  tenant, site, tenant status, or nothing. A name active on another surface is refused, on all three, in the functions. 4501 `platform.site_switch` (one row) and `platform_api.site_switch()`.
- **Q45.102 Tenant tables** 4502 to 4507 as in design section 4: `sites`, `site_versions`, `site_approvals`, `site_previews`, `site_outcomes`, `site_images`. `site_versions` and
  `site_approvals` have no update right for the app's role; a job deletes versions without a yes after 180 days.
- **Q45.103 The yes.** `tenant_fn.site_go_live(site, approval, expected_rev)` is the only thing that may write `sites.live_approval_id` (the column is not granted). It refuses an
  approval that is not `yes`, of another site or tenant, or whose `sha256` differs from the version's. The approval records the person; `sites.approve` refuses an actor
  that is support staff, an API key, a job or a person without the grant `customize`. `back` returns to the previous approval by the same function.
- **Q45.104 Server module** `packages/server/src/sites/`: `store.ts` (`createSite`, `saveVersion({ siteId, doc, origin, basedOn })` which runs `checkSite` and hashes `canonicalSite(doc)`,
  `approveVersion`, `giveFeedback` with event `site.feedback.given`, `pauseSite`, `resumeSite`, `goBack`, `stopSite` for staff), `preview.ts`, `images.ts`, and the seams `outcomes.ts`, `visitor.ts`, `pick.ts` below.
- **Q45.105 Domains.** A third surface `SITE_DOMAINS`, hosting project `site`, feature `sites.domains`, at most 3 a site; a free subdomain on creation, look-alikes and reserved names refused.
  `reserved()` of all three surfaces also names `SITES_DOMAIN`.
- **Q45.106 `apps/site`.** `GET` and `HEAD` for pages, `/_s/*`, `robots.txt`, `sitemap.xml`. Order: host, switch, feature, billing stage (`restricted` serves, `shut` does not), status, version, page. Unknown host or
  page: a plain 404; paused or shut: 503 with `Retry-After`. The live version is read joined with its approval (`yes`, equal hash). Other tracks add routes in `server/routes/index.ts`.
- **Q45.107 What is kept.** Host 30 s, switch 10 s, live pointer 10 s, rendered pages by version. `Vercel-CDN-Cache-Control: max-age=60, stale-if-error=600`; browsers `private, no-cache` with `ETag`. `no-store` for
  previews, `/_s/` answers except style, script and pictures, pages with live data and pages the picker marks. Unknown query values change nothing.
- **Q45.108 Headers** word for word: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, HSTS (without sub-domains on own domains). A part may add one source from a fixed list in code (Stripe's payment page, the app's API), only on its page.
- **Q45.109 Previews.** `/_s/preview/<token>`: 7 days, `noindex`, forms and outcomes off, only that version.
- **Q45.110 Pictures.** Read with `file-type` and `image-dimensions`, decoded and encoded again to WebP in at most four widths with `@jsquash/*`, at most 10 MB and 40 million pixels in, one hour of
  work a tenant and day; kept under their hash; served at `/_s/i/<id>/<width>.webp`, unchangeable.
- **Q45.111 Procedures** (feature `sites.core`, grant `customize`): `sites.list|get|create|rename|versions|previewLink|approve|feedback|pause|resume|back`, `siteDomains.list|request|verify|remove`; with `sites.edit` also `sites.saveVersion` and `siteImages.add`.
  `approve` takes `{ siteId, versionId, sha256, expectedRev }`: the person says yes to exactly what was shown.
- **Q45.112 A database role for the site app** that may use only the site tables and what registered loaders need; pool of 5, statement limit 2 s.
- **Q45.113 The walking skeleton**: a site made by a procedure, previewed, approved, served, paused, switched off, in `e2e/`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS4 the yes | 10,000 random histories (save, yes, feedback, back, pause, two at once): 0 pages served without a yes for exactly their content | `node tools/kpi/sites.mjs --only KWS4 --gate` |
| KWS5 speed at 5,000 tenants | 10,000 sites, 500 requests a second, 5 % new: p95 at most 50 ms from memory, 250 ms otherwise, 0 errors | `… --only KWS5 --gate` |
| KWS6 off | 0 pages later than 90 s after switching off one tenant, one site, all | `… --only KWS6 --gate` |
| KWS7 the app's pages | p95 of `records.list` and the home page at most 1.05 times, with KWS5 running; 0 bytes more at first load of `apps/client` | `… --only KWS7 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until staff switch `sites.core` on. Then an admin can approve and pause a site through the API; the screens wait for the mock-ups.

## Independent review

**Fable, high** (tenant isolation and permissions; the chain session arranges it, `autobuild/FABLE_OWED.md` if the account is over 70 %): host to tenant, a name on two surfaces, the go-live function and its grants, who may say yes, the preview token, what the new database role may read, what a kept answer depends on.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`apps/site/**`, `packages/server/src/sites/{store,preview,images,serve,host,outcomes,visitor,pick,domains}.ts`, migrations 4500 to 4509 (platform and tenant), `packages/api-contract/src/contract/sites.ts`, `packages/server/src/procedures/sites.ts`, `tools/kpi/sites/kws4.mjs` to `kws7.mjs`. In `custom-domains.ts` only the third surface and the names it reserves.

## Out of scope

Forms, bookings, shop, chat, consent, visits, tests, the automation, staff procedures (TWS12). A deployment or a change of DNS: `docs/HUMAN_TODO.md` 12.TWS1-1 and 12.TWS1-2.

## Decisions taken by default

- `SITES_DOMAIN` missing: sites can be made and previewed locally, `apps/site` answers 503 and `/api/health` says why.
- 60 seconds in the network instead of purging by tag: nothing to go wrong when a site is stopped; an approval shows within a minute.
- 3 sites a tenant (`sites.max`) until staff raise it; the owner's company gets 50.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS1S01 | Platform tables and functions | build | 4500, 4501, a name on one surface only | opus, high | opus, high | Q45.101 |
| TWS1S02 | Tenant tables, the go-live function | build | 4502 to 4507, grants, attack cases | opus, high | opus, high | Q45.102, Q45.103 |
| TWS1S03 | Host, switch and role | build | `host.ts`, `site_switch`, the role and its list | opus, high | opus, high | Q45.106, Q45.112 |
| TWS1S04 | Domains | build | the third surface | sonnet, medium | opus, high | Q45.105 |
| TWS1S05 | The seams | build | `outcomes.ts`, `visitor.ts`, `pick.ts` with their defaults | opus, high | opus, high | Q45.104 |
| TWS1S06 | Pictures | build | `images.ts`, hostile pictures | opus, high | opus, high | Q45.110 |
| TWS1S07 | The store with the check of `@erp/site` | build | `store.ts`, `preview.ts` | opus, high | opus, high | Q45.103, Q45.104, Q45.109 |
| TWS1S08 | `apps/site` | build | the app, headers, keeping, robots and sitemap | opus, high | opus, high | Q45.106 to Q45.108 |
| TWS1S09 | Procedures | build | the contract and its permissions | sonnet, medium | opus, high | Q45.111 |
| TWS1S10 | The skeleton end to end | integrate | the browser test; seams fixed; documents | opus, high | opus, high | Q45.113 |
| TWS1S11 | Measuring | test | KWS4 to KWS7 | opus, high | opus, high | KPIs |
| TWS1S12 | Independent review | review | the list above; each finding repaired with a case | opus, high | fable, high | Q45.101 to Q45.112 |
| TWS1S13 | Acceptance | accept | documents, `docs/HOWTO.md` "Add an address to sites", `docs/HUMAN_TODO.md` | sonnet, medium | opus, high | all |

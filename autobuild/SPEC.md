# Spec of track TWS1: the server of sites

Part 45 (`docs/design/part-45.md`, sections 2, 4, 5, 11, 13). Stores sites and their versions, puts one online after the tenant's yes and only then, and serves it fast on a subdomain or an own domain from an app of its own, `apps/site`.

Step ids are `TWS1S01` and so on; requirement ids `Q45.<n>`. Migrations 4500 to 4509. Feature keys `sites.core`, `sites.domains`, `sites.edit`. Branch `claude/final-build-tws1-f`.
Needs: TWS7 and TWS18, both in `main` and in the branch. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track started

How it was on 22 December 2026; what the track built since stands in the requirements.

- Domains: `packages/server/src/custom-domains.ts` has `DomainSurface` with two surfaces, `WORKSPACE_DOMAINS` and `PORTAL_DOMAINS`; `requestDomainOn`,
  `verifyDomainOn`, `removeDomainOn` and `domainRecheckJob` work for any surface. `platform.portal_domains` (`2002_portal_domains.sql`) and its functions are the pattern.
- Host: `resolvePortalHost` (`packages/server/src/portal/host.ts`) is the pattern; `isReservedSubdomain` (`packages/db/src/reserved-subdomains.ts`).
- App: `apps/portal` is the smallest hosted app: Hono, built by `tools/build/functions.mjs` from `server/hosted.ts`, headers in `vercel.json`. `apps/site` (package `@erp/site-app`) is made the same way since S08b.
- Tokens: `newPortalToken`, `isPortalToken`, `portalTokenHash` (`packages/server/src/portal/session.ts`): 32 random bytes, SHA-256. Files: `objectStore()`.
- App configuration has one draft and one published pointer per tenant and parses only `ConfigDoc`: not usable for sites.
- Vercel's documents (read 22 December 2026): `Vercel-CDN-Cache-Control` is honoured, answers with `Set-Cookie` are not kept, the key holds the host, `stale-if-error` works.
- There is no switch for all tenants in the feature keys; one tenant's change takes effect within 30 s (`RUNTIME_TTL_MS`).

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  via: 'form' | 'booking' | 'shop' | 'chat'; sourceId: string;   // the id of the entry, booking, order or chat
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string | null; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}   // typeId is null for a sale: recordId is then the id of the order (tenant.site_orders)
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (via, sourceId), so a second form by the same lead is a second outcome with its own campaign and consent; event site.outcome.recorded { id }
// The LEAD an outcome belongs to (lead_type_id, lead_record_id): for the kind lead it is the record itself, set at once; for a booking
// or a sale the job of the entry sets it by changeSiteOutcome. Whenever it is set for the first time: event site.outcome.lead { id }.
export function changeSiteOutcome(tx: TenantWriteTx, id: string, change: { lead?: { typeId: string; recordId: string }; takenBack?: boolean; amountMinor?: number; visitorId?: null; landingUrl?: null; consent?: 'denied';
  customer?: { at: string; minor: number | null; currency: string | null } | null }): Promise<void>;  // event site.outcome.changed { id }
```

`packages/server/src/sites/visitor.ts` (TWS1; everyone is `null` until TWS3 sets a reader):

```ts
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
// Every change that WRITES a visitor's id, landing address or consent (an entry, an outcome, a chat) passes the three through this first, inside its own
// transaction. It locks the visitor's row (for share) and gives back what still holds. No visitorId: as given (path and utm values only), never 'granted'.
// A visitorId whose row is gone: { null, null, 'denied' }. A row without advertising: the visitorId, landing cut to path and utm values, 'denied'.
export interface VisitorTrace { visitorId: string | null; landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown' }
export function visitorNow(tx: TenantWriteTx, siteId: string, trace: VisitorTrace): Promise<VisitorTrace>;
export function setVisitorNow(check: typeof visitorNow): void;          // TWS3; until then nobody has a visitorId; should one come all the same, the answer is 'denied'
// A list: each track whose table keeps such a trace adds one line. Called in the change that takes consent back, after the visitor's row is locked for update.
// all: everything was taken back; false: only advertising.
export function onConsentBack(key: string, clear: (tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }) => Promise<void>): void;
export function consentTakenBack(tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }): Promise<void>;   // runs the whole list; TWS3 calls it
// Each line sets consent to 'denied' and cuts the landing address to path and utm values; with all it empties landing and visitorId.
// recordSiteOutcome calls visitorNow itself. For tests (TWS1): fakeVisitors(), a stand-in of the visitor's row with lock, consent and withdrawal, so that
// TWS8, TWS2, TWS10 and TWS17 can prove their consent cases before TWS3 is there.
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
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`. A whole verify at exit 0 stays required for every step (order 1031): a local `pnpm verify`, or GitHub's run with every job green on the pushed head of the
  track's draft pull request; steps of the track that stand on each other may share one on the last commit that holds them, each with its own review and its own green checks (order 1214). A builder starts it detached and ends, the orchestrator waits, a reviewer never runs one (order 1007).
- Screens: this track builds none and adds no row to `autobuild/UI_DEFERRED.md` (order 79); a report names the screen that is owed, its procedures and the existing blocks that could draw it (blocks first, order 935, `autobuild/RULES.md` rule 17). A choice for staff or a tenant is a setting of `@erp/settings-registry`, never a table or form of its own.
- A new procedure has its row for the assistant (`packages/server/src/assistant/rules/`), its row in `docs/ARCHITECTURE.md` section 10 and its isolation input; a new feature key its line in `packages/config/src/feature-keys.ts`; a new tenant table or column its line in `packages/server-admin/src/lifecycle/export-columns.ts` and its kind for the restore.
- Nothing is deployed, bought or changed at a DNS by a step of this track. `SITES_DOMAIN` is `vanyresites.com` (order 990); the workspaces live on `vanyre.app` (973), the platform on `vanyre.ai` (979): three domains apart from each other.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1, K2 and K4, on the branch with the current `main` merged in. A local `test:e2e` that is stopped by its 2,400 s with nothing failed is written down as missed on time and proven by GitHub's three parts on the same head (order 1186); no limit is raised.

## Requirements

- **Q45.101 Platform tables.** 4500 `platform.site_domains`: `hostname` primary key, `tenant_id`, `site_id`, `kind` (`subdomain`, `custom`), `status` (`pending`, `active`),
  `requested_at`, `verified_at`, `checked_at`, `failing_since`; functions `platform_api.site_domain_list|request|activate|deactivate` and `platform_api.site_host(hostname)` →
  tenant, site, tenant status, or nothing. A name active on another surface is refused, on all three, in the functions. 4501 `platform.site_switch` (one row) and `platform_api.site_switch()`. 4502 (platform) `platform_api.provision_tenant` with both halves, the region of main's 3111 and the look at `site_domains` of 4500: whoever replaces it next starts from this body.
- **Q45.102 Tenant tables** 4502 to 4508 as in design section 4: `sites`, `site_versions`, `site_approvals`, `site_previews`, `site_outcomes`, `site_images`, `site_flags` (`id`, `site_id`, `version_id`, `codes`, `source` (`saved`, `nightly`), `at`; insert only). Triggers refuse every
  update of `site_versions`, `site_approvals` and `site_flags`, and the deletion of a site, an approval, a flag, or a version that has an approval, **except when `current_user` is `erp_migrator`** (as `0250` does): `tenant_fn.purge_tenant` runs as it, and a closed account must be deleted whole. A job deletes versions without an approval after 180 days. **Until tenant migrations 3811 to 3814 (track TS10B) are in `main` together, `tenant_fn.restore_swap` lets the database role of staff write a yes nobody gave: `sites.core` stays off for everybody (order 259).** On 31 December 2026 none of the four was in main ac70546eec.
- **Q45.103 The yes.** A row of `site_approvals`: `decision` (`yes`, `feedback`, `withdrawn`, `staff_cleared`), `purpose` (`go_live`, `test`), version, `sha256`, person. A trigger before insert and update on `tenant.sites` refuses a new `live_approval_id` or `previous_approval_id` unless the row is a `yes` of
  the same tenant, site and version, its `sha256` equals the version's, no later `withdrawn` exists for that version, the site is not `stopped`, and the version has no row in `site_flags` without a later `staff_cleared` of that version. **Who staff is, the database knows by its role**: a row `staff_cleared`, and the change of a `stopped` site to any other state, are refused unless `current_user` is `erp_admin`; the staff procedures write through `getTenantDb(tenantId, 'admin')`, which no public app holds. The trigger functions are `security invoker`, else they would see their owner. So the database proves that a yes row exists; **that a person of the tenant
  gave it is proven in code**: `sites.approve` refuses support staff, an API key, a job and a person without the grant `customize`. With purpose `go_live` it puts the version online in the same change; with `test` it only allows showing it in a test (and becoming the site if it wins). `sites.withdraw` adds `withdrawn` (not for the live version: pause instead). `back` uses the previous approval.
  `back` and `resume` put something online too: they are refused to a support session and a role preview, as `approve` is. A yes or a withdrawal that changes nothing writes nothing, and each has a limit for a site and hour (S09).
- **Q45.104 Server module** `packages/server/src/sites/`: `store.ts` (`createSite`, `saveVersion({ siteId, doc, origin, basedOn })` which runs `checkSite` and hashes `canonicalSite(doc)`,
  `approveVersion`, `giveFeedback` with event `site.feedback.given`, `pauseSite`, `resumeSite`, `goBack`, `stopSite` for staff), `preview.ts`, `images.ts`, and the seams `outcomes.ts`, `visitor.ts`, `pick.ts`, `loaders.ts` below. `setRiskCheck(check)`: `saveVersion` asks it and writes a `site_flags` row for what it finds. **Until one is registered (TWS12) `approve` with `go_live` refuses with `site_check_missing`**, so no site goes online unlooked at; tests, the browser suite and the KPIs register a stand-in that passes everything, which a hosted production app refuses to load. `flagVersion(tx, versionId, codes, 'nightly')` is there for the job of TWS12.
  Changes of a site's state or flags give the event `site.state.changed { siteId }`.
- **Q45.105 Domains.** A third surface `SITE_DOMAINS`, hosting project `site`, feature `sites.domains`, at most 3 a site; a free subdomain on creation, look-alikes and reserved names refused.
  `reserved()` of all three surfaces also names `SITES_DOMAIN`.
- **Q45.106 `apps/site`.** `GET` and `HEAD` for pages, `/_s/*` (`GET /_s/ticket` answers `makeTicket` of TWS18), `robots.txt`, `sitemap.xml`. Order: host, switch, region, feature, a closed company, billing stage (`shut` does not serve and `restricted` serves, unless staff chose otherwise, see Q45.115), status, version, page. A site of a tenant another region serves is an unknown host. Unknown host or
  page: a plain 404. **Every deliberate "off"** (switch, feature, shut, paused, stopped) is a 404 page kept 60 s, never a 5xx: the network would answer an error with the old page for the ten minutes of `stale-if-error`. The live version is read joined with its approval (`yes`, equal hash, not withdrawn). Other tracks add routes in `server/routes/index.ts`.
  `robots.txt` allows `/_s/style/`, `/_s/script/`, `/_s/i/` and `/_s/preview/`, so that a search engine sees a page as people do and sees the `noindex` of a private link; the rest of `/_s/` is disallowed.
  The style and script address of the release before answers with today's file, kept 60 s: a page the network still keeps never shows without style.
- **Q45.116 One order for everything.** Every `/_s/` address, reading or writing, passes the same order as a page (host, switch, feature, billing stage, status) before its own code runs, by one function in `serve.ts` that `server/routes/index.ts` puts around each route; a route cannot be added without it, and a test lists the routes and asks each one with every "off". Only the withdrawal function goes on when the shop is off (TWS10, Q45.1007).
  **A part's own key switched off** while its page is live: the part is left out when the page is rendered, the rest stays (within 90 s, as every "off"), and its endpoint answers 404. The yes still holds: less is shown than was agreed, never more. Switched on again, the part is back.
- **Q45.107 What is kept.** Host 30 s, switch 10 s, live pointer 10 s. Rendered pages in memory under tenant, site, version, page, language, `siteMode` (three values) and the parts switched on, for as long as the version if no loader is named, else for at most 60 s: what a loader gives (`profile.current`, TWS4) changes without a new version. `Vercel-CDN-Cache-Control: max-age=60, stale-if-error=600`; browsers `Cache-Control: public, max-age=0, must-revalidate` with `ETag` (never `private`, `no-cache` or `no-store` on a page that is to be kept: the network then keeps nothing; a page never depends on a cookie). `no-store` for
  previews, `/_s/` answers except style, script and pictures, pages with live data and pages the picker marks. Unknown query values change nothing.
- **Q45.108 Headers** word for word: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, HSTS (without sub-domains on own domains). A part may add one source from a fixed list in code (Stripe's payment page, the app's API), only on its page.
- **Q45.109 Previews.** `/_s/preview/<token>`: 7 days, `noindex`, forms and outcomes off, only that version. Every answer below `/_s/preview/`, a 404 and an error among them, has `X-Robots-Tag: noindex, nofollow` and `no-store`. A flagged version gets no link (`site_waits_for_staff`), and a link made before is a 404 until staff have cleared it: a private link is enough for a false bank page.
- **Q45.110 Pictures.** `addSiteImage(tx, siteId, picture, source)` stores what `safePicture` (TWS18) returned, under its hash; served at `/_s/i/<id>/<width>.webp`, unchangeable; an id is looked up inside the host's site only. Only the widths 480, 960, 1440 and 1920 (`SITE_IMAGE_WIDTHS`) are answered, and only an address without a query; anything else is a 404 that asks no store.
  **Only pictures a version that may be shown names** (S08c, finding TWS1-F1): the live one (also with an open flag, as its page is shown), the previous one and the newest with a yes that holds and no open flag, 20 at most; what is read of them is kept 20 s, so a picture taken back is gone within 90 s. A picture only a version without a yes names is seen below its private link and nowhere else.
- **Q45.111 Procedures** (feature `sites.core`, grant `customize`): `sites.list|get|create|rename|versions|previewLink|approve|withdraw|feedback|pause|resume|back`, `siteDomains.list|request|verify|remove`; with `sites.edit` also `sites.saveVersion` and `siteImages.add`.
  `approve` takes `{ siteId, versionId, sha256, purpose, expectedRev }`: the person says yes to exactly what was shown.
- **Q45.112 The site app and the database.** It runs with the role `client`, as `apps/portal` does, because forms, consent, bookings and orders are written through `commitChange` with its audit, outbox and job rows. Pool of 5, statement limit 2 s. It holds one key of ours, `SITES_SIGNING_KEY` (tickets, the basket, the addresses that lead to a payment, each under its own label; with TWS15 also `VISITOR_TOKEN_KEY`), and no key of a payment provider, a model, a connector or the sign-in; `/api/health` answers 503 and names each foreign key that is set (the list is `packages/server/src/sites/secrets.json`, the addresses of foreign databases `foreignDbUrls` of `@erp/db`); the process starts all the same. It also answers 503 for an unsafe database role, and then so does every page; a new process holds its pages until the role is known, 1 s at most.
- **Q45.114 Is this one of our sites?** `isOwnSite(hostname): Promise<boolean>` in `sites/host.ts`, by `site_host` and `SITES_DOMAIN`, for others to ask. The crawler asks it (TWS11, Q45.1114); this track changes nothing in `knowledge/` or `packages/egress`.
- **Q45.115 A tenant in `restricted`** (from the failed payment's day 14 to 30). `middleware/stage.ts` then refuses every procedure that is not a read, so the site must not take what its owner cannot serve. `siteMode(site): 'open' | 'presentation' | 'pages'` (`serve.ts`) is `presentation` while the tenant is restricted; pages get it as `data[sectionId]['site.mode']`, routes ask it.
  Presentation and forms go on. **The parts shop and booking take nothing new**: the shop shows its products without a basket, the booking part shows the contact details, and their endpoints answer `site_presentation_only` with a sentence. What was begun before goes on: an order being paid, a booking being cancelled by the visitor, a withdrawal.
  These procedures stay allowed, by the existing mark `lockExempt: true`, because each only ends, gives back or hands over something: `sites.get`, `sites.pause`, `sites.withdraw` (here), `sites.entries.accept|discard` (TWS8), `sites.orders.list|get|sent|accept|cancel|refund` and `sites.withdrawals.list|answer` (TWS10), and `schedule.cancel` of the calendar (TWS2), so that the company can cancel bookings made before. The mark holds in `shut` too, where an order already paid can still be sent or paid back.
  Everything else of the sites stays refused, `approve` and `resume` first of all. No change to `stage.ts`.
  **What staff may choose** (order 977, S08d): the setting `sites.unpaid.website`, for staff alone, on a plan's preset or a company's: `until_shut` (the default, as above), `keep` (online after access was shut, in the mode `pages`: it is only looked at; whatever is sent is refused in one place, but for a route marked `goesOn`, which only ends or gives back), `until_restricted` (offline from day 14). A company that is closed or deleted, a paused or stopped site and every switch win over it.
  **A company that cancelled** (ruling of 30 December 2026, orders 974 and 976) keeps status `active` and stage `shut` for 90 days; its website is offline from the end of its paid time with every choice. Only where the stage is `shut` and the choice is `keep`, `serve.ts` asks `platform_api.workspace_end(tenant).cancelled` (boolean, never null; track TUI26, platform migration 5990, not in main ac70546eec): true is offline, why `closed`; false leaves the choice in force. Whichever of TWS1 and TUI26 lands second adds it there with its test; the function is not copied.
- **Q45.113 The walking skeleton**: a site made by a procedure, previewed, approved, served, paused, switched off, in `e2e/`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS4 the yes | 10,000 random histories (save, yes, feedback, back, pause, two at once): 0 pages served without a yes for exactly their content | `node tools/kpi/sites.mjs --only KWS4 --gate` |
| KWS5 speed at 5,000 tenants | 10,000 sites, 500 requests a second, 5 % new: p95 at most 50 ms from memory, 250 ms otherwise, 0 errors | `… --only KWS5 --gate` |
| KWS6 off | 0 pages later than 90 s after switching off one tenant, one site, all, measured behind a stand-in of the hosting network's cache that follows `max-age` and `stale-if-error` (`tools/kpi/sites/cache.mjs`) | `… --only KWS6 --gate` |
| KWS7 the app's pages | p95 of `records.list` and the home page at most 1.05 times, with KWS5 running; `apps/client` built without the feature keys this track registered has the same text in every file but the text catalogs as at the merge base, names of files apart, and nothing of `packages/site`; the bytes with the keys and those of the English catalog are told | `… --only KWS7 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until staff switch `sites.core` on. Then an admin can approve and pause a site through the API; the two screens this track owes (*your website*, *address*) are placed by the chain session. Staff can choose in the presets of the admin app what becomes of the website of a company that does not pay.

## Independent review

**Fable, high, once and before the merge** (tenant isolation and permissions; the chain session arranges it; until then it is a row of `autobuild/FABLE_OWED.md`, which S12 writes with the files to read, `health.ts` among them; S12 itself runs on the model of the plan and does not replace it): host to tenant, a name on two surfaces, the triggers behind the yes (insert, update, two at once), who may say yes, the preview token, what a kept answer depends on, what the marks `lockExempt` open to a tenant that is shut, the staff's setting, the role check.

## Frozen clauses changed

Section 3 of `docs/contracts/tenancy.md`: **`domain_request` and `portal_domain_request` change.** Today each refuses with `HOSTNAME_TAKEN` a name the other holds; from 4500 on both also refuse one that `platform.site_domains` holds, and
`site_domain_request` refuses what either of them holds; all three take the same lock on the hostname first. Without it one name could lead to a workspace and to a public site. New lines there: `site_domain_*`, `site_host`, `site_switch`.
The change gets its line in `docs/DECISIONS.md` (clause and reason, the owner's standing consent) and is part of the independent review of S12. Nothing else is expected; if more is needed, the same way.

## Owns

`apps/site/**` and its entries in `.dependency-cruiser.cjs`, `tools/build/functions.mjs` and the deployment check; `packages/server/src/adapters/hosting.ts` (`HostingProject` has `site` since S04); `packages/server/src/sites/**` without `door/` (TWS18), migrations 4500 to 4509 (platform and tenant), `packages/api-contract/src/contract/sites.ts` and `site-domains.ts`, `packages/server/src/procedures/sites.ts` and `site-domains.ts`, the assistant's rows of both, `tools/kpi/sites/kws4.mjs` to `kws7.mjs`. In `custom-domains.ts` only the third surface and the names it reserves.

## Out of scope

Forms, bookings, shop, chat, consent, visits, tests, the automation, staff procedures (TWS12). A deployment or a change of DNS: `docs/HUMAN_TODO.md` 12.TWS1-1 and 12.TWS1-2.

## Decisions taken by default

- `SITES_DOMAIN` missing: no site can be made (`SiteDomainMissingError`, a fault of the settings and not of the person), `apps/site` answers 503 and `/api/health` says why. The local stack sets `sites.localhost:3103`.
- A paused site is a 404: search engines may forget it after weeks. A 503 would keep the address, but also keep the old page visible.
- 60 seconds in the network instead of purging by tag: nothing to go wrong when a site is stopped; an approval shows within a minute.
- 3 sites a tenant (`sites.max`) until staff raise it; the owner's company gets 50.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS1S01 | Platform tables and functions | build | 4500, 4501, a name on one surface only | opus, high | opus, high | Q45.101 |
| TWS1S02 | Tenant tables, the triggers of the yes | build | 4502 to 4508; attack cases, among them `staff_cleared` and leaving `stopped` as `erp_client`, and a purge of a tenant with approvals | opus, high | opus, high | Q45.102, Q45.103 |
| TWS1S03, S03b | Host, switch, limits of the database | build | `host.ts`, `site_switch`, pool and limits, `isOwnSite`, `siteMode` | opus, high | opus, high | Q45.106, Q45.112, Q45.114, Q45.115 |
| TWS1S04 | Domains | build | the third surface | sonnet, medium | opus, high | Q45.105 |
| TWS1S05 | The seams | build | `outcomes.ts`, `visitor.ts` with `visitorNow` and the list `onConsentBack` (its line for outcomes), `consentTakenBack`, the stand-in `fakeVisitors`, and one file `sites/register.ts` that every app and job runner loads (setters and list lines; a test compares the keys in every process), `pick.ts`, `loaders.ts` with their defaults | opus, high | opus, high | Q45.104 |
| TWS1S06 | Pictures | build | `addSiteImage`, serving | sonnet, medium | opus, high | Q45.110 |
| TWS1S07 | The store with the check of `@erp/site` | build | `store.ts`, `preview.ts` | opus, high | opus, high | Q45.103, Q45.104, Q45.109 |
| TWS1S08a1, S08a2, S08a3 | The server of the pages | build | the order, headers, keeping, robots and sitemap, private links, style and script after a release, four widths | opus, high | opus, high | Q45.106 to Q45.110, Q45.116 |
| TWS1S08c | Pictures only of versions that may be shown | build | `shown-pictures.ts`; TWS1-F1 closed | opus, high | opus, high | Q45.110 |
| TWS1S08d | The website of a company that does not pay | build | the staff's setting, `pages`, the payments' question about an address | opus, high | opus, high | Q45.115 |
| TWS1S08b | The app `apps/site` | build | entry, build, health, local stack | opus, high | opus, high | Q45.106, Q45.112 |
| TWS1S09 | Procedures | build | the contract, its permissions, what stays allowed in `restricted`, the assistant's rows, the limit of the yes | opus, high | opus, high | Q45.111, Q45.115 |
| TWS1S10 | The skeleton end to end | integrate | the browser test; seams fixed | opus, high | opus, high | Q45.113 |
| TWS1S11a | Measuring the yes and the "off" | test | KWS4, KWS6 | opus, high | opus, high | KPIs |
| TWS1S11b | Measuring speed | test | KWS5, KWS7 | opus, high | opus, high | KPIs |
| TWS1S12 | Independent review as an attacker, hardening | harden | the list above; each finding repaired with a case; the row for the review on Fable | opus, high | opus, high | Q45.101 to Q45.116 |
| TWS1S13a | Acceptance: the suites, once | test | the readings | sonnet, medium | none: commands only | KPIs |
| TWS1S13b | The documents | accept | `docs/ARCHITECTURE.md` "Websites (track TWS1)", `docs/HOWTO.md` "Add an address to sites", `docs/HUMAN_TODO.md` | sonnet, medium | opus, high | all |

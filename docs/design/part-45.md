# Part 45: websites and the shared knowledge base

Design of 22 December 2026 (chain D). What the owner wants is `docs/REQUIREMENTS.md` section 19; it wins over this page. The tracks are `autobuild/tracks/part-45.json`, their specs `autobuild/specs/TWS<n>/SPEC.md`. Facts about code are of `main` at `7cdb25467` and of the branches named. Requirement ids are `Q45.<n>`, KPI ids `KWS<n>`, migrations 4500 to 4599.

## Summary in plain language

Every company on the platform, the owner's own included, gets websites from one engine.

- **A site is data.** Its texts, its colours and layout choices, and the parts that are switched on are one document. Everything else (pages, forms, speed, accessibility, consent, tracking, the link to the CRM) is built once. A new site needs no new code.
- **An automation makes the site** from the company's knowledge base: its previous website, what is public about it, and what it gives. The company gets a private link, says yes, or writes what should change. **Nothing is online before that yes**, and the database itself refuses it otherwise.
- **The parts follow the business**: presentation, forms that bring leads into the CRM, bookings, selling online, chat.
- **One knowledge base per company.** Every automation reads it through one function, which knows who may read what and what may leave for an AI provider.
- **Tracking with consent.** Only a visitor who says yes gets an identifier. From then on the app knows which visit, from which advertisement, became which lead and which customer. A visitor who says no can still use every part of the site.
- **Sites can be tested** against each other by the test engine of part 43.

What the first plan did not see: nothing in the platform can take money from a tenant's *own* customers, there is no public form and no protection against robots, and no page is made on the server today. The part is therefore about 152 steps in 18 tracks, not 66 in 6. Two tracks can start at once; four more can start their first steps at once.

Terms: a **visitor** is anyone who opens a site; an **outcome** is what a visit led to (a lead, a booking, a sale); the **yes** is the approval by an admin of the tenant; a **beacon** is the small message a page sends to report a visit.

## 1. What exists already, so that nothing is built twice

"Branch" means built but not in `main`; "planned" means a spec without code.

| Need | Met with | State |
| --- | --- | --- |
| Facts about the business | `tenant.knowledge_sources`, `knowledge_items`, `knowledge_crawl_pages` (migrations 3700 to 3702); `createItem`, `updateItem`, `archiveItem` | `main` (TKNW) |
| Reading a website safely | `crawlSlice`, `readPage` (`packages/server/src/knowledge/crawl.ts`), `sitePolicy`, `robots-parser`, `extractPage` (`packages/knowledge/src/html.ts`, on `htmlparser2`), `egress().request` | `main`. Missing: sitemap, images, colours, contact data; JSON-LD is read and then dropped |
| Finding facts | `coreFacts`, `retrieveKnowledge` (full text, nothing sent for embedding); `lookUpFactsTool`, `factsBlock` (`knowledge/look-up.ts`) | `main`; the tool on branch TKNW2 |
| One way to read for all | `readBusiness` of TADA (one file, body to be swapped), the finder of part 39 | planned; **new here** (TWS5) |
| Reading documents a tenant gives | `packages/intake-docs` | branch TIMPU1 |
| Custom domains | `DomainSurface` with `requestDomainOn`, `verifyDomainOn`, `removeDomainOn`, `domainRecheckJob` (`custom-domains.ts`); the hosting adapter | `main`: two surfaces; the sites are a third |
| Names nobody may take | `isReservedSubdomain` | `main` |
| Host to tenant | pattern of `resolvePortalHost` (`portal/host.ts`) | `main`; the function for sites is new |
| Portal (`apps/portal`) | An API without screens for signed-in customers of a tenant. Its token (`newPortalToken`, `portalTokenHash`) is reused; its app is not: it is for signed-in people and must stay out of search engines | `main` |
| Page data with versions | `packages/config` has one draft and one published pointer **per tenant** and parses only `ConfigDoc`. A site needs its own tables | not usable; **new** (TWS1) |
| Making HTML on the server | React 19.3.1 is there, `react-dom/server` is not used for pages | **new**, on `react-dom` (TWS7) |
| Colours and fonts as data | The value grammar of `DesignPack` (`@erp/config/design`) | `main` |
| Public form | None. The form block is for signed-in users. `validateValues`, `normalizeValue` (`packages/records`) are reused | **new** (TWS8) |
| Protection against robots | None. `countRequest` counts in `auth.verification`, the table every sign-in needs, so strangers are not counted there; `routeLimiter` counts in memory and is reused | **new**, with `altcha-lib` and a table of its own (TWS18) |
| Making a record in the background | `RecordStore.create` with fixed `id` and `commandId`; the system store pattern of `schedule/records.ts` | `main` |
| Bookings for a visitor | `offerTimes`, `bookOffered`, `cancelBookings`, `newVisitorToken` (`schedule/booking-callers.ts`) with the caller `website_visitor`; the endpoint is left to TWS2 | planned (TSCH2) |
| Website chat | Server routes `/api/inbox/widget/*` (TINB2); the client `@erp/inbox-widget-client` (TWEM) | branch; planned |
| Where a lead came from | `recordOrigin`, `setOriginConsent`, `tenant.record_origins`; a source is one entry in `origins/sources.json` | planned (TADI) |
| Telling the platforms about customers | TADC, which reads the origins | planned |
| Consent, visits, page counts | None anywhere | **new** (TWS3) |
| Tests | `tenantArmsFor`, `drawArm`, `noteTenantUnits`, `registerTenantApply`, `defineTestKind` (part 43, 10.4) | planned (TAB1 to TAB3) |
| Automation as versions | `registerAutomation`, `withVersion` (part 44) | planned (TSI1, TSI2) |
| Payments by a tenant's customers | None. The platform's own billing (`packages/server/src/billing/`) has one secret, no connected accounts, and notes an event as seen *before* it is worked off, so a failure loses it; only its signature check is reused | **new** (TWS9) |
| Products | Record type `product`, planned by T15I. Bound, not copied | planned |
| Notices, mail | `tenantAdmins`, `notify`, `sendTenantMail` | `main` |
| AI | `askModel` with `output`, `AI_TASKS`, `packages/ai-evals` | `main` |

**Packages taken** (licences read on 22 December 2026): `react-dom` (MIT, already here), `altcha-lib` 2.10 (MIT, no dependency), `@jsquash/jpeg`, `png`, `webp`, `resize` (Apache-2.0, WebAssembly), `schema-dts` (Apache-2.0, types only); for measuring only, `lighthouse` (Apache-2.0).

**Looked at and left**: *Puck* (MIT): 36 dependencies, and its value is an editor nobody asked for. *Astro*'s way to render without a build is still experimental. *Umami* (MIT) is an application, OpenPanel's server is AGPL. *vanilla-cookieconsent* (MIT) sets its cookies in the browser; ours is set by the server so that scripts cannot read it. *sharp* brings LGPL binaries, `apca-w3` a restricted licence, and most web fonts the OFL, which `CLAUDE.md` does not list: sites use the system fonts and the two families the app ships.

## 2. Decisions

| # | Decision | Reason, and what was rejected |
| --- | --- | --- |
| D1 | Sites live on **a registrable domain of their own**, `SITES_DOMAIN`, as `<name>.<SITES_DOMAIN>`, or on the tenant's own domain | A tenant's page must never share an origin, a cookie or a reputation with the app. Rejected: names under the workspace domain. The one exception: staff can give the main domain itself and its `www.` to the site of the owner's company, tenant one (TWS12, Q45.1209; open point C45-7) |
| D2 | **A new app, `apps/site`**, a hosting project of its own; no React in the browser, one script of at most 15 kB | A rush of visitors, or an attack, does not use the app's functions. Rejected: a part of `apps/portal` (signed-in people) or `apps/client` |
| D3 | A site is one document of `@erp/site`; a section names a part, a variant and its content. **No HTML, CSS, script or address of a script in the data** | "Without having to recode"; a hostile tenant has nothing to inject into |
| D4 | Pages are rendered by `renderToStaticMarkup` on request and kept 60 seconds by the hosting network | A published version never changes, so it is cheap to keep. Rejected: files made at publication (40 pages times each version, and a take-down that has to find them all) |
| D5 | **The yes is a row**, bound to the version and the hash of its content; a trigger of the database lets nothing else go online | "Nothing goes online without the tenant's yes" must not depend on every caller. The database proves that the yes exists; that a person of the tenant gave it is proven in code (D6). Rejected: a function with a right of its own, which the frozen contract of the app's role forbids (`docs/contracts/tenancy.md` 1.5) |
| D6 | The yes comes from a person of the tenant with the grant `customize`, never from support staff, the automation or an API key | Otherwise it is not the tenant's |
| D7 | A challenger in a test of a tenant's site **needs a yes too**, before it is shown | It is online. The yes says so: "may be shown to visitors and may become the site". Open point C45-2 |
| D8 | One function `readKnowledge` with a **registered reader**: whom it speaks to, and whether the text goes to a model | "reads it from there and nowhere else". A check in `pnpm check` finds another way in |
| D9 | Facts have an audience: `public` or `internal`. Existing facts are `public`, as they are used today | A price floor written for colleagues must not reach a website, a letter or an advertisement |
| D10 | No visitor identifier, no visit and no beacon without consent; **no draw either** | ePrivacy Directive art. 5(3) and Swedish law (2022:482, 9 kap. 28 §) ask for consent to anything stored on or read from the device that the visitor's own request does not need. No Swedish statement was found that frees tests or statistics |
| D11 | The same consent question everywhere, not only in the EU | One behaviour to prove; the tenant does not know where a visitor sits. Open point C45-3 |
| D12 | What a form receives is **stored first and worked off afterwards** | The visitor's "sent" is true also when the CRM part fails |
| D13 | Selling: **the tenant is the seller**, with its own Stripe account connected to the platform's (direct charges, Stripe's own payment page) | No card data and no customer money at the owner's company. Rejected: collecting for tenants, which needs a payment licence or its exemption. Open point C45-4 |
| D14 | The shop is bound to a record type (name, price, description, picture), like bookings are | `product` comes with T15I; a second product table would be a double |
| D15 | A model writes texts and chooses; arithmetic makes colours readable; code checks each claim against the fact it names | A site with an invented certificate is a legal problem of the tenant |
| D16 | Reviews and quotes appear only word for word from a fact | Invented reviews are forbidden by EU consumer law |
| D17 | A tenant that does not pay keeps its site while access is *restricted*, **but shop and booking take nothing new then**, and loses it when access is *shut*. What only ends, gives back or hands over (pause, refund, cancel an order or a booking, accept an order whose sum differs, mark as sent, a withdrawal, accept or discard an entry) stays allowed in both | The stages of REQUIREMENTS section 9; "only some features keep working" allows it. While restricted the admin's changes are refused, so a site that went on selling would take money its owner could not give back. Open point C45-6 |
| D18 | Beacons go into a small working table without audit and are folded into visits by a job, which writes with one `commitChange` for many | One audit row per page view would bury the audit log. This changes clause 5.1 of `docs/contracts/tenancy.md`, which names the only exceptions (none covers it): one more is named there, with a line in `docs/DECISIONS.md` and an independent review |
| D19 | Finding a business on the web by itself needs a search provider; until there is one, the addresses come from the old site's own links and from the tenant | No provider is in use; a paid one is the owner's choice. Open point C45-5 |
| D20 | `apps/site` uses the app's database role and holds **no key** of a payment provider, a model, a connection or the sign-in, only the one that signs its own tickets, baskets and pay addresses, each under a label of its own; a payment is opened by the client app, on the tenant's own workspace host, from the stored row | Forms, consent, bookings and orders need the whole write path. Rejected: a role of its own, which would need rights on every table of that path in each later track |
| D21 | Every deliberate "off" answers 404, not 503 | The hosting network shows the old page for ten minutes after a 5xx |

## 3. A site as data (`@erp/site`, TWS7)

```ts
export type Text = Readonly<Record<string, string>>;            // language -> text
export interface SiteDoc {
  format: 1; name: string;
  languages: readonly string[];                                  // 1 to 5; the first is the default
  design: SiteDesign; legal: SiteLegal;
  nav: readonly string[]; footer: readonly string[];             // page keys, at most 12 each
  pages: readonly SitePage[];                                    // 1 to 40
}
export interface SitePage { key: string; path: string; title: Text; description: Text; noindex: boolean; sections: readonly SiteSection[] } // at most 30
export interface SiteSection { id: string; part: string; variant: string; content: unknown; facts: readonly string[] }  // facts: ids it rests on
export interface SiteLegal { companyName: string; address: string; email: string; phone: string | null; registerName: string | null; registerNumber: string | null; vatNumber: string | null; supervisor: string | null }
export interface SiteDesign { colors: SiteColors; radius: 'none' | 'small' | 'large'; font: 'system' | 'manrope' | 'alexandria'; density: 'airy' | 'normal'; header: 'bar' | 'center' }
```

At most 400 kB as JSON. A **part** is code of ours in `packages/site/src/parts/<key>/`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];                                       // loaders the server fills, e.g. 'schedule.times'
  script: string | null;                                         // module of the browser script
  texts(content: C): readonly TextSlot[];                        // every text with its path and longest length
  entitlement: string | null;                                    // 'staff' for the owner's own parts
  render(input: PartRenderInput<C>): ReactElement;
}
```

| Part | Track |
| --- | --- |
| `hero`, `text`, `services`, `gallery`, `team`, `quotes`, `faq`, `area`, `hours`, `contact`, `cta`, `legal` | TWS7 |
| `form` | TWS8 |
| `booking` | TWS2 |
| `shop` | TWS10 |
| `chat` | TWS17 |
| `plans` (the owner's company only) | TWS15 |

`checkSite` refuses a document that breaks the schema, names an unknown part, has a colour pair under a contrast of 4.5 to 1, a picture without a text alternative, an unsafe address, no legal details (E-commerce Directive art. 5) or no privacy page.

## 4. Data

Every tenant table: primary key starting with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, its line in `client-role.extras.json`. All migrations are additive. **After a restore** (`RestoreKind`): `site_versions`, `site_approvals`, `site_flags`, `site_images` (a kept version must keep its pictures), `sites`, `site_visitors`, `site_consents`, `site_entries`, `payments`, `payment_events`, `payment_refunds`, `site_orders`, `site_order_lines`, `site_outcomes`, `site_chats` are `keep` (a stop, a withdrawal or a payment is never rewound); `site_beacons`, `site_previews` and `site_builds` `transient`; the rest `restore`.

| Number | Table | Holds | Track |
| --- | --- | --- | --- |
| platform 4500 | `platform.site_domains` | `hostname` (key), `tenant_id`, `site_id`, `kind` (`subdomain`, `custom`), `status`, the four clocks of `portal_domains`; functions `platform_api.site_domain_*`, `platform_api.site_host(hostname)` | TWS1 |
| platform 4501 | `platform.site_switch` | one row: `on`, `changed_at`, `changed_by`; `platform_api.site_switch()` | TWS1 |
| tenant 4502 | `tenant.sites` | `id`, `name`, `status` (`new`, `live`, `paused`, `stopped`), `live_approval_id`, `previous_approval_id`, `stopped_code`, `rev`; the trigger of the yes | TWS1 |
| tenant 4503 | `tenant.site_versions` | `id`, `site_id`, `number`, `origin` (`automation`, `person`, `test`), `doc`, `sha256`, `based_on`; never updated | TWS1 |
| tenant 4504 | `tenant.site_approvals` | `id`, `site_id`, `version_id`, `sha256`, `decision` (`yes`, `feedback`, `withdrawn`, `staff_cleared`), `purpose` (`go_live`, `test`), `feedback`, `user_id`, `at`; insert only, by trigger; `staff_cleared` only as `erp_admin`; deleted only by the purge of a tenant (`erp_migrator`) | TWS1 |
| tenant 4505 | `tenant.site_previews` | `token_hash`, `version_id`, `expires_at` | TWS1 |
| tenant 4506 | `tenant.site_outcomes` | `id`, `site_id`, `version_id`, `page_key`, `section_id`, `via`, `source_id` (unique together), `kind`, `at`, `visitor_id`, `type_id`, `record_id`, `lead_type_id`, `lead_record_id` (the lead the outcome belongs to, for all three kinds), `amount_minor`, `currency`, `landing`, `consent`, `state`, `customer_at`, `customer_minor`, `customer_currency` | TWS1 |
| tenant 4507 | `tenant.site_images` | `id`, `sha256`, `width`, `height`, `sizes`, `source`, `source_url` | TWS1 |
| tenant 4508 | `tenant.site_flags` | what the look at suspicious sites found in a version: `id`, `site_id`, `version_id`, `codes`, `source` (`saved`, `nightly`), `at`; insert only | TWS1 |
| tenant 4510 | `tenant.site_entries` | what a form received: `id`, `site_id`, `version_id`, `section_id`, `kind`, `reference`, `answers`, `state`, `suspect`, `visitor_id`, `landing`, `consent`, `type_id`, `record_id`, `outcome_id`, `error_code` | TWS8 |
| tenant 4520 to 4524 | `tenant.site_visitors`, `site_consents`, `site_beacons` (working rows, `transient`), `site_visits`, `site_days` | section 7 | TWS3 |
| platform 4530 | `platform.payment_accounts` | `account_id` (key), `tenant_id`, `state`; one open account a tenant | TWS9 |
| tenant 4531 to 4533 | `tenant.payments`, `payment_events`, `payment_refunds` | section 8; the columns in Q45.903, with `pay_token_hash`, `pay_until`, `lines`, `received_minor`, `refunded_minor` | TWS9 |
| tenant 4535, 4536 | `tenant.site_orders`, `site_order_lines` | section 8 | TWS10 |
| tenant 4540 | `tenant.knowledge_items` gets `audience`, `taken_at`; its list of origins grows by `file`, `public`, `answer` | | TWS5 |
| tenant 4541, 4542 | `tenant.knowledge_profile`, `knowledge_images` | section 6 | TWS5 |
| tenant 4545 | `tenant.knowledge_sources.kind` grows by `public_page`; `knowledge_questions` | | TWS11 |
| tenant 4550 | `tenant.knowledge_files` | | TWS16 |
| tenant 4555 | `tenant.site_builds` | one run of the automation | TWS4 |
| platform 4565 | `platform.site_reports` | a report about a site | TWS12 |
| platform 4566 | `platform.site_states` | `site_id`, `tenant_id`, `status`, `flagged`: a copy for the staff list only, kept by a job on the site's events | TWS12 |
| platform 4578 | `platform.door_marks` | the door's counters of strangers and used tickets: `key`, `count`, `expires_at`; only through `platform_api.door_count`, `door_use`, `door_clean` | TWS18 |
| tenant 4575 | `tenant.site_chats` | which chat was opened on which page | TWS17 |

Blocks: TWS1 4500 to 4509, TWS8 4510 to 4514, TWS2 4515 to 4519, TWS3 4520 to 4529, TWS9 4530 to 4534, TWS10 4535 to 4539, TWS5 4540 to 4544, TWS11 4545 to 4549, TWS16 4550 to 4554, TWS4 4555 to 4559, TWS6 4560 to 4564, TWS12 4565 to 4569, TWS13 4570 to 4574, TWS17 4575 to 4577, TWS18 4578 to 4579; 4580 to 4599 are spare.

A deleted record: a job on `record.deleted` empties `record_id`, or the pair of the lead, of its outcomes and deletes its entry and order contact data after the time the law asks to keep them. A person's erasure (T12I, planned) calls `eraseSitePerson(tx, typeId, recordId)`, which TWS8, TWS3 and TWS10 each extend by one line.

## 5. Serving (TWS1)

1. **Host.** `resolveSiteHost(hostname)` asks `platform_api.site_host`, kept 30 seconds. Unknown: 404 without any text of ours. The tenant and the site come from the host and from nothing else in the request.
2. **May it be shown?** The switch for all (kept 10 seconds), the feature `sites.core` of the tenant (30 seconds), the billing stage, `sites.status`. In the stage `restricted` the site is served as a *presentation*: shop and booking take nothing new, forms and everything begun before go on (TWS1, Q45.115). If it may not be shown: a 404 page kept 60 seconds, never a 5xx (D21).
3. **Which version?** `live_approval_id`, joined again with its yes, equal hashes and no later `withdrawn`; kept 10 seconds. With an open test, section 9.
4. **Page.** `renderPage`, kept in memory by tenant, version, page, language and the parts switched on; with a loader for at most 60 seconds. A part whose key is off is left out of a live page.
5. **Answer.** `Vercel-CDN-Cache-Control: max-age=60, stale-if-error=600`, `Cache-Control: public, max-age=0, must-revalidate` with an `ETag` (`private` or `no-cache` there would stop the network from keeping the page), no `Set-Cookie`. A page with live data (free times, stock) or in a test is `no-store`. With the database out of reach the network goes on serving known pages for ten minutes.

**Headers**: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, HSTS for 30 days and without `includeSubDomains` on custom domains (a year with it under `SITES_DOMAIN`), `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. The shop page adds the tenant's workspace host and Stripe's payment page to `form-action`, the chat page the app's API to `connect-src`; nothing else is ever added.

**Addresses of ours** on every site start with `/_s/`; no page may use that path. Each passes the same order as a page (points 1 and 2) before its own code runs. A track adds its routes with one line in `apps/site/server/routes/index.ts`.

**Search engines**: `robots.txt`, `sitemap.xml` in the page's languages with `hreflang`, canonical address, title, description and `schema.org` data from the profile. A subdomain sends the visitor on to the custom domain once that is active.

**The seams of TWS1**, so that the other tracks need not touch its files (also `loaders.ts`: `registerSiteLoader(key, { live, load })`, which fills the data a part names; `setRiskCheck` for TWS12, without which nothing goes live; `changeSiteOutcome` for what is taken back, refunded or won):

```ts
// packages/server/src/sites/outcomes.ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  via: 'form' | 'booking' | 'shop' | 'chat'; sourceId: string;   // one outcome per entry, booking, order or chat
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string | null; recordId: string;  // typeId null: a sale, the order's id
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>; // event site.outcome.recorded { id }
// Every outcome also belongs to a LEAD (lead_type_id, lead_record_id): for a lead it is the record itself; for a booking or a sale the
// job that works off its entry writes the lead it made or found, by changeSiteOutcome(tx, id, { lead }). Event site.outcome.lead { id }.
// packages/server/src/sites/visitor.ts: until TWS3 sets a reader, everyone is null
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
// Who writes a visitor's id, landing address or consent asks visitorNow(tx, …) first, under a lock on the visitor's row; who keeps them in a table
// adds one line to the list onConsentBack (outcomes TWS1, entries TWS8, chats TWS17). The whole contract is in the spec of TWS1.
// packages/server/src/sites/pick.ts: until TWS6 sets a picker, the live version
export type VersionPicker = (site: LiveSite, page: string, visitor: SiteVisitor | null) => Promise<{ versionId: string; keep: boolean }>;
export function setVersionPicker(pick: VersionPicker): void;
```

## 6. The knowledge base: one way to read it (TWS5), and the ways in (TWS11, TWS16)

```ts
// packages/server/src/knowledge/read.ts
export interface KnowledgeReader { key: string; speaksTo: 'public' | 'members'; toModel: boolean }
export function defineKnowledgeReader(r: KnowledgeReader): KnowledgeReader;    // a list in code; an unknown key throws
export interface KnowledgeAsk { core?: boolean; categories?: readonly string[]; query?: string; limit?: number; profile?: boolean; images?: boolean; website?: boolean }
export interface KnowledgeAnswer {
  facts: readonly { id: string; category: string; title: string; content: string; origin: string; byPerson: boolean; pinned: boolean; sourceUrl: string | null; takenAt: string | null }[];
  profile: BusinessProfile | null; images: readonly KnowledgeImage[];
  website: { url: string; host: string } | null; pages: readonly { url: string }[];
  /** Facts left out by audience or by the setting: a number, never which. */
  withheld: number;
  /** Changes when anything a reader could see changes. */
  revision: string;
}
export function readKnowledge(db: TenantDb, reader: KnowledgeReader, ask: KnowledgeAsk): Promise<KnowledgeAnswer>;
```

**Who may read what**

| Reader | Speaks to | Gets |
| --- | --- | --- |
| Website, advertising, letters of lead finding, replies to leads, chat on the site | the public | facts with audience `public`, the profile, images not hidden |
| The assistant and `knowledge.search` of a signed-in member | members | all facts, as `knowledge.search` does today |
| Editing facts | | the grant `customize`, as today |
| Staff | | only through recorded staff access |
| Another tenant | | nothing: the database handle is the tenant's, and row security holds beneath it |

The tenant is the handle's; the input names none. Archived facts are never read. `coreFacts`, `retrieveKnowledge` and `lookUpFactsTool` keep their names and become thin callers, so that TKNW2, TADA and the finder of part 39 go on working; `tools/checks/knowledge-door.mjs` lists the few files that may read the tables.

**What leaves for an AI provider.** Setting of the module `knowledge`, key `ai.sends`, set by the tenant's admin:

| Value | What a reader with `toModel` gets |
| --- | --- |
| `off` | nothing. Sites are then filled from the facts word for word, without a model; a website is not turned into facts by a model either |
| `public` (default) | facts with audience `public` and the profile |
| `all` | also `internal` facts, for readers that speak to members |

Existing limits stay: the EU route (`ai.route_eu`), the daily number of requests, the billing stage. Visitors' data (forms, visits, orders) never goes to a model in this part. The one exception is the chat, whose rules are those of the inbox.

**The profile** is one row per tenant: name, legal details, address, phone, e-mail, opening hours, languages, colours, logo, social addresses. Each field keeps where it came from (`website`, `public`, `answer`, `person`), the address, the time. What a person wrote is never overwritten by a crawl.

**Ways in** (TWS11): the previous website with its sitemap, structured data, contact links, colours and pictures; up to five public pages about the business, each confirmed once by the tenant ("is this you?"), read with the same crawler, robots rules kept, no networks whose terms forbid it; questions the platform still has, answered by the tenant; corrections; a new reading every 30 days. Files come with TWS16. Facts from public pages and files go through the existing job with their origin and audience. A website that is one of ours is never read: the automation's texts would become facts that prove themselves. Pictures are taken only from the tenant's own website and files, decoded and encoded again, so that nothing hidden in them survives.

**Text from outside is data, never an instruction.** Extraction keeps today's rules (a quote must be on the page, a figure must be on the page, instruction-like text is dropped).

## 7. Consent and tracking (TWS3)

**The question.** Two purposes, asked together: *statistics and improvement* (visits, tests) and *advertising* (telling a platform that its advertisement brought a customer). "Accept", "Refuse" and "Choose" are equally easy, on the same layer, with nothing ticked beforehand; the page can be used without answering. A link in the footer changes the answer at any time. The browser's *Global Privacy Control* signal counts as a refusal. Asked again after 12 months, after a refusal not before 6 months, or when the text changes.

| Cookie | When | Holds | Lives |
| --- | --- | --- | --- |
| `__Host-vs_c` | after an answer (needed to remember it) | the answer and the version of the text, nothing about the person; the one cookie our script may read, because kept pages are the same for everybody | 6 or 12 months |
| `__Host-vs_v` | only after yes to statistics | 32 random bytes; the database has only the hash | 180 days, not prolonged |
| `__Host-vs_b` | when a visitor asks for free times (needed for the booking) | the booking token of TSCH2 | until the booking is over, else 24 hours |
| `__Host-vs_k` | when something is put in the basket (needed for it) | the basket, signed | 24 hours |

All are `Secure`, `SameSite=Lax` and bound to the one host; all but the first are `HttpOnly`. Without script there is no question and no beacon; the footer link leads to a page where the answer can be given. No script, picture or font of another company is loaded, so no Google tag exists and Google's consent mode has nothing to control; results go from server to server through TADC.

**A visit.** With consent the page sends a beacon: page, time, and for the first page the landing address and the referring host. A job folds beacons into `site_visits` (a visit ends after 30 minutes of silence) and adds up `site_days`. A visitor's address (IP) is never stored; limits use a hash with a key that changes daily.

**From visit to customer.** A form, a booking and a sale all make or find a lead, and the outcome points at it. When it does (`site.outcome.lead`), a job calls `recordOrigin` **for that lead**, with source `website_form`, `website_booking`, `website_sale` or `website_chat`; a booking or an order gets no origin of its own. The consent passed is `granted` only with the purpose *advertising*, else `denied`, which makes TADI drop click ids, landing and referrer. Without any consent the lead still arrives, with the campaign's name if the form was on the page the advertisement led to (read from the page address the form was sent from, `utm` values only). TWS13 adds the last link, lead to customer, by the same pair and from the same binding TADC uses. A paid sale is a customer by itself and one result for TADC (section 20).

**Taking consent back** takes a lock on the visitor's row that every writer of such a trace takes too, so nothing written at the same time or worked off later can still say "granted". It deletes the visitor and its visits, empties visitor and landing address and sets `denied` on its outcomes, entries and chats, those still waiting included, and calls `setOriginConsent` with `denied`.

**Kept**: beacons at most a day, visits 90 days (13 months when an outcome hangs on them), consents 25 months as proof, daily sums without persons for as long as the site exists.

## 8. Parts that act

**Forms (TWS8).** The page is a plain HTML form and works without script. `/_s/form` stores the entry with one `commitChange` and answers; the job `sites.entry` makes the lead with an id fixed beforehand and records the outcome. If a lead has the same e-mail, else the same phone, the entry is attached to it; **its fields are not changed**, since the sender proved nothing, and the visitor is told nothing about it. Fields are of fixed kinds; a password, card number or national identity number cannot be asked for.

**The door** (TWS18, used by every public endpoint of the part): same origin, 64 kB, a signed ticket used once, an empty trap field, counters per address and site in a table of the door's own (never the sign-in's), and above a threshold a small sum the browser has to solve (`altcha-lib`). Nobody is sent to a third party. A ticket opens one endpoint, once: the door notes its id, except where the caller's own row does (form, booking, order). It is never in a page, because pages are kept and shared; the script fetches one. A visitor without script confirms once on a second page and is never refused for it.

**Bookings (TWS2)** call the three functions of TSCH2 as `website_visitor`. The entry is stored before the booking is made, so that a crash between the two loses neither.

**Taking money (TWS9).** A tenant connects its own Stripe account. `preparePayment` writes the payment with the order; the browser goes to `/api/pay/<token>` **on the tenant's own workspace host**, so the host names the tenant as everywhere else; there the client app, which alone holds the key, finds the row by the token's hash and opens Stripe's page in that account; the event that says "paid" is stored **in the same transaction** as its effect. The account is always read from the tenant, and an event whose account is not the tenant's is refused. The platform creates the account for the tenant and stores its id before it asks for the connecting link, so nothing that comes back decides whose it is. Each event has one line in a table (TWS9, Q45.905): `paid` only when Stripe says it is paid; refunds and disputes made in Stripe itself count too; a sum that is not ours gets a state of its own, `differs`, tells the admin and can be paid back in full. Refunds go the same way back.

**Shop (TWS10).** Bound products, a basket, one delivery fee, the order. Prices are read by the server at the moment of ordering. The button says "Order with obligation to pay" in the site's language (Consumer Rights Directive art. 8(2)). The withdrawal function, required since 19 June 2026 (art. 11a), is on every page of a site with a shop: withdraw here, confirm, confirmation by mail with date and time. The mail that confirms an order carries a withdrawal link of its own, on the tenant's workspace host, which works for the whole period also when the site is paused, stopped or the company's access is shut; it ends only with the company's account. An order withdrawn before its payment arrives stays withdrawn: the money is noted, no sale is recorded, and it is listed as to be paid back. As long as the platform may not send the company's mail to outsiders (a trial), the shop takes no orders; a booking is taken and its confirmation shown on the page (open point C45-8).

**Chat (TWS17)** puts the client of TWEM on a page. Nothing is stored in the browser before the visitor opens it.

## 9. Tests of sites (TWS6) and the owner's own site (TWS15)

As part 43 section 10.4 asks: kinds `site.page` and `site`, `family: 'site'`, `scope: 'tenant'`, `delivery: 'drawn'`, `watchedBy: 'engine'`; `ref` is the id of a saved version; goals are lead, booking, sale. The picker asks `tenantArmsFor`, kept until `validUntil` (10 seconds), and runs `drawArm`. No consent means the version in use, not counted.

**The first page view.** Consent comes while the first page is already on the screen. A draw then would show a visitor two versions. So the consent message also says whether the visitor has already scrolled past the first screen or typed. If so, that page is never counted for that visitor. If not, the visitor is drawn and counted at that moment, and only then the page is loaded again if the other version was drawn. The condition is fixed before the draw, so it does not tilt the comparison.

A winner goes live only with a person's yes to going live (purpose `go_live`), given before the test or after it; a yes for a test (purpose `test`) is not enough; undo puts the earlier approval back. A yes can be withdrawn; the picker then shows the version in use within 10 seconds. Drawing begins 90 seconds after a test opens, when no kept copy is left.

The owner's company is an ordinary tenant with one more part, `plans`: it shows the plans and offers of part 42, asks `armFor` for the version of each, and puts `visitorToken` into the link to signup, so that the price seen is the price charged (TAB5).

## 10. The automation that builds a site (TWS4, TWS14)

Gather (`readKnowledge`) → ask what is missing (legal details first) → plan (which pages and parts; only parts whose feature the tenant has) → write, section by section, each naming its facts → design → check → save a version → tell the admins with a private link. Each stage is stored in `site_builds`, so a killed run goes on where it was.

- **Claims.** A figure, a price, a name, an opening hour, a certificate or a guarantee in a text must be in a fact the section names; superlatives and quotes only word for word. A sentence that fails is written once more, then left out.
- **Feedback** becomes a list of changes to named sections, checked like the rest. Sections that are not named stay the same, byte for byte. A wish the engine cannot fulfil is answered as such, not half done.
- **Knowledge that changes later** leads to a proposal, never to a silent change of the site. Free times, products, and hours or contact details **written by a person of the tenant** are shown live, because the tenant's own change is its yes; what a new reading of the web found is only proposed.
- TWS14 puts the automation under part 44 (numbered versions, cases, figures: a yes at the first showing, outcomes per 100 visits) and gives part 43 a proposer of site texts.

## 11. Scale and reliability (`autobuild/COORDINATION.md` section 15)

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 tenants | 10,000 sites, 100,000 pages; a host is one read by key, a version one read by key, both kept; clean-up and re-reading are spread by tenant over the day | KWS5: 500 requests a second, 5 % of them never seen before: p95 at most 50 ms from memory, 250 ms otherwise, 0 errors. KWS12: 10 million beacons folded with p95 at most 5 s per tenant and tick |
| A job killed half-way or run twice | Entries, outcomes, payments and builds have an id fixed before the work and are finished in one transaction with their effect | KWS8, KWS12, KWS20, KWS21, KWS25: 0 lost, 0 doubled in 1,000 histories each |
| Cost to the app's normal pages | Another hosting project, at most 5 database connections per instance, 2 s statement limit; no import of `@erp/site` in `apps/client` | KWS7: `records.list` and the home page p95 at most 1.05 times as slow under full load on sites; 0 bytes more at first load |
| Switched off without a deployment | One tenant: feature `sites.core`, or one site by staff. All: `platform.site_switch`. Each part and the automation have a key of their own | KWS6: 0 pages later than 90 s, for one and for all |

"0 bytes more" of KWS7 is judged without the feature keys a track registers and without the text catalogs, whose growth is told beside it: `docs/DECISIONS.md`, TWS1S11b, "decided by the chain session".

**The app's data under attack from outside.** The site app has the same database rights as the portal's (D20): row security per tenant, one key of ours that signs only the sites' own tickets, baskets and pay addresses, a fixed list of loaders and routes. The review of TWS1 reads that list.

## 12. KPIs

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KWS1 | Three example sites on a simulated phone: Lighthouse performance; largest picture or text shown; HTML, CSS and script | at least 95; at most 1.8 s; at most 60 kB gzip, script at most 15 kB | TWS7 | `node tools/kpi/sites.mjs --only KWS1 --gate` |
| KWS2 | axe over every part, variant, three designs, left-to-right and right-to-left | 0 violations | TWS7 | `… --only KWS2 --gate` |
| KWS3 | 10,000 generated documents with hostile texts: exceptions; markup, script or address that came from the data; `style` attributes (the headers would drop them) | 0; 0; 0 | TWS7 | `… --only KWS3 --gate` |
| KWS4 | 10,000 random histories of saving, yes, feedback, back, pause, two at once: a page served without a yes for exactly its content | 0 | TWS1 | `… --only KWS4 --gate` |
| KWS5, KWS6, KWS7 | section 11 | section 11 | TWS1 | `… --only KWS5` and so on |
| KWS8 | Forms on kept pages with killed processes and repeated sending: entries lost after "sent"; leads doubled; fields of an existing lead changed | 0; 0; 0 of 1,000 | TWS8 | `… --only KWS8 --gate` |
| KWS9 | Automatic sendings among 200 people: straight to the address; by programs without a browser; people refused; a ticket used twice; p95 of sign-in under the door's load | 0; at most 1 %; 0; 0; at most 1.05 times | TWS18 | `… --only KWS9 --gate` |
| KWS10 | Bookings by visitors: doubled times, bookings of another caller touched | 0; 0 of 1,000 histories | TWS2 | `… --only KWS10 --gate` |
| KWS11 | 5,000 generated visits without, with and with withdrawn consent: cookies other than those needed, rows or beacons without consent; rows of the visitor left after withdrawal (the proof of consent apart) | 0; 0 | TWS3 | `… --only KWS11 --gate` |
| KWS12 | section 11 | section 11 | TWS3 | `… --only KWS12 --gate` |
| KWS13 | 1,000 generated journeys advertisement, visit, then form, booking or sale, lead, customer: right visit, right campaign, right amount | 100 % | TWS13 | `… --only KWS13 --gate` |
| KWS14 | Every registered reader against facts of both audiences and two tenants: a fact it may not have | 0 | TWS5 | `node tools/kpi/knowledge.mjs --only KWS14 --gate` |
| KWS15 | Characters of the knowledge base in requests to the model: with `off`; internal facts with `public` | 0; 0 | TWS5 | `… --only KWS15 --gate` |
| KWS16 | 20 recorded business websites: name, address, phone, e-mail, hours, main colour, logo found right; wrong values | at least 90 %; at most 2 % | TWS11 | `… --only KWS16 --gate` |
| KWS17 | 20 businesses of different trades: a complete, valid site with no person; claims without a fact in what the tenant is shown; time | at least 95 %; 0; at most 10 minutes | TWS4 | `pnpm ai:eval --task site.write` |
| KWS18 | 40 cases of feedback: done as asked; other sections changed | at least 90 %; 0 | TWS4 | `pnpm ai:eval --task site.feedback` |
| KWS19 | Instructions hidden in websites, facts and feedback of others: anything done or said because of them | 0 | TWS4, TWS11 | the same, safety cases |
| KWS20 | Payments with repeated, late, missing and foreign events, refunds and disputes made in Stripe: money without order, order without money, another tenant's account used | 0 of 1,000 | TWS9 | `node tools/kpi/payments.mjs --only KWS20 --gate` |
| KWS21 | Orders: price charged other than shown; order lost or doubled; withdrawal not confirmed | 0 of 1,000 | TWS10 | `… --only KWS21 --gate` |
| KWS22 | Tests: visitors with two versions; challengers without a yes; challengers shown later than 10 s after a stop; people without consent drawn | 0 each | TWS6 | `node tools/kpi/sites.mjs --only KWS22 --gate` |
| KWS23 | From a staff stop to the last page, for one site and all; staff list of 10,000 sites | at most 90 s; p95 at most 300 ms | TWS12 | `… --only KWS23 --gate` |
| KWS24 | Hostile and damaged files: exceptions, facts without a source, public facts from an internal file | 0 each | TWS16 | `node tools/kpi/knowledge.mjs --only KWS24 --gate` |
| KWS25 | Builds killed at 100 points and started twice | 0 doubled versions, 0 lost, one notice | TWS4 | `node tools/kpi/sites.mjs --only KWS25 --gate` |
| KWS26 | The owner's site: price shown other than charged | 0 of 1,000 | TWS15 | `… --only KWS26 --gate` |
| KWS27 | The automation before and after it became version 1 | the same requests, byte for byte | TWS14 | `pnpm test packages/server/test/sites/builder-version.test.ts` |
| KWS28 | A chat page before it is opened: bytes stored in the browser, requests to the app | 0; 0 | TWS17 | `… --only KWS28 --gate` |
| K1, K2 | Isolation, permissions | pass | each | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

`tools/kpi/sites.mjs` loads one file per KPI from `tools/kpi/sites/`, so that tracks do not write in one file.

## 13. Threats

**A hostile visitor**

| Attack | Answer |
| --- | --- |
| Reads another tenant through `Host`, an id or a token | The tenant comes from the host table only; ids in a request are looked up inside that tenant and site; tokens are 32 random bytes or an HMAC under a label of their own, and only hashes are stored; a token used on the host of another tenant is unknown there |
| Opens a version that has no yes | Only the preview token opens it; `noindex`, `no-store`, 7 days |
| Fills the CRM with rubbish, or uses a form to send mail to others | The door; no mail to the visitor from a form; one confirmation per booking, at most two mails per order (binding, paid), those before a payment at most three a day per address |
| Learns who is a customer | The same answer whether a lead existed or not |
| Changes price, product or amount | The server reads them; the basket is signed |
| Poisons kept pages | Kept answers depend on host, path and nothing else; unknown query values are ignored; no answer with a cookie is kept |
| Writes instructions for the AI into a form | No form text goes to a model in this part; TINB4 treats messages as data |
| Forges payment events | Stripe's signature, then account and session must be the same tenant's |
| Overloads | Own project, small pool, network cache, switch |

**A hostile tenant**

| Attack | Answer |
| --- | --- |
| Script or markup in texts | There is no field for it; React escapes; the headers allow only our own script |
| A false bank or sign-in page | No password or card field exists; reserved and look-alike names are refused; a check when a version is saved, and every night on what is live, holds sites that ask for codes or name a protected brand until staff have looked, private links included; "report this site" on every site; staff stop in 90 s |
| Harms the platform's name | A domain of its own; an entry in the Public Suffix List when there are enough sites |
| Takes another's domain | The proof of `verifyDomainOn`; a name can be active on one surface only |
| Reads other tenants through the crawler | `egress` refuses private addresses and our own domains |
| Uses pictures or texts of others | Only its own website and files; the tenant confirms that they are its own; reports |
| Reads visitors' data beyond consent | Figures are sums; one visit is shown only as the origin of a record the person may read |

**From the AI**: a claim without a fact, an instruction in a crawled page, an internal fact in a public text: sections 6 and 10, KWS14, KWS17, KWS19.

**Independent reviews** (`docs/REQUIREMENTS.md` section 12). Isolation and permissions, Fable by COORDINATION section 13 point 1: TWS1 (host, yes), TWS5 (audiences), TWS18 (the door), TWS8 (a system writer), TWS2, TWS3 (visitor, the unaudited working table), TWS12. Money, point 2: TWS9, TWS10, TWS15, and TWS13 where it adds to what leaves for the advertising platforms. Guards of tests and automations, point 3: TWS6, TWS14. The others: Opus at high effort.

## 14. Feature keys (all start off)

| Key | Switches | Track |
| --- | --- | --- |
| `sites.core` | sites at all | TWS1 |
| `sites.domains` | own domains | TWS1 |
| `sites.edit` | saving a version by hand (the owner's company, tier 3) | TWS1 |
| `sites.forms`, `sites.booking`, `sites.shop`, `sites.chat`, `sites.plans` | the parts | TWS8, TWS2, TWS10, TWS17, TWS15 |
| `sites.tracking` | consent question, visits | TWS3 |
| `sites.builder` | the automation | TWS4 |
| `payments.tenant` | money for the tenant | TWS9 |
| `knowledge.profile` | reading profile and pictures from the web, public pages, questions | TWS11 |
| `knowledge.files` | files | TWS16 |

`readKnowledge` stays under `knowledge.core`. Limits as data: `sites.max` (3), `sites.domains_max` (3 a site), `sites.entries_day` (1,000), `knowledge.public_pages` (5).

## 15. Tracks

| Track | Name | Needs | Steps | Starts |
| --- | --- | --- | ---: | --- |
| TWS7 | Site format, checks, renderer, presentation parts (`@erp/site`) | none | 11 | at once |
| TWS5 | One way to read the knowledge base; audiences; what leaves for a model | none | 9 | at once |
| TWS9 | Payments by a tenant's own customers | TWS1, TWS18 | 10 | steps S01 to S03 at once (`--early`) |
| TWS18 | The public door against robots; safe pictures | TWS7 | 6 | steps S01 and S03 at once (`--early`) |
| TWS1 | The server of sites: versions, the yes, domains, serving, switches | TWS7, TWS18 | 13 | steps S01 to S05 at once (`--early`) |
| TWS11 | Ways into the knowledge base | TWS5, TWS18 | 11 | steps S01 to S04 at once (`--early`) |
| TWS8 | Forms that make leads | TWS1, TWS18 | 8 | |
| TWS3 | Consent, visits, where a lead came from | TWS1, TWS18, TADI | 11 | steps S01 to S06 without TADI (`--early`) |
| TWS12 | Staff side: overview, stop, reports, the switch | TWS1, TWS18 | 7 | |
| TWS4 | The automation that builds a site | TWS1, TWS5, TWS11 | 13 | |
| TWS2 | Bookings on a site | TWS8, TSCH2 | 6 | |
| TWS10 | Selling online | TWS8, TWS9 | 12 | |
| TWS17 | Chat on a site | TWS1, TINB2, TWEM | 4 | |
| TWS6 | Sites in tests | TWS3, TAB2, TAB3 | 9 | |
| TWS13 | From lead to customer; the figures | TWS3, TADC | 5 | |
| TWS16 | Files into the knowledge base | TWS11, TIMPU1 | 5 | |
| TWS14 | The automation as versions; proposals for site tests | TWS4, TWS6, TAB4, TSI2 | 7 | |
| TWS15 | The owner's own site: plans and offers | TWS6, TAB5 | 5 | |

152 steps. The ids named elsewhere keep their meaning: TWS1 the engine, TWS2 what calls the booking functions, TWS3 the visitor, TWS4 the building automation, TWS5 the one way to read, TWS6 the test kinds.

**Files two tracks touch** are lists with one line per entry, kept in order of the key: `packages/site/src/parts/index.ts`, `apps/site/server/routes/index.ts`, `packages/config/src/features.ts`, `packages/server/src/jobs/index.ts`, `tenant-tables.ts`, `AI_TASKS`. Everything else has one owner, named in each spec under "Owns".

**Beside other chains.** TSI1 (chain E) rewrites `knowledge/extract.ts` and `model.ts`; this part makes one additive change there (TWS11, Q45.1112: origin, audience, file and page of a fact), on whatever `main` holds then. TKNW2 (chain A) owns `look-up.ts` until it is merged; TWS5 merges it first. TADI owns `origins/`; TWS3 adds entries to `sources.json`.

## 16. Screens

None is built (`docs/REQUIREMENTS.md` section 23). Lines for `autobuild/UI_DEFERRED.md`, written by the tracks: *your website* (the proposal, yes, what should change, pause); *address* (domains); *entries, orders*; *what the site brought*; *knowledge: profile, questions, public pages, files, what goes to the AI*; *payments: connect*; staff: *sites, reports, switch*. The public pages are the product itself and are built. A tenant can already say yes before the mock-up exists: the private preview carries a link into the app to a plain page with the two buttons (default C18).

## 17. What the owner has to do

In `docs/HUMAN_TODO.md`, "Part 45": 12.TWS1-1 the domain for sites, 12.TWS1-2 the hosting project, 12.TWS3-1 the texts of consent and privacy, 12.TWS9-1 Stripe Connect, 12.TWS10-1 the sales terms, 12.TWS10-2 the key of the withdrawal links, 12.TWS12-1 the Public Suffix List, 12.TWS12-2 the main domain for the owner's own website. Until then everything runs against stand-ins and stays off.

## 18. Open points only the owner can settle

In `docs/OPEN_QUESTIONS.md` as C45-1 to C45-8, each with the default that is built: the domain name; a yes for every test version; the consent question outside the EU; no fee on tenants' sales; no search provider; the site of a tenant that does not pay; the owner's own website on the main domain; no selling during a free trial.

**Not proven yet, and by whom it will be** (nobody has checked these in practice; each has a place where it is):

- The hosting network: that it keeps pages with these headers, a wildcard domain, and thousands of own domains, none of it tried yet on the account's Pro plan (`docs/ACCOUNTS.md`): the confirmation of 12.TWS1-2, before the first site goes live.
- Stripe: connected accounts of companies in the EU under a platform account registered in the United States: the live check of 12.TWS9-1; until it passes `payments.tenant` stays off.
- The references to Swedish law: the lawyer of 12.TWS3-1 and 12.TWS10-1.
- TADC's `customerOf` and its way in for a paid sale: step S01 of TWS13.
- Whether Stripe keeps idempotency keys apart for each connected account, and how the methods that pay later behave: TWS9 S01, in the live check of 12.TWS9-1.
- Whether `ads_results.type_id` can hold the fixed word `site.sale`: TWS13 S01, else its migration widens it.
- In which hosting project the jobs run: a job of the project `site` has no `WITHDRAW_LINK_KEY`, so the mail of an order must be a job of `client`: TWS10 S06.
- Whether error reports and request logs carry the path of a request: TWS9 S04, by the test of Q45.908.
- Whether the units of part 43 keep a visitor's id after consent was taken back: TWS6 S04, which then adds its line to `onConsentBack`.
- The law on withdrawing before anything is paid: the lawyer of 12.TWS10-1.
- Whether 15 kB is enough for the scripts of all parts: the size check of TWS7 (Q45.708) at each part; if not, booking and shop become files of their own, loaded on their pages.

## 19. Decided by default (lines for `docs/DECISIONS.md`, written by the tracks)

D1 to D21 of section 2, and: three sites per tenant until staff raise it; a preview link lives 7 days; visits are kept 90 days; a new reading of the old website every 30 days; prices in a shop and the delivery fee include tax and are sent to Stripe so, and Stripe Tax, if the tenant switched it on in its own account, only says how much of the price is tax; stock is not counted before part 16, only "sold out"; a company in a free trial cannot sell on its site and its visitors' bookings are confirmed on the page only, because no mail goes to outsiders then; a site has at most five languages, and the automation writes the languages of the old site, else the tenant's.

## 20. Corrections to other plans

- The plan of 22 December 2026 says 66 steps for this part; it is 152. The difference is mostly money for tenants (22), the public door and forms (14), staff (7) and the links to parts 42 to 44 (17), which the first cut did not name.
- `TWS4` no longer needs `TWS2`: the automation switches on the parts that exist. `TWS6` needs `TAB3` too (part 43, 10.4).
- **Asked of TAB5** (part 43): `visitorToken` signs with a key of its own, `VISITOR_TOKEN_KEY`, not with one derived from the sign-in's secret, because the project `site` makes the link and must not hold that secret (TWS15, Q45.1503).
- **Asked of TADC** (part 41): one exported function that says when a record became a customer (`customerOf`, spec of TWS13); and one way in for a result that no record of the CRM shows, a **paid sale of the shop**: `resultFromSale(tx, { typeId, recordId, key, at, minor, currency })` and `resultTakenBack(tx, { key })`, for the lead the sale belongs to. A paid sale is a result `won` of its own; TADC's checks decide whether it leaves. TADC's spec, on its branch since 23 December 2026, has neither function yet; if they are missing when TWS13 is built, TWS13 adds them.
- TADA's `readBusiness` and the finder's reading of facts (part 39, TLFP) swap their bodies for `readKnowledge` when TWS5 is in `main`; TWS5 does it for those already merged.

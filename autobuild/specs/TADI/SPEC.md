# Spec of track TADI: leads in, and where a lead came from

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 2, 7 (rows `4150`),
8.1 to 8.4, 10.1, 10.4, 13.3 and 14.8; the wire shapes it needs are quoted here. Step ids:
`TADIS01` to `TADIS20`. Migrations: `4150`, `4151` (tenant), `4152` (platform); `4153` to `4159`
stay free. Branch: `claude/final-build-tadi`. Needs: TADS in `main` (which needs TADK and TADH).
The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`.

A person fills in a lead form under an advertisement. This track brings that lead into the CRM of
the right tenant, once, within minutes, and keeps where it came from. The second half is written for
every way a person can arrive, not for advertising only (the owner's plan of 22 December 2026: the
websites of part 45 and lead finding of part 39 record a lead's origin through this track). No
platform is called: every step runs against the simulated platform. No screen is built.

**Words**

- **Lead**: what a platform hands over when a person sent a form (`WireLead`).
- **Lead form**: a form at the platform. **Ours**: made by the runner or by staff for a plan.
- **Receipt**: our row for one submission. It exists before the record and outlives it.
- **Bell**: a notification from a platform. It only says "read now"; it never carries a lead in.
- **Scope** of a lead: whose lead list it stands in. At Meta the Page, elsewhere the account.
- **Read**: one pass over a form's or an account's leads, page by page, until the list ends.
- **Origin**: one row that says how a record's person arrived. A record can have several.
- **Source**: the kind of arrival (`ad_form`; later `website_form` and others), one word of data.
- **Bound type**: the record type a lead becomes, found by keys (`binding/by-keys.ts`).
- **Lead role**: the role of the tenant whose rights write the record.
- **Click id**: the id a platform adds to the landing address (`gclid`, `fbclid`, …).

## Where the track starts

### What must be in `main`, and how step 1 checks it

A name marked (TADS), (TADK) or (TADH) was read in that track's **spec or branch** on 22 December
2026; none of the three was merged. Step TADIS01 prints which names are missing. The merged code is
the truth: use its name and note the difference in `docs/DECISIONS.md`. A missing behaviour stops
the step with a report to the chain session.

| From | Names |
| --- | --- |
| `packages/server/src/advertising/index.ts` (TADS) | `readWire`, `callWire`, `adsBinding`, `registerOutcomeFigures`, `mirrorOf`, `registerNeeds` |
| `advertising/core/` (TADS) | `clock.ts` (`adsNow`), `alarm.ts` (`adsAlarm`), `steps.ts`, `send.ts`, `outcome.ts`; `sync/pages.ts` |
| Tables (TADS) | `tenant.ads_settings` (`bindings`, `run_role_id`), `ads_accounts`, `ads_objects`; `platform.ads_routes`, `ads_due`, `ads_platforms` |
| `platform_api` (TADS) | `ads_route_put`, `ads_route_find`, `ads_route_remove`, `ads_due_put`, `ads_due_tenants`, `ads_platform_state` |
| `packages/jobs` (TADS) | the optional member `due` of `defineSchedule` |
| `@erp/ads` (TADK) | `parseLanding`, `objectMarker`, type `Landing`, `ClickIdName` |
| `connectors/oauth/flow.ts` | `oauthClient(def)`: the app's id and secret |

### What exists in `main` and is used (read on 22 December 2026)

- **The record store writes in its own transaction.** `store.create(typeId, { id?, values,
  commandId? })` (`packages/records/src/contract.ts`) opens its own `commitChange`; no caller's row
  can be added to it. A repeat with the same `commandId` gives the first record back; the command
  log keeps 14 days (`packages/db/src/command-log.ts`). A second create with a used `id` answers
  `ValidationError` with code `id_taken`. So ids are fixed in the receipt **before** the record is
  written (the pattern of `inbox/ingest.ts`, `schedule/book.ts`).
- `principalOf(db, { kind: 'role', userId: null, roleId }, requestId)`
  (`packages/server/src/workflows/principal.ts`): a store with a role's rights; a missing role
  throws `RunFailure('role_gone')`. Fields the role may not write are dropped; a locked required
  field throws `ForbiddenError`.
- `packages/server/src/binding/by-keys.ts`: `resolveByKeys`, `readByKeys`, `bindByKeys`,
  `restrictStore`, `publishedSchema`; models: `inbox/binding.ts`, `schedule/binding.ts`.
- `normalizeEmailKey`, `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`). Its
  `resolveLead` looks at inbox identities only and is **not** used.
- `sealSecrets(tenantId, ownerId, values)`, `openSecrets` (`connectors/secret-box.ts`): AES-256-GCM,
  bound to tenant and owner; `SecretsUnavailableError` without a key.
- Open routes: `packages/server/src/routes/` (`RouteModule`, stage `open`), pattern
  `schedule-hooks.ts`; `OPEN_ROUTE_LIMITS` in `middleware/route-limiter.ts` with its exact test
  `packages/server/test/request-path/route-limiter.test.ts`. No route answers a `GET` challenge yet.
- Jobs: a run has 20 seconds; a killed job runs again after its queue's delay; jobs of a tenant
  without the feature are marked done **without running**; one `automation` job per tenant at a
  time.
- `libphonenumber-js` (MIT, installed) reads phone numbers; nothing else has to be searched for.
- The CRM's `lead` type (`templates/crm/objects/lead.json`): `name` (required), `email`, `phone`,
  `assignee` and inbox fields. No source, no status, no text field for a message; `email` and
  `phone` are not indexed. Roles: `admin`, `sales` (creates and reads leads, holds no grant),
  `viewer`.

Not in `main`: any lead form code in the server, any table for origins, any use of `utm_` values.

### Beside this track, and files

TADM, TADP, TADA and TADV build at the same time; TADC and the bindings wait. TADM proves that a
managed tenant still controls its Page; this track asks it through a port (Q41.1615). **Own
folders:** `packages/server/src/advertising/leads/`, `packages/server/src/origins/`,
`packages/server/test/advertising/leads/`, `packages/server/test/origins/`, `templates/crm/ads/`,
`packages/server/src/procedures/advertising/leads.ts`,
`packages/api-contract/src/contract/advertising/leads.ts`,
`packages/api-contract-admin/src/advertising/leads.ts`,
`packages/server-admin/src/procedures/advertising/leads.ts`, `tools/kpi/ads-leads.mjs`.

| Existing file edited | Why | Other work there |
| --- | --- | --- |
| `advertising/core/send.ts` | `readWire` and `callWire` get a last optional argument `{ pageId?: string }`, sent through `sendWireAsPage` (Meta) | TADF2 later |
| `advertising/core/steps.ts`, `binding.ts`, the file that builds `ApplyFacts` | the steps of `create_lead_form`; the optional fact `leadForm` (Q41.1611) | bindings later |
| `advertising/changes/{claim,journal,read-back}.ts` | the waiting reason `form`; a lost `createLeadForm` is looked up with `listLeadForms`, because `findByMarker` knows no forms (Q41.1611) | none planned |
| `advertising/accounts/` (the files that connect and close an account and set an identity) | a last read before closing, routes given back, `adsNow()` for `ads_route_put` (Q41.1604, 1613) | TADM: tell the chain session |
| `packages/server-admin/src/procedures/tenants.ts` (`tenants.close`) | one call: a closed tenant gives its routes back (its jobs no longer run) | TADS, T11F, T12 tracks |
| `advertising/jobs.ts`, `advertising/index.ts`, `packages/server/src/jobs/index.ts` | job lines, exports; the last for the job of `origins/` | TADM, TADP, TADA, TINT: one line each |
| `packages/jobs/src/{registry,schedules}.ts` | the optional member `dueLimit` beside TADS's `due`: default 200, at most 1,000 (Q41.1620) | none known |
| `packages/server/src/routes/index.ts`, `middleware/route-limiter.ts` and its test | the open route | TINB2 (`index.ts`), T09A (limiter): merge by hand |
| `packages/config/src/features.ts` | `advertising.leads` | all: one line |
| `packages/db/src/{tenant-tables,platform-api}.ts`, `packages/db/src/schema/tenant.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}` | new tables and functions | many: added lines |
| `packages/server-admin/src/fleet/` (the list of rules) | two alert rules | added lines |
| `tools/ads/platform-switch.mjs` | the options of Q41.1641 | TADV adds its own |
| `packages/server/src/index.ts`, the two contract indexes, `packages/server-admin/src/procedures/advertising/index.ts` | one line each | all |

Never edited: `packages/ads*`, `advertising/transport/`, `inbox/**`, `routes/inbox-*.ts`,
`templates/crm/objects/**`, `packages/records/**`, `connectors/**`, `tools/checks/no-crm-code.mjs`.

## Requirements

Paths without a folder are below `packages/server/src/advertising/leads/`. "Alarm" is `adsAlarm`.

### What the wires give (quoted; the shapes are design 14.2)

```ts
export interface WireLead {
  id: string; formId: string; at: string;
  campaignId: string | null; adGroupId: string | null; adId: string | null;
  fields: { name: string; value: string }[];
  clickId: string | null; test: boolean;
}
listLeadForms?: WireOperation<Page, Paged<{ id: string; name: string; active: boolean }>>;
createLeadForm?: WireOperation<CreateLeadFormInput, { id: string }>;
subscribeLeads?: WireOperation<{ identityId: string }, { ok: true }>;
listLeads?: WireOperation<Page & { formId: string | null; from: string }, Paged<WireLead>>;
export interface WireLeadHook {
  verify(headers: Readonly<Record<string, string>>, body: Uint8Array, secret: string): boolean;
  read(body: Uint8Array):
    { routeKind: 'account' | 'page' | 'form'; routeId: string; leadIds: string[] }[] | null;
}
```

**Q41.1601 One table of platform differences.** `rules.ts` exports `LEAD_RULES`, data per platform,
and no other file names a platform in a condition (a test greps). Read from the four wire packages
(`ads-wire-meta` and `ads-wire-linkedin` in `main`; TikTok and Google on their branches,
22 December 2026):

| | Meta | Google | LinkedIn | TikTok |
| --- | --- | --- | --- | --- |
| Scope of a lead (Q41.1622) | **the Page** | the account | the account | the account |
| A read covers | one form | the account | the account | one form |
| The lead's key | its id | its id | **its id and `at`** | its id |
| `from` works as | creation time, inclusive | a **day** of the account's zone, inclusive | submission time in ms | filter in the wire; the file holds all |
| Overlap to the read before | 1 hour | 24 hours | 1 hour | 1 hour |
| Kept at the platform | 90 days (unconfirmed) | 60 days | unknown: 90 assumed | unknown: 90 assumed |
| Same cursor back | an error | – | – | "not ready": wait 5 s or more |
| After an error in a read | go on at the cursor | go on at the cursor | go on at the cursor | **start again with `cursor: null`** |
| Poll every | 5 min | 5 min | 10 min | 10 min |
| Bell | yes | yes, per form | no (nothing subscribes) | no (not confirmed) |
| Ids of the bell equal the list's | yes | unconfirmed | – | – |
| Asked with | the Page's token (two requests: the token, then the page of leads) | the account's | the account's | the account's |
| Forms made by | API | API, without `message` | API | hand |

`pollMinutes` of the binding wins when it is higher. Microsoft and Amazon have no lead forms.

### Tables

**Q41.1602 `tenant/4150_ads_leads.sql`.** Rules of TADS Q41.1111 (`tenant_id` first in the key,
`tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory, length and size checks).
- `tenant.ads_lead_receipts` (`tenant_id, id`): `platform`, `scope_id`, `account_id`, `form_id`,
  `external_lead_id`, `submission_key` (text, not null), `platform_at`, `seen_at`, `external_ids
  jsonb` (campaign, ad group, ad as the platform names them), `click_id`, `state`, `wait_reason`,
  `fields_box jsonb`, `left_box jsonb`, `person_keys text[]`, `type_id`, `record_id`, `command_id`,
  `matched boolean`, `error_code`, `done_at`.
  **Unique `(tenant_id, platform, scope_id, external_lead_id, submission_key)`.** `scope_id` is the
  platform's id of the Page at Meta and of the account elsewhere. `submission_key` is `at` in
  milliseconds for LinkedIn and `''` for the others. Indexes: `(tenant_id, state, seen_at)`,
  `(tenant_id, type_id, record_id)`. States: `new`, `writing`, `done`, `waiting`, `test`, `refused`,
  `expired`.
- `tenant.ads_lead_scopes` (`tenant_id, platform, scope_id`): `account_id` (the account that reads
  it), `held_from timestamptz` (Q41.1622), `chain_from`, `chain_until`, `missing_since` (the three
  for a Page that a connected account reads, Q41.1615), `subscribed_at`, `belled_at`,
  `missed_bell_at`, `expected jsonb` (at most 1,000 lead ids with the instant of their bell).
- `tenant.ads_lead_forms` (`tenant_id, id`), unique `(tenant_id, platform, external_id)` and
  `(tenant_id, account_id, marker)`, each where not null: `scope_id`, `account_id`, `external_id`,
  `name`, `marker`, `plan_key`, `ours`, `active`, `reading boolean`, `confirmed_by`, `confirmed_at`,
  `hook_hash text`, `hook_box jsonb`, `belled_at`, `seen_at`.
- `tenant.ads_lead_reads` (`tenant_id, platform, scope_id, form_id`; `form_id` `''` where a read
  covers the scope): `from_at`, `to_at` (null: to now), `asked_at`, `cursor`, `lease_until`,
  `wait_until`, `next_at`, `last_complete_at` (where the next read begins: the instant the last
  complete read **began**, or `held_back_at`), `last_full_at` (that instant itself, for the alarm),
  `deep_at`, `held_back_at` (Q41.1615), `skipped jsonb` (ranges that could not be read, at most
  100), `failures`, `last_error`.
- `tenant.ads_settings` gets `updated_by uuid` when TADS did not make it (`bindByKeys` writes it).

The design's key (tenant, account, lead id) is not used, for three reasons. LinkedIn uses a lead id
again when a person sends the same form again (`docs/DECISIONS.md`, TADL). An account that is closed
and connected again gets a new `account_id`. And a Meta form belongs to a Page, which a managed and
a connected account of one tenant can share. Each would bring leads twice or drop them.

**Q41.1603 `tenant/4151_record_origins.sql`.** The same rules.
- `tenant.record_origins` (`tenant_id, id`), unique `(tenant_id, type_id, record_id, source,
  source_key)`; a second unique index `(tenant_id, type_id, record_id) where is_first`: `source`,
  `source_key`, `is_first`, `at`, `landed_at`, `platform`, `account_id`, `campaign_id`,
  `ad_group_id`, `ad_id` (**our** ids of `ads_objects`, null: not known), `external_ids jsonb`
  (the platform's), `platform_lead_id`, `click_ids jsonb`, `utm jsonb`,
  `landing text`, `referrer_host text`, `country char(2)`, `consent` (`granted`, `denied`,
  `unknown`). Indexes `(tenant_id, ad_id)`, `(tenant_id, platform, at)`.
- `tenant.ads_lead_days` (`tenant_id, day, platform, account_key, campaign_key, ad_group_key,
  ad_key`; the keys are text, `''` for unknown): `leads int`.

**Q41.1604 `platform/4152_ads_leads.sql`.** `ads_routes.kind` also `hook` (the external id is the
SHA-256 of a route key, Q41.1631); `ads_due.kind` also `leads`; `ads_platforms` gets `leads_off_at`;
the closed code list of `ads_alarm_note` grows by the codes of Q41.1643, same signature. **Each
closed list this file rewrites (kinds of `ads_routes` and `ads_due`, alarm codes) is taken from the
newest migration in `main` and extended**: TADM's `4122`, TADP's `4132` and TADA's `4142` rewrite
some of them too, and on a fresh database this file runs after them. A test names every value of
every track. New and changed functions:
- `platform_api.ads_leads_off(platform)` → boolean, the row `all` counted in;
- **A route remembers who held it and since when.** `ads_routes` gets `held_since`, `taken_at`,
  `released_at` and `lost`. `ads_route_remove` no longer deletes: it sets `released_at`, and with
  its new last argument `p_lost` (default false) also `lost`: the tenant did not give the route
  back, it no longer controls the thing. `ads_route_find` sees only routes that are not released.
  `ads_route_put` gets a last argument `p_at` with the default `clock_timestamp()` (so TADS's calls
  keep working during the upgrade) and sets `taken_at` to it at every call; every caller passes
  `adsNow()`, because no decision here uses the database's clock (TADS Q41.1106).
  - A free route: taken, `held_since` = `p_at`.
  - The same tenant, whether it holds the route or gave it back and nobody else took it since:
    `released_at` null, account replaced, **`held_since` unchanged**.
  - **After `lost`, also for the same tenant: a new hold,** `held_since` = `p_at`. What came in
    between was somebody else's.
  - Another tenant: refused while it is held and for 2 minutes after the release (the clocks of a
    platform and ours differ); then taken, `held_since` = `p_at`, never before the release.
  - Two at once: the row's lock decides; one gets it.
- `platform_api.ads_route_since(platform, kind, external_id, tenant_id)` → `held_since` when
  **this** tenant holds the route now, else null.
- `platform_api.ads_routes_of(tenant_id)` → that tenant's routes that are not released, with kind,
  account, `held_since` and `taken_at`. Without it a route whose row is gone could never be found
  again.

A released row is deleted after 100 days, longer than any platform keeps leads.

No new table that names a tenant, so `RESTORE_OUTSIDE` and `tenants.delete` do not change.

### Where a record came from, for every source

**Q41.1605 The function.** `packages/server/src/origins/record.ts`:

```ts
export type OriginConsent = 'granted' | 'denied' | 'unknown';
export interface OriginInput {
  typeId: string; recordId: string;
  /** A key of ORIGIN_SOURCES. */
  source: string;
  /** The caller's own id of this arrival, 1 to 200 characters. Again: writes nothing. */
  sourceKey: string;
  /** When the person sent the form, wrote, booked. UTC instant. */
  at: string;
  /** When the landing address was first opened, or null. A click id is as old as this. */
  landedAt: string | null;
  landingUrl: string | null;
  referrer: string | null;
  /** ISO 3166-1 alpha-2 of the person, or null: not known. */
  country: string | null;
  consent: OriginConsent;
  /** Only where the caller has it from the platform itself. Else read from `landingUrl`. */
  ad?: {
    platform: AdsPlatform; accountId: string;
    campaignId: string | null; adGroupId: string | null; adId: string | null;
    platformLeadId: string | null; clickIds: Partial<Record<ClickIdName, string>>;
  };
}
export function recordOrigin(tx: TenantWriteTx, input: OriginInput):
  Promise<{ id: string; first: boolean; repeated: boolean }>;
/** A person took consent back, or gave it later. 'denied' empties click ids, landing, referrer. */
export function setOriginConsent(tx: TenantWriteTx,
  input: { typeId: string; recordId: string; consent: OriginConsent }): Promise<number>;
/** For the server only (TADC): the rows with click ids. Never handed to a caller of a procedure. */
export function originsForResults(tx: TenantReadTx, typeId: string, recordId: string):
  Promise<OriginRow[]>;
```

Design 10.4's short form `{ typeId, recordId, landingUrl, consent }` is the same function; the added
members are the plan of 22 December 2026 (every source) and the repeat key. Rules, each a test:
1. The tenant is the transaction's. The input has no tenant and `ad.accountId` must be a row of
   `ads_accounts` of this tenant, else `TypeError`.
2. A repeat (same record, source, source key) writes nothing and answers `repeated`. Two calls at
   once: one row (the unique index), and exactly one row is `is_first` (advisory lock on the
   record).
3. It needs no feature key and no advertising account: a tenant with a website and no advertising
   uses it.
4. It never opens the record. The caller has just made it. A row for a record that does not exist is
   read by nobody (Q41.1607).
5. `ad` carries the platform's ids; stored are **our** ids of `ads_objects`, found with `sameId`
   (Google's campaign id `<campaign>~<budget>~<kind>` changes with the budget; the number before the
   first `~` stays), and the platform's in `external_ids`. LinkedIn never gives the campaign: it is
   the parent of the ad group. TikTok's ad may be a creative and not our ad: no exact match means no
   ad. What our copy does not hold yet is looked up again for 7 days by the hourly job
   (Q41.1614), which moves the day count with it.

**Q41.1606 What is kept, and what consent changes.**
- `parseLanding(landingUrl)` gives click ids, `utm` values, platform and marker. With a marker, the
  ad, its ad group, campaign and account are looked up in this tenant's `ads_objects` only
  (`mirrorOf`); a marker of nobody or of another tenant stays an unknown ad and says so nowhere.
- `landing`: host and path only, at most 500 characters, never the query (it can hold a person's
  data). `referrer_host`: the host only.
- Consent `denied`: no click id, landing or referrer is stored; `source`, `at`, the platform, the
  campaign and ad, and `utm` `source`, `medium`, `campaign` stay, because they name an
  advertisement and not a person.
- `unknown`: stored. Whether a result may be sent is TADC's rule (design 10.4).
- `landed_at` is what TADC gives to Meta as the instant of a bare `fbclid`: Meta's own answers never
  hold that instant (NOTES section 8, TADF), so it can only come from the page that saw the click.
  Without it the column is null and never filled with a guess.
- Click ids, landing and referrer are emptied 120 days after `at` (no platform takes a result later
  than 90 days after the click), the row is deleted after 25 months.

**Q41.1607 Reading it.** `origins/read.ts`: `originOf(store: RecordStore, db, typeId, recordId)`
first reads the record with the **caller's own store**; not readable, hidden or gone throws
`NotFoundError`, one answer for all three (the pattern of `readRecord` in
`packages/server/src/comments/store.ts`). A readable record without an origin gives `null`. It
returns the first row and the number of later ones, as `{ source, at, landedAt, platform, campaign,
adGroup, ad, utm, landing, consent }`, where the three names come from the mirror. A click id, a
platform's lead id and an account number are never returned; `hasClickId` says whether one exists.
There is no function that lists origins without a store.

**Q41.1608 Sources are data.** `origins/sources.json`: one entry per source, `{ "key", "labelKey"
}`, key `^[a-z][a-z0-9_]{0,39}$`. This track adds `ad_form` alone, with its catalog text. A later
part adds one entry and calls the function; no code changes. An unknown source throws `TypeError`.
Tests use a source of their own to prove that a second source works from call to report.
`docs/HOWTO.md` gets "Record where a record came from": make the record id first, create the record
with a `commandId`, then `recordOrigin` in the caller's own `commitChange` with a stable
`sourceKey`; on any retry do both again. It says who is expected: websites, website chat, booking
page (part 45), lead finding (part 39), inbox, imports.

**Q41.1609 A deleted record.** Job `origins.clean` on `record.deleted` (queue `bulk`, feature
`core`, because an origin needs no advertising) deletes the rows of `record_origins` for that
record, and empties `left_box`, `person_keys` and `record_id` of its receipts. A receipt in
`writing` with `matched` false whose record this was ends `done` and loses `fields_box`: else its
repeat would make the person anew. The receipt itself stays: without it the next overlapping read
would bring the deleted person back. `eraseOrigins(tx, typeId, recordId)` is the same work as a
function, for the erasure of a person (T12I, not built). A record is deleted softly and nothing
brings one back today.

### Lead forms

**Q41.1610 Which record type, which role.** `binding.ts`: a spec for `by-keys.ts` with type key
`lead`; `name` (`text`), `email` (`email`), `phone` (`phone`); optional: `source` (`choice`),
`message` (`longText`), `city` and `postal_code` (`text`). `source` gets the option with the key
`advertising` when the field has one, else nothing. `status` is not bound: the field's own default
holds when TINB4 or part 39 adds one. `owner` is not bound: no person made the record. This track
adds no field to a template. Settings `{ table: 'tenant.ads_settings', action:
'advertising.leads.bind', kind: 'ads_settings' }`. The column `bindings` is this track's alone,
because `bindByKeys` replaces it whole; TADC keeps its binding in a table of its own.
- `bindLeads(db)` runs at `advertising.started`, before a lead is written while nothing is bound,
  and when staff ask. It stores the binding and `run_role_id`.
- **The role by rule, not by name** (no CRM word in the server): among the published roles that hold
  no grant (`grantsOf` gives none), may read and create **every** record of the bound type (in the
  role's service policy neither right has a condition or goes through another record) and may see
  and write its bound required fields, the one that may change the fewest record types; a tie: the
  lowest id. In the CRM template that is `sales`. No such role: nothing is guessed. The server's
  code reaches the bound type only (`restrictStore`), whatever else the role may do. A role that
  reads only "its own" records is not taken: as a service it would never find what it has just
  written. The same test, `leadRoleFits`, is made by `leads.setBinding` and again before every
  write; a role that no longer fits: `waiting`, `role`.
- No type, no role, a stale binding or a role that is gone: leads wait as receipts (`waiting`,
  reason `unbound` or `role`), alarm `leads_unbound`, and staff set it with `leads.setBinding`.
  When it is set, all waiting receipts go on by themselves.
- `templates/crm/ads/leads.json` holds what the rule must find in the CRM template (type key, field
  keys, role key). A test provisions the template and compares. The server never reads it: no server
  reads `templates/` at run time.

**Q41.1611 Forms from a plan.** TADS plans and journals `create_lead_form`; this track gives its
steps (`core/steps.ts`) and the fact `leadForm: { businessName: string; notify: { url: string; key:
string } | null; pageId: string | null }`.
1. Before the change is sent, one transaction makes the row of `ads_lead_forms` with marker,
   `plan_key`, `ours`; for Google also a random 32-byte route key and a random form key, both sealed
   in `hook_box` (owner `ads_lead_form:<row id>`), and the route `hook`. A repeat finds the row by
   its marker and uses the same keys.
2. The step is `createLeadForm` with the name `<business name> [<marker>]`, cut before the marker to
   what the platform allows. `privacyUrl` and `thankYouUrl` come from the plan. For Google `message`
   is left out of `fields` and noted in the change (Google refuses it); `notify.url` is
   `<public address>/api/advertising/hooks/google/<route key>`. For the others `notify` is null.
3. A lost answer is cleared up by the marker: for this kind of change `changes/read-back.ts` reads
   `listLeadForms`, all pages, for a name that ends with `[<marker>]`, with the rules of TADS
   Q41.1154 (two complete reads before "not done"). Two forms with one marker: the one with the
   lower id is used, alarm `created_twice`.
4. A platform without `createLeadForm` (TikTok): the claim finds no form with the marker in
   `ads_lead_forms` and puts the change to `waiting`, reason `form`, before anything is sent.
   Discovery that finds the marker puts it to `ready`; its one step is then the read of
   `listLeadForms`, whose id ends it. After 14 days it is `cancelled`, alarm `leads_unbound` with
   the code `form_by_hand`. `leads.forms` shows staff the name and fields to make by hand.
5. With `advertising.leads` off the change fails with `leads_off`: no form is made that nobody
   reads.

**Q41.1612 Forms at the platform.** `forms.ts`, `discoverForms`: `listLeadForms` once per scope: per
account, at Meta per Page of the tenant with that Page's token. When: at the first read of a scope,
every 6 hours, **and before every read that a Meta bell caused and that found none of its ids** (a
bell names only the Page, so a new form is not announced).
- **Which forms are read.** The right to advertise with a Page or an account does not prove that all
  its forms are this tenant's: an agency's Page or account can serve several clients. So `reading`
  starts true only for a form that is **ours** (its marker is that of a row this tenant's own plan
  made) and, outside Meta, for every form of a **managed** account (we opened it for this tenant
  alone). Every other form starts false: `registerNeeds` tells the tenant `confirm_forms`, and an
  admin of the tenant (`advertising.leads.setForm`) or staff says whose it is.
- **Waiting loses nothing in an unbroken proof** (Q41.1615). When `reading` becomes true, the next
  read of that form, or of its account, begins at `held_from` again (`last_complete_at` null), as
  far back as the platform keeps leads.
- At Meta `subscribeLeads` is called once per Page, and again after 30 days.
- A Page that two accounts of the tenant share is read once, by the account of `ads_lead_scopes`: a
  connected one first, because its own sign-in reads the Page and no further proof is needed. When
  that account closes or loses its access, the other takes over, a managed one only with TADM's
  proof; the receipts' key does not change.
- The route `form` is claimed only so that TADS's ownership check knows the id. It proves nothing:
  the Page does (Q41.1622). When another tenant still holds it although this tenant holds the Page,
  the form waits, alarm `lead_foreign`, and is tried again hourly.

**Q41.1613 When an account closes or a Page changes.** TADS closes an account when its pauses are
confirmed. This track adds one question to that place: `beforeClose(accountId)` makes a last read of
its scopes due at once and says "wait" until a read that **began after the last pause was
confirmed** is complete, for at most 1 hour. At the Page of a managed account that read begins with
a proof newer than the last pause (`after`, Q41.1615), and it counts as complete only when no lead
from before that pause is held back. Then, in this order: receipts already here go on as always; the
routes `form` and `hook` of the account are given back, last the route `page`, unless another open
account of the tenant, or a holder of Q41.1615 with **another** `accountId`, uses the Page. A
changed identity does the same for the old Page, whether `advertising.leads` is on or off. When the
same tenant connects again and nobody else here held the account or Page meanwhile, it reads on from
its last complete read (Q41.1604). When another tenant took it, what was sent in the first tenant's
last minutes and never read stays at the platform; the notification of TADS says so.

**When a Page is lost** (TADM's finding for a managed account, Q41.1615 for a connected one, or
staff with `leads.releaseScope`), one function does it for all: `giveUpPage(db, { platform, scopeId,
cause })`. No last read, because what comes in then may be the next owner's; `ads_route_remove` with
`p_lost` for the Page **and for the `form` routes of that Page**, else the next owner's forms would
wait for ever; the identity is cleared in **every** account of the tenant that names this Page, so
that nothing claims it back; `registerNeeds` `page_choose`. The tenant gets the Page again only by
naming it anew, with a new hold.

**Q41.1614 The hourly sweep.** Job `advertising.leads-sweep` (queue `bulk`, feature
`advertising.core`), a schedule of 3,600 seconds without `due`. It puts right what a kill, a lost
hint or a switched-off key left behind.
- With `advertising.leads`: scopes and hints (`ads_due`) for accounts and Pages that are new or lost
  theirs; receipts that are `new` for 10 minutes or `writing` for 5 without a job; receipts that
  wait for a reason that has ended (`billing`, `role`, `unbound`); unknown ads of Q41.1605.
- Always, `matchRoutes(db)`: `ads_routes_of` against the open accounts, their identities and forms,
  and `pageHolders(db)` of Q41.1615, in both directions. A route that no open row uses is given
  back, **only when `taken_at` is more than an hour ago** (`held_since` can be old although the
  tenant has just come back): a route is claimed before its row is written, and the sweep must not
  take it from a connection that is just being made. A Page that TADM claimed for an account still
  to be made counts as in use; while no port is registered, or when it fails, no route `page` is
  given back for want of a row. An open row without its route gets it again when it is free, else
  alarm `lead_foreign`: without a route none of its leads is taken. **Never put back:** the route
  `page` of a managed account or of a holder (a missing one means that the Page was given up, and
  only TADM claims it anew), and every route of an account in `lost_access` (such an account
  normally still holds its route, so a missing one was given up by staff). A form counts as in use
  only while its Page or account is.

`matchRoutes` also runs in the daily job of Q41.1642, which has the feature `core`, so a tenant
whose advertising was switched off does not hold a Page for ever. `advertising.started`, a new
account, a new identity and `leads.setBinding` seed at once where TADS gives an event or a place;
the sweep is the safety net, so a new account is read within an hour at the latest.

**Q41.1615 Whose Page it was at that moment.** The route says who holds a Page **here**. It does not
see a Page that was sold outside and came back. So every Page has proofs of control with times, and
a lead is judged by its own `at`. `page-proof.ts` gives one shape for both kinds of account:

```ts
export interface PageProof {
  /** The first proof of the present hold. */
  from: string;
  /** Since when sign-in proofs follow each other without a gap; null: no sign-in proof now. */
  signedFrom: string | null;
  /** The last proof. */
  until: string;
}
/** TADM's side, for the Page of a managed account (its Q41.1234). */
export interface PageProofPort {
  /** Null: no proof now. `after`: a sign-in proof must come from a list asked for later. */
  pageProof(db: TenantDb, input: { platform: AdsPlatform; identityId: string; after?: string }):
    Promise<PageProof | null>;
  /** Pages TADM holds for accounts that may not exist yet. */
  pageHolders(db: TenantDb):
    Promise<{ platform: AdsPlatform; identityId: string; accountId: string }[]>;
}
export function registerPageProof(port: PageProofPort): void;
```

**A gap** is more than 48 hours without a proof, a complete list of the sign-in's Pages without this
one, or a time in which only staff vouched for the Page. A gap begins a new `signedFrom`.
- **A connected account proves the Page itself:** each answer to a request with the Page's own token
  is a proof. The chain begins with the naming of the Page, when the sign-in's own list had it; the
  scope keeps `chain_from` and `chain_until`; its answers never need the port. When a managed
  account of the tenant is on the same Page, a time also counts as proved when TADM's chain covers
  it, so that a change of the reading account drops nothing the other had not read yet. When the
  Page is refused while the sign-in works, `listIdentities` is read for every working connection
  of the tenant on that platform (a tenant can have several sign-ins); only when each of them gave
  a complete list and none had the Page, twice, 60 minutes apart (`missing_since`): `giveUpPage`.
  One person who lost the right does not give the Page up while another sign-in still proves it.
- **A managed account needs TADM:** our manager's access can outlive the tenant's, so an answer
  proves nothing. **Without a registered port the answer is "no":** nothing is read from the Page,
  the leads stay at the platform. A proof counts as newer only when its `until` is not before the
  `after` asked for. A port that does not give `signedFrom` counts as `signedFrom: null`.

Rules in `acceptLead` for every lead of a Page, after the route (Q41.1622) and in this order, each
with an attack case:
1. **When.** The proof is taken for every answer, after it has arrived and before anything is
   stored. None: the answer and the cursor are dropped, `last_complete_at` stays, tried again after
   15 minutes. For a managed account it is also asked before the first request, so that a Page
   without proof costs none.
2. `at` more than 10 minutes in the future: `refused`, `clock`. It is never held back.
3. `at` before `from`: not taken.
4. `at` from `signedFrom` to `until`: taken, when the form has `reading` true.
5. **Any other time** (from `from` to `signedFrom`; with `signedFrom` null everything since `from`):
   taken only when the form is ours by its marker **and** the ad is an ad of this tenant in
   `ads_objects`. Then the person answered this tenant's own advertisement, whoever had the Page.
   Not our form: not taken, and not later either; `leads.forms` counts it. Our form with an ad we do
   not know yet: held back, for at most 7 days, and the structure read of TADS is made due, at most
   once an hour. With `signedFrom` null only our own forms are asked for at all.
6. `at` after `until`, with a sign-in proof: **held back**.

**Held back** means: not stored, not logged, only the earliest such `at` is noted in `held_back_at`
of the read. It is cleared when a read begins and lowered **in the transaction that moves the
cursor**, so a kill between two pages forgets nothing. At the end `last_complete_at` = the earlier
of `asked_at` and `held_back_at`, so the next read begins there. When rule 6 held something back, a
proof with `after` = the instant the last answer arrived is asked for and the read is due at once;
when that read too holds something back, after 1 minute, and so on: what is older is stored each
time, so the read always gets forward and never fills the tenant's queue. A read that a bell caused
begins with a proof with `after` = `belled_at`, so that the announced lead arrives within the 5
minutes of KAD10.

**Who connects it.** Whichever of TADI and TADM is merged second registers TADM's `pageProof` and
`pageHolders`, lets TADM's "lost" call `giveUpPage`, and adds the test through both that TADM
Q41.1234 describes: tenant A keeps the route and our manager keeps its access, A's sign-in no longer
lists the Page, B's lead arrives: nothing is stored for A. The same an hour after a good proof, with
a form A had confirmed; and when A gets the Page back a month later: nothing of that month is stored
for A. Until then this track's tests use a port of their own.

### From the platform to a receipt

**Q41.1620 When a read is due.** Job `advertising.read-leads` (queue `automation`, feature
`advertising.leads`), started by a schedule of 60 seconds with `due` (kind `leads`) and `dueLimit`
600. `next_at` of a read, up to 10 % earlier by a hash of its key:
- the poll interval of Q41.1601 while a campaign of the account is active or was in the last
  7 days;
- 60 minutes instead while **bells work**: the Page is subscribed, or the Google form was made with
  `notify`, and `missed_bell_at` is older than 7 days or null. A bell is missed when a read that
  began 10 minutes or more after a lead's `at` finds it as new and no bell of its Page (Meta) or
  form (Google) came since that `at`. A quiet form has missed nothing;
- 6 hours when no campaign was active for 7 days;
- at once after a bell; at Meta again after 1, 5 and 15 minutes while an expected lead is missing.

`ads_due` holds the smallest `next_at` of the tenant. `ads_due_tenants` moves a due tenant 10
minutes ahead when it hands it out, so a job that is lost or killed comes back by itself. Of several
due reads the one that has a cursor goes first: a read that began is finished before another begins.

**Half of the pace.** Before each request the job takes a slot in a bucket of its own,
`ads_pace_take(platform, 'leads', …)`, whose maximum is half of the platform's pace of TADH, without
a tenant's share (the door counts that itself). No slot: `again` after the time it names. TADH's
door is not changed.

**Q41.1621 A read, complete or begun again.** `read.ts`. One read at a time per row (`lease_until`,
60 seconds, renewed per request). A request starts only with 17 seconds left in the run (TADS
Q41.1152), else `again`.
1. Begin: `asked_at` = now; `from_at` = the later of `held_from` and `last_complete_at` less the
   overlap; once a day (`deep_at`) 7 days instead of the overlap. **`last_complete_at` is the
   instant the read before began, never the time of the newest lead**, so a lead that a platform
   lists late or out of order is not lost.
2. Each page is asked with the same `from` and the same `now` (`env.now` gives `asked_at`, or
   `to_at`). A page with no lead and a cursor is not the end. The same cursor back: `wait_until` in
   5 seconds or more, `again`.
3. One transaction per page writes the receipts (`on conflict do nothing`), queues one
   `advertising.lead` for each new row, and moves the cursor. A killed job asks the page again and
   writes nothing twice.
4. At the end: `last_complete_at` = `asked_at`, or `held_back_at` when that is earlier (Q41.1615).
   An error leaves it as it was.
5. After an outage `from_at` goes back to the last complete read, at most as far as the platform
   keeps leads (at a Page rule 5 of Q41.1615 then judges the gap); when that is not enough, alarm
   `leads_maybe_lost` with the two days.
6. What each answer means for the cursor:

| Answer | Cursor | Counted as a failure |
| --- | --- | --- |
| Not sent: `paced`, no slot | kept, for every platform | no; after the time named |
| Not sent: `platform_stopped`, `not_available`, `feature_off` | kept | no; after 10 minutes |
| Not sent: `sign_in_again` | kept | Q41.1625, `auth` |
| Not sent: `no_account`, `wrong_account` | dropped | the read ends, alarm of TADS |
| Answered, but the route is no longer ours or the Page has no proof | dropped, nothing stored | no; the route: the read ends; the proof: after 15 minutes |
| Lost, or an error of any class | kept; **TikTok: `null`, the read begins again with the same `from`** | yes: 1, 5, 15, then 60 minutes |
| A read older than 24 hours | dropped, begins again with the same `from` | yes, alarm `leads_behind` |

A TikTok read costs at least 9 requests. It cannot begin again for ever without notice: only an
error restarts it, each restart waits longer, and `leads_behind` rises.

**Q41.1622 Whose lead it is: the proof.** A receipt is written only when all of these hold. The code
is one function, `acceptLead`, and each line has an attack case.
1. **The tenant is the job's, and it held the scope when the platform answered.** For every answer,
   **after it has arrived and before its receipts are written**, `ads_route_since` is read for the
   route `page` (Meta) or `account` (the others). Null: the whole answer is dropped, the read ends,
   nothing is stored. A check before the request alone is not enough: the route can change hands
   while the request waits. A check after it is: an answer holds no lead newer than itself, and up
   to this check the tenant held the scope without a break. The account is this tenant's own row and
   active, or closing (Q41.1613). **At a Page the proof of Q41.1615 must hold too,** for the lead's
   own time.
2. **The request asked for this scope and nothing else.** Google, LinkedIn, TikTok: `readWire`
   proves that the request names this account. Meta: the form asked for has this Page as `scope_id`,
   and the request goes out with this Page's own token.
3. **The lead stands in a form this tenant confirmed.** Its form has `reading` true (Q41.1612). Read
   by form: `formId` is the form asked for; another one is not stored, alarm `lead_foreign`, and the
   page counts as failed. Read by account (both wires refuse a lead of another account): a lead of a
   form that is unknown or not confirmed is not stored; the form gets its row, and when it is
   confirmed or found to be ours, the read begins again at `held_from`.
4. **`at` is not before the instant step 1 gave** (noted in `held_from`): the Page's at Meta, the
   account's elsewhere, never the time we first saw a form. So an account or Page that belonged to
   another tenant before never brings that tenant's people, and a form that was found late loses
   nothing. A lead `at` more than 10 minutes in the future: `refused`, `clock`.
5. No value of the lead, of a bell or of a landing address chooses a tenant, an account, a record
   type, a role or a record id.

**Q41.1623 What is stored.** `fields` as canonical JSON, at most 50 fields, a name at most 200 and a
value at most 2,000 characters (longer ones cut, noted), control characters removed, sealed as
`fields_box` with owner `ads_lead:<receipt id>`. Without a sealing key nothing is stored, the read
stops with an alarm and begins again later: the lead is still at the platform. `test` true: state
`test`, no fields, no record. No log line, audit row, event, alarm or job payload holds a field, a
lead's name, address or number: only our ids and codes.

**Q41.1624 One bad lead does not stop the others.** A wire refuses a whole page when one lead on it
is unreadable. After 3 failures of class `unknown` on one page the read goes round the bad place,
and the place is kept in `skipped` as `{ from, to, tries }` with alarm `lead_unreadable` (scope,
form and the two instants, nothing else):
- LinkedIn takes an end: the range is halved (`to_at`) down to 1 minute around the bad lead; that
  minute is skipped and the rest is read. Later reads, the daily one too, are cut at it.
- Google (days) and Meta (seconds) take only a beginning: `from` is moved later, halving, to the
  earliest instant from which the list can be read; everything before it is skipped. Google first
  reads form by form, so that only the form with the bad lead is touched.
- TikTok gives one file per form: the form waits, the others go on.
- A skipped place is tried again once a day until the platform no longer keeps it, so that a
  repaired wire finds the leads by itself. Then alarm `leads_maybe_lost`.

**Q41.1625 Errors.** `rate`: `next_at` by `retryAfterMs`. `auth`, `permission` (LinkedIn's 401 can
mean "no right to leads" and is read as `permission`): the account keeps running, its leads are read
every 6 hours, alarm `leads_no_access`, and `registerNeeds` tells the tenant to renew the right.
Everything else: the table of Q41.1621. Alarm `leads_behind` when the last complete read began
(`last_full_at`) longer ago than twice the read's present interval, at least 30 minutes, in an
account with an active campaign. Not while a Page waits for its proof (TADM has its own tasks for
that).

### From a receipt to one record

**Q41.1626 The fields.** `map-fields.ts`, pure: `mapLead(platform, fields, country)` → `{ name,
email, phone, postalCode, city, message, left: { name, value }[] }`. The words are data
(`field-names.json`), compared without case, `_` and spaces:
- `full_name`, `name`; `first_name` with `last_name`; `email`, `work_email`; `phone`,
  `phone_number`, `work_phone_number`; `postal_code`, `zip_code`, `post_code`; `city`; `message`
  (Meta's open question carries the constant label `Message`). TikTok gives the column headers of
  its file as they stand, English and Spanish ones are listed.
- LinkedIn may give `question_<id>` even for our own forms. When no field is known by name, a single
  value that is an e-mail address is the e-mail, a single value that is a phone number the phone.
- A phone number is read with `libphonenumber-js` and the country below and stored as
  `+<digits>`. One that cannot be read, and an address that is no e-mail, go to `left` with their
  question. Nothing a person wrote is dropped.
- "The country" is that of the tenant's oldest row of `tenant.legal_entities` with a country, else
  the first place of the running plan, else none: then only numbers with `+` or `00` are read.
  Neither a wire nor `ads_accounts` knows a country.
- `name` missing: the e-mail, else the phone, else the catalog text `advertising.leads.unnamed`.

**Q41.1627 The lead job.** `write.ts`, job `advertising.lead { receiptId }`. The order makes every
kill harmless:
1. **Claim.** Lock the receipt; go on only from `new`, `waiting` or `writing`. Under an advisory
   lock per person key (SHA-256 of tenant, kind and the normalized e-mail or number), look for
   another receipt in `writing` with the same key: then `again` after 5 seconds, for at most 10
   minutes (one that hangs does not hold up the other). Write `writing` and `person_keys`.
2. **Find.** With the lead role's store, restricted to the bound type (`restrictStore`): `list` with
   `eq` on `email`, else on `phone`, limit 2. Exactly one hit: that record. No hit, two hits, a
   refused or slow filter (`FILTER_NOT_INDEXED`, a type over 50,000 records without an index): a new
   record. Two people are never joined by a guess.
3. **Fix.** One transaction writes `type_id`, `record_id` (found, or `newId()`), `command_id`,
   `matched`, **only where `record_id` is still null**; the values that then stand in the row are
   the ones used, so two runs of one receipt cannot fix two ids. Every repeat uses them.
4. **Write.** New: read the record first; not there, `store.create(typeId, { id, commandId, values
   })`. After an error read it again: there means done. Not there, `matched` false, and the create
   answers `id_taken` or `NotFoundError`, while `leadRoleFits` holds: it was made and then deleted
   (a deleted record keeps its id), so the receipt ends `done` with no origin, no `left_box` and no
   count, and nothing comes back. This is the only case in which a lead ends without a record.
   Found: `store.update` of **empty** fields only, never of a filled one; a version conflict is
   tried 3 times. The found record is gone or no longer readable: `record_id`, `matched` and
   `command_id` are cleared and step 2 begins again, because an old record that went away must not
   take a new lead with it. The same when `type_id` is no longer the bound type and no record was
   made yet.
5. **Finish.** One transaction, only from `writing`: `recordOrigin` with source `ad_form` and the
   receipt's id as source key, consent `unknown`, the platform's ids; the day count of Q41.1629;
   state `done`; `fields_box`, `person_keys` and `click_id` null; **every value of the lead that is
   not in the record now** sealed in `left_box`: what has no field, what differs from a filled
   field, and all of it when the role may not change a found record (in the CRM template a role
   without a person may not); the event `advertising.lead.received { receiptId, accountId, platform,
   typeId, recordId }`.

A workflow that starts at `record.created` can run before step 5 has written the origin; the event
of step 5 comes after both, and `docs/HOWTO.md` says so.

**Q41.1628 Waiting and giving up.** `ForbiddenError`, `role_gone`, a stale binding: `waiting`
(`role`, `unbound`). A tenant whose billing stage is `restricted` or `shut`: `waiting` (`billing`);
the platform's leads are still received. `ValidationError` of a field: the field goes to `left` and
the write is tried once without it; a required field the lead does not have: `waiting` (`required`),
alarm. The hourly sweep queues again what lost its job, also while the feature was off. A receipt
that waits 1 day: alarm `leads_waiting`; after 60 days `expired`, its fields emptied (design 7). A
lead is never dropped before that.

**Q41.1629 The count for reports.** (design 8.1, `leadsFrom: 'crm'`) A new origin row whose platform
is known counts one lead in `ads_lead_days` when it is the first row of that record for that
platform, in the same transaction. The day is the account's day, without an account the UTC day.
The keys of the day count are **our** ids of the campaign, ad group and ad (Q41.1605, 5), so that a
row stands beside its spending also at Google and LinkedIn; a test compares each platform's rows.
`registerOutcomeFigures` gets these sums by platform, day, campaign, ad group and ad. Test leads and
receipts that are not `done` do not count. Deleting a record does not change the count: the
advertisement did bring the person. The count holds no personal data and is what TADP, TADA and TADX
use for cost per lead; the platform's own number is never mixed in.

### The open route

**Q41.1630 The route.** `packages/server/src/routes/advertising-hooks.ts`, stage `open`:
- `POST /api/advertising/hooks/meta`, `POST /api/advertising/hooks/google/:key`, `GET
  /api/advertising/hooks/meta` (the challenge). Any other platform or method: `404`. LinkedIn and
  TikTok are left out on purpose: no operation subscribes to LinkedIn's notifications, and TikTok's
  signature header is not confirmed. `HOOKED` in `rules.ts` is the list; a platform is added by its
  binding after a live check.
- Body at most 262,144 bytes, read as bytes, else `413`. `OPEN_ROUTE_LIMITS`:
  `/api/advertising/hooks/*`, 600 in 60 seconds per address.
- The challenge: `hub.mode=subscribe`, `hub.verify_token` equal to `ADS_META_HOOK_TOKEN` in constant
  time, `hub.challenge` of 1 to 200 characters `[A-Za-z0-9_-]`: `200`, the challenge as
  `text/plain`. Anything else, or no variable: `404`. The token is worth nothing alone: it proves an
  address to Meta and opens no data. It is not written to a log.

**Q41.1631 Proof before the database.** Meta: `leadHook.verify` over the raw bytes with the secret
of `oauthClient(meta_ads)`; false: `401`, with no query made. Google: the key of the address is
hashed and found with `ads_route_find('google', 'hook', <hash>)`, which gives tenant and account;
the form is the row of that tenant and account with this `hook_hash`; its own key is opened from
`hook_box` and checked with `leadHook.verify`; an unknown address runs the same check with a fixed
dummy key; both give the same `401` with the same body. The `form_id` in Google's body is not
believed: the address names the form. A missing secret on our side: `503`, never a `4xx`.

**Q41.1632 A bell, nothing more.** For each entry of `leadHook.read`: `ads_route_find(platform,
'page', id)` gives tenant and account; no row: skipped. With that tenant's own database handle: when
the tenant is active and has `advertising.leads`, one transaction sets `belled_at` (Meta: of the
Page in `ads_lead_scopes`; Google: of the form), `next_at` = now for the reads of that Page or form,
and at Meta adds the ids to the Page's `expected`; `ads_due_put(tenant, 'leads', now)` and one job.
An expected id is struck out when **any** form of the Page brings it, or when a receipt with it is
there already. The forms of a Page are read in the order of their last lead, and the reading for a
bell stops when nothing is expected any more. **The body's lead, its fields and its ids never reach
a receipt**: the lead comes from `listLeads` with the account's own access, for every platform. So
`getLead` is not used and no lead id is ever made known to the ownership check.
- Answer `200` when all entries were taken or skipped: an unknown Page, a tenant without the feature
  and a tested form look alike from outside. An unreadable but signed body: `200`, nothing stored,
  alarm once an hour. Our own fault, or more than 10 seconds of work: `503`; the platform sends
  again, and taking an entry twice changes nothing.
- A replay is harmless for the same reason: it causes one more read. More than 60 bells a minute of
  one tenant are counted as one read a minute.
- `expected` ids that no read has found after 24 hours are struck out, alarm `lead_missing`. While
  the Page has a form nobody confirmed, they are struck out without an alarm and without the
  repeated reads: a bell does not say which form it is of, and the need `confirm_forms` already
  stands. The same while the proof of a managed account's Page is missing. Google keeps no expected
  ids: that they equal the list's is not confirmed.

### Switching off, keeping, alarms

**Q41.1640 One tenant off.** The feature key `advertising.leads` starts off. Without it: nothing is
read and no record is written, bells answer `200` and store nothing, `leads.origin` answers the
feature error. Cleaning, giving routes back and deleting go on (Q41.1609, 1614, 1642). Switching it
on again reads from the last complete read, as far as the platform still has the leads and, at a
Page, as far as Q41.1615 allows. `recordOrigin` and `originOf` go on, because other parts use them.

**Q41.1641 All tenants off, without a deployment.** `node tools/ads/platform-switch.mjs --leads-off
[<platform>|all] --reason "<text>"`, and `--leads-on`: sets `leads_off_at` with a staff audit row.
The route and the job read `ads_leads_off` before anything else, kept in memory for at most 30
seconds: no request leaves, bells answer `200`, receipts already here are still written. The stop
switch of advertising (TADS) does **not** stop leads: a person who sent a form a minute before the
stop is still a lead. A sealed platform (`sealed_at`) stops reading.

**Q41.1642 Keeping.** Job `origins.keep`, daily, `bulk`, feature `core` (personal data goes away
also for a tenant without advertising), slices of 1,000 rows and 4 seconds, first a look and no
write when nothing is due: `matchRoutes` (Q41.1614), Q41.1606 (120 days, 25 months), Q41.1628 (60
days), receipts and day counts 25 months, forms not seen for 25 months. `left_box` stays as long as
its record.

**Q41.1643 Alarms.** New codes: `leads_unbound`, `leads_waiting`, `leads_behind`, `leads_no_access`,
`leads_maybe_lost`, `lead_missing`, `lead_unreadable`, `lead_foreign`, `scope_lost` (an account or
Page this tenant holds here has answered `auth`, `permission` or `no_account` for 7 days: its real
owner may have moved it, and it blocks another tenant). Ids and codes only, each at most once an
hour per tenant and account. `defineAlertRule` for `lead_foreign` and `leads_behind`.

### Procedures

**Q41.1650 For the tenant.** `advertising.leads.origin` (feature `advertising.leads`, scope tenant,
effect read, no API key): `{ typeId, recordId }` → `{ origin: OriginView | null, answers: {
question, answer }[] }`. No grant: the right is the right to read the record, checked with the
caller's own store by `originOf`; no right and no record give the same `NOT_FOUND`. `answers` (from
`left_box`) come only when the present binding is of this record's type and the caller may see
**every** bound field of that record, the optional ones too (a second message of a person can stand
there because the field was filled); in every other case, a stale or changed binding too, the list
is empty.

`advertising.leads.forms` (read) and `advertising.leads.setForm` (`{ formId, reading }` → `{ ok }`,
change) carry the grant `config.edit.workflows`, as the module's other procedures do; `setForm` also
asks for an admin (`tenantAdmins`), because it says whose people these are. `forms` gives id, name,
platform, `reading` and whether it is ours. A form of another tenant: `NOT_FOUND`.

**Q41.1651 For staff.** Router `admin.advertising.leads`; a staff procedure writes rows and queues a
job, never waits for a platform, and leaves the tenant's and the staff audit row.

| Procedure | Permission | Does |
| --- | --- | --- |
| `leads.list` | `advertising.read` | `{ tenantId, state?, accountId?, cursor }` → id, platform, account, form name, times, state, reason, attempts, campaign and ad names. **No field, name, address, answer or record label** |
| `leads.forms` | `advertising.read` | forms with name, marker, fields to make by hand, last read, next read, bell seen |
| `leads.retry` | `advertising.manage` | `{ tenantId, receiptIds }`, at most 200: `waiting` → `new`. Not `expired`, `done`, `test`, `refused` |
| `leads.setBinding` | `advertising.manage` | `{ tenantId, typeId?, fields?, roleId? }`; without `typeId` the rule of Q41.1610 runs again; with it, `fields` names the field id for each key (`name` required) and each is checked for its type as `by-keys.ts` does; type and role must be live in that tenant's published configuration; a role with a grant is refused (`role_too_wide`); one that may not read and create the type: `role_cannot_create` |
| `leads.setForm` | `advertising.manage` | `{ tenantId, formId, reading }`, with who and when |
| `leads.releaseScope` | `advertising.manage` | `{ tenantId, platform, scopeId, reason }`: for what the tenant no longer controls (alarm `scope_lost`): a Page: `giveUpPage`; an account: `lost_access`, its routes back with `p_lost`. The tenant gets it again only by naming it anew |

### Proof

**Q41.1660 The simulated platform gives leads.** `packages/server/test/advertising/sim/leads.ts`
adds the lead operations to TADS's simulated wires, with the differences of Q41.1601, each
switchable: LinkedIn's id used twice, no field names, paging by offset while new leads come in;
Google's whole days, opaque campaign ids; TikTok's stages, the same cursor back, a file that dies;
Meta's form by form, a late lead in the list; unreadable leads; bells that are lost, repeated,
early, late and out of order. Fixtures are written from the wire packages' own fixtures, before the
code.

**Q41.1661 Isolation and permissions.** `isolation-inputs/advertising-tadi.ts`,
`isolation-jobs/advertising-tadi.ts`, the new functions in `isolation-inputs/platform-api.ts`, the
open route by hand as `test/isolation/schedule.test.ts` does; `packages/permissions/test/matrix/`:
`leads.origin` for a person who may not read the record, may read it without `email`, without
`message`, may read all; the staff matrix for each staff procedure.

**Q41.1662 Attack cases, written before the code.** `test/advertising/leads/attacks/*.json`, run as
TADS's are. At least:
1. A Page, form or account moves from tenant A to B while leads of A's time are still at the
   platform; A keeps another account, or has `advertising.leads` off, while its Page moves. A form
   of A listed in B's account. Two tenants under one manager account. Two accounts of one tenant on
   one Page. **The route changes hands between the request and its answer,** and between two pages
   of one read. An agency's Page and an agency's account with forms of three clients. A tenant that
   loses a Page, never disconnects, and gets access again after B had it. The same tenant away and
   back, with and without another holder between. A process killed between claiming a route and
   writing its row; between changing a Page and giving the old one back; the sweep at that moment. A
   clock of the platform 5 seconds ahead. **A managed account's Page:** sold while A keeps the route
   and our manager its access; sold an hour after a good proof, with a confirmed form; back at A a
   month later, once with only a staff proof before, once after 40 days without a sign-in, once
   after a single list without it; a connected account on the same Page, or alone, with the same
   three; the tenant coming back after `lost`; no port registered; a proof that ends between the
   request and its answer; a proof by staff with a lead of a confirmed form that is not ours, and
   with one that names no ad; a lead every 2 seconds and one dated a year ahead, so that each answer
   holds one newer than the proof; a job killed between two pages after leads were held back and a
   proof renewed meanwhile; an account closed 17 hours after its last proof; TADM's claim of a Page
   before its account exists, at the moment of the sweep; TADM's giving up of a Page, at that
   moment.
2. A bell with a wrong signature, another app's signature, an unknown Page, a Page of B with lead
   ids of A, 1,000 entries, a repeat a year later, a body of 262,145 bytes; Google's address of A
   with the key of B, and an address that was given back.
3. A platform's answer with a lead of a foreign form, a time in the future, 10,000 fields, an e-mail
   of 1 MB, control characters, a name that is a formula or a script.
4. A landing address with a marker, campaign or click id of another tenant, of 9 kB, with a person's
   e-mail in the query.
5. A receipt id of B in a job of A; a record id of B, or of a record the caller may not read, in
   `leads.origin`; `setBinding` with a role or type of B.
6. A person's data in any log line, event, audit row, alarm, job payload, staff answer or error.
7. The lead role widened after binding, or given a condition on `read`; the bound type swapped; the
   role deleted; the found record deleted: each between any two steps of Q41.1627.

**Q41.1663 KAD4: nothing lost, nothing twice.** `node tools/kpi/ads-leads.mjs --only KAD4 [--leads
<n>] [--seed <n>] [--plant <name>|all] [--gate]`: 10,000 submissions over 40 tenants and four
platforms, 20 % by people who come again, bells lost or repeated, a process killed with `SIGKILL` at
a random point at least 500 times (before a page is stored, after it, after the claim, after the ids
are fixed, after the create, before the finish), two workers in a quarter of the runs, accounts
disconnected and connected again, a managed and a connected account on one Page. Compared with the
simulator's truth: lost 0, records made twice 0, origins missing 0, counts wrong 0, values of a
person found neither in the record nor in `left_box` 0. **Not counted as lost, but counted and
printed apart:** leads that were not read before another tenant took the account or Page (Q41.1613),
leads of forms nobody confirmed, and leads outside the proved time of a Page. They
must be exactly those by the simulator's clock, or the run fails. Planted faults that must be found:
`key_without_time`, `from_newest_lead`, `cursor_before_receipts`, `no_fixed_id`, `tiktok_resume`,
`no_last_read`.

**Q41.1664 KAD18: the right tenant.** `--only KAD18`: 10,000 submissions among 200 tenants with
accounts, Pages and forms moving between them, plus every case of Q41.1662 points 1 to 4: leads or
origins in a tenant that is not theirs: 0. Routes, leads and jobs all use the set clock. Planted:
`skip_held_from`, `check_before_request`, `route_kept_after_move`, `read_unconfirmed_form`,
`no_page_proof`, `proof_before_answer`, `gap_ignored`, `lost_keeps_hold`. It also counts what the
new holder failed to get after a move: 0 after one hour.

**Q41.1665 KAD10: how fast.** `--only KAD10`: with the set clock and the job runner of `main`, one
drain a minute as the cron does: from the submission to the record, for every lead of a form with a
running campaign: at most 5 minutes where its bell arrived, at most 15 minutes where the platform is
polled. Leads whose bell the platform lost are printed apart: at most 70 minutes for the first one;
from then on the form is polled every 5 minutes, so at most 15. Median and highest are noted.

**Q41.1666 KAD19: 5,000 tenants.** `--only KAD19`: 5,000 tenants with leads on and one running
campaign each, half of them with no lead in the week; 4,000 only on Google and Meta, of which 200
with bells that do not arrive; 800 also on LinkedIn, 200 also on TikTok; answers in 300 ms; the
paces of TADH. That is about 67 + 40 + 100 due tenants a minute, under `dueLimit`, and 84 light
sweeps. KAD10 holds with the worker; the largest number the cron drain alone carries is recorded for
`docs/RUNBOOK.md`; reading leads takes at most half of any platform's pace. **What cannot hold is
said and not hidden:** a TikTok form costs at least 9 requests a read, so at 8 requests a second and
half of them for leads about 400 TikTok forms can be read every 15 minutes, for all tenants
together. Above that TikTok needs its notification (TADT2 confirms it) or a higher pace; alarm
`leads_behind` shows it. The run prints this number for each platform. A tenant without advertising
costs one short look a day (Q41.1642) and nothing else.

**Q41.1667 What it costs the normal pages: nothing.** Deleting a record starts one small background
job (Q41.1609), beside the one `main` already has for links. No code of this track runs in
`records.*`, `config.*` or the home page. A test counts the statements of `records.list`,
`records.get`, `records.create` and the home page's calls with the track on and off: equal. `--only
KAD19` also reads p95 of `records.list` while leads come in, at most 1.05 × without.

**Q41.1668 Documents.** `docs/ARCHITECTURE.md` (receipt before record, the proof of Q41.1622, the
bell), `docs/HOWTO.md` (Q41.1608, "Add a platform with lead notifications"), `docs/RUNBOOK.md`
(leads wait; leads are behind; all leads off; a lead is said to be missing), `docs/THREAT_MODEL.md`
(the open route), `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `.env.example`
(`ADS_META_HOOK_TOKEN`), `docs/HUMAN_TODO.md` lines `41-TADI-1` (Meta: set the callback address and
the token for `leadgen` in the app of `OAUTH_META_ADS_ID`, which is not the inbox's app),
`41-TADI-2` (Google's lead-form terms: points to the line of TADG), `41-TADI-3` (LinkedIn's right to
leads: points to 41-9 and 41-TADL-2).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD4 leads lost or twice, jobs killed or run twice | 0 of 10,000; each planted fault found | `node tools/kpi/ads-leads.mjs --only KAD4 --gate`; `… --plant all --gate` |
| KAD10 from the platform to the CRM | notified ≤ 5 min, polled ≤ 15 min | `… --only KAD10 --gate` |
| KAD18 leads or origins with the wrong tenant | 0 of 10,000; each planted fault found | `… --only KAD18 --gate`; `… --plant all --gate` |
| KAD19 5,000 tenants; pages not slowed | KAD10 holds with the worker; p95 ≤ 1.05 ×; equal statements | `… --only KAD19 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |

`KAD18` and `KAD19` are new numbers after design section 9's last (`KAD17`); TADV takes `KAD20` and
`KAD21`. Each result goes to `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing: the feature key is off. Then, tenant by tenant, leads from advertising forms appear as
records of the lead type; no page changes. `Deploy:` line of the plan: "migrations 4150 to 4152 run;
no variable is needed to start; `ADS_META_HOOK_TOKEN` only for Meta's notifications; nothing runs
until `advertising.leads` is on".

## Frozen clauses changed

Only lists that grow: tenant tables, client-role grants, procedures, feature keys, open routes. A
file under `test/contract/` or `docs/contracts/` that must change for them gets its line in
`docs/DECISIONS.md`, `pnpm contract:record` and an independent review. No new system importer:
records are written as a role. No change to the machinery of K1 and K2.

## Out of scope

- Sending results back, the rule for `unknown` consent, the EEA list, customers per ad: TADC. It
  reads `originsForResults`.
- Real platforms: conformance, live checks, the Page token's source, TikTok's and LinkedIn's
  notifications: the bindings (TADF2, TADG2, TADT2, TADL2).
- Forms, chat and bookings on websites, tracking of visits, asking for consent: part 45. Lead
  finding: part 39. They call `recordOrigin`; nothing of them is built here. Inbox, import and the
  public API call it when their own tracks want it.
- Telling the inbox about a lead that came by a form: it matches people by its own identities, so a
  later message of the same person can make a second lead. TINB4 (lead matching) is told by the
  chain session.
- Qualifying, assigning or answering leads: workflows and TINB4. Erasure of a person: T12I.
- The workflow trigger and the meter for leads: TADV. The one of the two tracks that merges second
  adds the meter `advertising.leads` to the list in `advertising/reach/meters.ts` (TADV, Q41.2021);
  here that is part of TADIS14.
- Screens (below). A new field, role or index in the CRM template.

**Points of `NOTES.md` section 8 for this track, and where they are answered.** LinkedIn's reused
lead id: Q41.1602. No instant for `fbclid`: Q41.1606. TikTok's rule for `listLeads`: Q41.1601, 1621.
Same cursor, empty pages: Q41.1621. One form per call at Meta: Q41.1601. Form names, `message` at
Google, forms by hand at TikTok: Q41.1611. LinkedIn's 401: Q41.1625. LinkedIn polled, its challenge
out of scope: Q41.1630. The Page's token: Q41.1612, 1622. Meta's constant label
`Message`: Q41.1626. `noteAsset` for leads: not needed, Q41.1632. `bindings`, `run_role_id`:
Q41.1610. `registerOutcomeFigures`: Q41.1629. Answers up to 8 MiB: TADH's limit, no work here.

## Decisions taken by default

1. **`tenant.record_origins` instead of `tenant.ads_origins`**, in a folder of its own. Origins are
   for every source since 22 December 2026, and a table is never renamed later. Nothing was built on
   the old name.
2. **Several origins per record, the first one marked.** A person can come by the website and later
   by an advertisement; one row per record would lose one of them, or need a rule nobody asked for.
3. **The receipt's key** holds the platform's id of the Page or account, not our account, and
   LinkedIn's `at` (Q41.1602).
4. **A bell never carries a lead in.** Design 10.1 lets the job fetch the announced lead; reading
   the list instead gives one path for all platforms, needs no trust in an id from outside, and
   Google's ids are not confirmed equal.
5. **No leads from before this tenant held the account or Page.** They stay at the platform. That is
   what keeps another tenant's people out, and nobody asked for an import. A tenant that comes back
   when nobody else here held it in between goes on where it stopped.
6. **The role is found by a rule** and stored; design 10.1 let `start` set a role by the template's
   name, but the CRM template has no lead role and the server may not know its names.
7. **`templates/crm/ads/leads.json` is the expected result of a test,** not read by the server,
   which has no access to `templates/` at run time. TADC needs another way for its words (its record
   type's name may not stand in the server's code).
8. **What has no field is kept sealed** and shown with the record. The alternative was to lose the
   person's message, because the lead type has no field for it.
9. **Polling by need** (Q41.1620). Asking every form every 5 minutes at 5,000 tenants would pass the
   pace of Google (16.7 a second against 8), of LinkedIn and of TikTok. A lead whose bell the
   platform lost can take 70 minutes: design section 9 asks 5 and 15 minutes and does not speak of
   lost bells. Polling all forms as if bells did not exist would cost the pace.
10. **Consent of a lead form is `unknown`:** no wire reports it. TADC decides.
11. **`leads.origin` asks for no grant.** Design 8.1 gives all tenant procedures of the module
    `config.edit.workflows`; where a lead came from is for whoever may read the lead, who mostly
    does not build workflows. The answer holds no money.
12. **A form that is not ours is read only after somebody confirmed it** (Q41.1612). The plan's own
    forms, the normal case, need nobody. Reading every form of a Page or connected account would
    bring the people of an agency's other clients. At Meta the Page is the proof of the tenant, and
    a tenant's Page is read once although two of its accounts use it. The route `form` of TADS
    stays, but proves nothing here.
13. **A Page without proof is not read, and what came in a gap of the proofs is taken only from the
    tenant's own form and own ad.** This can cost a tenant leads of its other forms after more than
    48 hours without a sign-in, a stop of ours or `advertising.leads` off; they stay at the
    platform, and `leads.forms` counts them. A lead in the wrong company's CRM cannot be taken back.
    Of several accounts on one Page the connected one reads. Not covered, because no proof can see
    it: a Page that was sold and came back within 48 hours with no list read in between; an
    advertising **account** that changed its owner outside and came back to the same tenant; no
    platform tells us, and its sign-in is the tenant's own.
14. **A few edits in TADS's merged files** (file table), because its exports have no place for forms
    made by hand, for looking up a lost form, or for a last read before an account closes; and three
    route functions of its migration 4115 are replaced by `4152`, because a route has to know since
    when it is held.
15. **20 steps instead of 13:** the check of the merged tracks, attack cases before the code, the
    origins as a part of their own, scopes and routes, reading apart from the proof, 5,000 tenants,
    and the documents are not in the design's outline.

## Screens for later

`TADIS20` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADIS15 | Record page of a lead | Where it came from: source, platform, campaign, ad, day; the answers without a field | `advertising.leads.origin` |
| TADIS15 | Tenant: Forms to confirm | "Are these forms yours?": name and platform of each, yes or no | `advertising.leads.forms`, `.setForm` |
| TADIS15 | Staff: Leads | States without values, why one waits, retry, type and role, forms to make by hand, a Page or account to give back | `admin.advertising.leads.*` |

## Step outline

**Models.** The owner's rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13, merged
with the owner's plan): a build step in one package with its tests named: `sonnet`, medium; across
packages, on the database, on concurrency, or one that failed once: `opus`, high; the review of a
step by an agent that did not see the work: "Opus" = `opus`, high. **"Fable"** is the independent
review on `fable`, high, required before the merge, because the step decides which tenant a lead
reaches, by what proof, or who may read or change it. The Fable reviewer gets the attack cases, the
diff and the requirements, not the builder's reasons, and also the earlier files its question needs:
they are named in the table, so that four reviews cover every such change. When the account's Fable
usage of the week is over 70 %, `opus` at high does it and the line goes to
`autobuild/FABLE_OWED.md`.

Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and reports `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` stands for
`pnpm test packages/server/test/advertising/leads`. No step is longer than about 770 lines; a longer
one is split by its builder's report, not cut.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADIS01 | Check what was merged | docs | Names of "Where the track starts" checked, differences in `docs/DECISIONS.md`, shared files against all branches. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1601 |
| TADIS02 | Attack cases and leads first | test | `attacks/*.json` with reader and list; lead fixtures of four platforms with the expected mapped result; `sim/leads.ts`. Proven by `T` | `opus` high | Opus | Q41.1660, 1662 |
| TADIS03 | Tables | build | `4150`, `4151`, lists, factories, grants. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | `opus` high | Opus | Q41.1602, 1603 |
| TADIS04 | Platform side | build | `4152` with 50 callers at once on one route, typed methods, isolation inputs, the switch in the tool, `dueLimit` with the test that other schedules are unchanged. Proven by the same commands and `pnpm test packages/jobs` | `opus` high | Opus | Q41.1604, 1620, 1641 |
| TADIS05 | Origins | build | `origins/{record,read,sources}`, clean job, HOWTO recipe, tests with 20 calls at once. Proven by `pnpm test packages/server/test/origins` | `opus` high | Opus | Q41.1605 to 1609 |
| TADIS06 | Rules and fields | build | `rules.ts`, `field-names.json`, `map-fields.ts` against the fixtures. Proven by `T` | `sonnet` medium | Opus | Q41.1601, 1626 |
| TADIS07 | Type and role | build | `binding.ts`, `templates/crm/ads/leads.json` and its test. Proven by `T` | `opus` high | Opus | Q41.1610 |
| TADIS08 | Lead forms from a plan | build | Steps of `create_lead_form`, the fact, the waiting reason, the read-back, the `pageId` argument. Proven by `pnpm test packages/server/test/advertising` | `opus` high | Opus | Q41.1611 |
| TADIS09 | Scopes, forms, routes, sweep | build | `forms.ts`, `scopes.ts`, `page-proof.ts` with the port and its refusing default, `giveUpPage`, `beforeClose`, the hourly sweep. Proven by `T`, `pnpm kpi:k1 --gate` | `opus` high | Opus | Q41.1612 to 1615 |
| TADIS10 | Whose lead it is, and receipts | build | `accept.ts` with the proof of a Page, writing receipts and the cursor, `held_from`, each attack case of moves; TADM's port connected when TADM is in `main`. Proven by `T` | `opus` high | **Fable** (which tenant, by what proof; with `forms.ts`, `scopes.ts`, `matchRoutes` and `4152`) | Q41.1615, 1622, 1623, 1621 (3) |
| TADIS11 | Reading | build | `read.ts`, the job, due times, pace, the table of answers, bad leads. Proven by `T` | `opus` high | Opus | Q41.1620, 1621, 1624, 1625 |
| TADIS12 | Receipt to record | build | `write.ts`: claim, find, fix, write, finish; the kill points as fixed cases. Proven by `T` | `opus` high | **Fable** (written as which role, into which record; with `binding.ts`) | Q41.1627, 1628 |
| TADIS13 | The open route | build | `routes/advertising-hooks.ts`, limiter line, challenge, bells. Proven by `T`, `pnpm test packages/server/test/request-path` | `opus` high | **Fable** (open route, proof, which tenant) | Q41.1630 to 1632 |
| TADIS14 | Keeping, switching off, alarms, figures | build | `origins.keep`, feature key, codes, alert rules, `ads_lead_days`, the provider, the meter when TADV is in `main`. Proven by `T`, `pnpm test packages/server-admin` | `opus` high | Opus | Q41.1629, 1640 to 1643 |
| TADIS15 | Procedures | build | Tenant and staff contracts and handlers, matrix rows first. Proven by `T`, `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | `opus` high | **Fable** (who may read or change what; with `origins/read.ts`) | Q41.1650, 1651, 1607 |
| TADIS16 | Isolation | harden | Q41.1661, by an agent that did not see the work; it adds cases of its own. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | `opus` high | Opus | Q41.1661, 1662 |
| TADIS17 | KAD4, KAD10, KAD18 | test | `tools/kpi/ads-leads.mjs`, planted faults; defects repaired at the cause. Proven by the commands with `--gate` | `opus` high | Opus (plants a fault of its own) | Q41.1663 to 1665 |
| TADIS18 | 5,000 tenants | test | KAD19, the statement counts, the number for the cron. Proven by the command with `--gate` | `opus` high | Opus | Q41.1666, 1667 |
| TADIS19 | Acceptance | accept | `THIRD_PARTY.md` if anything was copied, `pnpm check:licences`, `pnpm accept:run --only verify,check:selftest --strict`, K1, K2, K4, K6 against the start | `sonnet` medium | none | all |
| TADIS20 | Documents | docs | Q41.1668, screens, `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1668 |

**Order.** TADIS01 to TADIS04 in turn. TADIS05 needs TADIS03; TADIS06 needs TADIS02 and may run
beside it. TADIS07 needs TADIS03. TADIS08 needs TADIS04 and TADIS06; TADIS09 needs TADIS08; TADIS10
needs TADIS09; TADIS11 needs TADIS10; TADIS12 needs TADIS05, TADIS07 and TADIS10 and may run beside
TADIS11. TADIS13 needs TADIS11; TADIS14 needs TADIS12; TADIS15 needs TADIS13 and TADIS14; the rest
in turn. At most two agents at a time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review
is repaired before the next step that builds on it.

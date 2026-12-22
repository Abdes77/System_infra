# Spec of track TADI: leads in, and where a lead came from

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 2, 7 (rows `4150`),
8.1 to 8.4, 10.1, 10.4, 13.3 and 14.8; the wire shapes it needs are quoted here. Step ids:
`TADIS01` to `TADIS19`. Migrations: `4150`, `4151` (tenant), `4152` (platform); `4153` to `4159`
stay free. Branch: `claude/final-build-tadi`. Needs: TADS in `main` (which needs TADK and TADH).
The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`; models follow `autobuild/COORDINATION.md` section 13.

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

TADM, TADP, TADA and TADV build at the same time; TADC and the bindings wait. **Own folders:**
`packages/server/src/advertising/leads/`, `packages/server/src/origins/`,
`packages/server/test/advertising/leads/`, `packages/server/test/origins/`, `templates/crm/ads/`,
`packages/server/src/procedures/advertising/leads.ts`,
`packages/api-contract/src/contract/advertising/leads.ts`,
`packages/api-contract-admin/src/advertising/leads.ts`, `packages/server-admin/src/procedures/advertising/leads.ts`,
`tools/kpi/ads-leads.mjs`.

| Existing file edited | Why | Other work there |
| --- | --- | --- |
| `advertising/core/send.ts` | `readWire` and `callWire` get a last optional argument `{ pageId?: string }`, sent through `sendWireAsPage` (Meta) | TADF2 later |
| `advertising/core/steps.ts`, `binding.ts`, the file that builds `ApplyFacts` | the steps of `create_lead_form`; the optional fact `leadForm` (Q41.1611) | bindings later |
| `advertising/jobs.ts`, `advertising/index.ts` | job lines, exports | TADM, TADP, TADA: one line each |
| `packages/server/src/routes/index.ts`, `middleware/route-limiter.ts` and its test | the open route | TINB2 (`index.ts`), T09A (limiter): merge by hand |
| `packages/config/src/features.ts` | `advertising.leads` | all: one line |
| `packages/db/src/{tenant-tables,platform-api}.ts`, `packages/db/src/schema/tenant.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}` | new tables and functions | many: added lines |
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
| Asked with | the Page's token | the account's | the account's | the account's |
| Forms made by | API | API, without `message` | API | hand |

`pollMinutes` of the binding wins when it is higher. Microsoft and Amazon have no lead forms.

### Tables

**Q41.1602 `tenant/4150_ads_leads.sql`.** Rules of TADS Q41.1111 (`tenant_id` first in the key,
`tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory, length and size checks).
- `tenant.ads_lead_receipts` (`tenant_id, id`): `platform`, `external_account_id`, `account_id`,
  `form_id`, `external_lead_id`, `submission_key` (text, not null), `platform_at`, `seen_at`,
  `campaign_id`, `ad_group_id`, `ad_id` (platform ids, text), `click_id`, `state`, `wait_reason`,
  `fields_box jsonb`, `left_box jsonb`, `person_keys text[]`, `type_id`, `record_id`, `command_id`,
  `matched boolean`, `error_code`, `done_at`. **Unique `(tenant_id, platform, external_account_id,
  external_lead_id, submission_key)`.** `submission_key` is `at` in milliseconds for LinkedIn and
  `''` for the others. Indexes: `(tenant_id, state, seen_at)`, `(tenant_id, type_id, record_id)`.
  States: `new`, `writing`, `done`, `waiting`, `test`, `refused`, `expired`.
- `tenant.ads_lead_forms` (`tenant_id, id`), unique `(tenant_id, account_id, external_id)` where
  not null: `external_id`, `name`, `marker`, `plan_key`, `ours`, `active`, `reading boolean`,
  `leads_from timestamptz` (never older leads: Q41.1622), `hook_box jsonb`, `seen_at`.
- `tenant.ads_lead_reads` (`tenant_id, account_id, form_id`; `form_id` `''` where a read covers the
  account): `from_at`, `asked_at`, `cursor`, `lease_until`, `wait_until`, `next_at`,
  `last_complete_at` (the instant the last complete read **began**), `deep_at`, `belled_at`,
  `expected jsonb` (at most 1,000 lead ids), `failures`, `last_error`.
- `tenant.ads_settings` gets `updated_by uuid` when TADS did not make it (`bindByKeys` writes it).

The design's key (tenant, account, lead id) is not used: LinkedIn uses a lead id again when a person
sends the same form again (`docs/DECISIONS.md`, TADL), and an account that is disconnected and
connected again gets a new `account_id`, so that every lead of the overlap would come twice.

**Q41.1603 `tenant/4151_record_origins.sql`.** The same rules.
- `tenant.record_origins` (`tenant_id, id`), unique `(tenant_id, type_id, record_id, source,
  source_key)`; a second unique index `(tenant_id, type_id, record_id) where is_first`: `source`,
  `source_key`, `is_first`, `at`, `landed_at`, `platform`, `account_id`, `campaign_id`,
  `ad_group_id`, `ad_id` (platform ids, text), `platform_lead_id`, `click_ids jsonb`, `utm jsonb`,
  `landing text`, `referrer_host text`, `country char(2)`, `consent` (`granted`, `denied`,
  `unknown`). Indexes `(tenant_id, ad_id)`, `(tenant_id, platform, at)`.
- `tenant.ads_lead_days` (`tenant_id, day, platform, account_key, campaign_key, ad_group_key,
  ad_key`; the keys are text, `''` for unknown): `leads int`.

**Q41.1604 `platform/4152_ads_leads.sql`.** `ads_routes.kind` also `hook` (the external id is the
SHA-256 of a route key, Q41.1631); `ads_due.kind` also `leads`; `ads_platforms` gets `leads_off_at`;
the closed code list of `ads_alarm_note` grows by the codes of Q41.1643, same signature. One new
function `platform_api.ads_leads_off(platform)` → boolean, the row `all` counted in. No new table
that names a tenant, so `RESTORE_OUTSIDE` and `tenants.delete` do not change.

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
first reads the record with the **caller's own store**; not readable or gone gives `null`, the same
answer as "no origin". It returns the first row and the number of later ones, as `{ source, at,
landedAt, platform, campaign, adGroup, ad, utm, landing, consent }`, where the three names come from
the mirror. A click id, a platform's lead id and an account number are never returned; `hasClickId`
says whether one exists. There is no function that lists origins without a store.

**Q41.1608 Sources are data.** `origins/sources.json`: one entry per source, `{ "key", "labelKey"
}`, key `^[a-z][a-z0-9_]{0,39}$`. This track adds `ad_form` alone, with its catalog text. A later
part adds one entry and calls the function; no code changes. An unknown source throws `TypeError`.
Tests use a source of their own to prove that a second source works from call to report.
`docs/HOWTO.md` gets "Record where a record came from": make the record id first, create the record
with a `commandId`, then `recordOrigin` in the caller's own `commitChange` with a stable
`sourceKey`; on any retry do both again. It says who is expected: websites, website chat, booking
page (part 45), lead finding (part 39), inbox, imports.

**Q41.1609 A deleted record.** Job `origins.clean` on `record.deleted` deletes the rows of
`record_origins` for that record, and empties `left_box`, `person_keys` and `record_id` of its
receipts. The receipt itself stays: without it the next overlapping read would bring the deleted
person back. `eraseOrigins(tx, typeId, recordId)` is the same work as a function, for the erasure of
a person (T12I, not built). A record is deleted softly and nothing brings one back today.

### Lead forms

**Q41.1610 Which record type, which role.** `binding.ts`: a spec for `by-keys.ts` with type key
`lead`; `name` (`text`), `email` (`email`), `phone` (`phone`); optional: `source` (`choice` or
`text`), `status` (`choice`), `message` (`longText`), `city`, `postal_code` (`text`), `owner`
(`user`). A `status` or `source` that TINB4 or part 39 adds later is bound when it is there; this
track adds no field to a template. Settings `{ table: 'tenant.ads_settings', action:
'advertising.leads.bind', kind: 'ads_settings' }`.
- `bindLeads(db)` runs at `advertising.started`, before a lead is written while nothing is bound,
  and when staff ask. It stores the binding and `run_role_id`.
- **The role by rule, not by name** (no CRM word in the server): among the published roles that hold
  no grant (`body.grants` all false), may create the bound type and may write its bound required
  fields, the one that may change the fewest record types; a tie: the lowest id. In the CRM template
  that is `sales`. No such role: nothing is guessed.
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
3. A lost answer is cleared up by the marker: `listLeadForms`, all pages, the name ends with
   `[<marker>]`. Two forms with one marker: the older is used, alarm `created_twice`.
4. A platform without `createLeadForm` (TikTok): the step reads `listLeadForms` for the marker.
   Found: done with that id. Else `again` after 1 hour, for 14 days, then `failed`,
   `form_by_hand`. `leads.forms` shows staff the name and fields to make by hand.
5. With `advertising.leads` off the change fails with `leads_off`: no form is made that nobody
   reads.

**Q41.1612 Forms at the platform.** `forms.ts`, `discoverForms`: `listLeadForms` for each active
account that has lead forms, at Meta once per Page of the tenant with that Page's token: at the
first read, every 6 hours, and after a bell for an unknown form. A form is read (`reading` true)
when it is ours or appears in an account or Page of the tenant; staff can switch one off
(`leads.setForm`). **At Meta a form belongs to a Page and not to an account:** the route `form` is
claimed for this tenant and account; when another tenant holds it, the form is not read, alarm
`lead_foreign`. At Meta `subscribeLeads` is called once per Page, and again after 30 days.

### From the platform to a receipt

**Q41.1620 When a read is due.** Job `advertising.read-leads` (queue `automation`, feature
`advertising.leads`), started by a schedule of 60 seconds with `due` (kind `leads`). `next_at` of a
read, with 10 % spread by a hash of its key:
- the poll interval of Q41.1601 while a campaign of the account is active or was in the last
  7 days;
- 60 minutes when bells work for the form: a bell came in the last 7 days and no polled read has
  since found a lead that no bell announced;
- 6 hours when no campaign was active for 7 days;
- at once after a bell, then again after 1, 5 and 15 minutes while an expected lead is missing.

`ads_due` holds the smallest `next_at` of the tenant. `ads_due_tenants` moves a due tenant 10
minutes ahead when it hands it out, so a job that is lost or killed comes back by itself. When no
account is left to read, the job gives the tenant's `form` and `hook` routes back and removes the
hint; so a Page that moves to another tenant is free within an hour.

**Q41.1621 A read, complete or begun again.** `read.ts`. One read at a time per row (`lease_until`,
60 seconds, renewed per request). A request starts only with 17 seconds left in the run (TADS
Q41.1152), else `again`.
1. Begin: `asked_at` = now; `from_at` = the later of `leads_from` and `last_complete_at` less the
   overlap; once a day (`deep_at`) 7 days instead of the overlap. **`last_complete_at` is the
   instant the read before began, never the time of the newest lead**, so a lead that a platform
   lists late or out of order is not lost.
2. Each page is asked with the same `from` and the same `now` (`env.now` gives `asked_at`). A page
   with no lead and a cursor is not the end. The same cursor back: `wait_until` in 5 seconds or
   more, `again`. TikTok after any error: `cursor` null, the read begins again with the same `from`.
3. One transaction per page writes the receipts (`on conflict do nothing`), queues one
   `advertising.lead` for each new row, and moves the cursor. A killed job asks the page again and
   writes nothing twice.
4. At the end: `last_complete_at` = `asked_at`. An error leaves it as it was.
5. After an outage `from_at` goes back to the last complete read, at most as far as the platform
   keeps leads; when that is not enough, alarm `leads_maybe_lost` with the two days.
6. A read older than 24 hours that did not end begins again.

**Q41.1622 Whose lead it is: the proof.** A receipt is written only when all of these hold. The code
is one function, `acceptLead`, and each line has an attack case.
1. The tenant is the job's. The account is this tenant's own row, active, and the request went
   through `readWire`, which proves that the request names this account or a form of it.
2. The lead's `formId` is a row of `ads_lead_forms` of this tenant **and** this account (at Meta
   with the route `form` held by this tenant), or the read covered exactly this account (Google,
   LinkedIn) and discovery then finds the form in it. A lead of any other form: not stored, alarm
   `lead_foreign` with the ids, no name.
3. `at` is not before `leads_from`. It is the instant this tenant's account row was opened, or for a
   form with a route the later instant when the route was claimed. So an account, a Page or a form
   that belonged to another tenant before never brings that tenant's people. A lead `at` more than
   10 minutes in the future: `refused`, `clock`.
4. No value of the lead, of a bell or of a landing address chooses a tenant, an account, a record
   type, a role or a record id.

**Q41.1623 What is stored.** `fields` as canonical JSON, at most 50 fields, a name at most 200 and a
value at most 2,000 characters (longer ones cut, noted), control characters removed, sealed as
`fields_box` with owner `ads_lead:<receipt id>`. Without a sealing key nothing is stored, the read
stops with an alarm and begins again later: the lead is still at the platform. `test` true: state
`test`, no fields, no record. No log line, audit row, event, alarm or job payload holds a field, a
lead's name, address or number: only our ids and codes.

**Q41.1624 One bad lead does not stop the others.** LinkedIn's and Google's wires refuse a whole
page when one lead is unreadable. After 3 failures of class `unknown` on one page:
- LinkedIn: the time range is halved (an earlier `now`), down to 1 minute; that minute is noted as
  unread, alarm `lead_unreadable` with the form's account and the minute, and reading goes on.
- Google: the account is read form by form, so that only the form with the bad lead waits; alarm.
- Meta, TikTok: the form waits, the others go on; alarm.

**Q41.1625 Errors.** `rate`: `next_at` by `retryAfterMs`. `auth`, `permission` (LinkedIn's 401 can
mean "no right to leads" and is read as `permission`): the account keeps running, its leads are read
every 6 hours, alarm `leads_no_access`, and `registerNeeds` tells the tenant to renew the right.
Everything else: 1, 5, 15, then 60 minutes; alarm `leads_behind` when the last complete read began
over 60 minutes ago in an account with an active campaign.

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
- A phone number is read with `libphonenumber-js` and the country of the account and stored as
  `+<digits>`. One that cannot be read, and an address that is no e-mail, go to `left` with their
  question. Nothing a person wrote is dropped.
- `name` missing: the e-mail, else the phone, else the catalog text `advertising.leads.unnamed`.

**Q41.1627 The lead job.** `write.ts`, job `advertising.lead { receiptId }`. The order makes every
kill harmless:
1. **Claim.** Lock the receipt; go on only from `new`, `waiting` or `writing`. Under an advisory
   lock per person key (SHA-256 of tenant, kind and the normalized e-mail or number), look for
   another receipt in `writing` with the same key: then `again` after 5 seconds. Write `writing` and
   `person_keys`.
2. **Find.** With the lead role's store, restricted to the bound type (`restrictStore`): `list` with
   `eq` on `email`, else on `phone`, limit 2. Exactly one hit: that record. No hit, two hits, a
   refused or slow filter (`FILTER_NOT_INDEXED`, a type over 50,000 records without an index): a new
   record. Two people are never joined by a guess.
3. **Fix.** One transaction writes `type_id`, `record_id` (found, or `newId()`), `command_id`,
   `matched`. From here on every repeat uses them.
4. **Write.** New: `store.create(typeId, { id, commandId, values })`. `id_taken` or the first record
   back: it is there. `NotFoundError` on a repeat: it was made and then deleted; the receipt ends
   `done` and nothing comes back. Found: `store.update` of **empty** fields only, never of a filled
   one; a version conflict is tried 3 times; a role that may not change the record: left as it is.
5. **Finish.** One transaction: `recordOrigin` with source `ad_form` and the receipt's id as source
   key, consent `unknown`, the platform's ids; the day count of Q41.1629; state `done`; `fields_box`
   and `person_keys` null; what had no field (`left`, and `message`, `city`, `postal_code` without a
   bound field) sealed in `left_box`; the event `advertising.lead.received { receiptId, accountId,
   platform, typeId, recordId }`.

A workflow that starts at `record.created` can run before step 5 has written the origin; the event
of step 5 comes after both, and `docs/HOWTO.md` says so.

**Q41.1628 Waiting and giving up.** `ForbiddenError`, `role_gone`, a stale binding: `waiting`
(`role`, `unbound`). A tenant whose billing stage is `restricted` or `shut`: `waiting` (`billing`);
the platform's leads are still received. `ValidationError` of a field: the field goes to `left` and
the write is tried once without it; a required field the lead does not have: `waiting` (`required`),
alarm. Each run of `advertising.read-leads` queues receipts again that are `new` for 10 minutes or
`writing` for 5 (also those whose jobs were dropped while the feature was off). A receipt that waits
1 day: alarm `leads_waiting`; after 60 days `expired`, its fields emptied (design 7). A lead is
never dropped before that.

**Q41.1629 The count for reports.** (design 8.1, `leadsFrom: 'crm'`) A new origin row whose platform
is known counts one lead in `ads_lead_days` when it is the first row of that record for that
platform, in the same transaction. The day is the account's day, without an account the UTC day.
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
- Body at most 262,144 bytes, read as bytes, else `413`. `OPEN_ROUTE_LIMITS`: `/api/advertising/
  hooks/*`, 600 in 60 seconds per address.
- The challenge: `hub.mode=subscribe`, `hub.verify_token` equal to `ADS_META_HOOK_TOKEN` in constant
  time, `hub.challenge` of 1 to 200 characters `[A-Za-z0-9_-]`: `200`, the challenge as
  `text/plain`. Anything else, or no variable: `404`. The token is worth nothing alone: it proves an
  address to Meta and opens no data. It is not written to a log.

**Q41.1631 Proof before the database.** Meta: `leadHook.verify` over the raw bytes with the secret
of `oauthClient(meta_ads)`; false: `401`, with no query made. Google: the key of the address is
hashed and found with `ads_route_find('google', 'hook', <hash>)`, the form's own key is opened from
`hook_box` and checked with `leadHook.verify`; an unknown address runs the same check with a fixed
dummy key; both give the same `401` with the same body. The `form_id` in Google's body is not
believed: the address names the form. A missing secret on our side: `503`, never a `4xx`.

**Q41.1632 A bell, nothing more.** For each entry of `leadHook.read`: `ads_route_find(platform,
'page', id)` gives tenant and account; no row: skipped. With that tenant's own database handle: when
the tenant is active and has `advertising.leads`, one transaction sets `belled_at`, `next_at` = now
and, where the ids are the list's (Meta), `expected`; `ads_due_put(tenant, 'leads', now)` and one
job. **The body's lead, its fields and its ids never reach a receipt**: the lead comes from
`listLeads` with the account's own access, for every platform. So `getLead` is not used and no lead
id is ever made known to the ownership check.
- Answer `200` when all entries were taken or skipped: an unknown Page, a tenant without the feature
  and a tested form look alike from outside. An unreadable but signed body: `200`, nothing stored,
  alarm once an hour. Our own fault, or more than 10 seconds of work: `503`; the platform sends
  again, and taking an entry twice changes nothing.
- A replay is harmless for the same reason: it causes one more read. More than 60 bells a minute of
  one tenant are counted as one read a minute.
- `expected` ids that no read has found after 24 hours: alarm `lead_missing`.

### Switching off, keeping, alarms

**Q41.1640 One tenant off.** The feature key `advertising.leads` starts off. Without it: no job
runs, bells answer `200` and store nothing, `leads.origin` answers the feature error. Switching it
on again reads from the last complete read, as far as the platform still has the leads.
`recordOrigin` and `originOf` go on, because other parts use them.

**Q41.1641 All tenants off, without a deployment.** `node tools/ads/platform-switch.mjs --leads-off
[<platform>|all] --reason "<text>"`, and `--leads-on`: sets `leads_off_at` with a staff audit row.
The route and the job read `ads_leads_off` before anything else, kept in memory for at most 30
seconds: no request leaves, bells answer `200`, receipts already here are still written. The stop
switch of advertising (TADS) does **not** stop leads: a person who sent a form a minute before the
stop is still a lead. A sealed platform (`sealed_at`) stops reading.

**Q41.1642 Keeping.** Job `advertising.leads-clean`, daily, `bulk`, slices of 1,000 rows and 4
seconds: Q41.1606 (120 days, 25 months), Q41.1628 (60 days), receipts and day counts 25 months,
forms not seen for 25 months. `left_box` stays as long as its record.

**Q41.1643 Alarms.** New codes: `leads_unbound`, `leads_waiting`, `leads_behind`, `leads_no_access`,
`leads_maybe_lost`, `lead_missing`, `lead_unreadable`, `lead_foreign`. Ids and codes only, each at
most once an hour per tenant and account. `defineAlertRule` for `lead_foreign` and `leads_behind`.

### Procedures

**Q41.1650 For the tenant.** `advertising.leads.origin` (feature `advertising.leads`, scope tenant,
effect read, no API key): `{ typeId, recordId }` → `{ origin: OriginView | null, answers: {
question, answer }[] }`. No grant: the right is the right to read the record, checked with the
caller's own store by `originOf`; no right and no record give the same `NOT_FOUND`. `answers` (from
`left_box`) come only when the caller may see each of the bound fields `name`, `email` and `phone`
of that record; else the list is empty.

**Q41.1651 For staff.** Router `admin.advertising.leads`; a staff procedure writes rows and queues a
job, never waits for a platform, and leaves the tenant's and the staff audit row.

| Procedure | Permission | Does |
| --- | --- | --- |
| `leads.list` | `advertising.read` | `{ tenantId, state?, accountId?, cursor }` → id, platform, account, form name, times, state, reason, attempts, campaign and ad names. **No field, name, address, answer or record label** |
| `leads.forms` | `advertising.read` | forms with name, marker, fields to make by hand, last read, next read, bell seen |
| `leads.retry` | `advertising.manage` | `{ tenantId, receiptIds }`, at most 200: `waiting` → `new`. Not `expired`, `done`, `test`, `refused` |
| `leads.setBinding` | `advertising.manage` | `{ tenantId, typeId?, roleId? }`; both must be live in that tenant's published configuration; a role with a grant is refused (`role_too_wide`); one that may not create the type: `role_cannot_create` |
| `leads.setForm` | `advertising.manage` | `{ tenantId, formId, reading }` |

### Proof

**Q41.1660 The simulated platform gives leads.** `packages/server/test/advertising/sim/leads.ts`
adds the lead operations to TADS's simulated wires, with the differences of Q41.1601, each
switchable: LinkedIn's id used twice, no field names, paging by offset while new leads come in;
Google's whole days, opaque campaign ids; TikTok's stages, the same cursor back, a file that dies;
Meta's form by form, a late lead in the list; unreadable leads; bells that are lost, repeated,
early, late and out of order. Fixtures are written from the wire packages' own fixtures, before the
code.

**Q41.1661 Isolation and permissions.** `isolation-inputs/advertising-tadi.ts`,
`isolation-jobs/advertising-tadi.ts`, the new function in `isolation-inputs/platform-api.ts`, the
open route by hand as `test/isolation/schedule.test.ts` does; `packages/permissions/test/matrix/`:
`leads.origin` for a person who may not read the record, may read it without `email`, may read all;
the staff matrix for each staff procedure.

**Q41.1662 Attack cases, written before the code.** `test/advertising/leads/attacks/*.json`, run as
TADS's are. At least:
1. A Page, form or account moves from tenant A to B while leads of A's time are still at the
   platform. A form of A listed in B's account. Two tenants under one manager account.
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
7. The lead role widened after binding; the bound type swapped; the role deleted between two steps.

**Q41.1663 KAD4: nothing lost, nothing twice.** `node tools/kpi/ads-leads.mjs --only KAD4 [--leads
<n>] [--seed <n>] [--plant <name>|all] [--gate]`: 10,000 submissions over 40 tenants and four
platforms, 20 % by people who come again, bells lost or repeated, a process killed with `SIGKILL` at
a random point at least 500 times (before a page is stored, after it, after the claim, after the ids
are fixed, after the create, before the finish), two workers in a quarter of the runs, accounts
disconnected and connected again. Compared with the simulator's truth: lost 0, records made twice 0,
origins missing 0, counts wrong 0. Planted faults that must be found: `key_without_time`,
`from_newest_lead`, `cursor_before_receipts`, `no_fixed_id`, `tiktok_resume`.

**Q41.1664 KAD18: the right tenant.** `--only KAD18`: 10,000 submissions among 200 tenants with
accounts, Pages and forms moving between them, plus every case of Q41.1662 points 1 to 4: leads or
origins in a tenant that is not theirs: 0. Planted: `skip_leads_from`, `skip_form_route`.

**Q41.1665 KAD10: how fast.** `--only KAD10`: with the set clock and the job runner of `main`, one
drain a minute as the cron does: from the submission to the record, notified at most 5 minutes,
polled at most 15, for every lead of a form with a running campaign; median and highest are noted.

**Q41.1666 KAD19: 5,000 tenants.** `--only KAD19`: 5,000 tenants with leads on, of which 4,000 only
on platforms with bells, 800 also on LinkedIn and 200 also on TikTok, answers in 300 ms, the paces
of TADH: KAD10 holds with the worker; the largest number the cron drain alone carries is recorded
for `docs/RUNBOOK.md`; reading leads takes at most half of any platform's pace. **What cannot hold
is said and not hidden:** a TikTok form costs at least 9 requests a read, so at 8 requests a second
and half of them for leads about 400 TikTok forms can be read every 15 minutes, for all tenants
together. Above that TikTok needs its notification (TADT2 confirms it) or a higher pace; alarm
`leads_behind` shows it. A tenant without leads costs nothing: no job, no query (`ads_due` has no
row).

**Q41.1667 What it costs the normal pages: nothing.** No code of this track runs in `records.*`,
`config.*` or the home page. A test counts the statements of `records.list`, `records.get`,
`records.create` and the home page's calls with the track on and off: equal. `--only KAD19` also
reads p95 of `records.list` while leads come in, at most 1.05 × without.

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
  adds the meter `advertising.leads` (TADV's spec, Q41.2021).
- Screens (below). A new field, role or index in the CRM template.

**Points of `NOTES.md` section 8 for this track, and where they are answered.** LinkedIn's reused
lead id: Q41.1602. No instant for `fbclid`: Q41.1606. TikTok's rule for `listLeads`: Q41.1601, 1621.
Same cursor, empty pages: Q41.1621. One form per call at Meta: Q41.1601. Form names, `message` at
Google, forms by hand at TikTok: Q41.1611. LinkedIn's 401: Q41.1625. LinkedIn polled, its challenge
out of scope: Q41.1630. The Page's token: Q41.1612 and the file table. Meta's constant label
`Message`: Q41.1626. `noteAsset` for leads: not needed, Q41.1632. `bindings`, `run_role_id`:
Q41.1610. `registerOutcomeFigures`: Q41.1629. Answers up to 8 MiB: TADH's limit, no work here.

## Decisions taken by default

1. **`tenant.record_origins` instead of `tenant.ads_origins`**, in a folder of its own. Origins are
   for every source since 22 December 2026, and a table is never renamed later. Nothing was built on
   the old name.
2. **Several origins per record, the first one marked.** A person can come by the website and later
   by an advertisement; one row per record would lose one of them, or need a rule nobody asked for.
3. **The receipt's key** holds the platform's account id, not ours, and LinkedIn's `at` (Q41.1602).
4. **A bell never carries a lead in.** Design 10.1 lets the job fetch the announced lead; reading
   the list instead gives one path for all platforms, needs no trust in an id from outside, and
   Google's ids are not confirmed equal.
5. **No older leads.** What was sent before the account was opened here stays at the platform. That
   is what keeps another tenant's people out, and nobody asked for an import.
6. **The role is found by a rule** and stored; design 10.1 let `start` set a role by the template's
   name, but the CRM template has no lead role and the server may not know its names.
7. **`templates/crm/ads/leads.json` is the expected result of a test,** not read by the server,
   which has no access to `templates/` at run time. TADC needs another way for its words; see the
   report.
8. **What has no field is kept sealed** and shown with the record. The alternative was to lose the
   person's message, because the lead type has no field for it.
9. **Polling by need** (Q41.1620). Asking every form every 5 minutes at 5,000 tenants would pass the
   pace of Google (16.7 a second against 8), of LinkedIn and of TikTok.
10. **Consent of a lead form is `unknown`:** no wire reports it. TADC decides.
11. **19 steps instead of 13:** the check of the merged tracks, attack cases before the code, the
    origins as a part of their own, the right tenant's own proof, 5,000 tenants, and the documents
    are not in the design's outline.

## Screens for later

`TADIS19` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADIS14 | Record page of a lead | Where it came from: source, platform, campaign, ad, day; the answers without a field | `advertising.leads.origin` |
| TADIS14 | Staff: Leads | States without values, why one waits, retry, type and role, forms to make by hand | `admin.advertising.leads.*` |

## Step outline

Build and review name model and effort by `autobuild/COORDINATION.md` section 13. "Opus" as review
is `opus`, high, by an agent that did not see the work. **"Fable"** is the independent review on
`fable`, high, required before the merge, because the step decides which tenant a lead reaches, by
what proof, or who may read it; it is given the attack cases and the diff, not the builder's
reasons. When the account's Fable usage of the week is over 70 %, `opus` at high does it and the
line goes to `autobuild/FABLE_OWED.md`. A step that failed once is built again on `opus`, high. Each
step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, and reports `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` is `pnpm test
packages/server/test/advertising/leads`. No step is longer than about 770 lines.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADIS01 | Check what was merged | docs | Names of "Where the track starts" checked, differences in `docs/DECISIONS.md`, shared files against all branches. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1601 |
| TADIS02 | Attack cases and leads first | test | `attacks/*.json` with reader and list; lead fixtures of four platforms with the expected mapped result; `sim/leads.ts`. Proven by `T` | `opus` high | Opus | Q41.1660, 1662 |
| TADIS03 | Tables | build | `4150`, `4151`, lists, factories, grants. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | `opus` high | Opus | Q41.1602, 1603 |
| TADIS04 | Platform side | build | `4152`, typed method, isolation input, the switch in the tool. Proven by the same commands | `opus` high | Opus | Q41.1604, 1641 |
| TADIS05 | Origins | build | `origins/{record,read,sources}`, clean job, HOWTO recipe, tests with 20 calls at once. Proven by `pnpm test packages/server/test/origins` | `opus` high | Opus | Q41.1605 to 1609 |
| TADIS06 | Rules and fields | build | `rules.ts`, `field-names.json`, `map-fields.ts` against the fixtures. Proven by `T` | `sonnet` medium | Opus | Q41.1601, 1626 |
| TADIS07 | Type and role | build | `binding.ts`, `templates/crm/ads/leads.json` and its test. Proven by `T` | `opus` high | Opus | Q41.1610 |
| TADIS08 | Lead forms | build | Steps of `create_lead_form`, the fact, discovery, routes, subscription, the `pageId` argument. Proven by `T`, `pnpm test packages/server/test/advertising` | `opus` high | Opus | Q41.1611, 1612 |
| TADIS09 | Reading into receipts | build | `read.ts`, `accept.ts`, the job, due times, errors, bad leads. Proven by `T` | `opus` high | **Fable** (whose lead it is) | Q41.1620 to 1625 |
| TADIS10 | Receipt to record | build | `write.ts`: claim, find, fix, write, finish; the kill points as fixed cases. Proven by `T` | `opus` high | **Fable** (written as the role, into which record) | Q41.1627, 1628 |
| TADIS11 | The open route | build | `routes/advertising-hooks.ts`, limiter line, challenge, bells. Proven by `T`, `pnpm test packages/server/test/request-path` | `opus` high | **Fable** (open route, proof, which tenant) | Q41.1630 to 1632 |
| TADIS12 | Keeping, switching off, alarms | build | clean job, feature key, codes, alert rules, missing leads. Proven by `T` | `sonnet` medium | Opus | Q41.1640 to 1643 |
| TADIS13 | Figures and event | build | `ads_lead_days`, the provider, the report's equality test. Proven by `T` | `sonnet` medium | Opus | Q41.1629 |
| TADIS14 | Procedures | build | Tenant and staff contracts and handlers, matrix rows first. Proven by `T`, `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | `opus` high | **Fable** (who may read or change what) | Q41.1650, 1651 |
| TADIS15 | Isolation | harden | Q41.1661, by an agent that did not see the work; it adds cases of its own. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | `opus` high | Opus | Q41.1661, 1662 |
| TADIS16 | KAD4, KAD10, KAD18 | test | `tools/kpi/ads-leads.mjs`, planted faults; defects repaired at the cause. Proven by the commands with `--gate` | `opus` high | Opus (plants a fault of its own) | Q41.1663 to 1665 |
| TADIS17 | 5,000 tenants | test | KAD19, the statement counts, the number for the cron. Proven by the command with `--gate` | `opus` high | Opus | Q41.1666, 1667 |
| TADIS18 | Acceptance | accept | `THIRD_PARTY.md` if anything was copied, `pnpm check:licences`, `pnpm accept:run --only verify,check:selftest --strict`, K1, K2, K4, K6 against the start | `sonnet` medium | none | all |
| TADIS19 | Documents | docs | Q41.1668, screens, `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1668 |

**Order.** TADIS01, TADIS02, TADIS03, TADIS04 in turn. TADIS05 needs TADIS03; TADIS06 needs TADIS02
and may run beside it. TADIS07 needs TADIS03. TADIS08 needs TADIS04 and TADIS06; TADIS09 needs
TADIS08; TADIS10 needs TADIS05, TADIS07 and TADIS09. TADIS11 needs TADIS09 and may run beside
TADIS10. TADIS12 and TADIS13 need TADIS10; TADIS14 needs TADIS11 to TADIS13; the rest in turn. At
most two agents at a time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review is repaired
before the next step that builds on it.

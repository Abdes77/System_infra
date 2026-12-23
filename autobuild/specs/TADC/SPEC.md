# Spec of track TADC: results out, customers won go back to the platform once

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 2, 6 (A21), 7 (row
`4160`), 8.2 to 8.4, 10.1 and 10.4; everything else it needs is quoted here. Step ids: `TADCS01` to
`TADCS17`. Migrations: `4160` (tenant), `4161` (platform); `4162` to `4169` stay free. Branch:
`claude/final-build-tadc`. Needs: TADI in `main` (which needs TADS, TADK, TADH). The chain rules of
this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

A person came by an advertisement and became a customer. This track notices it in the tenant's CRM
and tells the platform that showed the advertisement, once, so that the platform looks for more
people like this one. It sends the platform's own ids, and hashed identifiers only where the person
agreed. It also gives the report its number of customers and the cost of each. No platform is
called: every step runs against the simulated platform. No screen is built.

**Words**

- **Result**: "this person became a customer", with a time and a value. One row, one deal.
- **Deal**: here only the word for the tenant's record that can be won. The word may not stand in
  the server's code (`tools/checks/no-crm-code.mjs`); the code says **sale**.
- **Person type**: a record type with an e-mail field that a sale refers to.
- **Lead type**: the type TADI bound (`ads_settings.bindings`).
- **Origin**: TADI's row that says how a lead arrived (`tenant.record_origins`).
- **Target**: the place at a platform that takes results (`conversionId` of the wire): a conversion
  action, a goal, a dataset, a rule.
- **Own ids**: ids the platform itself gave: click ids and its lead id.
- **Hashes**: SHA-256 of the e-mail address and phone number, made by the wire.
- **In doubt**: a result was sent, and we do not know whether the platform took it.
- **Protected country**: the European Economic Area, the United Kingdom, Switzerland.

## Where the track starts

### What must be in `main`, and how step 1 checks it

A name was read in the **spec** or the **plan** of its track on 22 December 2026; none of TADS,
TADI, TADK and TADH was merged. Where only the plan has it, the step id stands beside it. Step
TADCS01 prints which names are missing. The merged code is the truth: use its name and note the
difference in `docs/DECISIONS.md`. A missing behaviour stops the step with a report to the chain
session.

| From | Names |
| --- | --- |
| `advertising/core/send.ts` (TADS, plan TADSS10b) | `callWire(env, name, input, objectIds)`, `readWire`; `ReadEnv { db, actor, account, binding, now() }`; answers `{ kind: 'ok', value } \| { kind: 'error', error: WireError } \| { kind: 'not_sent', reason, retryAfterMs } \| { kind: 'lost', code }` |
| `advertising/` (TADS) | `adsBinding` (its `results: { waitMinutesAfterClick } \| null`), `noteAsset`, `core/clock.ts` (`adsNow`), `core/alarm.ts` (`adsAlarm`), `mirrorOf` |
| Report (TADS, plan TADSS25b) | `registerOutcomeFigures(provider)`, `provider(db, { from, to }): Promise<OutcomeFigure[]>`, `OutcomeFigure { platform, day, campaignId, adGroupId, adId, leads, customers }` (our ids or null, day in the account's zone), `outcomesOf` |
| Tables (TADS) | `tenant.ads_accounts`, `ads_objects`, `ads_assets`, `ads_settings`; `platform.ads_due`, `ads_platforms`, `ads_routes` |
| `platform_api` (TADS, TADI) | `ads_due_put`, `ads_due_tenants`, `ads_due_begin`, `ads_due_done` (the last two: plan TADSS05a), `ads_route_since(platform, kind, external_id, tenant_id)` → `held_since` only while **this** tenant holds the route |
| `packages/server/src/origins/` (TADI Q41.1605) | `originsForResults(tx, typeId, recordId): Promise<OriginRow[]>`, `setOriginConsent`, `recordOrigin`; table `tenant.record_origins` (Q41.1603) |
| `advertising/leads/binding.ts` (TADI, plan TADIS07b) | `readLeadTarget(db)`: the bound lead type and its fields |
| `packages/jobs` (TADS, TADI) | `due` and `dueLimit` (1 to 1,000) of `defineSchedule` |

### What exists in `main` and is used (read on 22 December 2026)

- **The change feed.** `readChanges(tx, fromTxid)` (`packages/db/src/change-feed.ts`): rows `{
  typeId, recordId, kind, version, txid }` of `tenant.change_log`, written by every `commitChange`;
  at most 2,000 rows a read with `overflow`; kept about 14 days. It also answers `horizon` (the next
  cursor, **only without `overflow`**) and `epoch`, which is raised after a restore, when
  transaction numbers start anew. The event `record.updated` is **not** used: it holds only `{
  typeId, id, version }`, a tenant without the feature loses it for good, and it would start one job
  for each edit of any record.
- **The record store** (`packages/records/src/contract.ts`): `get`, `getMany` (at most 200), `list`,
  `history(typeId, id)` (newest first, 25 to 100 a page): `HistoryEntry { version, at, action,
  actor, changes: Record<fieldId, [old, new]> }`, only fields the reader may see. A `list` that
  filters on a field without an index is refused from 50,000 records of the type (`store/guard.ts`);
  the CRM's e-mail fields have no index. A record is deleted softly.
- `principalOf(db, { kind: 'role', userId: null, roleId }, requestId)`
  (`packages/server/src/workflows/principal.ts`): a store with a role's rights; a missing role
  throws `RunFailure('role_gone')`. `systemPolicy()` has a frozen list of importers: not used.
- `publishedSchema`, `restrictStore` (`packages/server/src/binding/by-keys.ts`).
- `normalizeEmailKey`, `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`);
  `libphonenumber-js`, `@noble/hashes` (MIT, in the catalog).
- `platformApi().fx_rates_on('ecb', day)`, `convertAmount`, `currencyDigits` (`@erp/money`).
- `isEuCountry(code)` (`packages/tax/src/countries.ts`): the 27 states of the EU. There is no list
  of the European Economic Area.
- `tenant.legal_entities.country` (ISO-2, may be null). Accounts have no country.
- **The CRM template:** `deal` has `stage` (choice with the option id `won`, indexed), `amount`
  (money) and two references, `contact` and `company`. `contact` has `email`, `phone` and a
  reference to `company`; `company` has `email`, `phone` too; `lead` has `email`, `phone`. The role
  `sales` holds no grant and reads all of them. **Nothing links a lead with a deal**, and no code
  turns one into the other. A person's consent is stored nowhere but in TADI's origins.

Not in `main`: any code that sends results, any table for them, any kind of A/B test.

### What the five wires do with results

Read in the code on 22 December 2026: Meta and LinkedIn in `main`; Google, Microsoft and TikTok on
`claude/final-build-tadg`, `-tadb`, `-tadt`. The caller hands over plain e-mail and phone; **every
wire hashes them itself** and none puts them into a request, an error or a log.

```ts
export interface WireResult {
  /** Our event key; goes into the platform's own field against duplicates. */
  key: string;
  kind: 'qualified' | 'won' | 'lost';
  at: string;
  valueMinor: number | null;
  currency: string | null;
  clickIds: Partial<
    Record<'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id', string>
  >;
  platformLeadId: string | null;
  /** Plain. The wire normalises and hashes them as its platform asks; plain text never leaves. */
  email: string | null;
  phone: string | null;
  consent: 'granted' | 'unknown';
}
export interface SendResultsInput { conversionId: string; results: WireResult[] }
/** One entry per input result, same order. */
export type SendResultsOutput = { key: string; error: WireError | null }[];
listConversions?: WireOperation<Page, Paged<{ id: string; name: string }>>;
createConversion?: WireOperation<{ name: string; kind: 'qualified' | 'won' }, { id: string }>;
```

| | Google | Meta | Microsoft | TikTok | LinkedIn |
| --- | --- | --- | --- | --- | --- |
| Finds the person by | a click id, **else** hashes | lead id, `fbclid`, hashes | `msclkid`, hashes | `crm:` target: lead id, hashes; no click id ever | `li_fat_id`, lead id, hashes |
| Consent `unknown` in the wire | sends all, no consent field | sends all | refuses `no_consent` | lead id without hashes | sends all |
| Oldest result it takes | 90 days | 7 days less 1 hour | 90 days | 28 days (our own limit) | 90 days |
| `maxResults` (measured) | 450 | 250 | 350 | 650 | 300 |
| The same key again | **in the same target** replaces value and currency, counts once; in another target it counts again | event name and id: once within 48 hours; for two sends of a server not confirmed | click id with time: once, the first wins; **with hashes only: may count twice** | once within 48 hours | **not known** |
| One bad entry | the whole request is refused; the others come back `not_processed` | refused before sending | an error for that entry | refused before sending | the whole request is refused; the others `batch_rejected` |
| Other currency than the account's | converts | converts | refuses `currency_mismatch` | converts the 62 it lists, else drops the value silently | drops the value silently |
| After a target was made | about 6 hours | – | 2 hours (5615, class `invalid`) | – | counts only for campaigns that existed then |
| Id of a target | digits | the dataset | **its name**, unique over all accounts of our manager | `crm:<id>`, name at most 40 characters | a rule |
| Taking a result back | not in the wire | not found | not in the wire | not found | not found |

A wire that refuses every entry builds an empty list or a harmless read. **Microsoft and Meta answer
`ok` with the same error on every entry when the whole request failed**, also for a sign-in or a
rate; Meta then always says `outcome: 'unknown'`. An entry without error means that the platform
took it, not that it counted it: Google checks later and tells only when asked
(`requestStatus:retrieve`, not in the contract).

### Beside this track, and files

The five bindings and TADO may build at the same time. **Own folders:**
`packages/server/src/advertising/results/`, `packages/server/test/advertising/results/`,
`packages/api-contract-admin/src/advertising/results.ts`,
`packages/server-admin/src/procedures/advertising/results.ts`, `tools/kpi/ads-results.mjs`,
`tools/kpi/ads-results-run.ts`, `templates/crm/ads/results.json`.

| Existing file edited | Why | Other work there |
| --- | --- | --- |
| `advertising/jobs.ts`, `advertising/index.ts` | job lines, exports (Q41.1725) | every later track: one line each |
| `advertising/report/` (the file that holds `registerOutcomeFigures`) | several providers added up (Q41.1721), when TADS or TADI did not do it | TADV |
| `packages/config/src/features.ts` | `advertising.results`, starts off | all: one line |
| `packages/db/src/{tenant-tables,platform-api,contract,ads-lists}.ts`, `src/schema/tenant.ts`, `test/{tenant-rows.ts,client-role.extras.json}` | new tables, functions, list entries | many: added lines |
| `packages/server/test/isolation-inputs/platform-api.ts` | the new function | added line |
| `tools/ads/platform-switch.mjs` | the options of Q41.1723 | TADI, TADV: own options |
| `packages/api-contract-admin/src/advertising/index.ts`, `packages/server-admin/src/procedures/advertising/index.ts` | one line each | all |

Never edited: `packages/ads*`, `advertising/{transport,changes,leads,planner,policies}/`,
`packages/server/src/origins/`, `packages/records/**`, `templates/crm/objects/**`,
`tools/checks/no-crm-code.mjs`.

## Rules for the session

- Work and push only on the track's branch. No pull request, nothing merged into `main`. Ask nobody:
  take the default and write one line in `docs/DECISIONS.md`.
- Never: a deploy, a hosted migration, a call to an advertising platform, spending, a weaker test or
  check, a new screen, a missing variable that stops the app from starting.
- Tenant rows only through `getTenantDb`, writes only through `commitChange`, ids from `newId()`,
  the clock from `adsNow()`. No transaction is open while a request is out. A run has 20 seconds; a
  request is begun only with 17 seconds left, else `{ again: { afterSeconds: 0 } }`.
- Models: see "Step outline".

## Requirements

Paths without a folder are below `packages/server/src/advertising/results/`. "Alarm" is `adsAlarm`.

### Tables

**Q41.1701 `tenant/4160_ads_results.sql`.** The rules of TADS Q41.1111 (`tenant_id` first in the
key, `tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory, length and size checks).
- `tenant.ads_results` (`tenant_id, id`): `event_key text` (Q41.1709), `type_id`, `record_id` (the
  sale; null after erasure), `lead_type_id`, `lead_id` (null after erasure), `person_ref uuid`
  (Q41.1721), `origin_id`, `origin_at`, `platform`, `account_id`, `campaign_id`, `ad_group_id`,
  `ad_id` (our ids, copied from the origin), `kind` (only `won`), `won_at`, `value_minor`,
  `currency` (as in the record), `sent_value_minor`, `sent_currency`, `target_id`, `state`,
  `reason`, `ready_at`, `attempt smallint`, `sending_at`, `first_sent_at`, `maybe_taken boolean`,
  `sent_at`, `sent_with jsonb` (names only: which click id, lead id yes or no, hashes yes or no,
  consent, country rule), `sent_external_id` (the platform's id of the account it went to),
  `batch_size smallint`, `correction jsonb` (Q41.1718: its own state, value, times and number),
  `counts boolean` (it is a customer today), `erased_at`, `error jsonb` (class, code and field;
  never a message). **Unique `(tenant_id, event_key)`; unique `(tenant_id, type_id, record_id,
  kind)`.** Indexes `(tenant_id, state, ready_at)`, `(tenant_id, won_at)`, `(tenant_id,
  lead_type_id, lead_id)`.
- States: `waiting` (with `reason`), `ready`, `sending`, `sent`, `doubt`, `unsure`, `refused`,
  `skipped`.
- `tenant.ads_result_people` (`tenant_id, key_hash, type_id, record_id`): `seen_at`. `key_hash` is
  the SHA-256 of tenant id, kind (`email`, `phone`) and the normalized value. Only leads that have
  an origin with a platform stand here. Index `(tenant_id, type_id, record_id)`.
- `tenant.ads_result_looks` (`tenant_id, type_id, record_id`): a sale that was won and has no lead
  yet: `won_at`, `why` (`no_address`, `no_lead`, `ambiguous`, `no_origin`), `next_at`, `until`.
- `tenant.ads_result_settings` (`tenant_id`): `binding jsonb`, `set_by`, `role_id uuid`,
  `started_at`, `feed_cursor text`, `feed_epoch int`, `people_cursor jsonb`, `people_done boolean`,
  `unmatched jsonb` (counts by reason and month), `checked_at`, `version int`, `updated_by`.
- `tenant.ads_result_targets` (`tenant_id, id`), unique `(tenant_id, account_id, number)`:
  `platform_id`, `name`, `number smallint`, `state` (`making`, `ready`, `choose`, `gone`),
  `made_at`, `ours boolean`, `choices jsonb` (at most 50, id and name), `attempt`, `next_at`.

The design's row `4160` has one table; the others are needed by the rules below.

**Q41.1702 `platform/4161_ads_results.sql`.** `ads_platforms` gets `results_off_at`;
`platform_api.ads_results_off(platform)` → boolean, the row `all` counted in; `ads_due.kind` also
`results` and `results_scan`; the alarm codes of Q41.1724. **Each closed list this file rewrites is
taken from the newest migration in `main` and extended** (TADM's `4122`, TADP's `4132`, TADA's
`4142` and TADI's `4152` rewrite some of them too, and a fresh database runs the files by number);
the constants `ADS_DUE_KINDS` and `ADS_ALARM_CODES` get the same entries and their test names every
value of every track. No new platform table, so `RESTORE_OUTSIDE` and `tenants.delete` do not
change.

### Which record is won, and by whom

**Q41.1703 The types are found by their shape.** `binding.ts`, pure rule `findSale(schema, lead)`;
no record type's name stands in the code. The sale type is the one live type of the tenant's
published configuration that has:
1. a choice field with an option whose id is `won` (the wire's own word for the result), and
2. one way to the person, the first that fits: `self` (it is the lead type), `lead` (a reference to
   the lead type), `person` (a reference to a type with a field of type e-mail), `own` (an e-mail
   field of its own); and
3. optional: a money field, the value.

**Two references of the way `person`:** the type that itself refers to the other one is taken (a
person belongs to a firm, not the firm to a person); so the CRM template binds by itself. Any other
tie (two types, two choice fields, two money fields, two references without that sign): nothing is
guessed, the binding stays empty, alarm `results_unbound` once a day, and staff name it (Q41.1726).
Stored are ids only: type, field, option, value field, way, **reference field**, person type, e-mail
and phone fields. A binding whose ids are gone or have another type is stale: nothing is read, the
rule runs again. `templates/crm/ads/results.json` holds the expected result for the CRM template;
only a test reads it.

**Q41.1704 The role that reads.** Records are read as a role, never as the system. `roleFor` takes
the first role, in the order of the published configuration, that holds **no grant**, and may read
the sale type, the person type and the lead type without a condition (`when`, `via`) and see every
bound field. None: alarm `results_unbound`, staff name a role; one with a grant is refused
(`role_too_wide`). The rule is checked before every run (the role can be widened, narrowed or
deleted afterwards). The store is cut to these three types with `restrictStore` and only `getMany`,
`get`, `history` and, in the full pass of Q41.1705, `list` are called: a test wraps the store and
fails on any other method.

**Q41.1705 Finding sales that were won.** `scan.ts`, job `advertising.results-scan` (queue
`automation`, feature `advertising.results`), a schedule every 60 seconds with `due` for the kind
`results_scan`. A scan that saw a change of the sale type makes the next one due after 1 hour;
without one the wait doubles, up to 6 hours. So 5,000 quiet tenants are about 14 small scans a
minute. The job reads the change feed from `feed_cursor`, at most 20 reads a run, keeps the ids of
the sale type, and looks at the records with `getMany`. For each one that is won now and has no row
in `ads_results`, Q41.1706 runs. For each that has a row: Q41.1718.
- **The cursor** moves in the same transaction as the rows of that page, so a kill repeats a page
  and changes nothing. With `overflow` it moves to the `txid` of the last row read and that number
  is read again; without it to `horizon`. When one transaction alone fills a read, the alarm
  `results_gap` says so and the full pass below follows.
- **A gap** is: no run for more than 13 days, another `epoch` than `feed_epoch`, or a cursor above
  the horizon. Then alarm `results_gap`, the cursor and epoch are set to now, and a **full pass**
  lists the sales that are won, by `id`, in pages of 200 and at most 10,000; where the record store
  refuses such a list, the alarm says that nothing was looked at.
- **Nothing from before the switch.** `started_at` is the instant of the first run and never
  changes. A sale is taken only when `won_at` is not before it: an old customer whose record is
  edited today stays unknown. A sale won while the feature was off for a time is taken when it is
  switched on again, if it is young enough to be sent; else its row says `too_old`.
- A sale won and set back between two scans is never seen, which is right.

`won_at` is the instant of the newest entry of the record's `history` that changed the field to
`won`, or of its creation with that value. No such entry readable: no row, counted as `no_time`; a
guess would make an old sale look new.

**Q41.1706 Which lead it was.** `match.ts`. The people table (Q41.1707) is brought up to date first,
in the same run; while it is not complete (`people_done` false) no sale is judged and `feed_cursor`
stays. Then, by the bound way:
- `self`: the sale. `lead`: the record the reference names.
- `person`, `own`: the normalized e-mail address of the person (of the sale) is looked up in
  `ads_result_people`; without an address the phone number, when it can be read as an international
  one. Each hit is **read again** with `getMany` and counts only when its e-mail or phone is still
  equal: a copy is never believed. Leads with the same address are one person: all of them count, at
  most 5. More than 5 (a shared address), or two leads by phone alone: `ambiguous`.
- **In every way, also `self` and `lead`,** the other leads with the same address are looked up as
  well, for the consent of Q41.1710: a `denied` on another lead of this person must be seen.
- No lead, no address, or no origin of a platform before `won_at`: a row in `ads_result_looks`, not
  in `ads_results`. It is looked at again once a day for 14 days, because the address or the origin
  can come later; then it goes and is counted in `unmatched`. Most sales end here; staff see the
  numbers by reason.

**Q41.1707 The people table.** `people.ts`. `people_cursor` begins at the **oldest** origin with a
platform and goes on by `created_at` and id with an overlap of one hour, in slices of 4 seconds
(`again`), until it has reached now: then `people_done` is true. Each run then reads what is new,
reads those leads and writes their hashes. A changed lead in the feed that has rows is written anew;
a deleted one loses them. Once a day at most 1,000 leads are compared again, oldest `seen_at` first.
Rows go with the origin: after 25 months, on deletion, on erasure. **The table is used for matching
only**: no procedure, log line, alarm or job payload holds a hash.

**Q41.1708 One advertisement gets it.** `originsForResults` gives the origins of the leads found.
The result belongs to the **newest origin with a platform whose `at` is before `won_at`**, and to no
other: a person who came by Google in March and by Meta in May is one customer, of Meta. None before
`won_at`: no row (Q41.1706). When that origin may not be used, no older one takes its place: else a
refusal would only move the person's data to another platform.

**Q41.1709 One row, one key.** The row is inserted with `on conflict do nothing` on the sale, in the
transaction of the page. `event_key` = the row's own `newId()`: it holds nothing about the person
and cannot be recomputed from a record. **A sale has one result for ever**: lost and won again, a
stage renamed, a new binding or a second scan never make a second one. The row is written for every
match, also when it may not be sent: the report counts it (Q41.1721).

### Whether it may leave

**Q41.1710 One rule for consent.** (Design 10.4; NOTES section 8, TADF and TADT: the wires differ,
so the rule stands here, before every wire.) `consent.ts`, pure, `mayLeave(input)`:

| Consent of the origin | Protected person | Not protected |
| --- | --- | --- |
| any origin of this person says `denied` | nothing leaves: `skipped`, `denied` | the same |
| `granted` | own ids and hashes, `consent: 'granted'` | the same |
| `unknown` | nothing leaves: `skipped`, `consent_missing` | **own ids only, no e-mail, no phone**, `consent: 'unknown'` |

- **Protected** is a person when any of these is a protected country: the origin's `country`; the
  country of the phone number (`libphonenumber-js`, when it is international); and, when the origin
  has no country, any country among the tenant's `legal_entities`, and the places of the campaign
  the origin names. **Nothing known at all counts as protected.** `countries.ts` holds the 32 codes:
  the EU's from `isEuCountry`, and `IS`, `LI`, `NO`, `GB`, `CH`; a test names each.
- With `unknown`, Microsoft takes nothing: `skipped`, `consent_missing`, without a request.
- The rule is asked in the claim (Q41.1713) with rows read in that transaction, not when the row was
  made: consent taken back a second before the claim stops the result. What was claimed before can
  still leave, at most 20 seconds later.
- **There is no override**: no input of a procedure, no setting and no staff right turns a `skipped`
  for consent into anything else. `setOriginConsent` with `granted` (the person agreed later)
  changes no record, so the feed does not show it: once a day the scan asks the rule again for rows
  skipped for consent that are still young enough, and makes them `ready`.

**Q41.1711 What a request holds.** `payload.ts`, pure, builds a `WireResult` and is the only place
that does: `key` = `event_key`; `kind` `won`; `at` = `won_at`; the value of Q41.1712; **only the
click ids of this platform** (Google `gclid`, `gbraid`, `wbraid`; Meta `fbclid`; Microsoft
`msclkid`; TikTok `ttclid`; LinkedIn `li_fat_id`); `platformLeadId`; `email` and `phone` only when
Q41.1710 says hashes; no name, no address, no record id, no title, no text of any field.
- A click id or lead id that holds `@`, or whose digits are the digits of this person's phone number
  (compared without `+` and leading zeros), is left out: Microsoft and LinkedIn would take a bare
  number as an id and it would leave unhashed.
- A bare `fbclid` needs the instant of the click. Given is `fb.1.<ms>.<fbclid>` with `landed_at`,
  else with the origin's `at`; the wire takes that form as it is. Never the time of the sale.
- Nothing left to find the person by: `skipped`, `no_id`. TikTok without a lead id is always that.
- The e-mail and phone are read from the lead's record at the claim, live in memory for that run,
  and stand in no row, log line, job payload, alarm or error. `sent_with` keeps names only.

**Q41.1712 The value.** The amount of the money field at the claim, always handed over in the
**account's** currency: another one is converted with the ECB rate of the day of `won_at`, half away
from zero. No rate, no amount, or an amount below 0: no value, and the result goes without one. So
no wire meets a foreign currency (Microsoft would refuse, LinkedIn and TikTok would drop the value
silently). Kept in `sent_value_minor`, so that a second try sends the same.

### Sending

**Q41.1713 The claim.** `claim.ts`. The record store reads on a connection of its own, so records
are never read while a row is locked. In this order:
1. **Look**, without a transaction: the records of up to `min(maxResults, 200)` ready rows of **one
   account and one target**, by the bound role; still won (else `skipped`, `not_won`), still there
   (else Q41.1719), the value.
2. **Claim**, one transaction: lock the rows (`for update skip locked`), then check from rows read
   now: the state is still `ready`; the feature; `ads_results_off`; the billing stage; consent, from
   `record_origins`; the age; the account and the hold (Q41.1714); the target (Q41.1715). All right:
   `sending`, `attempt + 1`, `sending_at`, the value, the target, `sent_external_id` and
   `sent_with`. `first_sent_at` is set at the first claim and never again.
3. **Look again**, after the commit and right before the request is built: a record that is gone or
   has another `version` than in 1 is taken out of the batch. When it was never sent before: back to
   `ready` or, gone, to Q41.1719, with `first_sent_at` and `maybe_taken` cleared. The e-mail and
   phone used are those of this look.

Two workers: a row is in one batch only. `maybe_taken` is set in the claim and cleared only by an
answer that says for certain that nothing was taken. **While it is set, the row is sent again only
to the `target_id` and `sent_external_id` it was sent to**: the platform knows the key in that place
only. Another target or account today, that one gone, not won any more, no consent, too old: the row
ends `unsure`, never `skipped` and never in a second place.

`ready_at` is the latest of: `won_at` plus 2 hours (somebody clicked wrong); `origin_at` plus
`waitMinutesAfterClick` of the binding; `made_at` of the target plus 6 hours at Google and 2 at
Microsoft. Age, as data in `rules.ts`: now less `won_at` at most 90 days (Google, Microsoft,
LinkedIn), 6 days (Meta), 27 days (TikTok); `won_at` less `origin_at` at most 90 days at Google,
Microsoft and LinkedIn and 28 at TikTok, no bound at Meta. Older: `skipped`, `too_old`, no request.

**What waits, and who wakes it.** Every row in `waiting` has a `ready_at` for its next look; a claim
that still finds the reason sets the next one:

| `reason` | Next look | Ends |
| --- | --- | --- |
| `billing` | every 24 hours | when paid, or `too_old` |
| `account` (not usable, sign-in, no route now) | after 1, 6, then every 24 hours | when it works, or `too_old` |
| `target` (being made, too new, staff must choose) | every hour; `chooseTarget` at once | when it is there, or `too_old` |

Too old is asked first at every look, so nothing waits for ever.

**Q41.1714 The right account, or nothing.** A result goes to the account the click belongs to and to
no other. `account.ts`:
1. The account row of the origin, of this tenant. **An origin without an account** (a click id on a
   landing address without our marker): `skipped`, `no_account`; the tenant's only account is not
   guessed. Closed and connected again it has a new id: then the active row with the **same platform
   and `external_id`**. Never another account of the tenant on that platform.
2. `status` `active`, `usable`, else `waiting` (`account`), until it is too old.
3. `ads_route_since(platform, 'account', external_id, tenant_id)` must be **not null and not later
   than `origin_at`**. Later means that the account was given up or lost in between and may have
   been somebody else's: `skipped`, `account_moved`. Null: `waiting`, `account`.
4. The route is asked again after the answer. Gone meanwhile: the row keeps its state, alarm
   `results_wrong_account`: the one second that cannot be closed is seen.
5. The row given to `callWire` is the account's; the platform's id is read from it by the door
   (TADH), never from a job payload or a procedure.

**Q41.1715 Targets.** `targets.ts`. One target per account, `kind: 'won'`, named `Customers won
<marker>`, the marker 12 characters of `objectMarker(accountId, 'results', <number>, null)`: at most
40 characters and unique at Microsoft, where the name is the id.
- Made when the first row of that account is ready, not before: a tenant without a customer from
  advertising gets nothing in its account. `listConversions` first (all pages); ours by name: taken.
- `createConversion` is a change with a possible lost answer: state `making`, then the list is read
  until the name is there; it is made again only after two complete lists without it, 60 seconds
  apart. `conflict` (Meta: the account has a dataset already): one in the list: that one, `ours`
  false; several: state `choose`, alarm `results_target`, staff choose from `choices`.
- **LinkedIn counts only what existed when the rule was made**, and no operation adds to it. Its
  campaign is **our ad group** (our campaign is its campaign group). A result whose ad group is
  newer (`first_seen_at`) than every rule of the account gets a new rule with the next number: at
  most one a day and 20 per account, then alarm `results_target`. The target is the oldest rule that
  is newer than the ad group; an origin without an ad group takes the newest rule. A rule ties at
  most 200 campaigns; an account with more (a connected one) may lose results there: staff see it in
  `results.setup`.
- TikTok: `crm:` targets only; `offline:` ones cannot be made and are not used.
- `notFound` for a target: state `gone`, a new one at the next number, once a day at most, for
  results that were never sent.
- The id is made known to the door with `noteAsset(tx, { accountId, kind: 'dataset', key:
  'results:<number>', … })`. **No row of kind `conversion` is written to `ads_objects`:** TADA would
  bid for conversions because of it, and TADP would believe that leads are counted there and pause
  ad groups that bring leads nobody counts. A test reads both conditions with a target made.

**Q41.1716 Sending and what came back.** `send.ts`, job `advertising.send-results`, queue
`automation`, feature `advertising.results`; a schedule every 300 seconds with `due` for the kind
`results`, `dueLimit` 1,000. After the commit that makes a row ready, `ads_due_put(tenant_id,
'results', ready_at)` is called: a platform function, so it is a hint and never part of the
transaction. A kill in between is healed by the daily scan, which does it again for what is overdue;
a test kills there. One request per run, by `callWire(env, 'sendResults', …)`. `answers.ts`, one
table, one test per line. **First: the same class and code on every entry that was sent, in a batch
of two or more, is an error of the request**, whatever `outcome` it carries (Meta, Microsoft); a
batch of one is an entry. Then, by class before outcome:

| Answer | The rows of the batch |
| --- | --- |
| `ok`, an entry without error | `sent`, `sent_at` |
| `ok`, an entry `not_processed` or `batch_rejected` | `ready` at once, `attempt` not counted |
| An entry with class `invalid`, `policy`, `notFound` and `not_applied` | `refused`, the code; `too_old`, `in_future`, `no_match_key`: `skipped`; Microsoft 5615 and Google's "too new": `ready` after 2 and 6 hours |
| An error of the request, class `invalid`, `policy`, `conflict` | the batch is halved: `batch_size` of its rows becomes half, `ready`, no attempt counted; the next claim takes only rows of one `batch_size` together and no more than that. At 1: `refused`, alarm `our_mistake`. At Meta, whose outcome is never certain, the same keys go out again within the 40 hours of Q41.1717 |
| An error of the request, Google's "too new" (class `rate`, 6 hours) | `ready` after 6 hours, no attempt counted; **never given to `noteRate`**: it would hold up the account's other traffic |
| class `rate`, `quota`, on the request or on every entry; `not_sent` with `paced` | `ready` after the wait, at least 1 minute; `noteRate` as TADS does it |
| class `auth`, `permission`, on the request or on every entry; `not_sent` with `sign_in_again` | `waiting`, `account` |
| `not_sent`, `platform_stopped`, `feature_off`, `not_available` | `ready` after 1 hour |
| `not_sent`, `no_account`, `wrong_account` | `skipped`, `account_moved`; alarm |
| `lost`; any other error with `outcome: 'unknown'`; Meta's `count_mismatch`; a row still `sending` 2 minutes after `sending_at` | `doubt` (Q41.1717) |
| `build` throws | `refused`, alarm `our_mistake`; nothing was sent |

At most 8 attempts that count, then `refused`, `gave_up`, alarm; with `maybe_taken` set it becomes
`unsure` instead. The order of answers is matched by `key`, never by position alone; an answer with
another number of entries or an unknown key is `doubt` for the batch.

**Q41.1717 In doubt: never twice, and never lost without a trace.** `rules.ts` says per platform
what a second send does:

| | May be sent again | Else |
| --- | --- | --- |
| Google | to the same target of the same account: the same key counts once | `unsure` |
| Meta, TikTok | within 40 hours of `first_sent_at` (the platform says 48) | `unsure` |
| Microsoft | when `msclkid` was in it: same click id and time | `unsure` |
| LinkedIn | never: no page says what a repeat from a server does | `unsure` |

A second send has the same key, time, value, target and kinds of ids; when consent or a record
changed so that it would hold less, it is not sent and the row is `unsure`. `unsure` is an end: the
row is never sent again, stands in the staff's list with its reason, and counts as a customer in the
report. **So a result is counted at most once at the platform, and each one whose request may not
have arrived is named.** What a platform took and did not count afterwards is not seen here:
`docs/HUMAN_TODO.md` 41-TADC-2 compares one account by hand. Meta's rule for two sends from a server
is not confirmed on its page: `docs/HUMAN_TODO.md` 41-TADC-2; one line of `rules.ts` changes it.

**Q41.1718 Corrections.** A scan that finds a sale with a row changed:
- **Before it was sent:** the claim reads everything new. Not won: `skipped`, `not_won`; won again:
  `ready`. The row is the same one.
- **After it was sent, at Google:** another amount, or not won any more, within 30 days of
  `sent_at`: the same key goes out again to the same target with the new value, or with value 0.
  Google replaces the value and counts once
  (developers.google.com/data-manager/api/devguides/events/google-ads/conversion-adjustments, read
  22 December 2026). At most 3 corrections, at least 24 hours apart. **A correction is no state of
  the row: the row stays `sent`** and `correction` holds its own state. It passes consent, age,
  account, hold, target and switches like a first send, but not "still won". When it may not leave,
  or fails for good, only `correction` says so. One in doubt is sent again: the same key and value.
- **At the other four:** nothing is sent; `reason` `changed_after_sent`. Meta, LinkedIn and TikTok
  have no way on their pages; Microsoft has one (`ApplyOfflineConversionAdjustments`) that is not in
  its wire (`docs/research/advertising-wire-microsoft.md`): a second operation for TADB2 if wanted.
- `counts` always follows the record: the report is right even where the platform is not.

### A person who is erased

**Q41.1719 Deletion and erasure.** `erase.ts`; job `advertising.results-clean` on `record.deleted`
(queue `bulk`, **feature `core`**, so that it also runs for a tenant that switched results off):
**`first_sent_at` decides, never the state.**
- **Null, never sent:** the row becomes `skipped`, `erased`. It can never leave: step 3 of the claim
  reads the records again and takes a missing one out, so a job that runs late changes nothing.
- **Set, whatever the state now** (`sent`, `sending`, `doubt`, `unsure`, or `ready` for a second
  try): it cannot be taken back; a row on its way ends `unsure`, `erased`. None of the five
  platforms offers a call that deletes one uploaded person, on the pages read on 22 December 2026
  (Google's, Meta's, Microsoft's, LinkedIn's and TikTok's pages on conversions; Meta says that
  contact data is deleted after matching and event data kept at most two years,
  facebook.com/legal/terms/businesstools). No correction and no second try is sent from then on.
- **In our row:** `record_id`, `lead_id`, `person_ref`, `origin_id` and the names in `sent_with`
  become null, `erased_at` is set; the rows of `ads_result_people` go. Kept are platform, account,
  campaign, ad, day, amount and state: no person can be found from them, and the count of customers
  stays right. The unique key does not come back to life: a deleted record is not brought back.
- `eraseResults(tx, { typeId, recordId })` does the same as a function for the erasure of a person
  (T12I, not built) and **returns where the person's data went**: `{ platform, accountId, sentAt,
  hashes: boolean }[]`, because the tenant has to be able to tell the person and the recipients. The
  clean job writes the same list, without a person, into the audit row. A correction counts: the
  list names every place that ever got something.
- The deletion of the lead or of the person record counts like that of the sale.

**Q41.1720 Keeping.** A row stays as long as its sale exists: it is what keeps the result from being
sent a second time (Q41.1709). Rows of erased people are deleted 25 months after `won_at`. The daily
slice (`bulk`, feature `core`, 1,000 rows, 4 seconds) also ends `ads_result_looks` and people rows
whose origin is gone. Click ids are never copied into this track's tables: TADI empties them after
120 days. The report reads 25 months.

### Figures

**Q41.1721 Customers in the report.** (Q41.15) `figures.ts` registers a provider with
`registerOutcomeFigures`: `leads` 0 and `customers` from `ads_results` rows with `counts`, by
platform, day, campaign, ad group and ad. **A customer is a person, not a sale:** of several sales
of one person at one advertisement the first counts. `person_ref` is the id of the oldest matched
lead. The day is the day of `won_at` in the account's zone. Rows that were not allowed to leave
count too: the tenant may count its own customers. Cost per customer is `ReportRow`'s
`costPerCustomerMinor`, computed by TADS; this track computes no cost.
- **Several providers are added up** by (platform, day, campaign, ad group, ad); TADI gives leads,
  this one customers. One that throws loses its own rows only; `leadsFrom` is `crm` when the
  provider of leads (TADI's) answered. The specs before this one do not say it. When the merged code
  keeps only one provider, TADCS13 makes it a list by name, in that file.
- Without the feature the provider gives nothing, and `customers` is 0 as before.
- `customersOf(db, { from, to })` gives the same sums to TADP (`split_accounts`) and TADX.

### Switches, alarms, staff

**Q41.1722 One tenant off.** The feature key `advertising.results` starts off. Without it: no scan,
no target, no request; ready rows wait and most become too old. Deleting and keeping go on. The stop
switch of advertising (TADS) does **not** stop results: it stops spending, and a customer won from
last month's click is still one. A closed account does.

**Q41.1723 All tenants off, without a deployment.** `node tools/ads/platform-switch.mjs
--results-off [<platform>|all] --reason "<text>"` and `--results-on`: sets `results_off_at` with a
staff audit row. Asked in every claim, kept in memory for at most 30 seconds: no request begins
later than 50 seconds after the switch. `sealed_at` (TADS) stops the door itself.

**Q41.1724 Alarms.** New codes: `results_unbound`, `results_gap`, `results_target`,
`results_wrong_account`, `results_refused` (more than 10 % of at least 50 results of a tenant in 7
days). Ids and codes only, each at most once a day per tenant and account. `defineAlertRule` for
`results_wrong_account`.

**Q41.1725 Exports.** `advertising/index.ts` gains `customersOf`, `eraseResults`,
`setResultBinding`, `chooseResultTarget`, `resultsFor` (staff list). Not exported: `mayLeave`,
`payload`, the claim, the people table; a test proves it, and that `callWire` with `sendResults` is
called from `send.ts` only.

**Q41.1726 Staff procedures.** Router `admin.advertising.results`; a staff procedure writes rows and
queues a job, never waits for a platform, and leaves the tenant's and the staff audit row. No
procedure for the tenant: the report shows its customers.

| Procedure | Permission | Does |
| --- | --- | --- |
| `results.list` | `advertising.read` | `{ tenantId, state?, accountId?, cursor }` → id, platform, account, campaign, `won_at`, state, reason, attempts, which kinds of ids left. **No amount, name, address, record id or hash** |
| `results.setup` | `advertising.read` | binding by field names, role, targets with `choices`, last scan, counts by state for 30 days, `unmatched` by reason |
| `results.setBinding` | `advertising.manage` | `{ tenantId, expectedVersion, binding?: { typeId, fieldId, optionId, valueFieldId?, way, referenceFieldId?, emailFieldId?, phoneFieldId? }, roleId? }`; without a binding the rule of Q41.1703 runs again; each id is checked in that tenant's published configuration |
| `results.chooseTarget` | `advertising.manage` | `{ tenantId, accountId, platformId }`, one of `choices` |

There is no "send again": what is right to repeat repeats itself.

### Proof

**Q41.1727 The simulated platform takes results.** `packages/server/test/advertising/sim/results.ts`
adds the three operations to TADS's simulated wires, with the table "What the five wires do with
results" as switchable traits: Google's replacing key and whole refusal; Meta's 48 hours and count;
Microsoft's name as id, 5615 and click id with time; TikTok's `crm:` targets; LinkedIn's rules that
know only older campaigns, and its repeats, once counted twice and once not. It keeps what it
counted; that is the witness. Fixtures are written from the wires' own ones, before the code.

**Q41.1728 Attack cases, written before the code.** `test/advertising/results/attacks/*.json`, run
as TADS's are. At least:
1. **Consent:** denied after the scan, after the claim, between two tries; one of two leads of a
   person denied; a German phone number with the country `US`; no country anywhere; a Swiss, a
   Norwegian, a British person; a Spanish campaign of an American firm; granted later.
2. **Twice:** two workers; a kill at each point of Q41.1713 to 1717; won, lost and won again; a
   second binding; the same person with two leads; an account closed and connected again between two
   tries; a target made twice after a lost answer; a repeat after 41 hours; a target that is gone,
   or an account with a new row, between two tries; a correction to 0, and one that consent stops;
   200 rows with one bad one at each platform; an old sale edited; a sale edited three years later.
3. **The wrong place:** an account that moved to tenant B between click and sale, between claim and
   answer; lost and got back; two accounts of one tenant on one platform; a sale, a lead, an origin
   and a target of B in a job or procedure of A; a click id of Meta in a result for Google.
4. **Leaks:** an e-mail address as click id, a phone number as `msclkid` and `li_fat_id`; a name in
   an amount's field; every log line, event, audit row, alarm, job payload, staff answer and error
   searched for the person's data and for a hash.
5. **Shape:** two types with a `won`; a reference loop; a type with 60,000 records without an index;
   the role widened, narrowed or deleted between two pages; an option `won` renamed or removed.
6. **Erasure:** in each state; at the moment of the claim; the lead but not the sale; with results
   switched off.
7. **A platform that lies:** fewer answers than entries, foreign keys, another order, `200` with an
   error, a name of ours on a foreign target.

**Q41.1729 KAD5: sent twice or lost.** `node tools/kpi/ads-results.mjs --only KAD5 [--results <n>]
[--seed <n>] [--plant <name>|all] [--gate]`: 10,000 sales over 50 tenants and the five platforms
with the set clock, 5 % lost answers, 5 % refused batches, a process killed with `SIGKILL` at least
500 times (before the row, after it, after the claim, after the request arrived, before the record,
while a target is made), two workers in a quarter of the runs, sales changed, erased and won again,
accounts closed and connected again. By the simulator's count: **counted twice 0; lost 0**, where
lost means: allowed to leave, not taken there, and neither our row nor `unmatched` says so
(`unsure`, `refused`, `skipped`, `waiting`). `unsure` is printed per platform: 0 at Google; at Meta
and TikTok only after 40 hours without an answer. A run in which one of the kill points or states
never occurred fails. Planted faults that must be found: `no_claim`, `key_per_try`,
`doubt_as_failed`, `doubt_as_sent`, `repeat_linkedin`, `repeat_after_window`, `batch_error_for_all`,
`cursor_before_rows`, `overflow_to_horizon`, `epoch_ignored`, `other_target`, `people_not_done`. The
feed is also reset and overflows in the run. At most 20 minutes on 4 processors, one database per
child, all removed at the end.

**Q41.1730 KAD26: only what is allowed, only to the right place.** `--only KAD26`: 10,000 generated
results over every combination of consent, country, phone country, places, ids, platform and moved
account. (a) A separate oracle (a table written from Q41.1710 and Q41.1714 before the code, by the
test step) against what the simulated platform received: a result without consent 0; hashes with
`unknown` 0; a result in an account that is not the click's, or of another tenant, 0; allowed and
not sent without a reason 0. (b) The same inputs go through `sendResults.build` of **every real wire
package in `main`**, and the bytes of address, headers and body are searched for the plain e-mail,
the phone number in five spellings, the name and the record ids: 0 hits. Planted:
`ask_consent_at_scan`, `hashes_when_unknown`, `country_unknown_is_free`,
`other_account_same_platform`, `hold_not_checked`, `phone_as_click_id`.

**Q41.1731 KAD27: 5,000 tenants.** `--only KAD27`: 5,000 tenants with the feature on, 20 sales a
month each, 500 with none, 10 with 60,000 records of the type and 100,000 changes a day; answers in
300 ms, the paces of TADH. With one worker: every result leaves within 1 hour of `ready_at`; a scan
of a tenant without changes needs at most 10 statements; the scans of all take at most 10 % of the
worker's time. The largest number the cron drain alone carries is recorded for `docs/RUNBOOK.md`.
**The normal pages: nothing.** No code of this track runs in `records.*`, `config.*` or the home
page; the statement counts of `records.list`, `.get`, `.create`, `.update` and the home page are
equal with the track on and off; p95 of `records.list` while results leave is at most 1.05 × of
without. Deleting a record starts one more small background job.

**Q41.1732 KAD28: off.** `--only KAD28`: with results leaving in 200 tenants, the key of one tenant
and then the switch for all: requests that begin later than 50 seconds after it: 0; after switching
on again nothing is counted twice.

**Q41.1733 Isolation and permissions.** (K1, K2) `isolation-inputs/advertising-tadc.ts`,
`isolation-jobs/advertising-tadc.ts`, `ads_results_off` in `isolation-inputs/platform-api.ts`; the
staff matrix for each staff procedure without its permission.

**Q41.1734 Documents.** `docs/ARCHITECTURE.md` (from sale to platform, the consent table, "in
doubt"), `docs/HOWTO.md` ("Change what a platform is told", "A platform repeats safely: change one
line"), `docs/RUNBOOK.md` (results wait; a target must be chosen; all results off; a person asks
where the data went), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`,
`docs/HUMAN_TODO.md`: `41-TADC-1` (the lawyer: the consent table, own ids with `unknown` outside the
protected countries, the platforms as recipients in the tenant's privacy notice, and our role
towards the tenant), `41-TADC-2` (one live check per platform, by the binding's command: the same
key twice from a server at Meta and LinkedIn; what the platform counted of what it took),
`41-TADC-3` (Google's terms for customer data and Meta's dataset have to be accepted by a person in
each account; points to the lines of TADG and TADF).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD5 results counted twice, or lost without a word; jobs killed or run twice | 0 of 10,000; each planted fault found | `node tools/kpi/ads-results.mjs --only KAD5 --gate`; `… --plant all --gate` |
| KAD26 without consent, too much, or to the wrong account or tenant; plain data in a request | 0 of 10,000; each planted fault found | `… --only KAD26 --gate`; `… --plant all --gate` |
| KAD27 5,000 tenants; pages not slowed | within 1 hour with one worker; equal statements; p95 ≤ 1.05 × | `… --only KAD27 --gate` |
| KAD28 switched off, one tenant and all | 0 requests begun after 50 seconds | `… --only KAD28 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |

`KAD26` to `KAD28` are new numbers after TADM's last (`KAD25`); TADX takes `KAD29` to `KAD32`. Each
result goes to `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing: the feature key is off. Then, tenant by tenant, the advertising report shows customers and
the cost of one; no page changes. `Deploy:` line of the plan: "migrations 4160 and 4161 run; no
variable is needed; nothing runs until `advertising.results` is on".

## Frozen clauses changed

Only lists that grow: tenant tables, client-role grants, functions of `platform_api`, staff
procedures, feature keys. A file under `test/contract/` or `docs/contracts/` that must change for
them gets its line in `docs/DECISIONS.md`, `pnpm contract:record` and an independent review. No new
system importer. No change to the machinery of K1 and K2.

## Out of scope

- `qualified` and `lost` as results. The wires know them; the first version tells customers only
  (Q41.14). The column `kind` is there.
- Real platforms: conformance and live checks (the bindings; the later merged of TADC and a binding
  runs the results part of its conformance test), Google's status of sent results
  (`requestStatus:retrieve`), Microsoft's adjustments, Meta's allow-listed CRM datasets.
- Asking a person for consent, tracking visits, click ids of website visitors: part 45, which calls
  `recordOrigin` and `setOriginConsent`. Until then only lead forms have origins, their consent is
  `unknown`, and so **in protected countries nothing leaves at all**.
- Lead finding: its origins hold no platform, so nothing is sent for them
  (`autobuild/specs/part-39/HANDOVER.md` on `claude/final-build-tlfr`: "It holds no click id, so
  TADC sends nothing for it"). Its shared budget does not touch this track: results cost nothing.
- A field or a reference in the CRM template that ties a sale to a lead. Erasing a person: T12I.
- A workflow event or a meter for results: nobody asked.

**Points of `NOTES.md` section 8 for this track, and where they are answered**

| Point | Here |
| --- | --- |
| TADT, TADL: consent `unknown` differs per wire; LinkedIn has no field: one rule | Q41.1710 |
| TADB: a goal's id is its name; an empty list when all are refused | Q41.1715, Q41.1716 |
| TADG: one bad event fails the request, `not_processed`; `maxResults` measured at 450, not 300 | Q41.1716, Q41.1713 |
| TADL: later campaigns are not tied to a rule | Q41.1715 |
| TADF: no instant of an `fbclid` | Q41.1711 |
| TADS: `callWire` only; own binding, not `ads_settings.bindings` | Q41.1716, Q41.1701 |
| TADI: another way to its type's words than reading `templates/` | Q41.1703 |
| TADM, TADI: accounts that move | Q41.1714 |
| Part 39 shares the budget; a ledger kind `shared`; `paidDays` (TADY) | not touched: this track reads and spends no money |
| Adding a line to lists TADS keeps | Q41.1702: `results` in the due kinds, alarm codes |

## Decisions taken by default

1. **With consent `unknown`, only the platform's own ids leave, no hashes.** Design 10.4 lets a
   result leave when consent is not denied and does not say with what. Outside the protected
   countries that costs almost nothing, because a lead form always gives an id.
2. **Nothing known about the country counts as protected.** Design 10.4 takes the account's country;
   an account has none. The strictest reading of what is known.
3. **One sale goes to one platform, the last advertisement before it.** Telling two platforms would
   count one customer twice.
4. **The change feed instead of events.** Events are lost while the feature is off and cost a job
   per edit. The price: up to six hours later, which nobody notices, and the care of Q41.1705 for
   its epoch and its limit.
5. **Nothing from before the switch.** An old list of customers is not what the owner asked for.
6. **`unsure` as an end.** For LinkedIn, and Microsoft without a click id, "never twice" and "never
   lost" cannot both hold after a lost answer. Twice would falsify what the platform learns and the
   tenant's cost; a missing one is named.
7. **A customer is a person in the report; each sale is a result at the platform**, because its
   value is what the platform learns from.
8. **Meta's bound is the age of the sale (7 days), not of the click.** The kernel's
   `resultMaxAgeDays` calls it days between click and result; the wire and Meta's page mean the age
   when it is sent. The wire wins. The kernel's value is not used here.
9. **Results go on after the tenant stopped advertising**, as leads do.
10. **No `conversion` row in the mirror** (Q41.1715): two other tracks read it as "leads are
    counted".
11. **Values in the account's currency**, converted here, so that five wires behave alike.
12. **17 steps instead of 10**: the check of the merged tracks, attack cases before the code, types
    and role, targets, size and switches, and documents have no step in the design.
13. **A person for the reference** (Q41.1703): of a person and a firm, both with an address, the one
    that refers to the other is the person. It is a rule of shape, and the CRM template is its test.

## Screens for later

`TADCS17` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADCS13 | Staff: Results | States with reasons, no person, what waits for staff | `admin.advertising.results.list`, `.setup` |
| TADCS13 | Staff: Results of one tenant, set up | Which record and option means "won", role, target to choose | `admin.advertising.results.setBinding`, `.chooseTarget` |

## Step outline

**Models** (`autobuild/COORDINATION.md` section 13, the owner's plan of 22 December 2026). A build
step in one package with its tests named: `sonnet`, medium. Across packages, on the database, on
concurrency, or one that failed once: `opus`, high. Review of a step by an agent that did not see
the work: "Opus" = `opus`, high. **"Fable"** = `fable`, high, before the merge, in three steps only,
because they decide which records of a tenant are read by what right, to which tenant's account a
person's data goes, and which staff may change that. While the account's Fable usage of the week is
70 % or more, Opus does it, a line goes to `autobuild/FABLE_OWED.md`, and Fable does it after the
reset. A Fable reviewer gets the question of the table, the files named and the attack cases, never
"the whole diff".

Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and reports `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` stands for
`pnpm test packages/server/test/advertising/results`. No step is longer than about 770 lines; a
longer one is split by its builder's report, not cut. **Start** says what a step waits for: "free"
can be built before anything is merged.

| Step | Title | Kind | Produces | Start | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TADCS01 | Check what was merged | docs | Names and behaviours of "Where the track starts" checked, one line per difference in `docs/DECISIONS.md`, shared files against all branches. Proven by `node tools/verify.mjs --only check` | TADI | `sonnet` medium | none | Q41.1721 (one or several providers) |
| TADCS02 | Attack cases and the oracle first | test | `attacks/*.json` with reader and list; the table of consent and place as data (`oracle.ts`), written from this spec alone. Proven by `T` | free | `opus` high | Opus | Q41.1728, Q41.1730 (oracle) |
| TADCS03 | Tenant tables | build | `4160`, lists, factories, grants, the feature key. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | free | `opus` high | Opus | Q41.1701 |
| TADCS04 | Consent, value, payload, ages | build | `consent.ts`, `countries.ts`, `payload.ts`, `value.ts`, `rules.ts`, pure, against the oracle. The two wire types it needs come from `autobuild/specs/part-41/wire.ts.txt` into `results/wire-shape.ts`; TADCS07 replaces that file by TADS's `advertising/wire.ts`. Proven by `T` | free | `sonnet` medium | Opus (every way a person's data gets into a `WireResult`) | Q41.1710 to 1712, 1717 (table) |
| TADCS05 | Reading an answer | build | `answers.ts`, pure: the table of Q41.1716 over the answer fixtures of all five wires, copied by name. Proven by `T` | TADG, TADB and TADT in `main` (Meta and LinkedIn are) | `sonnet` medium | Opus | Q41.1716 (table) |
| TADCS06 | Which type, which role | build | `binding.ts`, `role.ts`, `templates/crm/ads/results.json` and its test, the restricted store. Proven by `T` | free (the lead type is an input) | `opus` high | **Fable**: can this read a record or field the tenant's own configuration gives to no role without grants, or a type it was not bound to? Files: `binding.ts`, `role.ts` | Q41.1703, 1704 |
| TADCS07 | Platform side | build | `4161`, typed method, lists, isolation input, the switch in the tool. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | TADI | `opus` high | Opus | Q41.1702, 1723, 1724 |
| TADCS08 | Results at the simulated platform | build | `sim/results.ts`, one test per trait. Proven by `T` | TADI | `opus` high | Opus | Q41.1727 |
| TADCS09 | From a sale to a row | build | `scan.ts`, `people.ts`, `match.ts`; kills between page and cursor. Proven by `T` | TADI | `opus` high | Opus | Q41.1705 to 1709 |
| TADCS10 | Targets | build | `targets.ts`: list, make, lost answer, several rules at LinkedIn; the test that TADA's and TADP's conditions do not change. Proven by `T` | TADI | `opus` high | Opus | Q41.1715 |
| TADCS11 | Claim, account, sending, doubt | build | `claim.ts`, `account.ts`, `send.ts`; the kill points as fixed cases. Proven by `T`, `pnpm kpi:k1 --gate` | TADI | `opus` high | **Fable**: can a result reach an account that is not the click's, or another tenant's, by a moved, reconnected or lost account, a job payload, two workers, or a late answer? Files: `claim.ts`, `account.ts`, `send.ts`, `payload.ts`, `match.ts`, `4160`, `4161` | Q41.1713, 1714, 1716, 1717 |
| TADCS12 | Corrections and erasure | build | `correct.ts`, `erase.ts`, `keep.ts`; erasure in each state and at each point of the claim. Proven by `T` | TADI | `opus` high | Opus | Q41.1718 to 1720 |
| TADCS13 | Figures and staff | build | `figures.ts` (several providers), the four staff procedures, exports, alarms. Proven by `T`, `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | TADI | `opus` high | **Fable**: can staff with `read` only, or with the id of another tenant's type, role, account or target, change where a tenant's results go? Files: the contract and handlers of `results.*`, `setResultBinding`, `chooseResultTarget` | Q41.1721, 1722, 1725, 1726 |
| TADCS14 | Isolation and hardening | harden | Isolation files, more attack cases, by an agent that did not see the work; defects repaired at the cause. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `T` | TADI | `opus` high | Opus | Q41.1733, 1728 |
| TADCS15 | KAD5 and KAD26 | test | `tools/kpi/ads-results.mjs`, `ads-results-run.ts`, planted faults. Proven by both commands with `--gate` and with `--plant all --gate` | TADI | `opus` high | Opus (plants a fault of its own) | Q41.1729, 1730 |
| TADCS16 | 5,000 tenants, off, acceptance | accept | KAD27, KAD28, the number for the cron; `THIRD_PARTY.md` if anything was copied, `pnpm check:licences`, `pnpm accept:run --only verify,check:selftest --strict`, K1, K2, K4, K6 against the start. Proven by the commands | TADI | `opus` high | Opus | Q41.1731, 1732 |
| TADCS17 | Documents | docs | Q41.1734, screens, `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | TADI | `sonnet` medium | none | Q41.1734 |

**Order.** Free, in this order: TADCS02, then TADCS03, TADCS04 and TADCS06, two at a time; TADCS05
as soon as the three wires are in `main`. Then TADCS01; TADCS07 and TADCS08 beside each other;
TADCS09 needs TADCS03, TADCS06 and TADCS07; TADCS10 needs TADCS07 and TADCS08 and may run beside
TADCS09; TADCS11 needs TADCS04, TADCS05, TADCS09 and TADCS10; the rest in turn. At most two agents
at a time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review is repaired before the next
step that builds on it. The free steps pass `pnpm verify` alone: tables without a user, pure
functions and tests.

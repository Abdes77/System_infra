# Spec of track TADC: results out, customers won go back to the platform once

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 2, 6 (A21), 7 (row
`4160`), 8.2 to 8.4, 10.1 and 10.4; everything else it needs is quoted here. Step ids: `TADCS01` to
`TADCS18`. Migrations: `4160` (tenant), `4161` (platform); `4162` to `4169` stay free. Branch:
`claude/final-build-tadc`. Needs: TADI in `main` (which needs TADS, TADK, TADH). The chain rules of
this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

A person came by an advertisement, turned out to be a good lead, and became a customer. This track
notices both in the tenant's CRM and tells the platform that showed the advertisement, each once, so
that the platform looks for more people like this one. It sends the platform's own ids, and hashed
identifiers only where the person agreed. It also gives the report its number of customers and the
cost of each. No platform is called: every step runs against the simulated platform. No screen is
built.

**Words**

- **Result**: "this lead is a good one" (`qualified`) or "this person became a customer" (`won`,
  with a value), with a time. One row for each kind of one deal. `lost` is never sent.
- **Deal**: here only the word for the tenant's record that can be won. The word may not stand in
  the server's code (`tools/checks/no-crm-code.mjs`); the code says **sale**.
- **Person type**: a record type with an e-mail field that a sale refers to.
- **Lead type**: the type TADI bound (`ads_settings.bindings`).
- **Origin**: TADI's row that says how a lead arrived (`tenant.record_origins`).
- **In question** (`maybe_taken`): the platform may hold the result already.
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

- **Imports.** `tenant.imports` keeps `type_id`, `created_by`, `created_at`, `finished_at`; the
  chunks with the command ids are deleted at the end.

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
| The two kinds | two conversion actions; `qualified` counts for bidding, `won` is shown only ("Bidding goes by `qualified` alone") | one dataset for both, told apart by the event's name | two goals | one CRM set for both | two rules; whether `QUALIFIED_LEAD` counts for our campaigns is open |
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
`packages/server/src/origins/` (but for the one line of Q41.1707), `packages/records/**`,
`templates/crm/objects/**`, `tools/checks/no-crm-code.mjs`.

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
  sale; null after erasure), `person_ref uuid` (Q41.1721), `origin_id`, `origin_at`, `platform`,
  `account_id`, `campaign_id`, `ad_group_id`, `ad_id` (our ids, copied from the origin), `kind`
  (`qualified`, `won`), `won_at` (the instant of the result, of either kind), `value_minor`,
  `currency` (as in the record), `sent_value_minor`, `sent_currency`, `target_id`, `state`,
  `reason`, `denied_by` (the origin's id), `ready_at`, `attempt smallint`, `sending_at`,
  `first_sent_at`, `maybe_taken timestamptz` (when the oldest send began whose fate is not known;
  null: none), `sent_at`, `sent_with jsonb` (names only: which click id, lead id yes or no, hashes
  yes or no, consent, country rule), `sent_external_id` (the platform's id of the account it went
  to), `batch_size smallint`, `correction jsonb` (Q41.1718: its own state, value, times and number),
  `counts boolean` (it is a customer today; only for `won`), `erased_at`, `error jsonb` (class, code
  and field; never a message). **Unique `(tenant_id, event_key)`; unique `(tenant_id, type_id,
  record_id, kind)`.** Indexes `(tenant_id, state, ready_at)`, `(tenant_id, won_at)`.
- `tenant.ads_result_links` (`tenant_id, result_id, role, type_id, record_id`), `role` `person`,
  `lead`: the person record the sale refers to and **every** lead matched to it. Index `(tenant_id,
  type_id, record_id)`. Without it, deleting the person or a second lead would find no result.
- States: `waiting` (with `reason`), `ready`, `sending`, `sent`, `doubt`, `unsure`, `refused`,
  `skipped`.
- `tenant.ads_result_people` (`tenant_id, key_hash, type_id, record_id`): `seen_at`. `key_hash` is
  the SHA-256 of tenant id, kind (`email`, `phone`) and the normalized value. **Every lead that has
  any origin stands here**, of whatever source, with a platform or without: a "no" given on a
  website form counts too. Index `(tenant_id, type_id, record_id)`.
- `tenant.ads_result_looks` (`tenant_id, type_id, record_id, kind`): a sale that counts and has no
  lead yet: `won_at`, `why` (`no_address`, `no_lead`, `ambiguous`, `no_origin`, `no_time`),
  `next_at`, `until`.
- `tenant.ads_result_denied` (`tenant_id, key_hash`): `origin_id`, `said_at`. "The person with this
  address or number said no" (Q41.1707); the same hash as above and nothing else.
- `tenant.ads_result_settings` (`tenant_id`): `binding jsonb`, `set_by`, `role_id uuid`,
  `started_at`, `feed_cursor text`, `feed_epoch int`, `people_cursor jsonb`, `people_done boolean`,
  `unmatched jsonb` (counts by reason and month), `checked_at`, `version int`, `updated_by`.
- `tenant.ads_result_targets` (`tenant_id, id`), unique `(tenant_id, account_id, kind, number)`:
  `kind` (`qualified`, `won`, `both`), `platform_id`, `name`, `number smallint`, `state` (`making`,
  `ready`, `choose`, `gone`), `made_at`, `ours boolean`, `choices jsonb` (at most 50, id and name),
  `attempt`, `next_at`.

The design's row `4160` has one table; the others are needed by the rules below.

**Q41.1702 `platform/4161_ads_results.sql`.** `ads_platforms` gets `results_off_at`;
`platform_api.ads_results_off(platform)` → boolean, the row `all` counted in; `ads_due.kind` also
`results` and `results_scan`; the route kind `target` is **not** in this file: TADS brings it in
`4119` (its step TADSS05c); the alarm codes of Q41.1724. **Each closed list this file rewrites is
taken from the newest migration in `main` and extended** (TADM's `4122`, TADP's `4132`, TADA's
`4142` and TADI's `4152` rewrite some of them too, and a fresh database runs the files by number);
the constants `ADS_DUE_KINDS` and `ADS_ALARM_CODES` get the same entries and their test names every
value of every track. One new platform table, `platform.ads_results_settings` (one row, `id = 1`:
`bid_min_sent int` default 30, 1 to 1,000; `bid_min_share int` default 80, 0 to 100, in percent;
`version`, `set_by`), read by the client role through `platform_api.ads_results_settings()`. It
names no tenant, so `RESTORE_OUTSIDE` and `tenants.delete` do not change.

### Which record is qualified or won, and by whom

**Q41.1703 The types are found by their shape.** `binding.ts`, pure rule `findSale(schema, lead)`;
no record type's name stands in the code. The sale type is the one live type of the tenant's
published configuration that has:
1. a choice field with an option whose id is `won` (the wire's own word for the result), and
2. one way to the person, the first that fits: `self` (it is the lead type), `lead` (a reference to
   the lead type), `person` (a reference to a type with a field of type e-mail), `own` (an e-mail
   field of its own); and
3. optional: a money field, the value.

**Two references of the way `person`:** the type that itself refers to the other one is taken (a
person belongs to a firm, not the firm to a person); so the CRM template binds by itself. **The rule
for `qualified`** is JSON in the binding, like the one for `won`: `{ "fieldId", "optionIds": [...]
}` or null. Its default comes from the same choice field: the option with the id `qualified` (the
wire's own word) and the options that stand **between it and `won`** in the field's order, without
`lost`; what stands after `won` can mean anything. No option of that id, or it stands after `won`:
null, and `qualified` is off for that tenant until staff name options. In the CRM template that is
`qualified`, `proposal` and `negotiation`. Any other tie (two types, two choice fields, two money
fields, two references without that sign): nothing is guessed, the binding stays empty, alarm
`results_unbound` once a day, and staff name it (Q41.1726). Stored are ids only: type, field,
option, value field, way, **reference field**, person type, e-mail and phone fields. A binding whose
ids are gone or have another type is stale: nothing is read, the rule runs again.
`templates/crm/ads/results.json` holds the expected result for the CRM template; only a test reads
it.

**Q41.1704 The role that reads.** Records are read as a role, never as the system. `roleFor` takes
the first role, in the order of the published configuration, that holds **no grant**, and may read
the sale type, the person type and the lead type without a condition (`when`, `via`) and see every
bound field. None: alarm `results_unbound`, staff name a role; one with a grant is refused
(`role_too_wide`). The rule is checked before every run (the role can be widened, narrowed or
deleted afterwards). The store is cut to these three types with `restrictStore` and only `getMany`,
`get`, `history` and, in the full pass of Q41.1705, `list` are called: a test wraps the store and
fails on any other method.

**Q41.1705 Finding sales that count.** `scan.ts`, job `advertising.results-scan` (queue
`automation`, feature `advertising.results`), a schedule every 60 seconds with `due` for the kind
`results_scan`. A scan that saw a change of the sale type makes the next one due after 1 hour;
without one the wait doubles, up to 6 hours. So 5,000 quiet tenants are about 14 small scans a
minute. The job reads the change feed from `feed_cursor`, at most 20 reads a run, keeps the ids of
the sale type, and looks at the records with `getMany`. For each one whose option is a `qualified`
one or `won` now and that lacks a row of that kind in `ads_results`, Q41.1706 runs. Q41.1709 says
when a won sale gets both. For each that has a row: Q41.1718.
- **The cursor** moves in the same transaction as the rows of that page, so a kill repeats a page
  and changes nothing. With `overflow` it moves to the `txid` of the last row read and that number
  is read again; without it to `horizon`. When one transaction alone fills a read, the alarm
  `results_gap` says so and the full pass below follows.
- **A gap** is: no run for more than 13 days, another `epoch` than `feed_epoch`, or a cursor above
  the horizon. Then alarm `results_gap`, the cursor and epoch are set to now, and a **full pass**
  lists the sales by `createdAt`, the newest first, in pages of 200, and stops at the age limit of
  Q41.1713 or after 10,000; at that cut, or where the record store refuses such a list, the alarm
  says so. An older sale won today inside a gap is found when it is changed next.
- **Nothing from before the switch.** `started_at` is the instant of the first run and never
  changes. A sale is taken only when `won_at` is not before it: an old customer whose record is
  edited today stays unknown. A sale won while the feature was off for a time is taken when it is
  switched on again, if it is young enough to be sent; else its row says `too_old`.
- **What a file import set is no news** and gets no result; it is counted as `imported`. Asked is
  the `history` entry that set **this** kind, a creation or a change: it was made by the person and
  within the time of an import of that type (`tenant.imports`, both modes). A sale imported as
  qualified and won by hand later gets its `won` result.
- A sale won and set back between two scans is never seen, which is right.

`won_at` of a `won` result is the instant of the newest entry of the record's `history` that changed
the field to `won`, or of its creation with that value; of a `qualified` one the first entry that
changed it to one of the rule's options. No such entry readable: no row, counted as `no_time`; a
guess would make an old sale look new.

**Q41.1706 Which lead it was.** `match.ts`. The people table (Q41.1707) is brought up to date first,
in the same run; while it is not complete (`people_done` false) no sale is judged and `feed_cursor`
stays. Then, by the bound way:
- `self`: the sale. `lead`: the record the reference names. `person`, `own`: the leads found by the
  address below.
- **The people around it.** From the person's record, the sale and the lead named, every normalized
  e-mail address **and** every phone number that can be read as an international one is looked up in
  `ads_result_people`, in every way. Each hit is **read again** with `getMany` and counts only when
  its e-mail or phone is still equal: a copy is never believed. **The addresses and numbers of every
  lead found this way are looked up in turn**, until nothing new is found: a lead with the same
  phone and another address may hold the "no". Past 3 rounds or 50 leads the row is `skipped`,
  `ambiguous`.
- **For the origin** (Q41.1708) count: the lead named; the leads with the same e-mail address, at
  most 5; without any of these one single lead with the same phone number. More than 5 (a shared
  address), or several by phone alone: `ambiguous`.
- **For a "no"** (Q41.1710) every address and number found is also looked up in `ads_result_denied`,
  where the "no" of a deleted lead still stands; and there count **all** hits, by e-mail or by
  phone, however many. A shared phone can stop a result wrongly; that is the right side to be wrong
  on.
- **The rule of Q41.1710 is asked here already**, and again in the claim: a "no" seen once is kept
  in the row, whatever happens to the lead that said it.
- The person record and all leads that count are written to `ads_result_links`.
- No lead, no address, or no origin of a platform before `won_at`: a row in `ads_result_looks`, not
  in `ads_results`. It is looked at again once a day for 14 days, because the address or the origin
  can come later; then it goes and is counted in `unmatched`. Most sales end here; staff see the
  numbers by reason.

**Q41.1707 The people table.** `people.ts`. `people_cursor` begins at the **oldest** origin of any
source and goes on by `created_at` and id with an overlap of one hour, in slices of 4 seconds
(`again`), until it has reached now: then `people_done` is true. Each run then reads what is new,
reads those leads and writes their hashes. A changed lead in the feed that has any origin is written
anew, also when it had no row before (an address added later); a deleted one loses them. Once a day
at most 1,000 leads are compared again, oldest `seen_at` first. Rows go with the origin: after 25
months, on deletion, on erasure. **A "no" is kept by this track itself.** TADI's `origins.clean` and
`eraseOrigins` delete the origins of a deleted record, consent included (Q41.1609), and may run
before anything of ours. So the bare fact goes into `ads_result_denied`, one row for each e-mail
address and phone number of the lead:
- when a lead is taken into the people table or written anew, and one of its origins says `denied`;
- **at once when consent changes:** `recordOrigin` with `denied` and every `setOriginConsent` send
  the event `origin.consent.changed { typeId, recordId }` in their own transaction, and the job
  `advertising.results-consent` (queue `automation`, feature `advertising.results`) reads the lead
  and writes the rows. **Asked of TADI:** the event; when the merged code has none, TADCS09 adds the
  one line in `origins/record.ts`.
- **Never on `record.deleted`**, and no deletion or erasure takes a row away: it is what keeps the
  person's word. It goes only when the origin that said it says `granted`, or with the tenant.
- Two gaps are said: a lead deleted in the seconds before that job has read it, and a lead that said
  no and was deleted before this feature was first switched on. Lead forms always give `unknown`; a
  `denied` comes from other sources only.

**Both tables are used for matching only**: no procedure, log line, alarm or job payload holds a
hash.

**Q41.1708 One advertisement gets it.** `originsForResults` gives the origins of the leads found.
The result belongs to the **newest origin with a platform whose `at` is before `won_at`**, and to no
other: a person who came by Google in March and by Meta in May is one customer, of Meta. None before
`won_at`: no row (Q41.1706). A `won` row with a `qualified` one before it is the exception:
Q41.1709. When that origin may not be used, no older one takes its place: else a refusal would only
move the person's data to another platform.

**Q41.1709 One row for each kind, one key.** The row is inserted with `on conflict do nothing` on
sale and kind, in the transaction of the page. `event_key` = the row's own `newId()`: it holds
nothing about the person and cannot be recomputed from a record. **A sale has one result of each
kind for ever**: lost and won again, a stage renamed, a new binding or a second scan never make a
second one. **`qualified` goes before `won`.** A sale won without ever having been qualified, by its
`history`, gets both rows at once, the `qualified` one a second earlier than `won_at` (never before
the origin). A `won` row waits (`waiting`, `order`) until the `qualified` row of its sale is at an
end, whichever end; the claim asks it too. **No `qualified` row is no reason to wait**: the binding
has no rule for it, or the sale was qualified before `started_at`, and then only `won` goes. **`won`
follows its `qualified`:** when the sale has a `qualified` row, in whatever state, the `won` row
copies its origin and goes to the same platform and account, whatever advertisement came later.
Qualified in April by Google's advertisement, back by Meta's in May and won in June: both go to
Google. The platform that bids by `qualified` sees the value that follows, and a customer stands
beside one advertisement. Is that account or its target gone when the sale is won, the `won` row
ends `skipped`, `account_gone` or `target_gone`, and is sent nowhere else. Only a sale without a
`qualified` row takes the last advertisement before its own time (Q41.1708). The row is written for
every match, also when it may not be sent: the report counts it (Q41.1721).

### Whether it may leave

**Q41.1710 One rule for consent.** (Design 10.4; NOTES section 8, TADF and TADT: the wires differ,
so the rule stands here, before every wire.) `consent.ts`, pure, `mayLeave(input)`:

| Consent of the origin | Protected person | Not protected |
| --- | --- | --- |
| any origin of any lead that counts for a "no" (Q41.1706) says `denied`, whatever its source, or an address or number of the person stands in `ads_result_denied` | nothing leaves: `skipped`, `denied` | the same |
| `granted` | own ids and hashes, `consent: 'granted'` | the same |
| `unknown` | nothing leaves: `skipped`, `consent_missing` | **own ids only, no e-mail, no phone**, `consent: 'unknown'` |

- **Protected** is a person when any of these holds: the origin's `country` is a protected one; the
  phone number has a protected country (`libphonenumber-js`, every number that begins with `+`); any
  country among the tenant's `legal_entities` is one, while the origin has no country; or **the
  origin has no country and it is not certain that the advertisement ran only elsewhere**: the
  places of its campaign are not known, there is no campaign, or one of the places is protected. The
  firm's own country never frees a person: an American firm advertises in Spain, and TADI stores a
  number written without `+` as one of the firm's country (Q41.1626). So a number can only protect,
  and an unprotected one proves nothing.
- `countries.ts` holds the 39 codes: the EU's 27 from `isEuCountry`; `IS`, `LI`, `NO`, `GB`, `CH`;
  and the parts of the EU with codes of their own: `AX`, `GF`, `GP`, `MQ`, `RE`, `YT`, `MF`. A test
  names each, and a phone number of each.
- With `unknown`, Microsoft takes nothing: `skipped`, `consent_missing`, without a request.
- The rule is asked in the claim (Q41.1713), for the leads matched **anew** right before it, with
  origins read in that transaction, not when the row was made: consent taken back a second before
  the claim stops the result. What was claimed before can still leave, at most 20 seconds later.
- **There is no override**: no input of a procedure, no setting and no staff right turns a `skipped`
  for consent into anything else. `setOriginConsent` with `granted` (the person agreed later)
  changes no record, so the feed does not show it: once a day the scan asks the rule again for rows
  `consent_missing` that are still young enough, and makes them `ready`. **A `denied` row stays
  so**, unless the very origin that said "no" (`denied_by`) says `granted` now: when the lead that
  said it is deleted, the "no" is not deleted with it.

**Q41.1711 What a request holds.** `payload.ts`, pure, builds a `WireResult` and is the only place
that does: `key` = `event_key`; the `kind`; `at` = `won_at`; the value of Q41.1712 (none for
`qualified`); **only the click ids of this platform** (Google `gclid`, `gbraid`, `wbraid`; Meta
`fbclid`; Microsoft `msclkid`; TikTok `ttclid`; LinkedIn `li_fat_id`); `platformLeadId`; `email` and
`phone` only when Q41.1710 says hashes; no name, no address, no record id, no title, no text of any
field.
- A click id or lead id is left out when it holds `@` or `%40`, or when its digits **contain** the
  digits of this person's phone number, with or without the country code and leading zeros (as
  `holdsPhone` of the Meta wire does): Microsoft and LinkedIn would take a bare number as an id and
  it would leave unhashed.
- A bare `fbclid` needs the instant of the click. Given is `fb.1.<ms>.<fbclid>` with `landed_at`,
  else with the origin's `at`; the wire takes that form as it is. Never the time of the sale.
- Nothing left to find the person by: `skipped`, `no_id`. TikTok without a lead id is always that.
- The e-mail and phone are read from the lead's record at the claim, live in memory for that run,
  and stand in no row, log line, job payload, alarm or error. `sent_with` keeps names only.

**Q41.1712 The value.** Only `won` has one. The amount of the money field at the claim, always
handed over in the **account's** currency: another one is converted with the ECB rate of the day of
`won_at`, half away from zero. No rate, no amount, or an amount below 0: no value, and the result
goes without one. So no wire meets a foreign currency (Microsoft would refuse, LinkedIn and TikTok
would drop the value silently). Kept in `sent_value_minor`, so that a second try sends the same.

### Sending

**Q41.1713 The claim.** `claim.ts`. The record store reads on a connection of its own, so records
are never read while a row is locked. In this order:
1. **Look**, without a transaction: up to `min(maxResults, 200)` rows that are due, of **one account
   and one target**. The people table is brought up to date (Q41.1707), also with the feed's changes
   since `feed_cursor`, which stays where it is; the sale, the person's record and the leads are
   read by the bound role; **the person is matched again** by e-mail and phone, and leads found now
   that were not linked are added to `ads_result_links`. Still won, or for `qualified` still in one
   of the rule's options, `won` or `lost` (else `skipped`, `not_won`, `not_qualified`); still there
   (else Q41.1719); the value.
2. **Claim**, one transaction: lock the rows (`for update skip locked`), then check from rows read
   now: the state is still `ready`, or `doubt` with `ready_at` reached; the feature;
   `ads_results_off`; the billing stage; **consent, from `record_origins` of all leads linked for a
   "no" and from `ads_result_denied`**; the campaign, ad group and ad of the origin, copied anew;
   the age; the account and the hold (Q41.1714); the target (Q41.1715); the order (Q41.1709); **and,
   while `maybe_taken` is set, that the table of Q41.1717 allows a second send at this instant**,
   whatever state the row came from. All right: `sending`, `attempt + 1`, `sending_at`,
   `maybe_taken` where it was null, the value, the target, `sent_external_id` and `sent_with`.
   `first_sent_at` is set at the first claim and never again.
3. **Look again**, after the commit and right before the request is built: a record (sale, person,
   lead) that is gone or has another `version` than in 1 is taken out of the batch. Then only
   `maybe_taken` as it was **before this claim** decides. Null: nothing is in question; back to
   `ready` with `maybe_taken` null again (and `first_sent_at`, when this claim set it), or, when a
   record is gone, Q41.1719. Set: back to `doubt`, due at once, and claimed again with the new
   record, or, gone, `unsure`, `erased`. The e-mail and phone used are those of this look.

Two workers: a row is in one batch only. A lead that says "no" for the first time between the match
of 1 and the request, at most 20 seconds, is the one gap; an attack case measures it.

`maybe_taken` is cleared only by an answer that says for certain that nothing was taken
(`not_applied`, `not_sent`, or a `build` that threw), **and only when it was null before this
send**: a certain "no" to the second send says nothing about the first. **While it is set, the row
is sent again only to the `target_id` and `sent_external_id` it was sent to**: the platform knows
the key in that place only. Another target or account today, that one gone, not won any more, no
consent, too old, or a second send not allowed: the row ends `unsure`, never `skipped` and never in
a second place.

`ready_at` is the latest of: `won_at` plus 2 hours (somebody clicked wrong; for a `qualified` row
made together with `won`, the same instant as that one); `origin_at` plus `waitMinutesAfterClick` of
the binding; `made_at` of the target plus 6 hours at Google and 2 at Microsoft. Age, as data in
`rules.ts`: now less `won_at` at most 90 days (Google, Microsoft, LinkedIn), 6 days (Meta), 27 days
(TikTok); `won_at` less `origin_at` at most 90 days at Google, Microsoft and LinkedIn and 28 at
TikTok, no bound at Meta. Older: `skipped`, `too_old`, no request.

**What waits, and who wakes it.** Every row in `waiting` has a `ready_at` for its next look; a claim
that still finds the reason sets the next one:

| `reason` | Next look | Ends |
| --- | --- | --- |
| `billing` | every 24 hours | when paid, or `too_old` |
| `account` (not usable, sign-in, no route now; not for a closed account of a `won` that follows: Q41.1709) | after 1, 6, then every 24 hours | when it works, or `too_old` |
| `target` (being made, too new, staff must choose) | every hour; `chooseTarget` at once | when it is there, or `too_old` |
| `order` (`won` before its `qualified`) | every hour; at once when that row ends | when that row is at an end, or `too_old` |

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

**Q41.1715 Targets.** `targets.ts`. For each account and kind one target. Named `Leads qualified
<marker>` and `Customers won <marker>`, the marker 12 characters of `objectMarker(accountId,
'results', '<kind>/<number>', null)`: at most 40 characters and unique at Microsoft, where the name
is the id.

| | Targets | Both kinds taken? |
| --- | --- | --- |
| Google | two conversion actions | yes; `qualified` steers its bidding, `won` is shown only |
| Meta | one dataset, kind `both` | yes, by the event's name |
| Microsoft | two goals (`SubmitLeadForm`, `Purchase`) | yes |
| TikTok | one `crm:` set, kind `both` | yes, with a lead id; `offline:` sets take `won` only, cannot be made, and are not used |
| LinkedIn | two rules (`QUALIFIED_LEAD`, `PURCHASE`) | yes; whether `QUALIFIED_LEAD` counts for campaigns with our goal is **not verified** (research file, "createConversion"); it is sent all the same |

- Made when the first row of that account and kind is ready, not before: a tenant without a result
  gets nothing in its account. `listConversions` first (all pages); **ours by name**: taken.
- `createConversion` is a change with a possible lost answer: state `making`, then the list is read
  until the name is there; it is made again only after two complete lists without it, 60 seconds
  apart.
- **A target that is not ours is never taken by itself.** `conflict` (Meta: the account has a
  dataset already), one in the list or several, or a name that is taken by nobody we can see
  (Microsoft hides paused goals): with an empty list the next number is tried, at most 3 times; else
  state `choose`, `ours` false, alarm `results_target`, a task for staff, who choose from `choices`.
  A dataset in the list can belong to an agency and serve other firms; whether Meta's list shows
  shared ones is **not verified**.
- **One target belongs to one tenant.** Before the first request a target is claimed as a route of
  the kind `target`, which TADS brings (`4119`, TADSS05c; agreed by the chain session), with the
  rules of an account or a Page: one tenant for each id, another one only 2 minutes after a release,
  `p_lost`. `ads_route_put(platform, 'target', <id>, tenant_id, account_id, adsNow())`; the id is
  the target's own at Meta and TikTok, where accounts can share one, and `<account
  external_id>/<target id>` elsewhere. Held by another tenant: `choose`, alarm, nothing is sent.
  - The claim asks only **whether this tenant holds it now**, not since when: a target is younger
    than the click by nature. Not held: it is put again when free, else `waiting`, `target`.
  - Two accounts of one tenant may share a dataset. The route is given back when **no** open account
    of the tenant uses the target any more, or staff chose another (the daily slice looks).
  - TADI's `matchRoutes` works on a closed list of kinds and leaves `target` alone (plan, its step
    09c, with a test). TADCS01 checks it.
- **LinkedIn counts only what existed when the rule was made**, and no operation adds to it. Its
  campaign is **our ad group** (our campaign is its campaign group). A result whose ad group is
  newer (`first_seen_at`) than every rule of its kind gets a new rule with the next number: at most
  one a day and 20 per account and kind, then alarm `results_target`. The target is the oldest rule
  that is newer than the ad group; an origin without an ad group takes the newest rule. A rule ties
  at most 200 campaigns; an account with more (a connected one) may lose results there: staff see it
  in `results.setup`.
- **Gone:** Q41.1716 says which answers mean it. State `gone`, the route given back, a new target at
  the next number, once a day at most, for rows that are not in question.
- The id is made known to the door with `noteAsset(tx, { accountId, kind: 'dataset', key:
  'results:<kind>:<number>', … })`.

**What TADA may bid on.** `bidding.ts`. TADA bids for conversions "when the mirror has a conversion
of ours" (Q41.1417) and TADP takes the same row as "leads are counted here" (Q41.1315). Both go on
reading exactly that: a row of kind `conversion` in `ads_objects`. **This track decides when it
exists**, once a day, from its own rows with state `sent`:

| | The row exists when | Why |
| --- | --- | --- |
| Google | in the last 30 days at least `bid_min_sent` (30) `qualified` results of the account are `sent`, **and** they are at least `bid_min_share` (80 %) of all `qualified` rows of the account in that time | `qualified` is the one Google bids on. It names no minimum and advises to judge over 30 conversions (support.google.com/google-ads/answer/6268632, read 23 December 2026). The share matters for TADP: where many results may not leave, no lead does not mean no lead |
| Microsoft | never, for now | below 30 conversions in 30 days a **campaign** stops bidding for them (learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies, read the same day), and TADA gives this bid to new campaigns only, which have none |
| Meta, TikTok, LinkedIn | never | our campaigns there aim at lead forms or visits and do not name a dataset, so a row would promise what the platform does not do |

The two numbers are staff settings with these defaults (Q41.1702), changed by `results.setBidding`
without a deployment and read at each daily run. `won` alone never makes the row. When either number
is not met on 14 days in a row, the row becomes `removed`. The row's `data` says `{ source:
'results', kind }`. TADA and TADP change nothing; a test runs both conditions with a target and no
result, 29, 30, and 30 of 60. The row is written with TADS's `noteConversion(tx, { accountId,
externalId, label, state: 'ready' | 'removed', data, now })` (plan, not code: step TADSS10a,
exported beside `noteAsset`). It may be called again, refuses a closed account and another tenant's;
`removed` keeps the row, and a structure read neither removes nor overwrites it.

**Q41.1716 Sending and what came back.** `send.ts`, job `advertising.send-results`, queue
`automation`, feature `advertising.results`; a schedule every 300 seconds with `due` for the kind
`results`, `dueLimit` 1,000. It takes the place of the design's sweep every 15 minutes (8.4): only
tenants with something to send get a job. After the commit that makes a row ready,
`ads_due_put(tenant_id, 'results', ready_at)` is called: a platform function, so it is a hint and
never part of the transaction. A kill in between is healed by the daily scan, which does it again
for what is overdue; a test kills there. One request per run, by `callWire(env, 'sendResults', …)`.
`answers.ts`, one table, one test per line. **First: the same class and code on every entry that was
sent, in a batch of two or more, is an error of the request** (Meta, Microsoft); a batch of one is
an entry. **Then the outcome: only `not_applied` can clear `maybe_taken` (Q41.1713), and a row that
keeps it is `doubt` wherever the table says `ready`.** At Meta every error of a request says
`unknown`, and Microsoft says `unknown` for an error that names no entry. Only then the class:

| Answer | The rows of the batch |
| --- | --- |
| `ok`, an entry without error | `sent`, `sent_at` |
| `ok`, an entry `not_processed` or `batch_rejected` | `ready` at once, `attempt` not counted |
| An entry with class `invalid`, `policy`, `notFound` and `not_applied` | `refused`, the code; `too_old`, `in_future`, `no_match_key`: `skipped`; Microsoft 5615 and Google's "too new": `ready` after 2 and 6 hours |
| **One** entry with class `permission`, the others `not_processed` (Google: terms not accepted for hashes) | that row `waiting`, `account`; the others as `not_processed` |
| An error of the request, class `invalid`, `policy`, `conflict` | **with `not_applied`, or for the rows whose second send Q41.1717 allows now:** the batch is halved: `batch_size` becomes half, due at once, no attempt counted (200 to 1 is 8 rounds, well inside 40 hours); the next claim takes only rows of one `batch_size` together and no more than that. **The other rows** (Microsoft with hashes only, LinkedIn, beyond 40 hours): `unsure` at once |
| The same in a batch of one | `not_applied`: the target is looked for first (below); it is there: `refused`, alarm `our_mistake`. `unknown` (always at Meta): `doubt`, and after its last allowed send `unsure` |
| `notFound`, on the request or on every entry; Microsoft 5314 and 5606; LinkedIn's `400` in a batch of one | **is the target gone?** The complete list of `listConversions` is read: missing there, or not active: target `gone`; rows not in question `ready` for the next one, the others `unsure`. Still there: as `invalid` |
| `transient`, `billing` with `not_applied` | `ready` after 1 hour, counted; `billing` also alarm `billing` of TADS, once |
| An error of the request, Google's "too new" (class `rate`, 6 hours) | `ready` after 6 hours, no attempt counted; **never given to `noteRate`**: it would hold up the account's other traffic |
| class `rate`, `quota`, on the request or on every entry; `not_sent` with `paced` | `ready` after the wait (`doubt` while `maybe_taken` is set), at least 1 minute; `noteRate` as TADS does it |
| class `auth`, `permission`, on the request or on every entry; `not_sent` with `sign_in_again` | `waiting`, `account`; `maybe_taken` stays as the outcome says, so that a wait of three days does not become a second result |
| `not_sent`, `platform_stopped`, `feature_off`, `not_available` | `ready` after 1 hour |
| `not_sent`, `no_account`, `wrong_account` | `skipped`, `account_moved`; alarm |
| `lost`; any other error with `outcome: 'unknown'`; Meta's `count_mismatch`; a row still `sending` 2 minutes after `sending_at` | `doubt`, `ready_at` after 5 minutes, then 1, 6 and 12 hours (Q41.1717) |
| `build` throws | nothing was sent: halved like a refused request; in a batch of one `refused`, alarm `our_mistake` |

**Only an answer of the platform counts as an attempt**: `not_sent`, `paced`, `rate`, `quota` and a
switch found in the claim never do. A switch that is off: `ready` after 1 hour. **With `maybe_taken`
still set, every `refused` and `skipped` of this table is `unsure` instead.** At most 8 attempts,
then `refused`, `gave_up`, alarm; with `maybe_taken` set it becomes `unsure` instead. The order of
answers is matched by `key`, never by position alone; an answer with another number of entries or an
unknown key is `doubt` for the batch.

**Q41.1717 In doubt: never twice, and never lost without a trace.** `rules.ts` says per platform
what a second send does. **The table binds every row with `maybe_taken`, in whatever state it
stands** (`doubt`, `ready`, `waiting`), and is asked in the claim:

| | May be sent again | Else |
| --- | --- | --- |
| Google | to the same target of the same account: the same key counts once | `unsure` |
| Meta, TikTok | within 40 hours of `maybe_taken` (the platform says 48) | `unsure` |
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
  `ready`; the same for `not_qualified`. The row is the same one.
- **After it was sent, at Google:** another amount, or not won any more, within 30 days of
  `sent_at`: the same key goes out again to the same target with the new value, or with value 0.
  Google replaces the value and counts once; **a correction to 0 leaves the number of conversions as
  it was**, because nothing can take one back
  (developers.google.com/data-manager/api/devguides/events/google-ads/conversion-adjustments, read
  22 December 2026). At most 3 corrections, at least 24 hours apart. **A correction is no state of
  the row: the row stays `sent`** and `correction` holds its own state. It passes consent, age,
  account, hold, target and switches like a first send, but not "still won". When it may not leave,
  or fails for good, only `correction` says so. One in doubt is sent again: the same key and value.
- **At the other four:** nothing is sent; `reason` `changed_after_sent`. Meta, LinkedIn and TikTok
  have no way on their pages; Microsoft has one (`ApplyOfflineConversionAdjustments`) that is not in
  its wire (`docs/research/advertising-wire-microsoft.md`): a second operation for TADB2 if wanted.
- A `qualified` result is never corrected: it has no value.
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
- **Which rows:** those whose sale it is, and those that `ads_result_links` names for this record,
  as the person or as any matched lead; and the row of `ads_result_looks`. Both kinds of a sale.
- **In our row:** `record_id`, `person_ref`, `origin_id` and the names in `sent_with` become null,
  `erased_at` is set; its rows in `ads_result_links` and `ads_result_people` go (a "no" in
  `ads_result_denied` stays: Q41.1707), and the row in `ads_result_looks`. Kept are platform,
  account, campaign, ad, day, amount and state: no person can be found from them, and the count of
  customers stays right. The unique key does not come back to life: a deleted record is not brought
  back.
- `eraseResults(tx, { typeId, recordId })` does the same as a function for the erasure of a person
  (T12I, not built) and **returns where the person's data went**: `{ platform, accountId, sentAt,
  hashes: boolean }[]`, because the tenant has to be able to tell the person and the recipients. The
  clean job writes the same list, without a person, into the audit row. A correction counts: the
  list names every place that ever got something.
- The deletion of the person record counts like that of the sale, and so does that of a matched
  lead, unless another matched lead still holds the origin the result came from: then only the link
  goes.

**Q41.1720 Keeping.** A row stays as long as its sale exists: it is what keeps the result from being
sent a second time (Q41.1709). Rows of erased people are deleted 25 months after `won_at`. The daily
slice (`bulk`, feature `core`, 1,000 rows, 4 seconds) also ends `ads_result_looks` and people rows
whose origin is gone. Click ids are never copied into this track's tables: TADI empties them after
120 days. The report reads 25 months.

### Figures

**Q41.1721 Customers in the report.** (Q41.15) `figures.ts` registers a provider with
`registerOutcomeFigures`: `leads` 0 and `customers` from the `won` rows with `counts`, by platform,
day, campaign, ad group and ad. **A customer is a person, not a sale:** of several sales of one
person at one advertisement the first counts. `person_ref` is the id of the oldest matched lead; an
erased row has none, so two sales of one erased person count as two customers. The day is the day of
`won_at` in the account's zone. The campaign, ad group and ad are copied again from the origin once
a day for 8 days, because TADI goes on filling them in for a week. Rows that were not allowed to
leave count too: the tenant may count its own customers. Cost per customer is `ReportRow`'s
`costPerCustomerMinor`, computed by TADS; this track computes no cost.
- **The provider registers with `gives: ['customers']`** (TADS, TADSS25b): it gives no leads, and
  without saying so it would hide the platforms' own. TADS adds up what several providers give, by
  (platform, day, campaign, ad group, ad). **When a provider throws, the whole report fails** and
  never shows a sum with a part missing. So this one does not throw for what it can say: an ad it
  does not know is null, a tenant without a binding or without rows gives an empty list. Only a
  database that does not answer throws.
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
| `results.setBinding` | `advertising.manage` | `{ tenantId, expectedVersion, binding?: { typeId, fieldId, optionId, qualified: { optionIds } \| null, valueFieldId?, way, referenceFieldId?, emailFieldId?, phoneFieldId? }, roleId? }`; without a binding the rule of Q41.1703 runs again; each id is checked in that tenant's published configuration |
| `results.setBidding` | `advertising.manage` | `{ minSent, minShare, expectedVersion }`: the two numbers of Q41.1715, for all tenants; staff audit row; `results.setup` shows them |
| `results.chooseTarget` | `advertising.manage` | `{ tenantId, accountId, kind, platformId }`, one of `choices` |

There is no "send again": what is right to repeat repeats itself.

### Proof

**Q41.1727 The simulated platform takes results.** `packages/server/test/advertising/sim/results.ts`
adds the three operations to TADS's simulated wires, with the table "What the five wires do with
results" as switchable traits: Google's replacing key and whole refusal; Meta's 48 hours and count;
Microsoft's name as id, 5615 and click id with time; TikTok's `crm:` targets; Microsoft's error that
names no entry, with some of the entries taken all the same and hash-only ones counted twice when
they come again; LinkedIn's rules that know only older campaigns, and its repeats, once counted
twice and once not. It keeps what it counted; that is the witness. Fixtures are written from the
wires' own ones, before the code.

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
6. **A "no" of the same person:** on a website form without a platform; on a lead that shares only
   the phone with another lead and nothing with the person record; on a lead that is deleted
   afterwards: TADI's clean runs first, then a sale of the same person is won, and nothing leaves;
   the same with `eraseOrigins`, and with consent taken back a moment before the deletion; on a lead
   whose address was added later; on a lead made between the match and the claim; on a sixth lead of
   a shared address. **Kinds:** won without qualified; qualified by one platform's advertisement and
   won after another's; the first account or target gone by then; qualified, lost, won; both rows
   while the first is in doubt; a binding without the rule. **Targets:** a dataset of an agency in
   the accounts of two tenants, chosen by staff for both.
7. **Erasure:** in each state; the person record; a second matched lead; at the moment of the claim;
   the lead but not the sale; with results switched off.
8. **A platform that lies:** fewer answers than entries, foreign keys, another order, `200` with an
   error, a name of ours on a foreign target.

**Q41.1729 KAD5: sent twice or lost.** `node tools/kpi/ads-results.mjs --only KAD5 [--results <n>]
[--seed <n>] [--plant <name>|all] [--gate]`: 10,000 sales over 50 tenants and the five platforms
with the set clock, 5 % lost answers, 5 % refused batches, a process killed with `SIGKILL` at least
500 times (before the row, after it, after the claim, after the request arrived, before the record,
while a target is made), two workers in a quarter of the runs, sales changed, erased and won again,
accounts closed and connected again. By the simulator's count: **counted twice 0; lost 0**, where
lost means: allowed to leave, not taken there, and neither our row nor `unmatched` says so
(`unsure`, `refused`, `skipped`, `waiting`). `unsure` is printed per platform and cause. Allowed
causes, each counted by the run beforehand: a lost answer **or a kill between claim and record** at
LinkedIn and at Microsoft with hashes only; 40 hours without an answer at Meta and TikTok; and, at
every platform, a row in question whose person was erased, whose sale is no longer won, or whose
account or target went. Any other is a failure. A run in which one of the kill points or states
never occurred fails. **It must also send:** every allowed result ends `sent`, but for the planted
bad entries and exactly the causes of `unsure` above; one more is a failure, so a track that refuses
too much cannot pass. Planted faults that must be found: `no_claim`, `repeat_after_waiting`,
`halve_in_question`, `won_before_qualified`, `refuse_all`, `key_per_try`, `doubt_as_failed`,
`doubt_as_sent`, `repeat_linkedin`, `repeat_after_window`, `batch_error_for_all`,
`cursor_before_rows`, `overflow_to_horizon`, `epoch_ignored`, `other_target`, `people_not_done`. The
feed is also reset and overflows in the run. At most 20 minutes on 4 processors, one database per
child, all removed at the end.

**Q41.1730 KAD36: only what is allowed, only to the right place.** `--only KAD36`: 10,000 generated
results over every combination of consent, country, phone country, places, ids, platform and moved
account. (a) A separate oracle (a table written from Q41.1710 and Q41.1714 before the code, by the
test step) against what the simulated platform received: a result without consent 0; hashes with
`unknown` 0; a result in an account that is not the click's, or of another tenant, 0; a result to a
target that is not the tenant's 0; a `won` sent to another platform or account than its sale's
`qualified` 0; a request that holds a person erased before the claim 0; allowed and not sent, but
for the cases KAD5 names, 0. (b) The same inputs go through `sendResults.build` of **every real wire
package in `main`**, and the bytes of address, headers and body are searched for the plain e-mail,
the phone number in five spellings, the name and the record ids: 0 hits. Planted:
`ask_consent_at_scan`, `hashes_when_unknown`, `country_unknown_is_free`,
`other_account_same_platform`, `hold_not_checked`, `phone_as_click_id`, `no_of_other_lead`,
`no_without_platform`, `no_dies_with_lead`, `firm_country_frees`, `shared_target`,
`erase_by_sale_only`, `won_by_last_ad`.

**Q41.1731 KAD37: 5,000 tenants.** `--only KAD37`: 5,000 tenants with the feature on, 20 sales a
month each, 500 with none, 10 with 60,000 records of the type and 100,000 changes a day; answers in
300 ms, the paces of TADH. With one worker: every result leaves within 1 hour of `ready_at`, and
**from the change in the CRM to the request** at most 10 hours in 95 of 100 and 24 in all (up to 6
for the scan, 2 of waiting, up to 1 to send; a new target at Google adds 6), which leaves Meta's 6
days room; a scan of a tenant without changes needs at most 10 statements; the scans of all take at
most 10 % of the worker's time. The largest number the cron drain alone carries is recorded for
`docs/RUNBOOK.md`. **The normal pages: nothing.** No code of this track runs in `records.*`,
`config.*` or the home page; the statement counts of `records.list`, `.get`, `.create`, `.update`
and the home page are equal with the track on and off; p95 of `records.list` while results leave is
at most 1.05 × of without. Deleting a record starts one more small background job.

**Q41.1732 KAD38: off.** `--only KAD38`: with results leaving in 200 tenants, the key of one tenant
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
protected countries, the platforms as recipients in the tenant's privacy notice, our role towards
the tenant, and that a hashed "no" outlives the person's erasure), `41-TADC-2` (one live check per
platform, by the binding's command: the same key twice from a server at Meta and LinkedIn; what the
platform counted of what it took), `41-TADC-3` (Google's terms for customer data and Meta's dataset
have to be accepted by a person in each account; points to the lines of TADG and TADF).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD5 results counted twice, or lost without a word; jobs killed or run twice | 0 of 10,000; each planted fault found | `node tools/kpi/ads-results.mjs --only KAD5 --gate`; `… --plant all --gate` |
| KAD36 without consent, too much, or to the wrong account or tenant; plain data in a request | 0 of 10,000; each planted fault found | `… --only KAD36 --gate`; `… --plant all --gate` |
| KAD37 5,000 tenants; pages not slowed | within 1 hour with one worker; equal statements; p95 ≤ 1.05 × | `… --only KAD37 --gate` |
| KAD38 switched off, one tenant and all | 0 requests begun after 50 seconds | `… --only KAD38 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |

`KAD36` to `KAD38` are this track's by the chain session's list of 23 December 2026: the bindings
have `KAD26` to `KAD31`, TADO `KAD32` to `KAD35`, TADX `KAD39` to `KAD42`. Each result goes to
`autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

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

- `lost` as a result: Google, Microsoft and LinkedIn do not take it, and nobody asked.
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
7. **A customer is a person in the report; each sale is a result of each kind at the platform**,
   because its value is what the platform learns from.
8. **Meta's bound is the age of the sale (7 days), not of the click.** The kernel's
   `resultMaxAgeDays` calls it days between click and result; the wire and Meta's page mean the age
   when it is sent. The wire wins. The kernel's value is not used here.
9. **Results go on after the tenant stopped advertising**, as leads do.
10. **The `conversion` row in the mirror follows results, not targets** (Q41.1715): two other tracks
    read it, one to bid and one to judge waste, and a target without results tells neither anything.
11. **Values in the account's currency**, converted here, so that five wires behave alike.
12. **18 steps instead of 10**: the check of the merged tracks, attack cases before the code, types
    and role, targets, two kinds with what TADA reads, size and switches, and documents have no step
    in the design.
13. **A person for the reference** (Q41.1703): of a person and a firm, both with an address, the one
    that refers to the other is the person. It is a rule of shape, and the CRM template is its test.
14. **Both kinds, `qualified` and `won`** (the chain session, 23 December 2026): the owner wants the
    platform to learn "from real sales and not from clicks", and Google bids by `qualified` alone.
15. **`won` follows its `qualified` in every state of that row**, also a skipped one (the chain
    session, 23 December 2026, for a sent or waiting one): else a refusal would move the person to
    another platform.
16. **A shared phone or address can stop a result wrongly.** The other way round a person who said
    no would be passed on.

## Screens for later

`TADCS18` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADCS14 | Staff: Results | States with reasons, no person, what waits for staff | `admin.advertising.results.list`, `.setup` |
| TADCS14 | Staff: Results of one tenant, set up | Which record and option means "won", role, target to choose | `admin.advertising.results.setBinding`, `.chooseTarget` |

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
| TADCS09 | From a sale to a row | build | `scan.ts`, `people.ts`, `match.ts`, the consent job; kills between page and cursor. Proven by `T` | TADI | `opus` high | Opus | Q41.1705 to 1709 |
| TADCS10 | Targets | build | `targets.ts`: list, make, lost answer, both kinds, staff's choice, the route, several rules at LinkedIn. Proven by `T`, `pnpm kpi:k1 --gate` | TADI | `opus` high | Opus | Q41.1715 (targets) |
| TADCS11 | Two kinds in order, and what TADA reads | build | the order of `qualified` and `won` in `scan.ts`, `bidding.ts`; TADA's and TADP's conditions with no result, 29, 30, and 30 of 60. Proven by `T`, `pnpm test packages/server/test/advertising/planner` | TADI | `opus` high | Opus | Q41.1709 (order), 1715 (bidding) |
| TADCS12 | Claim, account, sending, doubt | build | `claim.ts`, `account.ts`, `send.ts`; the kill points as fixed cases. Proven by `T`, `pnpm kpi:k1 --gate` | TADI | `opus` high | **Fable**: can a result reach an account that is not the click's, or another tenant's, by a moved, reconnected or lost account, a job payload, two workers, or a late answer; can it reach a target another tenant uses? **First the requirements nobody re-read after their last change:** Q41.1705, 1706, 1707 (the kept "no"), 1709 (`won` follows its `qualified`), 1710, 1713, 1715 (with the two settings for bidding), 1716, 1729. Files: `claim.ts`, `account.ts`, `send.ts`, `payload.ts`, `match.ts`, `scan.ts`, `targets.ts`, `bidding.ts`, `4160`, `4161` | Q41.1713, 1714, 1716, 1717 |
| TADCS13 | Corrections and erasure | build | `correct.ts`, `erase.ts`, `keep.ts`; erasure in each state and at each point of the claim. Proven by `T` | TADI | `opus` high | Opus | Q41.1718 to 1720 |
| TADCS14 | Figures and staff | build | `figures.ts` (several providers), the five staff procedures, exports, alarms. Proven by `T`, `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | TADI | `opus` high | **Fable**: can staff with `read` only, or with the id of another tenant's type, role, account or target, change where a tenant's results go or what is bid on? Files: the contract and handlers of `results.*`, `setResultBinding`, `chooseResultTarget` | Q41.1721, 1722, 1725, 1726 |
| TADCS15 | Isolation and hardening | harden | Isolation files, more attack cases, by an agent that did not see the work; defects repaired at the cause. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `T` | TADI | `opus` high | Opus | Q41.1733, 1728 |
| TADCS16 | KAD5 and KAD36 | test | `tools/kpi/ads-results.mjs`, `ads-results-run.ts`, planted faults. Proven by both commands with `--gate` and with `--plant all --gate` | TADI | `opus` high | Opus (plants a fault of its own) | Q41.1729, 1730 |
| TADCS17 | 5,000 tenants, off, acceptance | accept | KAD37, KAD38, the number for the cron; `THIRD_PARTY.md` if anything was copied, `pnpm check:licences`, `pnpm accept:run --only verify,check:selftest --strict`, K1, K2, K4, K6 against the start. Proven by the commands | TADI | `opus` high | Opus | Q41.1731, 1732 |
| TADCS18 | Documents | docs | Q41.1734, screens, `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | TADI | `sonnet` medium | none | Q41.1734 |

**Order.** Free, in this order: TADCS02, then TADCS03, TADCS04 and TADCS06, two at a time; TADCS05
as soon as the three wires are in `main`. Then TADCS01; TADCS07 and TADCS08 beside each other;
TADCS09 needs TADCS03, TADCS06 and TADCS07; TADCS10 needs TADCS07 and TADCS08 and may run beside
TADCS09; TADCS11 needs both; TADCS12 needs TADCS04, TADCS05 and TADCS11; the rest in turn. At most
two agents at a time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review is repaired
before the next step that builds on it. The free steps pass `pnpm verify` alone: tables without a
user, pure functions and tests.

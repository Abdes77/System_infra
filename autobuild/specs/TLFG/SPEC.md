# Spec of track TLFG: Lead finding: buying signals and contacts

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15), stage 2.
Design: `docs/design/part-39.md` (R6, R13, R18, R19, R21, R23, R25; 3.2 row TLFG and "Purge";
4.4, 4.5, 4.8, 4.11 `ScoringInput` and `peopleOf`; 5 cases 2 and 7; 8; 10 lines "T12I" and
"Email marketing"; "Tracks" TLFG; "Measures" KLF1 families signals and contacts, KLF4a). Where
this spec names a shape without writing it out, the shape is in that design. Step ids `TLFGS01`
to `TLFGS21`. Migration: tenant `packages/db/migrations/tenant/3960_leadfinder_signals.sql`
(block `3900`–`3999`). Branch `claude/final-build-tlfg`. Suggested priority 4.

Needs, all merged first: TLFE (and through it stage 1 and TKNW) and TLFF. What the track relies
on:
- TLFA: the signal library (`packages/leadfinder/data/`: per signal its categories, kind,
  polarity, group, base weight, half-life, maximum age, stage multipliers, patterns in en, nl,
  fr, de, es, sv or a rule id), the roles data, the `SignalDef` of `offers[].signals.custom`,
  `defineTool`, the rename table, and `NumbersVersion.signerRoles?: Record<offerId, { role: Key;
  won: number; share: number }[]>` (filled by TLFL's daily publish; absent until then).
- TLFK: `ScoringInput.signals: SignalHit[]` and `reachability: Record<offerId, { level,
  mobileRestricted }>`; the model applies decay, groups and caps. This track produces the hits;
  it applies no weight.
- TLFE: `runTool` and the tool-kind map; `siteDigest` and `SiteDigest` (pages, dates, fingerprints,
  `links`, `robots`, `contactPages`, `roleEmails`, `phones`); the person finder
  `packages/leadfinder/src/people/find.ts`, the title matcher `people/roles.ts` and
  `site/strip.ts`; the tools `archive_history`, `new_subdomain`, `dns_check`; `factsOf`;
  `askGate(db, { run, plan, prepared, business, stepId, tool, costMinor })` of `runner/gate.ts`
  (one signature: TLFE's placeholder answers `stop`, TLFF's gate decides).
- TLFI: `normalizeName`, `normalizePhone` (`{ e164, mobile }`), `normalizeEmail` (`{ address,
  role }`), `identityKey`.
- TLFR: the steps registry, the step's own `state` in the cursor `{ step, after, state }` (R25),
  the hooks `addSignalProvider((db, ids) => Promise<Record<id, SignalHit[]>>)` and
  `addReachabilityProvider((db, ids) => Promise<Record<id, Record<offerId, { level,
  mobileRestricted }>>>)` that feed `ScoringInput.signals` and `.reachability`, the recording of
  lead records with R23's stage-1 values, `peopleOf(db, recordId)` (empty until this track),
  `leadfinder_reviews`, the guard decisions, the numbers version in `RunnerStepCtx`. TLFB:
  `hostSlot`, the shared store. TLFQ: the purge `leadfinder.purge` with `definePurgeEntry` and
  `onBusinessesPurged` (`runner/purge/registry.ts`), `pnpm kpi:lf4` with its `--stage 2`
  refusal, the test world and its `WORLD_PARTS` (with TLFE's `sites`).
- TLFF: `apify_pagespeed` (the slow-site rule), `ai_question` (custom signal rules with a yes/no
  question) and the AI page reader, used as they are; its gate behind `askGate`.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`,
access `read`), clones it outside the repository and checks out that commit; if that fails the
step closes as blocked with the line of design section 8 for `docs/HUMAN_TODO.md`. Files the
track needs: `leadrank/steps/s05_need_timing.py`, `leadrank/signals/` (`engine.py`,
`matching.py`, `rules.py`), `leadrank/sources/offsite/` (`base.py`, `linked.py`, `searches.py`),
`leadrank/sources/free/history.py`, `leadrank/sources/free/fingerprints.py`,
`leadrank/steps/s06_contact.py`, `leadrank/sources/free/people.py`, `leadrank/library/roles.py`
(`RolePriority`), `leadrank/privacy.py`,
`spec/06-05-need-timing.md`, `spec/06-06-contact.md`, `tests/fixtures/signals/`,
`tests/fixtures/offsite/`, `tests/fixtures/contacts/`.

Words: a *signal* is a dated sign that a business needs an offer now (a tender, hiring, an old
website, a closure warning), found with a quote or by a rule. An *off-site source* is a free
public service searched for the business (news, tenders, ads, app stores, maps, job boards). A
*person* is a named contact with a role found on the business's own pages. *Reachability* per
offer is `verified_direct` (a target person's own verified number), `verified_switchboard` (the
business's verified main number) or `none`. The *rank-1 person* is the best contact for an offer.

## Where the track starts

- Stage 1 and TLFE are merged: runs read sites into shared digests and collect facts; the steps
  menu has `filter`, `crawl`, `facts`. Stage-1 reachability holds: a listing phone is
  `verified_switchboard`, no phone is `none` (R21), and `ScoringInput.signals` is empty.
- A lead record gets the listing's phone and role email (R23, stage 1). `peopleOf` returns an
  empty list. No signal, person or reachability table exists.
- The digest lists `contactPages` (team, contact, and the about and imprint pages where names
  were stripped) without their personal text; no tenant has fetched them.
- `META_AD_LIBRARY_TOKEN` is not in `docs/ACCOUNTS.md`.

## Requirements

- **Q39.241 Port source, fixtures, differences.** The first step attaches and checks out the
  port source. `signals_30`, `scrape_10`, `need_tools_10` and `contacts_30` are copied to
  `packages/leadfinder/test/fixtures/leadrank/{signals,offsite,contacts}/`, renamed through
  `renames.ts` (append: leadrank's `offsite_pattern` with `source_id` `web_news`, `web_tenders`,
  `web_ads_transparency`, `web_app_stores`, `web_maps_public`, `web_job_boards` becomes the tool
  of Q39.246). Every difference from leadrank is a line of
  `packages/leadfinder/test/parity/differences.json` with its reason.
- **Q39.242 Tables.** `3960_leadfinder_signals.sql` creates exactly the three tables of design
  3.2 row TLFG: `tenant.leadfinder_signals` (primary key `(tenant_id, business_id, offer_id,
  signal_id)`, `status` check in `('found','not_found','not_checked')`, index `(tenant_id,
  expires_at)`; restore kind `restore`), `tenant.leadfinder_people` (primary key `(tenant_id,
  id)`, unique `(tenant_id, business_id, person_key)`, index `(tenant_id, proof_at)`; restore
  kind `keep`, personal data an erasure removes) and `tenant.leadfinder_reachability` (primary
  key `(tenant_id, business_id, offer_id)`, `level` check in
  `('verified_direct','verified_switchboard','none')`; `restore`), with length checks (`quote`
  and urls ≤ 500, `full_name` ≤ 200, `email` ≤ 254, `phone` ≤ 40), `email_status` check in
  `('verified','mx_valid_guess','unverified','invalid','none')`. All: `tenant_fn.protect`,
  Drizzle, row factories, `client-role.extras.json` lines, `TENANT_TABLES` entries. Additive.
- **Q39.243 Signal matching (pure).** `packages/leadfinder/src/signals/match.ts`: a page read as
  blocks (one per element, as leadrank's engine), its text whitespace-normalised; the library's
  patterns of the page's language (and of every language of the business's country pack when the
  page language is unknown) matched per block; the quote is the matching block, at most 500
  characters, an exact substring of the page's stored text; on a third-party page the quote
  counts only when the page also names the business's domain or registry id. The evidence date is
  the page's date (TLFE's `dateSource`) or the off-site item's date; a quote without a date is
  allowed (the model weighs undated signals).
- **Q39.244 Rule detectors (pure).** `packages/leadfinder/src/signals/rules.ts`, one function
  per rule id of the library, as leadrank's `rules.py`: `gmaps_claim_this_business`,
  `gmaps_rating_below_threshold` (below 3.5 with at least 5 reviews), `gmaps_temporarily_closed`
  (listing facts); `fingerprint_old_cms`, `fingerprint_no_viewport`,
  `fingerprint_no_meta_description`, `fingerprint_ads_pixel` (digest fingerprints);
  `copyright_year_old` (3 years or more); `lighthouse_below_50` (TLFF's `apify_pagespeed`,
  performance below 50; paid); `wayback_unchanged` (at least 4 years, `archive_history`);
  `ct_new_subdomain` (a shop, app or new prefix at most 1 year old, `new_subdomain`);
  `ads_library_active` (`offsite_ads`); `tender_open_for_category` (`offsite_tenders`). A rule
  whose input is missing answers `not_checked`, never `not_found`.
- **Q39.245 Signal results.** For each business and offer of the step, the offer's signals are
  the library's for its category (when `useLibrary`) minus `disable`, plus `custom`; each gets
  exactly one `leadfinder_signals` row (upserted per run): `found` with quote, url and
  `evidence_date`, `not_found`, or `not_checked`; `expires_at` = the run's time plus the signal's
  half-life. A blocked or unread site makes every site signal `not_checked`. `signalHitsOf(db,
  businessIds)` (in `runner/signals.ts`, exported from `runner/index.ts`) returns the `found`
  rows not past their maximum age as `SignalHit[]` and is registered with
  `addSignalProvider(signalHitsOf)` (one line), so the runner's `ScoringInput.signals` takes
  them. Custom signals with a tool rule run that tool through `runTool` (a paid one through
  `askGate`); a rule with a yes/no `question` runs `ai_question` when it is on the menu.
- **Q39.246 Off-site tool entries.** Tools of kind `adapter`, cost `request`, public, each with
  `params: { patterns: 'regex', maxAgeDays: 'number' }`, returns `boolean`, `integer`, `date`, one
  recorded fixture, an adapter file in `packages/server/src/leadfinder/sources/adapters/` registered
  with one line, and its hosts' pacing through `hostSlot`: `offsite_news` (GDELT DOC API at
  `api.gdeltproject.org`, articles of the last three months that write the domain; 12 per minute),
  `offsite_tenders` (TED at `api.ted.europa.eu`, notices of the last year whose buyer's address is
  the domain or whose buyer id is the registry id; and in France BOAMP at
  `boamp-datadila.opendatasoft.com`; 20 per minute per host), `offsite_ads` (Meta's Ad Library at
  `graph.facebook.com`, `ads_archive`, with `META_AD_LIBRARY_TOKEN` as `{{secret:…}}`; without it
  `not_checked` `source_not_configured`; 10 per minute), `offsite_app_stores` (iTunes Search at
  `itunes.apple.com` by name in the country, kept when the seller site is the domain; 10 per
  minute), `offsite_maps` (Nominatim at `nominatim.openstreetmap.org` by name and city, kept when
  its website is the domain; 10 per minute), `offsite_job_boards` (the hosted career sites of
  leadrank's `linked.py` rules that the digest's `links` point to; 20 per minute per host; a login
  wall is a page not read). The shared lookup holds the stripped off-site items (date, url, text)
  keyed by `{ tool, version, public key, maxAgeDays }`, the public key being the domain or registry
  id (name and country for app stores and maps); `patterns` never enter the key, and matching runs
  per tenant after the read. Items are stripped with TLFE's `strip.ts` before the write and hold no
  `observedAt`; quotes are checked against the stripped text. Search engines are never asked. The
  Wayback and crt.sh calls are TLFE's two tools; no second entry is made for them.
- **Q39.247 Runner step `signals`.** `packages/server/src/leadfinder/runner/steps/signals.ts`, one
  registry line, kind `signals` on the steps menu, `use` and `offers` as the plan says. It works on
  up to 32 businesses at once within 18 s per slice, its open requests in the step's `state` (`{
  pending }`) of the cursor `{ step, after, state }`. A business excluded or rejected before the
  step gets no row and causes no request; a business whose reachability for an offer is `none` after
  an earlier contacts step runs no signals for that offer (G6). It makes no request to the
  business's own host: site signals read the digest.
- **Q39.248 People from pages (pure).** `packages/leadfinder/src/people/extract.ts`, on TLFE's
  finder and title matcher (`people/roles.ts`): each person with a role of the roles data, the
  phones and emails in the person's own blocks (and in the next 3 blocks for a card or inline
  person; only its own line for a label person), the business's own phones and emails (the main
  number is the one shown most often); phones read with `normalizePhone` in the business's country,
  numbers next to a registry or VAT label are not phones; one person seen on several pages is one
  person. `person_key` is the first 32 hex of the SHA-256 of `<identityKey>|<normalizeName(name)>`
  (R13: from content, never from an id); a business with nobody named gets one general contact
  (`person_key` `general`, role `other`, the switchboard and the role address).
- **Q39.249 Contact pages fetched per tenant.**
  `packages/server/src/leadfinder/sources/contact-pages.ts`: the contacts step fetches only the
  digest's `contactPages` (at most 6 per business) through `egress()` with the site's policy (`{
  hosts: [<host>, <its www twin>], maxRedirects: 3, maxResponseBytes: 2097152 }`), keeping the
  digest's robots rules, paced by `hostSlot(<host>, 1000)`. Their text is read in the slice and
  never written anywhere (not to the shared store, the object store or a tenant table): only the
  people rows of Q39.250 remain. A block page or a 403 makes the business's contacts `not_checked`;
  nothing is evaded. After the crawl this is the only request to a business's own host (a test
  counts requests per host).
- **Q39.250 People rows.** `leadfinder_people` rows per business (at most 20): `full_name` null
  when the business's country pack in the run's settings version has `storeNamedContacts` false;
  `role_id`; `email` and `email_status`; `phone`; `mobile_restricted` true when the phone is a
  mobile and the pack's `mobileColdCallAllowed` is false; `proof_url` and `proof_at` (the page
  and time it was seen; a proof is valid 90 days); `left_at`. A person no longer on the pages that
  proved them gets `left_at`; so does a person named by the runner export `markContactLeft(db,
  businessId, personKey)` (for later writers such as a call outcome or a bounced email). A person
  with `left_at` never ranks again. One person with two own numbers or addresses keeps the
  best-proven one and raises one `contact_conflict` review item.
- **Q39.251 Email status.** An address the pages tie to the person is `unverified` (no verifier is
  built, so nothing is `verified`); when the pages show how the business builds its addresses
  (`jan.devries@`), a named person without one gets a guess stored only when the domain has a valid
  MX record (`dns_check`, record `mx`): `mx_valid_guess`; where the pack's `storeNamedContacts` is
  false no guess is made or stored (it is built from the name, as leadrank's `privacy.py`); no MX
  record makes the domain's found addresses `invalid`; no address is `none`. A role address
  (`normalizeEmail` `role`) is the business's, never a person's.
- **Q39.252 Rank and reachability.** Per offer, people rank by role (the offer's `targetRoles`, or,
  when the run's numbers version has `signerRoles[offerId]` whose `won` sum to at least 10, its
  roles with a share above 0 in its order (most won first, then by role key) in place of the target
  roles, followed by the target roles not among them, as leadrank's `RolePriority` with
  `LEARN_FROM_WON = 10`; then the adjacent roles of the roles data; then the rest), then proof
  freshness, then completeness, then `person_key`; at most 3 ranked people per offer. Reachability
  per offer: `verified_direct` when a target or adjacent person has a verified own number (direct,
  or a mobile where allowed) within 90 days; else `verified_switchboard` when the main number is
  verified and valid for the country; else `none`; written to `leadfinder_reachability` with its
  proof url and time. `reachabilityRowsOf(db, businessIds)` (in `runner/contacts.ts`, exported from
  `runner/index.ts`; named so as not to collide with TLFK's pure `reachabilityOf`) returns per
  business and offer `{ level, mobileRestricted }` (`mobileRestricted` from the rank-1 person's
  `mobile_restricted`) and is registered with `addReachabilityProvider(reachabilityRowsOf)` (one
  line), so it replaces the stage-1 rule in `ScoringInput.reachability` for businesses a contacts
  step has reached.
- **Q39.253 Runner step `contacts`.** `runner/steps/contacts.ts`, kind `contacts`, 32 at once,
  18 s per slice. `use: 'paid'` writes nothing (no paid contact source exists). Excluded or
  rejected businesses get no rows and cause no request. A run writes a business's people and
  reachability again only when the result changed.
- **Q39.254 The best contact fills the lead record (R23), and `peopleOf`.** When the runner
  creates or updates a lead record, `phone` is the rank-1 person's direct phone when that person's
  reachability is `verified_direct` and the number may be called under the country pack
  (`mobile_restricted` false or `mobileColdCallAllowed` true), else the business's switchboard
  phone; `email` is the rank-1 person's email when its status is `verified` or `mx_valid_guess`
  and the pack has `storeNamedContacts`, else the business's role address. `peopleOf(db,
  recordId)` returns the ranked people of a recorded lead `[{ personKey, fullName, roleId,
  email, emailStatus, phone, mobileRestricted, rank, offerId }]`, only after the record store
  re-checked the record id for the caller, never a person with `left_at`.
- **Q39.255 Purge.** Through TLFQ's registry (`runner/purge/`, one file imported by its
  `index.ts`), in batches of at most 5,000 rows by the indexed columns: `definePurgeEntry` entries
  delete signals past `expires_at` (`signals`) and people whose `proof_at` is older than the
  `retentionDaysPersonal` of their business's country pack in the current settings (default 365;
  `people`), and blank `full_name`, and `email` where `email_status = 'mx_valid_guess'`, where
  that pack's `storeNamedContacts` is false (`people-names`); `onBusinessesPurged((tx,
  businessIds) => …)` deletes the signals, people and reachability rows of the businesses the
  purge deletes, in its transaction.
- **Q39.256 KLF1 families signals and contacts.** Pure parity tests
  `packages/leadfinder/test/parity/{signals,contacts}.test.ts` and `tools/kpi/lf1/signals.mjs`,
  `contacts.mjs`: per business, offer and signal of `signals_30`, found or not; per business of
  `contacts_30`, the rank-1 person's role; at least 98 % identical per family, every difference
  explained. Also as tests: leadrank's #5 checks 2 (every verified quote an exact substring), 3 (one
  row per business, offer and signal), 4 (a blocked site gives only `not_checked` site signals), 9
  (no own-host request after the crawl), 10 (a CAPTCHA host on cooldown, no evasion), 13 (rejected
  or unreachable leads get no rows), and #6 checks 2 to 6 (no `verified` email without a verifier;
  every `verified_*` reachability with a proof url within 90 days; `storeNamedContacts` false gives
  a null name and no guessed address; a person who left promotes rank 2; no own-host request but the
  contact pages).
- **Q39.257 KLF4a in stage 2.** `pnpm kpi:lf4 --leads 5000 --stage 2` (the track replaces TLFQ's
  `--stage 2` refusal in `tools/kpi/lf4.mjs` with that mode; the world's people and signals are one
  more part of `WORLD_PARTS`): a plan with `crawl`, `facts`, `signals` and `contacts` steps and
  TLFF's reader, over the world's sites with the stand-ins' delays. Target: under 2 hours from start
  to `done` with four job workers.
- **Q39.258 Isolation, stand-ins, records, no screen.** Attack cases in
  `packages/server/test/isolation/leadfinder-tlfg.test.ts` and inputs in
  `packages/server/test/isolation-inputs/leadfinder-tlfg.ts`: a run of A never reads B's or C's
  people, signals or reachability (case 2); `peopleOf` of A given B's record id answers nothing;
  no planted team-page name, personal email or mobile appears in any shared row or object the
  tests and KLF4a write, off-site lookups included (case 7); a contact page's text is in no table
  and no object. The off-site sources run against `FAKE_EGRESS_DIR` fixtures from leadrank's
  `offsite` fixtures; live check `pnpm test:live leadfinder-offsite`, skipped without `ERP_LIVE`;
  `.env.example` and `docs/HUMAN_TODO.md` (after reading `docs/ACCOUNTS.md`) get
  `META_AD_LIBRARY_TOKEN` (optional). `THIRD_PARTY.md` rows ("the owner's own code"). No page,
  block, hook or file under `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 3 tables and the attack cases of Q39.258 covered | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3960` | `pnpm kpi:k4 --gate` |
| K2, K3, K5, K6, K7 | not worse than `main` | `pnpm kpi:k2 --gate`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KLF1 signals | ≥ 98 % identical per business, offer and signal of `signals_30` | `pnpm kpi:lf1 --family signals` |
| KLF1 contacts | ≥ 98 % identical rank-1 role per business of `contacts_30` | `pnpm kpi:lf1 --family contacts` |
| KLF4a stage 2 | 5,000 leads, with crawl, facts, signals, contacts and TLFF's reader, from start to `done` in under 2 hours with four workers | `pnpm kpi:lf4 --leads 5000 --stage 2` |
| Test time | at most 15 s added to `pnpm test` | vitest per-file durations in the acceptance report |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

For a tenant on "CRM with lead finding": a plan may name `signals` and `contacts` steps. Found
leads are then ranked with their buying signals (each with its quote and date), and a lead record
gets the best person's direct phone or email where the country's rules allow, else the business's
switchboard and role address. Names are never stored where the tenant's country pack forbids it.
No new screen.

## Frozen clauses changed

None.

## Out of scope

Paid contact sources and email verifiers (none built in leadrank either; nothing is ever
`verified`). Learning the signer roles from won deals (TLFL fills `NumbersVersion.signerRoles`;
this track reads it). The register's officers as contacts (the shared store keeps no names).
Review sites, public social profiles and event pages (see "Decisions"). The erasure of one person
(T12I; until then the purge is the only removal). Every screen.

## Decisions taken by default

- The Wayback and crt.sh signals use TLFE's `archive_history` and `new_subdomain` tools; the
  design lists both under both tracks, and one entry each is enough.
- Leadrank's review, social-profile and event pages are not built: the design does not list them,
  and their pages carry review texts and people's posts that R6 keeps out of the shared store.
- Off-site items are shared (public queries, keyed without the plan's patterns) after TLFE's
  stripping, and matched per tenant; a name with no title next
  to it in a news quote can stay, written for the independent reviewer like the sole-trader
  listing of R6.
- One off-site tool per source (`offsite_news`, `offsite_tenders`, `offsite_ads`,
  `offsite_app_stores`, `offsite_maps`, `offsite_job_boards`) instead of leadrank's one
  `offsite_pattern` with a `source_id`, because an entry names one adapter (4.5).
- `person_key` comes from the identity key and the normalised name (R13), not from leadrank's
  company uuid. The hash of a name is kept even where names are not stored.
- People come from the contact pages fetched per tenant only; leadrank's raw-lead contact and the
  register's officers are not sources here.
- `left_at` is set when the proving pages no longer show the person, and through
  `markContactLeft` for later writers; there is no call-result channel yet.
- `peopleOf`'s body, an empty stub of TLFR, is replaced by this track (the design gives it the
  filling); the R23 choice is added where TLFR writes `phone` and `email`, and the step report
  names the lines. Signals and reachability reach `ScoringInput` only through TLFR's
  `addSignalProvider` and `addReachabilityProvider`.
- Where a country pack forbids stored names, a guessed address is not made or stored either, and
  the purge blanks a stored guess with the name, as leadrank's `privacy.py` does.
- The learned signer order replaces the plan's target roles only from 10 won attempts with a
  signer for the offer (leadrank's `LEARN_FROM_WON`); below that the plan's roles stand.
- Catalog keys: tool labels `leadfinder.sources.tool.<id>`, step labels
  `leadfinder.runner.step.signals` and `.contacts`, review kind `contact_conflict`.

## Screens for later

None. The design's screen 5 (decisions), owned by TLFR's row, will show the signals and the
ranked people this track adds; no new row.

## Step outline

Shared files this track appends to: the `index.ts` of `packages/server/src/leadfinder/sources/`
and `runner/`, `packages/leadfinder/src/index.ts`, `packages/leadfinder/package.json`,
`packages/leadfinder/src/tools/entries/index.ts`,
`packages/server/src/leadfinder/sources/adapters/index.ts`,
`packages/server/src/leadfinder/runner/steps/index.ts`, `packages/leadfinder/src/port/renames.ts`,
`packages/i18n/locales/en.json` and `ar-XB.json`, `packages/db/src/tenant-tables.ts`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`,
`tools/kpi/lf4.mjs` (TLFQ's `--stage 2` refusal replaced), `tools/kpi/lf-world.mjs` (`WORLD_PARTS`),
`packages/server/src/leadfinder/runner/purge/index.ts`,
`packages/leadfinder/test/parity/differences.json`, `.env.example`, `THIRD_PARTY.md`,
`docs/HUMAN_TODO.md`, `docs/HOWTO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFGS01 | Port source and fixtures | build | leadrank attached at `0ac1c1e7`; the four fixture sets copied and renamed; rename lines. Proven by `pnpm test packages/leadfinder` | sonnet, high | opus, medium | Q39.241 |
| TLFGS02 | Tables | build | `3960_leadfinder_signals.sql`, Drizzle, row factories, extras lines, `TENANT_TABLES` entries (`leadfinder_people` `keep`), `packages/db/test/leadfinder-signals-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation, personal data; Fable owed) | Q39.242 |
| TLFGS03 | Signal matching | build | `packages/leadfinder/src/signals/match.ts`, tests (six languages, quotes, third-party pages, dates). Proven by `pnpm test packages/leadfinder/test/signals` | opus, high | opus, medium | Q39.243 |
| TLFGS04 | Rule detectors | build | `signals/rules.ts`, tests per rule (thresholds, missing input `not_checked`). Proven by `pnpm test packages/leadfinder/test/signals` | opus, high | opus, medium | Q39.244 |
| TLFGS05 | News and tenders | build | `adapters/offsite-news.ts`, `adapters/offsite-tenders.ts`, two entries with fixtures, pacing, stripping before the shared write, items keyed without `patterns`; `packages/server/test/leadfinder/signals/offsite.test.ts` (two tenants with different patterns on one domain: one request, each its own matches). Proven by the test | opus, high | opus, medium | Q39.246 |
| TLFGS06 | Ads, app stores, maps, job boards | build | `adapters/offsite-{ads,app-stores,maps,job-boards}.ts`, four entries with fixtures, `.env.example` line; `test/live/leadfinder-offsite.live.test.ts` (skipped without `ERP_LIVE`). Proven by `pnpm test packages/server/test/leadfinder/signals/offsite.test.ts`, `pnpm check` | opus, high | opus, medium | Q39.246 |
| TLFGS07 | Signal results and the `signals` step | build | `runner/signals.ts` (`signalHitsOf`, registered with `addSignalProvider`), `runner/steps/signals.ts`, registry line, one row per key, custom tool rules through `runTool` and `askGate`; `signals/step.test.ts`. Proven by the test and `pnpm test packages/server/test/leadfinder/runner` | opus, high | opus, medium | Q39.245, Q39.247 |
| TLFGS08 | Signals parity | build | `packages/leadfinder/test/parity/signals.test.ts`, `tools/kpi/lf1/signals.mjs`, `differences.json` lines, leadrank's #5 checks as tests. Proven by the test, `pnpm kpi:lf1 --family signals` | opus, medium | opus, medium | Q39.256 |
| TLFGS09 | People from pages | build | `packages/leadfinder/src/people/extract.ts` on TLFE's `find.ts` and `roles.ts`, `person_key`, the general contact; tests on `contacts_30` pages. Proven by `pnpm test packages/leadfinder/test/people` | opus, high | opus, medium | Q39.248 |
| TLFGS10 | Contact pages per tenant | build | `sources/contact-pages.ts` (policy, robots, pacing, nothing written); `packages/server/test/leadfinder/contacts/fetch.test.ts` (requests per host counted; text in no table or object). Proven by the test | opus, high | opus, high, independent (outgoing calls, personal data; Fable owed) | Q39.249 |
| TLFGS11 | People rows and email status | build | `runner/contacts.ts` writes people (names by the country pack, `mobile_restricted`, proof, `left_at`, `markContactLeft`, conflicts), the email status with the MX check; `contacts/people.test.ts` (no guess made or stored where `storeNamedContacts` is false). Proven by the test | opus, high | opus, medium | Q39.250, Q39.251 |
| TLFGS12 | Rank, reachability and the `contacts` step | build | Ranking per offer (target roles, or the learned `signerRoles` from 10 won attempts), `leadfinder_reachability`, `reachabilityRowsOf` registered with `addReachabilityProvider`, `runner/steps/contacts.ts` and its registry line; `contacts/step.test.ts`. Proven by the test and `pnpm test packages/server/test/leadfinder/runner` | opus, high | opus, medium | Q39.252, Q39.253 |
| TLFGS13 | The lead record's best contact and `peopleOf` | build | R23 in the recording, `peopleOf` filled; `contacts/record.test.ts` (direct phone only where allowed; role address where names are barred; `peopleOf` after the record store's check). Proven by the test | opus, high | opus, high, independent (record data through the record store; Fable owed) | Q39.254 |
| TLFGS14 | Contacts parity | build | `packages/leadfinder/test/parity/contacts.test.ts`, `tools/kpi/lf1/contacts.mjs`, `differences.json` lines, leadrank's #6 checks as tests. Proven by the test, `pnpm kpi:lf1 --family contacts` | opus, medium | opus, medium | Q39.256 |
| TLFGS15 | Purge | build | The purge entries (`definePurgeEntry`) and business dependents (`onBusinessesPurged`), names and guessed addresses blanked; `contacts/purge.test.ts` (a `mx_valid_guess` email blanked with the name). Proven by the test | opus, medium | opus, medium | Q39.255 |
| TLFGS16 | KLF4a in stage 2 | build | TLFQ's `--stage 2` refusal of `tools/kpi/lf4.mjs` replaced by the mode, the people and signals part of `WORLD_PARTS` and the stage-2 plan; the reading. Proven by `pnpm kpi:lf4 --leads 5000 --stage 2` | opus, high | opus, medium | Q39.257 |
| TLFGS17 | Hardening | harden | The attack cases of Q39.258 (isolation test, inputs, a scan of every shared row and object the tests and KLF4a wrote); repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm test packages/server/test/leadfinder/signals packages/server/test/leadfinder/contacts` | opus, high | opus, medium | Q39.258 |
| TLFGS18 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the people table and its purge, names and mobiles under the country packs, contact pages fetched per tenant and never stored, no other own-host request, off-site answers stripped before sharing, `peopleOf` after the record store's check, R23's choice; findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFGS18` | opus, high | — | Q39.249, Q39.250, Q39.254, Q39.255, Q39.258 |
| TLFGS19 | Licences, port record, owner lines | docs | `THIRD_PARTY.md` rows, `docs/HUMAN_TODO.md` lines of Q39.258; `pnpm check:licences`. Proven by `pnpm check` | sonnet, medium | opus, medium | Q39.241, Q39.258 |
| TLFGS20 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/server/test/leadfinder/signals packages/server/test/leadfinder/contacts`; `pnpm kpi:lf1 --family signals,contacts`; `pnpm kpi:lf4 --leads 5000 --stage 2`; readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`; test time per file; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFGS21 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (signals, contacts), `docs/HOWTO.md` ("Add a signal rule", "Add an off-site source"), `docs/RUNBOOK.md` (people retention, a site that blocks contact pages), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFGS01, TLFGS02; TLFGS03 and TLFGS04 after TLFGS01; TLFGS05 and TLFGS06 after TLFGS03;
TLFGS07 after TLFGS02, TLFGS04 to TLFGS06; TLFGS08 after TLFGS07; TLFGS09 after TLFGS01;
TLFGS10 after TLFGS09; TLFGS11 after TLFGS02 and TLFGS10; TLFGS12 after TLFGS11; TLFGS13 after
TLFGS12; TLFGS14 after TLFGS12; TLFGS15 after TLFGS11; TLFGS16 after TLFGS07 and TLFGS12;
TLFGS17 to TLFGS21 last, in that order. Independent reviews: `opus` at `high`, an agent that did
not see the work, a line in `autobuild/FABLE_OWED.md`; no step runs on `fable`. No screen step:
the track has no screen.

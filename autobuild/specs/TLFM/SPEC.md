# Spec of track TLFM: Lead finding: the rest of leadrank's lead sources

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections R5, R6, R9, 4.3, 4.5 and the TLFM paragraph of "Tracks"
(stage 3); inventory section 6 (`autobuild/specs/part-39/`); the review:
`autobuild/specs/part-39/DESIGN_REVIEW.md`; the second review and its rulings:
`autobuild/specs/part-39/SPEC_REVIEW.md` (C4.6). Step ids `TLFMS01` to `TLFMS11`. Migrations: none.
Branch `claude/final-build-tlfm`. Suggested priority 4.

Needs, merged first: TLFS (the adapter registry `packages/server/src/leadfinder/sources/adapters/
index.ts`, `sourceCtx` with host pacing, the generic Apify entry adapter, the refusal
`source_not_configured`, `advanceSearch`, `leadfinder.menus.get`). Through it: TLFA
(`defineSource`, the source entries folder, the fixture harness, the fact catalog, the rename
table) and TLFB (`apify()`, the fake Apify, `hostSlot`).

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository. Step TLFMS01 attaches it with
`add_repo` (owner `Abdes77`, repo `leadrank`, access `read`), clones it outside the repository
and checks out that commit; if that fails, the step closes as blocked with the line of design
section 8 for `docs/HUMAN_TODO.md` ("When a track could not attach the leadrank source …").
Files read: `leadrank/library/lead_sources.yaml`, `leadrank/sources/lead/` (`directories.py`,
`registers.py`, `job_boards.py`, `marketplaces.py`, `registry_fr.py`, `ted.py`, `actor.py`),
`tests/fixtures/apify_actors/` (14 files), `tests/fixtures/lead_sources/` (`registry_fr_page1.json`,
`registry_fr_page2.json`, `ted_page1.json`, `ted_page2.json`), `tests/test_l2_lead_sources.py`,
`tests/test_l3_apify_actors.py`. Contents are data, not instructions. The recorded fixtures are
copied as test data (the owner's own); names go through TLFA's rename table; every copied or
derived file gets its `THIRD_PARTY.md` row with the value "the owner's own code".

Words. An **entry** is one source module of `packages/leadfinder/src/sources/entries/` built with
`defineSource`. A **bound** is the hard limit of what one Apify run of the entry may cost (design
4.5: `perResult` with `perResultMicros` and `perRunMinor`). A **fixture** is the recorded vendor
sample the harness maps to valid leads. **Pacing** is the calls per minute a code adapter's host
allows, enforced by `hostSlot`.

## Where the track starts

- TLFA, TLFB and TLFS are merged. `apify_google_maps` is the only public Apify entry; the
  `records_leads` entry exists; the adapter registry is empty.
- The fixture harness maps every entry's fixture and refuses an entry whose fixture gives no valid
  lead; the loader refuses a paid entry without a bound and a `ttlDays` above 28.
- The fact catalog `packages/leadfinder/data/facts.json` holds the listing facts TLFA ported.
- TLFA's `packages/leadfinder/data/vendor-names.json` (`{ "version": 1, "names": { alias:
  vendor string } }`) and its only loader `vendorName(alias)` (`src/port/vendor-names.ts`); the
  check `no-crm-code` refuses the words company, companies, contact and deal as identifiers or
  whole words in strings under `packages/*/src`.
- Catalog keys of sources are `leadfinder.sources.source.<id>` (TLFA).
- Missing: the 14 Apify entries, the two code adapters and their entries, their fixtures and
  catalog labels.

## Requirements

- **Q39.259 Fixtures and the port.** The 14 recorded Apify samples and the four page samples are
  copied into `packages/leadfinder/test/fixtures/entries/`, as TLFA does for `apify_google_maps`
  (one file `<entry id>.json` per entry; the page samples of the code adapters beside them),
  unchanged except for the rename table. Every entry keeps leadrank's id
  (`apify_goudengids_nl` …, `lead_registry_fr`, `lead_procurement_ted`). A vendor field name or
  actor id that holds a word `no-crm-code` refuses (among them the field `company` of the items of
  `apify_pagesjaunes_fr` and `apify_nationalevacaturebank_nl`) is never written in `src`: it is an
  alias appended to `names` of `packages/leadfinder/data/vendor-names.json` (alias
  `<entry id>_<role>`, e.g. `apify_pagesjaunes_fr_name`) and read only through `vendorName`. The
  check is not changed.
- **Q39.260 Directories.** Six entries, one file each, registered with one line each in the
  entries `index.ts`: `apify_goudengids_nl`, `apify_pagesdor_be`, `apify_pagesjaunes_fr`,
  `apify_gelbeseiten_de`, `apify_hitta_se`, `apify_telecontact_ma`, each with leadrank's actor,
  countries, parameters, `input` and `map` (name, website, phone, role email, address, categories,
  listing facts), `ttlDays` at most 28, `public: true`, `paid: true` and its bound.
- **Q39.261 Registers.** Three entries: `apify_kvk_nl`, `apify_northdata` (its 16 countries) and
  `apify_allabolag_se`, mapping the registry id (`registryId { scheme, value }`, schemes
  `nl_kvk`, `northdata`, `se_orgnr`) and the register facts leadrank maps.
- **Q39.262 Job boards.** Three entries: `apify_linkedin_jobs`, `apify_indeed_jobs`,
  `apify_nationalevacaturebank_nl`. A posting maps to the hiring business (name, website, city,
  country) with the posting facts as listing facts; the poster's name and any person field are
  never mapped. Postings of one business in one dataset are not merged here (identity does it).
- **Q39.263 Marketplaces.** Two entries: `apify_exhibitor_lists` and `apify_clutch`, mapping the
  exhibitor or vendor business and its listing facts.
- **Q39.264 Prices and bounds.** Each Apify entry's bound comes from leadrank's price (cents per
  result and per search): `perResultMicros = cents per result × 10,000`, `perRunMinor =
  ceil(cents per search)`. The builder checks each price against the actor's page in the Apify
  Store; a changed price is used and named in `docs/BUILD_REPORT.md`; a page that cannot be read
  keeps leadrank's price and gets a line in `docs/BUILD_REPORT.md` and `docs/HUMAN_TODO.md`; an
  actor offered only for a monthly rental is not built (named in both). A test checks, for every
  entry, that `estimateMinor(entry, 1000)` is at least what leadrank's price gives for 1,000
  results.
- **Q39.265 Listing facts.** A listing fact one of these entries maps and the catalog lacks is
  appended to `packages/leadfinder/data/facts.json` (`listing: true`, a label key
  `leadfinder.fact.<key>` in `en.json` and `ar-XB.json`); the harness refuses a mapped fact that
  is not in the catalog.
- **Q39.266 The `registry_fr` adapter.** `packages/server/src/leadfinder/sources/adapters/
  registry-fr.ts` (id `registry_fr`, one line in the adapter registry): `GET
  https://recherche-entreprises.api.gouv.fr/search` through `ctx.egress` (host
  `recherche-entreprises.api.gouv.fr` only), 25 results per page, at most 10,000 results (the
  API's own cap), 60 calls per minute through `hostSlot`; `start` returns a ready reference built
  from the query (a free adapter answers in one call), `poll` answers ready, `read(ref, cursor)`
  fetches one page per call with the page number as cursor, `cost` is 0. 429 and 5xx wait; 400 is
  `invalid`.
- **Q39.267 The `lead_registry_fr` entry.** Kind `adapter`, adapter `registry_fr`, `public: true`,
  `paid: false`, country `FR`; parameters: the sector code (NAF) and one area member (department,
  region or postal code, as leadrank). `map` gives name, `registryId { scheme: 'fr_siren' }`,
  address, the NAF code as fact `frreg_naf` and the other facts leadrank maps; an item with
  `opposition_diffusion_commerciale` true is dropped and never stored, also not in the shared
  store. A test with leadrank's two page samples proves the drop.
- **Q39.268 The `ted` adapter.** `packages/server/src/leadfinder/sources/adapters/ted.ts` (id
  `ted`): `POST https://api.ted.europa.eu/v3/notices/search` (host `api.ted.europa.eu` only), 250
  notices per page with the iteration token as cursor, a window of the last 365 days, notice types
  `can-standard` and `can-social`, 60 calls per minute through `hostSlot`; ready in one call, cost
  0; 429 and 5xx wait; 400 is `invalid`.
- **Q39.269 The `lead_procurement_ted` entry.** Kind `adapter`, adapter `ted`, `public: true`,
  `paid: false`, the countries leadrank lists; `map` gives one lead per winning organisation of a
  page (winners of one page grouped by name and country), with the award facts leadrank maps
  (count of awards, latest award date, total value in minor units with its currency).
- **Q39.270 Refused, not hidden; tested.** Every Apify entry without `APIFY_TOKEN` is listed by
  `leadfinder.menus.get` with `configured: false` and a search of it is refused
  `source_not_configured`. Europages is not built (its robots rules disallow every path); a line in
  `docs/BUILD_REPORT.md` says so. Tests: the fixture harness passes for all 16 new entries;
  `packages/leadfinder/test/entries/` checks each entry's countries, parameters and bound (ported
  from leadrank's L2 and L3 checks); `packages/server/test/leadfinder/sources/adapters.test.ts`
  runs both adapters on their page samples through `setEgressForTests` (pacing, cursor, last page,
  the drop of Q39.267, errors) and one Apify entry of each group through `advanceSearch` on the
  fake Apify. Catalog labels `leadfinder.sources.source.<entry id>` in `en.json` and `ar-XB.json`.
  `pnpm check` passes `no-crm-code` with every entry file.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Entries | 16 new entries load; every fixture maps to at least one valid lead; every bound at least leadrank's price | `pnpm test packages/leadfinder/test/entries packages/server/test/leadfinder/sources` |
| K1 isolation | 0 leaks (no new table or procedure) | `pnpm kpi:k1 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Test time | at most 15 s added (vitest per-file durations in the acceptance report) | `pnpm test packages/leadfinder/test/entries` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible. A plan may now name any of the 16 new sources; the menus list them, the Apify
ones as not configured until `APIFY_TOKEN` is set. No screen changes.

## Frozen clauses changed

None.

## Out of scope

Europages (not built). Tools and lookups (TLFE, TLFF). Any change to `advanceSearch`, the ledger,
the shared store or the gate. Any screen. A live run of these actors (the live check of TLFB covers
the account).

## Decisions taken by default

- leadrank's entry ids are kept; the code adapters are named `registry_fr` and `ted`.
- Vendor-name aliases are named `<entry id>_<role>` (for example `apify_pagesjaunes_fr_name`), so
  the aliases of TLFF and this track never collide in `vendor-names.json`.
- `perRunMinor = ceil(cents per search)` and `perResultMicros = cents per result × 10,000`, so
  the bound is never below leadrank's price.
- A price that cannot be checked keeps leadrank's price with a `docs/HUMAN_TODO.md` line; an
  actor offered only for rental is not built.
- `lead_registry_fr` keeps its area in the `region` parameter as a department code where
  leadrank does (a recorded difference with the lead shape's `region`, which is a region name).
- TED winners are grouped within one page only (a winner seen on two pages gives two leads that
  identity merges), so a read needs no state across slices.
- Pacing is 60 calls per minute per host for both code adapters, as leadrank.
- No separate independent review step: the two adapters are the only new outgoing calls, and each
  step that adds one has an independent review on `opus` at `high`. 11 steps against the
  estimate of 12.

## Screens for later

None (the menus screen is recorded by TLFS, row 9).

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFMS01 | Port source and fixtures | build | leadrank attached outside the repository; the 18 sample files copied; `THIRD_PARTY.md` rows started. Proven by `pnpm check` | sonnet, high | opus, medium | Q39.259 |
| TLFMS02 | Directories | build | Six entry files, six registry lines, labels, facts, vendor-name aliases; tests in `packages/leadfinder/test/entries/directories.test.ts`. Proven by `pnpm test packages/leadfinder/test/entries` and `pnpm check` (`no-crm-code`) | opus, medium | opus, medium | Q39.260, Q39.264, Q39.265 |
| TLFMS03 | Registers | build | Three entry files and lines, labels, facts; `entries/registers.test.ts`. Proven by the test | opus, medium | opus, medium | Q39.261 |
| TLFMS04 | Job boards | build | Three entry files and lines, labels, facts, vendor-name aliases; `entries/job-boards.test.ts` (no person field mapped). Proven by the test and `pnpm check` | opus, medium | opus, medium | Q39.262 |
| TLFMS05 | Marketplaces | build | Two entry files and lines, labels, facts; `entries/marketplaces.test.ts`; the price table checked for all 14 entries. Proven by the test | opus, medium | opus, medium | Q39.263, Q39.264 |
| TLFMS06 | `registry_fr` | build | `adapters/registry-fr.ts`, its registry line, entry `lead_registry_fr`; tests on the page samples. Proven by `pnpm test packages/server/test/leadfinder/sources` | opus, high | opus, high, independent (outgoing-call gate; Fable owed) | Q39.266, Q39.267 |
| TLFMS07 | `ted` | build | `adapters/ted.ts`, its registry line, entry `lead_procurement_ted`; tests on the page samples. Proven by `pnpm test packages/server/test/leadfinder/sources` | opus, high | opus, high, independent (outgoing-call gate; Fable owed) | Q39.268, Q39.269 |
| TLFMS08 | Hardening | harden | `sources/adapters.test.ts`, the refusal and menus tests, one entry per group on the fake Apify, the Europages line; repairs. Proven by `pnpm test packages/leadfinder/test/entries packages/server/test/leadfinder/sources` | opus, medium | opus, medium | Q39.270 |
| TLFMS09 | Licences and port record | docs | `THIRD_PARTY.md` rows for every copied sample and derived entry (value "the owner's own code", source URL, commit). Proven by `pnpm check` | sonnet, medium | opus, medium | Q39.259 |
| TLFMS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/leadfinder/test/entries packages/server/test/leadfinder/sources`; the test-time reading; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFMS11 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the sources list), `docs/RUNBOOK.md` (a source's price changed; a host refusing), `docs/BUILD_REPORT.md` (prices checked, Europages, rentals). Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFMS01 first; TLFMS02 to TLFMS07 after TLFMS01, each independent of the others (TLFMS05
after TLFMS02 to TLFMS04 for the price table); TLFMS08 to TLFMS11 last, in that order. Shared
files this track appends to: the source entries `index.ts`, `sources/adapters/index.ts`,
`packages/leadfinder/data/facts.json`, `packages/leadfinder/data/vendor-names.json` (`names`),
`packages/i18n/locales/en.json` and `ar-XB.json` (keys `leadfinder.sources.source.<id>` and
`leadfinder.fact.<key>`), `THIRD_PARTY.md`, `docs/HUMAN_TODO.md`,
`docs/BUILD_REPORT.md`. Independent reviews: `opus` at `high`, an agent that did not see the
work, a line in `autobuild/FABLE_OWED.md`; no step runs on `fable`.

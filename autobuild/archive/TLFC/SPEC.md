# Spec of track TLFC: the catalogue of businesses

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 1.4, 4.4 (Catalogue), 8 (rows 3900, 3901), 9.2, 9.7 (staff rows of TLFC), 9.8 (Undo), 14, 17. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfc`. Needs: nothing; it starts on `main`. Step ids `TLFCS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFC".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- Nothing like it exists. The nearest shared public data is the table of exchange rates (platform migration 1400): the client role reaches
  platform tables only through functions in `platform_api`.
- The file store (`packages/server/src/adapters/object-store.ts`) has only tenants' files (`t/<tenant>/<file>`), with `write`, `read`, `stat`. In
  production it is S3 when `FILES_S3_BUCKET` is set, else none; in tests a folder (`FILES_DIR`). No bucket exists yet (HUMAN_TODO, item 2).
- Overture (read 22 December 2026): theme "places", release `2026-12-16.0`, 16 Parquet files, 13.04 GB, at
  `s3://overturemaps-us-west-2/release/<release>/theme=places/type=place/*`; monthly; each kept 60 days; fields `id`, `names`, `addresses`,
  `websites`, `phones`, `emails`, `taxonomy`, `basic_category`, `sources`, `confidence`; `operating_status` where present. The old field
  `categories` is gone. Licence CDLA-Permissive-2.0; rows from Foursquare Apache-2.0; rows from AllThePlaces CC0.
- Programs outside the app live in `tools/`; `@duckdb/node-api` (MIT) is allowed there only.

## Requirements

**Q39.201 First measure.** Before anything else a program counts, on the real release if the network allows it and else on the documented sample, per open
country (SE, FI, NO, FR, IE, GB, US, CA): places, share with a website, with a telephone number, with a confidence of 0.6 and more, size of the packed
files. The result goes to `docs/research/finder-places.md`. A country with a website for fewer than a fifth of its places is reported to the
chain session; the track goes on.

**Q39.202 The import** `tools/finder/places-import.mjs --release <r> [--countries …]`. Reads with DuckDB, one country at a time; writes files
as design 9.2, then the index per country, then the row in state `ready`. It leaves out: other countries, confidence under 0.6, closed places,
e-mail addresses, and every row whose dataset is not on the
list `tools/finder/datasets.json` (name and licence of each; AllThePlaces is not on it). A dataset that is new in a release is dropped, counted and shown in the report: the import runs with nobody watching. Started again after a crash it skips squares whose file has the right length and hash.
It never touches the active release.

**Q39.203 Squares.** Web-map tiles from zoom 8, cut in four while they hold more than 5,000 places, at most zoom 14; then in parts `-1`, `-2`.
Places in a file are ordered by `id`. Same release, same bytes.

**Q39.204 Categories.** One list of at most 400 keys with names in five languages and a parent, mapped from `taxonomy`; the mapping is a file,
and what is not mapped is counted in the report. It is exported as data for TLFK's check and TLFP's prompt.

**Q39.205 Table and functions.** Migration 3900, `finder_catalogues`, `finder_catalogue_active()`, `_put`, `_activate`. At most one is `active`
(partial unique index). Activating makes the one before `old`; files older than that are removed by the import's `--clean`.

**Q39.206 Reading.** `packages/server/src/finder/catalogue/`: `CatalogueReader` of design 9.2 and `readShared(key)` in the object store adapter,
which refuses every key that does not start with `p/finder/`. A file is at most 4 MiB unpacked; the last 8 files stay in memory, per
process (at most 32 MiB). `page` walks the squares of the area in the order of a hash of salt and square, so that two tenants do not start with the same
places. A missing file or release: `catalogue_missing`, never a wrong answer.

**Q39.207 Places by name.** A city is found in the country's index by folded name; two of the same name: the larger one, and the plan check
warns. `radiusKm` counts from the middle of the city's places.

**Q39.208 Norway's register.** `registerFormOf(country, { name, postalCode, number })` for `NO` only, through `egress()` to `data.brreg.no`, 5 s,
one answer or null. Other countries: null. Licence NLOD 2.0, credit in the notice.

**Q39.209 Staff, and the platform's record.** `admin.finder.catalogue.list` (`advertising.read`), `.activate` (`advertising.manage`): releases, counts per country, days. Migration 3901,
`platform.finder_changes` (design 8), with `noteFinderChange({ kind, subject, before, after, reason, by })` in the transaction of the change, and `undoFinderChange(id)`: a kind registers how it is undone; `changed_since`
when the present value is not `after`. Procedures `changes.list`, `changes.undo` (needs the permission of the change itself). Activating a catalogue is its first kind; TLFG and TLFM add theirs.

**Q39.210 Workflow and notice.** `.github/workflows/finder-catalogue.yml`: by hand and monthly, does nothing without the bucket's secrets.
`THIRD_PARTY.md` and the credits "Overture Maps Foundation, overturemaps.org" and Brreg with the licence texts.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF13 | p95 ≤ 2 s for count and first page of a city, warm; the fill rates recorded | `node tools/kpi/finder-catalogue.mjs` |
| Same release, same bytes; import killed 20 times | identical files, never a half release active | `pnpm test tools/finder` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None. Lists that grow: platform tables, functions, staff procedures.

## Out of scope

Searching for a tenant (TLFS); reading websites (TLFW); any register but Norway's; a paid source.

## Decisions taken by default

1. Files instead of rows in the database: tens of millions of rows that change every month would be the largest table of the platform.
2. Only open countries are imported. Opening one is a new import.
3. The address in the open data is dropped: Canada wants proof of where it was published, and a website is fresher.
4. The types of 9.2 are written here; TLFK writes `FinderPlace` for itself; a test in TLFS holds the two together.

## Screens for later

None.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S07 once, before the merge: the file store so far reads only tenants' files; opening it to a key without a tenant is a change to tenant isolation (COORDINATION section 13, point 1).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFCS01 | Measure the release; the report | build | `tools/finder/measure.mjs`, `docs/research/finder-places.md` | Opus high | Opus high | Q39.201 |
| TLFCS02 | Categories | build | `tools/finder/categories.json`, exported list; share of places mapped | Sonnet medium | Opus high | Q39.204 |
| TLFCS03 | An invented catalogue for tests | test | 20,000 places in five countries, seeded; used by all later tracks | Sonnet medium | Opus high | Q39.202 |
| TLFCS04 | Squares and packing | build | `tools/finder/squares.mjs`; same bytes twice | Opus high | Opus high | Q39.203 |
| TLFCS05 | The import, with crashes | build | `places-import.mjs`; killed at 20 points | Opus high | Opus high | Q39.202 |
| TLFCS06 | Migrations 3900, 3901, functions, the platform's record | build | tables, functions, grants, one active; undo | Opus high | Opus high | Q39.205, Q39.209 |
| TLFCS07 | Shared reading in the file store | build | `readShared`; refuses every key of a tenant, in every spelling (`..`, encoded, double slashes) | Opus high | **Fable high** | Q39.206 |
| TLFCS08 | Search: count and page | build | `catalogue/reader.ts`, places by name | Opus high | Opus high | Q39.206, Q39.207 |
| TLFCS09 | Norway's register | build | `catalogue/register.ts` with the fake gate | Sonnet medium | Opus high | Q39.208 |
| TLFCS10 | Staff procedures, workflow, notices | build | two procedures with permission cases; workflow; `THIRD_PARTY.md` | Sonnet medium | Opus high | Q39.209, Q39.210 |
| TLFCS11 | Measure and acceptance | accept | KLF13; documents; full verify | Opus high | Opus high | all |

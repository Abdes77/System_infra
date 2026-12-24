STATUS: DONE

The search is well within its target on an invented catalogue with an assumed store time, an import killed 20 times by a real signal ends in the same files, and the full verify passes on the final code. A real bucket and a real release imported whole were never tried.

Verify: exit 0
1474 seconds; log `.tmp/tlfc/verify-TLFCS17.log`: 1,605 test files and 63,080 tests passed, 26 files and 48 tests skipped, no red test. It is the only full verify of this step.

## Done when

**1. `node tools/kpi/finder-catalogue.mjs --gate`: exit 0** (101 s, one run, machine otherwise idle). `node tools/checks/kpi-log.mjs KLF13`: `kpi-log ok: row for KLF13`; the same for `KLF13b`.

| Reading | Figure | Target |
| --- | --- | --- |
| KLF13: count, then first page, 300 searches, 4 at once | **p95 381 ms**, p50 143, slowest 465 | p95 <= 2,000 ms, met |
| by kind, p95 | city 370 ms (200), postal prefix 397 (50), radius 381 (50) | |
| files read per search | 3.5 on average, at most 8 | |
| the first search, nothing in memory | 339 ms | |
| first pages without a place | 11 of 300 | |
| index and parts of the size of the US, 20 searches | p95 365 ms, 2.4 files per search | none |
| 10 searches of 7 cities there, 8 files before the first square | first answer p95 766 ms; each later page p95 772 ms, 8 files read | none |

- The catalogue is **invented**: the five small countries and one of 400,000 places (241 squares, one city of 60,000). The 40 ms of each read are **assumed**; S3 was not measured. The query for the release in use is not in the time (a constant here).
- Half of the searches are in the large invented country, half in the five small ones. Half of the cities asked for are the largest of their country. Every search has a salt of its own.
- The question of the TLFCS09 review is answered: a search with 8 files or more before its first square does read 8 files again for every page. It costs about 0.8 s a page here. Nothing was changed.
- Fill rates, website / telephone number of the kept places, from `measured/places.json` (`release` 2026-12-16.0, no target): SE 58.1% / 68.3%, FI 71.2% / 80.9%, NO 70.0% / 81.0%, FR 61.2% / 90.9%, IE 63.3% / 85.5%, GB 66.0% / 91.5%, US 71.9% / 87.0%, CA 66.9% / 88.8%.

**2. 20 real kills, 0 files differ.** KLF13b: 0 of 69 files differ after 20 kills with SIGKILL; 0 times in use or `ready` too early; the last run ended `ready` with the same row; 0 runs ended before their signal. Seed 3917.
- Each kill is printed with its process id, the last point before it, the files still to go and the state of the row (`importing` every time). Last point: `row` 8 times (DuckDB was reading the release), `square-before` 11, `entry-removed` 1.
- The import is the real `runImport` with the real `openRelease`, DuckDB, lock and database. The rows are invented, and a folder stands in for the bucket. No unfinished `.part` file was seen, so none of the kills is shown to have fallen in the middle of writing one; that case is tested in `import-crash.test.ts`, with a stand-in.

**3. Verify and the reviewed checks.** Verify as above. `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` and `findings.mjs --report`: exit 0 each. The first failed until the whole history was here, see Deviations 3.

**4. `autobuild/reviews/TLFC-isolation-permissions.md`** is there: `Verdict: pass`, `Open: none`.

**5. Requirements**

| Requirement | Test that proves it | Not verified |
| --- | --- | --- |
| Q39.201 First measure | `tools/finder/test/measure.test.ts` (figures against a second count in JavaScript; all open countries); the reading in `docs/research/finder-places.md` | |
| Q39.202 The import | `tools/finder/test/import.test.ts`, `import-crash.test.ts`, `release.test.ts`, `place.test.ts`, `store.test.ts`, `lock.test.ts`, `command.test.ts`; KLF13b | a real bucket, a hosted database, a real release imported whole |
| Q39.203 Squares | `tools/finder/test/squares.test.ts` (same names, bytes and hashes twice and in another order; cut at 5,000), `country-index.test.ts` | |
| Q39.204 Categories | `packages/server/test/finder/catalogue/categories.test.ts`, `tools/finder/test/categories.test.ts` | |
| Q39.205 Table and functions | `packages/db/test/platform/finder-catalogues.test.ts`; `tools/finder/test/clean.test.ts` | the migration on the hosted database |
| Q39.206 Reading | `packages/server/test/files/shared-read.test.ts`; `files.test.ts`, `page.test.ts` and `count.test.ts` in `packages/server/test/finder/catalogue/`; `packages/server/test/isolation/finder-catalogue.test.ts`; KLF13 | S3's speed and its real answers |
| Q39.207 Places by name | `area.test.ts` and `count.test.ts` in the same folder | the warning of the plan check, which belongs to a later track |
| Q39.208 Norway's register | `register.test.ts` in the same folder, against a stand-in | the register itself: never called |
| Q39.209 Staff and record | `packages/server-admin/test/finder/procedures.test.ts`, `changes.test.ts`; `packages/db/test/platform/finder-changes.test.ts` | |
| Q39.210 Workflow and notice | `tools/finder/test/workflow.test.ts`; `tools/checks/licences.mjs` in `pnpm check` for the table of `THIRD_PARTY.md` | the workflow on GitHub, its memory and disk there; the prose of the credits has no test |

**6. Not measured, and why.** `git diff --stat origin/main...HEAD -- apps packages/records packages/runtime packages/ui packages/db/migrations/tenant` is empty (against main at 3dc41420, common ancestor dac7efae). So K3, K5, K6 and K7 are not measured.

**7. The gate's readings.** K1, K2, K4 and the browser suite were not run by me. What `autobuild/kpi.json` has for K1, K2 and K4, and `docs/acceptance/suites.json` for the suites, is from runs before this track (last commits 22 December); the gate replaces them. The old `suites.json` still shows a verify that ran out of time on 21 December.

**8. Deleted files.** The output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which is empty:

```
```

Other commands on the final code: `pnpm test tools/kpi/test/finder-catalogue.test.ts tools/finder packages/server/test/finder`: 23 files, 582 tests passed. `--only typecheck`, `--only lint`, `--only check`: ok. The typecheck phase does not read `tools/`; the child process was checked with `tsc` by hand while it was drafted, without errors.

Deploy: a merge runs the migrations 3900 and 3901 on the hosted database, by the `migrate` job of CI. No hosted app needs a new variable. There is no start-up check. The monthly workflow does nothing until its secrets are set (39.TLFC-1).

Deviations:

1. The two tool files have 780 lines together, not about 500: three search readings, an index of the size of the US and the kill driver.
2. Kills are placed by a point of the import plus a time, not by the clock alone, because a run that finds its files already there is faster. Decision line written.
3. This clone was shallow and had no `origin/main`. I ran `git fetch --unshallow` (reading only; no branch, index or file changed), because the two diffs and `frozen.mjs --reviewed` need the history. In another shallow clone they fail in the same way.
4. KLF13 has four rows in the log: the reading, and three marked `no target`.
5. KLF13b counts files that differ plus times too early; it also fails when the last run is not `ready` or its row is another.

Reused: `percentile`, `p95`, `brokenReading` and `exitCodeOf` of `limits.mjs`, `logRow` and `stepTag` of `k3.mjs`, `record`, `psql`, `ownDatabase`, `writeParquet`, the invented catalogue, the packer and the app's own reader and local store. No package added and no search made: nothing here is generic. No file outside `tools/kpi/`, `autobuild/` and `docs/` was changed, so no repair of the track's files was needed.

Skipped: every live run. `docs/HUMAN_TODO.md` has the entries: 39.TLFC-1 and 39.TLFC-1b (bucket, keys, first import), 39.TLFC-2 (clean), 39.TLFC-3 (Norway's register), 39.TLFC-4 (the public page with the credits). There is no command that measures KLF13 against a real bucket.

Not confirmed:

- S3's speed, and that a real bucket answers as the stand-ins do (checksums, ranges, lists, deletes, 416 for an empty file) (TLFCS07, TLFCS11).
- A kill during an upload to S3, or within one lot of 1,000 removals (TLFCS13).
- That DuckDB lets go of an https read that hangs; none occurred (TLFCS10).
- Norway's register: how it matches names, how a deleted unit looks, `_embedded` without a hit, the real size of a page, that both address filters are honoured (TLFCS14). The number in 39.TLFC-3 is from memory.
- The workflow on a GitHub runner; `data.norge.no/nlod/en/2.0` and Foursquare's `NOTICE.txt` were not opened (TLFCS16).

## Collected from the reports TLFCS01 to TLFCS16

Deviations that later work should know; the rest stands in each report:

- TLFCS01: no way by `curl`; a folder is read with `--source` and always labelled a sample.
- TLFCS04: a row that names no source is dropped, and so are rows without an id or with an impossible position.
- TLFCS05: `clean` keeps the newest `old` release that still has its files.
- TLFCS06: a kind of change imports `noteFinderChange` from `finder/note.ts`. Activating the release in use notes nothing.
- TLFCS08: places that name a city but no region count for the city within 25 km of its box, so the count of a city can be an upper limit.
- TLFCS09: `next` can be set although nothing is left to find; a caller must not stop at an empty page.
- TLFCS10: an id that comes twice is taken once per country.
- TLFCS12: an incomplete release is an answer (`importing`, with what is missing), not an error.
- TLFCS13: a bucket together with a local database, or a hosted database without a bucket, is refused.
- TLFCS14: pages of 50 hits, not 100.
- TLFCS15: activating the release in use answers `previous` = itself.
- TLFCS16: `clean` runs instead of the import. Without `ListBucket` a missing file is `store_failed`, not `catalogue_missing`; the reader's doc comment says so.

TLFCS02 and TLFCS03a have none; TLFCS03b, 03c, 07 and 11 have only small ones.

**Decisions without a line in `docs/DECISIONS.md`:** none found. The draft lines of TLFCS07 to TLFCS16 were compared by program and all are there. Two lines of this step were added.

For the chain session:

- After the review of TLFCS10 the file expression of `release.mjs` was tried on the real bucket: all 16 files of 2026-12-16.0 were opened and counted, 99,022,406 rows, in 347 s; only the first rows were copied. (Told by the orchestrator; I did not run it.)
- Steps 07 to 16 had one shared full verify of 1,434 s (board order 159). The repairs of their reviews are first covered by the full verify of this step.
- The two decisions on places without a region (`docs/DECISIONS.md`, TLFCS08) concern **TLFM** and **TLFP**: a search by region alone does not find such places (most of them in FI, SE and IE), and of two cities of one name the second can be hidden.
- For **TLFCS18**: `docs/ARCHITECTURE.md` lacks the `finder.*` rows of the staff procedure table, and `docs/THREAT_MODEL.md` the row of `readShared` (text in the report of TLFCS07; the review of isolation also wants the two cases of the local stand-in named).
- No country has a website for fewer than a fifth of its places (TLFCS01). `Overture` must stay `take: true` in `datasets.json`, or the import keeps nothing.
- `operating_status` is missing for 98.0% of the places in IE and 97.4% in CA, so closed places there mostly stay in.
- One bucket belongs to one database; two databases must never share one (TLFCS12).
- Open for all workflows, not for this track alone: only a GitHub environment limited to `main` keeps the secrets from somebody who can write to the repository.
- No screen was built or left out by this step.

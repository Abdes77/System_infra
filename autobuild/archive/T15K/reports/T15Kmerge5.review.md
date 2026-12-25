VERDICT: APPROVED

Covers 25e9849a251e9e4a249b9b14df8781d9168fd19c: the merge d2001516e (parents a2f89e5ea and b069e2035) and the one-word commit on top.
The changes asked for are in documents only (finding 1). Code, tests, migrations and the frozen contract `docs/contracts/tenancy.md` are right as they stand and need no second look for this.

## Findings

1. **Medium. `docs/BUILD_REPORT.md:105` and `:6955` are false after the merge.** The merge took main's `docs/acceptance/suites.json` but kept the track's sentences about its own.
   - Line 105 says `kpi:k1 | fail | 191.2` and names the reading of 2026-12-23T23:22:43Z. That entry is `pass` in the merged file. Main's line said `pass`; the merge lost that word.
   - Line 6955 says `suites.json` "records it as `fail`: stopped at 240.1 s", that 3,435 cases are in `autobuild/kpi.json`, and that the cell above "now says `fail`". The merged `suites.json` has pass, 191.2 s; `kpi.json` has 3,831 cases.
   - Repair: line 105 back to main's; line 6955 to say these were the track's readings before this merge.
2. **Low. The merge drops the track's `test:e2e` reading, so `--floor` fails.** `node tools/accept/run.mjs --floor`: "test:e2e: 190 passed, at least 191 required". With the track's `suites.json` put in place it says "floor ok". Main alone has the same file, tools and tests, so main fails too: not new to main, but the track had met it. `BUILD_REPORT` ("`--floor` pass") is true of the closing run only. Repair: a new reading or the track's entry.
3. **Nit. `docs/DECISIONS.md`, "T15K merge: main b069e2035".** "204 to 210" includes 208, which no commit subject or body of `f1fd90d20..b069e2035` names. "The reading of this merge is in the closing lines" is not true yet: the closing line is about f1fd90d20.
4. **Nit. `docs/DECISIONS.md`, "order 263".** "whose schemes `vat` and `oss` are the two it knows" reads as if `registrationsOn` gave only those. It also gives `us_sales_tax`; `determineSaleTax` filters that out, `determineTax` ignores it.
5. **Nit. `autobuild/FABLE_OWED.md`.** The five T15K rows are table rows without a header, after a list of `- ` lines.
6. **Known gap, not from this merge (T15K-F8 a).** No test pins that the test plans lack `finance.tax` (plant 8).

## Second look (25 December 2026)

Read: the uncommitted diff on 25e9849a2 (BUILD_REPORT 105 and 6955, three DECISIONS lines, FABLE_OWED, KPI_LOG) against the four logs, `suites.json`, `kpi.json` and git. The verdict stays, for one sentence (A).

- **Finding 1: repaired.** Line 105 equals main's again. Line 6955 now says whose readings they were, and is true.
- **Finding 3: repaired.** The pull request list matches git (201 came in through 213). The new last line of DECISIONS holds the reading.
- **Finding 4: repaired**, and right: `determineSaleTax` leaves `us_sales_tax` out. **Finding 5: repaired**, the table has its header.
- **Finding 2** is left as main has it and is stated in DECISIONS. **Finding 6** stays open (T15K-F8). Both are fair.
- **The readings match the logs.** Merged: K1 0 leaks, 3,882 cases, 133/133, 315/315, 69/69, 368 s (from the two dates); K2 23,854 of 23,854, 129 s. Main alone: K1 3,831 cases, 357 s; K2 23,830, 128 s. All four exit 0, and the two suites are over their limits on main as well.

Now (25 December 2026): A and B are repaired in 553057fe2 and 1519ac313, read again in `T15Kmerge6.review.md`; the verdict is therefore approved, and what follows is how it stood before.

Still wrong at the second look:

- **A. Low, must be repaired. `docs/BUILD_REPORT.md:6963`.** "The rows T15K of `autobuild/FABLE_OWED.md` name five" is false since this diff adds a sixth row (merge 5). The same paragraph ends at `T15Kmerge4`; this review is missing. DECISIONS' "they are made" is true once this is done.
- **B. Nit. `docs/BUILD_REPORT.md:6961`** names `T15Kmerge2` for the merged contract text; the text now in the file was reviewed here.
- **C. Nit.** The merged K1 and K2 ran from 23:31 to 23:40 UTC, before 25e9849a2 was committed (23:48). They are readings of d2001516e, or of a tree not named; the records do not say so. The one word changed since is in the test world only.

Not checked: that `erp_test` was rebuilt before main's readings; the two logs do not show it (no migration applied, which fits either way). I ran no KPI myself. `frozen.mjs --reviewed` passes with the diff in place.

## The contract `docs/contracts/tenancy.md`

- §1.4 is main's text word for word, plus the track's exception for `tenant.tax_vat_checks` (`SELECT, INSERT` only), with the comma and "and" moved as the list needs. Main's last sentence (`EXECUTE` on the four `totals` functions) is there. §1.7, §1.10 and every other line equal main's.
- Against the real grants (`has_table_privilege` in `erp_test`): `tax_vat_checks` INSERT, SELECT for `erp_client` and `erp_admin`; `legal_entities` and `country_pack_entities` without DELETE; the other two tax tables all four verbs; the four `totals` functions for both roles; `purge_order` and `purge_tenant_batch` for `erp_admin` only. All as written.
- The file at a2f89e5ea (49b8b80a…) differs from main's f1fd90d20 (371461f1…) in §1.4 alone, by that exception. It is right.
- The CONTRACT lines are true: all four hashes match the files. 371461f1… is already a parent in the merge line of 2bf8d45d…. `T15Kmerge4.review.md` is APPROVED and names only `tenancy.md`. The change record of 49b8b80a… is sound.
- "Only §1.4 was changed on both sides", 58/63/65 restore kinds, eighteen values, and "changes nothing in `determine.ts`" are true.

## Both sides together

- **Files.** 1 side only: all equal that side; no extra file. 33 changed by both: compared line by line as counts against base + track + main. Every difference was read; only finding 1 is wrong.
- **25e9849a2.** `asBuildOwner` runs the same transaction, tenant setting and statement as `asTableOwner`, on main's kept connection. Right.
- **3a.** Nothing breaks. Real rows through `registrationsOn`, `taxFind`, `packCodesAt` into `determineTax` and `determineSaleTax` (SE to a DE consumer) gave the same answer from both. With `oss`: goods and `servicePlace: customer` give `OSS_DE_STD` with warnings; a general service stays `S25`. With a DE `vat` row: `local_registration_not_used`. Without `oss`, `customer` gives `no_oss_registration`. Settings are not read by rule 4.
- **3b.** All three tables are in the fingerprint. In a fresh world only `tax_registrations` has a row; the other two are empty, like 63 of 133 tables. There the generated suite sees an insert into them, not a change or delete. `part-15.test.ts` compares with rows: settings in case 2, VAT checks in case 3.
- **3c.** `pnpm check` exit 0, `json-types` included; the track makes no `postgres(` call.
- **3d.** 1500 to 1502 are free numbers and additive (new tables, one revoke on the new table).
- **3e.** Both plan lists are identical and leave out `finance.tax`, `experiments.core`, `totals.rollups`, `ai.actions`, `intake.*` and `advertising.*`.
- **3f.** `audit.ts` keeps both sides' rules; the test passes and plant 4 is red.
- **3g.** The track's code opens no tenant handle of its own and touches no record table, so the split record store does not meet it. Isolation and matrix pass.

## Plants (each alone, each restored)

| # | Fault | Command | Red |
| --- | --- | --- | --- |
| 1 | main's `totals_rollups` line dropped from `tenant-tables.ts` | vitest `packages/db/test/tenant-tables.test.ts` | yes, 3 |
| 2 | contract put back to main's: manifest, file, both | `node tools/checks/frozen.mjs` | yes, all three |
| 3 | `tax_vat_checks` lost from the fingerprint | vitest `isolation/part-15.test.ts` | yes, 3 ("compares nothing of 1 of 133 tenant tables") |
| 4 | audit rule of `tax_registration` dropped | vitest `procedures/audit.test.ts` | yes, 1 |
| 5 | isolation input of `finance.vat.history` dropped | vitest `isolation/procedures-2.test.ts` | yes, 1 (`procedures.test.ts` alone is green: other half) |
| 6 | rule 4 treats every service as taxed at the customer | vitest `packages/tax`, `test/finance` | yes, 19 |
| 7 | `registrationsOn` ignores `valid_from` | vitest `finance/registrations.test.ts` | yes, 1 |
| 8 | `finance.tax` put into the test plan | vitest `test/finance`, `billing/procedures.test.ts` | **no, 167 pass** (finding 6) |
| 9 | `UPDATE` listed on `tax_vat_checks` in the extras | vitest `isolation/client-role.test.ts` | yes, 1 (the contract test alone is green: it checks one direction) |
| 10 | main's `advertising.*` line dropped from the test plan | vitest `test/advertising` | yes, 2 files, by a duplicate key and not by a test of the list |

## Proved by running

- On d2001516e: `pnpm check` exit 0 (41 checks, 217 fixtures). tax, country-packs, config, api-contract: 11,211 passed. db tables, tenant, contract: 1,679, and contract with `ERP_CONTRACT=1` 1,547. finance, packs, audit, matrix part-15: 316. Isolation, 7 files: 602.
- On 25e9849a2: isolation, 8 files with part-15, whole, jobs, tables: 1,312; 5 more with `procedures`, tenant-restore: 522. money, billing, matrix part-14 and part-15: 738. finder role, totals, json encoding: 79. Typecheck of server, tax, db, country-packs exit 0; biome no errors.
- No unplanted run was red and no time limit was passed, so no file needed a second run.
- `node tools/checks/frozen.mjs` ok, 54 files. `--reviewed` failed only because this report did not exist.

## Only read

- The documents, the migrations' text, main's §1.7 and §1.10 against their tests.

## Not run

- Full `pnpm verify`, `kpi:*`, browser suites, the split and legacy layouts, the other isolation files, a live VIES call.

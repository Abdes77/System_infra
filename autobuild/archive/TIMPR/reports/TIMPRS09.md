STATUS: DONE

# TIMPRS09: Acceptance and documents

Verify: exit 0 in 1028.0 s
KIMP10 fixed: 144 of 144
KIMP10 hostile: 200 of 200, 0 over their time, 0 over their memory
KIMP10 damaged: 2000 files, 0 exceptions, 0 over 5 s, 0 over 512 MB (slowest 37 ms, peak 118 MB)
K6: navigation p95 46.4 ms, shell 319.71 kB gzip (before: navigation p95 80.3 ms, shell 319.71 kB gzip, at merge base 869ea4c4)
Deploy: nothing (no migration, no procedure, no online step, no app imports the package, no new variable)
Near-limit reads: a full valid workbook at the default limits takes more than 512 MB and 5 s, which `autobuild/SPEC.md` assumes it does not (TIMPRS04: 250,000 rows of 20 mixed cells 14.6 s, 565 MB; TIMPRS07: 12.0 s, 699 MB; TIMPRS08: 13.5 s; csv 470 MB and json 367 MB stay under). So TIMPS lowers its limits or reads in a child process.
Accepted deviations: the nine of the last section of `autobuild/steps/TIMPR-DETAILS.md`; TIMPK and TIMPS should know them.
- 1. HTML, XML, PostScript, RTF and PDF text is `unknown_format`, where the design would make a CSV of it.
- 2. JSON deeper than 1,000 levels is `corrupt`; a file is also refused by its nested values and top-level keys.
- 3. A CSV data row of more than `maxColumns` fields refuses the file instead of being cut.
- 4. `maxUnpackedBytes` also bounds the characters a workbook gives out.
- 5. Over 5,000,000 cell or row elements in workbooks, or over 200,000 different JSON keys, are refused.
- 6. A zip with over 20,000 archive entries, its workbooks' included, is refused.
- 7. Over 40,000,000 elements in workbooks are refused; the header's cells count, so a header and 250,000 full rows of 20 cells are refused.
- 8. The fixed numbers of G13 refuse reads the design allows; a real file may meet the 200 MB of text files in a zip or the 80,000,000 steps of XML.
- 9. `maxUnpackedBytes` also bounds the characters of JSON cells, outside a zip too.
Settled details: four lines of `TIMPR-DETAILS.md` were built differently (from the earlier reports).
- C1: UTF-16 without a byte order mark and without a letter beyond ASCII is read as UTF-16, not as UTF-8 with NULs (TIMPRS03b, 03ba).
- F3: one entry with PKWARE strong encryption makes its whole archive `encrypted`, also when other entries are readable (TIMPRS03a).
- A8: a single workbook text of more than 16,777,216 characters is not cut; the workbook is `corrupt` (TIMPRS04).
- G4: a large zip entry that begins as a known binary kind is skipped after 65,536 bytes, so a wrong CRC-32 or size of it is not found; it is `entry_skipped` (TIMPRS06).
For the chain session: full valid workbooks pass 512 MB and 5 s, and the points below need to be passed on.
- A full valid workbook at the default limits takes more than 512 MB and 5 s (see "Near-limit reads"): TIMPS lowers its limits or reads in a child process.
- TIMPK and TIMPS should know the accepted deviations above.
- `vcard4` (design 13.2) was not used: it reads version 4.0 only and throws on 2.1 and 3.0 cards. `vcf`, chosen in its place, was then dropped too (quadratic time and lost properties on hostile parameters); the package has its own property-line reader.
- `packages/server` may not import `@erp/intake-files` yet: `.dependency-cruiser.cjs` forbids every folder. TIMPS adds the rule that allows it.
- NUL characters (and lone surrogates) stay in cells of JSON and workbooks as the file has them; PostgreSQL text refuses NUL (TIMPP).
- Left open by the builder's report of TIMPRS08: valid files near `maxCells` take over 5 s; some small files within all limits go over 512 MB (1.7 million cells of `1e300`, 146 kB: +1,126 MB; 200 MB of two-column CSV in a zip: +957 MB); 4 million vCard values of an unknown charset take 4.2 s; `jsonNumberText` in `src/cells.ts` is used only by tests.
- Left open by the review of TIMPRS08: 200 MB of `TEL;TYPE=a,a,...` in a zip takes 5.7 s; a workbook of 249,000 rows of 20 cells with a style, a reference and an escaped shared text in every cell is refused by the 80,000,000 steps; `maxUnpackedBytes` also bounds the cells of a JSON file, so TIMPS must not lower it far below the file size. The review's own four repairs were seen by no second reader.
- `pnpm test:e2e` runs at the closing; so does the merge of `origin/main`, which has moved past the merge base.

## Done when

1. Acceptance commands, each to its end with exit 0:
   - `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (28 s): `pass 26.6 s check:selftest` (203 fixtures of 37 checks), `pass 1.3 s frozen:reviewed` (53 files), `pass 0 s e2e-gate:reviewed`.
   - `pnpm test packages/intake-files --reporter=default` (29 s): `Test Files 22 passed (22)`, `Tests 1075 passed (1075)`, the three KIMP10 lines above.
   - `pnpm verify` (1028.0 s): `Test Files 1597 passed | 26 skipped`, `Tests 63327 passed | 48 skipped`, `verify: ok`. The skips are not in this package. Result copied to `.tmp/timpr-verify-TIMPRS09.json`; only files under `docs/` and this report changed after the run began.
   - `pnpm kpi:k6 --gate` (102 s): `target met`, the reading above.
2. `node autobuild/steps/timpr-checks.mjs`, each exit 0: `docs`; `kimp10` (144 of 144, 200 of 200, 2,000 damaged, slowest 42 ms, peak 118 MB); `frozen`: ok; `surface`: ok; `bundle`: 10 packages load and run bundled; `shared`: ok. Also `report TIMPRS09`.
3. The KIMP10 and K6 lines are above; the shell is the same size as at the merge base.
4. `Deploy:` is above.
5. `git fetch origin main`, then `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: no output.
6. The named lines are above.

## What was written

`docs/ARCHITECTURE.md` (component row, import list line, rule line, new section 6j), `docs/HOWTO.md` ("Read a file of a new format in intake"), `docs/BUILD_REPORT.md` ("Final build, track TIMPR"), `docs/KPI_LOG.md` (the KIMP10 row; the K6 row was written by its command, under the tool's default step name `S081`), `docs/DECISIONS.md` (two lines), `autobuild/kpi.json` (by the K6 command). `THIRD_PARTY.md` is unchanged: no step copied a file.

## Deviations:

- The spec's `pnpm accept:run --only verify,check:selftest --strict` was run without `verify` (fixed stop at 1,000 s), as the brief says; line in `docs/DECISIONS.md`.
- `accept:run` rewrote the timing record `docs/acceptance/suites.json`. That file is not this step's, so its content was restored to that of `HEAD`.
- `autobuild/state.json` shows as changed in the work tree; this step did not write it.

## Skipped:

None. The step has no live check.

UI left out: none, the step has no screen.
Rule 14: no search; nothing generic was written, nothing copied, no package added.

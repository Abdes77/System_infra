# Plan review, track TIMPR

- `node autobuild/ab.mjs validate`: 0 errors, 0 warnings.
- No step runs on fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"); `models` ends at opus, so
  retries do too. TIMPRS08 would have run on Fable and writes its line in `autobuild/FABLE_OWED.md`, the one exception to builder
  rule 11 of `autobuild/RULES.md`, named in its brief.
- Gates follow `autobuild/CHAIN_C.md` difference 8 and the precedent of T14U (`autobuild/archive/T14U/PLAN_REVIEW.md`,
  Round 1 items 2 to 6): every step has `skip_verify`, its own checks and `node tools/verify.mjs --only typecheck|lint|check`. Steps of kind `build` also need the builder's
  full `pnpm verify` with its vitest JSON; the test steps do not, the harden step only when it changed code outside the package; the acceptance step has the one full run of the track, by its builder. Closing runs `pnpm verify` again.
- Steps split or joined, with the reason: S02 of the outline is TIMPRS02a and TIMPRS02b (about 130 expectations by hand are too many for one step); S03 is
  TIMPRS03a (budget and archive reader, needed by the kind of a file and by Excel) and TIMPRS03b.
- `autobuild/SPEC.md` was not edited (KPI targets stay). Two of its lines are met another way: `pnpm accept:run --only verify,...` cannot pass its fixed 1,000 s here (TIMPRS09), and
  `pnpm test packages/intake-files` prints KIMP10 in a Claude session only with `--reporter=default`.

## Round 1, completeness critic (A)

Checked by running it: A1 (the ESM import fails), A2 (15.4 s, 1.6 GB), A4 (all but `ID3,a`, which gave no type here), A5 (`context.source` and `JSON.rawJSON` work), A9 (fence rules).

- A1. Applied: `vcard-utf8-parser` is out. TIMPRS01 chooses between `vcf` and an own property-line reader, the latter only if no package fits, with the DECISIONS line. `test/packages.ts` and the check `bundle` prove a static ESM import and an esbuild bundle that runs; the other packages and `vcf` already passed for the plan.
- A2. Applied: DETAILS G6 and `src/json-scan.ts` (TIMPRS03b) count rows, top-level keys and values before `JSON.parse`. Values are counted against `maxCells`, top-level keys against 50 times `maxTables`. Three `heavy` cases.
- A3. Applied: fields are bounded inside a row (C3, TIMPRS03b); two `heavy` cases of 50 and 30 MB, one small case.
- A4. Applied: text is decided first (B3), with the short list of text-like formats; `kind` cases.
- A5. Applied: A7 keeps the digits of JSON integers beyond 2^53, also in nested JSON text.
- A6. Applied: the width of a table is defined per format (A2, A4); the two Excel cases.
- A7. Applied to the letter of the design: F2 judges by content only, with no list of skipped extensions (the critic proposed one); C1 gives `encoding_guessed` for every CSV without a mark, plain ASCII too, since the design's text has no exception. What still departs from the design stands under "Accepted deviations" in DETAILS, goes to `docs/DECISIONS.md` and the chain session, and is no reason for BLOCKED.
- A8. Applied: `surface` compares the types of 14.1 and 14.2, and the signature of `readSource`, with the design's text.
- A9. Applied: `surface` loads the dependency rules and wants both directions for every folder.
- A10. Applied: frozen `maxMs` and `maxPeakMb` per hostile case, measured in TIMPRS07's worker and in the figures the gate reads. SPEC.md is not corrected (decision of the track session); instead the 627 MB and 7 s of a full valid workbook are a finding for the chain session and TIMPS (TIMPRS04, S07, S09). No rule of the design lets the guard scan refuse that file: it is exactly at `maxCells`.
- A11. Applied: D3 settles elapsed time, times, serial 0, 60 and negative ones; the scan reads the number formats. Different in one point: a time-only format with a serial of 1 or more gives the date-time, since Q40.24 wants the stored value whatever the display format.
- A12. Applied: G7, for workbooks (only they can repeat a text), a hostile and a `heavy` case.
- A13. Applied: A6 bounds notices to 100 per code and read, plus one closing notice; JSON and zip cases.
- A14. Applied: overlap refuses the whole file, a wrong size, CRC or method only the entry (F3, G4).
- A15. Applied: `shared` looks at changes to `packages/intake` since the merge base; `surface` at imports and dependencies.

## Round 1, step design and cost critic (B)

- B1. Applied: the test writes `.tmp/timpr-kimp10.json`, deleted before each run and read by the checks; the command has `--reporter=default` in the briefs and in `plan.json`. SPEC.md unchanged, see above.
- B2. Applied: check `frozen` in TIMPRS03a to S09, for the cases against the last TIMPRS02 commit, for the check file against the last plan commit. A rescue that must correct a case does it in a step TIMPRS02c, which moves the base.
- B3. Applied: start time against the attempt and the last change, the step's own test files, no copy of another report; in the review phase only the report line.
- B4. Applied: `runCase(case, reader)`, exact answers and every single mutation proven in `fixtures.test.ts`; `tests` wants that describe block.
- B5. Applied: lowered limits, `bytes()` under 200 ms and 12 MB; default limits and large inputs only in the `heavy` group, run by the worker. Named limits of tests that start processes are allowed in TIMPRS07.
- B6. Applied: `make-fixtures.ts [outDir]`; the check compares and never overwrites.
- B7. Applied: TIMPRS03a; `detect()` hands on what it decoded, `kindOf` is a wrapper.
- B8. Applied differently (difference 8): the full run stays for every step of kind `build`; dropped for TIMPRS02a, S02b and, unless it changes code outside the package, S08.
- B9. Applied: `review` null; one full run, the builder's, checked by `report`; the two shards are gone from the gate. `kpi:k6` runs once in the gate and once by the builder.
- B10. Applied: both `kpi-log.mjs` calls dropped; `docs` compares `shellKb` with the merge base, 0.5 kB allowed.
- B11. Applied, with `kind` in TIMPRS02b instead of S02a, because its cases need the workbook, archive and compound-file makers. Both reviews derive each result before reading it.
- B12. Applied: a lying size is `corrupt` and unpacking stops at the declared size; honest sizes and sums over the budget are `unpacked_too_large` (both frozen); deep JSON is `corrupt` whatever the name.
- B13. Applied: TIMPRS05 sonnet/high, TIMPRS06 opus/medium, both reviewed by opus/high.
- B14. Applied: the commands stand in each brief that needs a full run.
- B15. Applied: `cases` is gone; `tests` counts the cases and, at stage 7, reads the figures; `kimp10` runs only in TIMPRS09.

Refused: none.

## Dry run of `autobuild/steps/timpr-checks.mjs`

On a stand-in clone outside the tree with a throw-away package, the npm packages of the plan and a stand-in `pnpm`: `surface`, `shared`, `bundle`, `red`, `frozen`, `tests`, `kimp10`, `report` and `docs` each passed on a correct state and named the fault on a wrong one
(missing fence, changed types, an importer, a changed case, a stale or copied report, a skipped test, a hostile case over its memory, a larger shell, a deleted file). Not tried: real vitest output of the package, which does not exist yet.

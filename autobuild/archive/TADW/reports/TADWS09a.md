STATUS: DONE

# TADWS09a: case format, the sixty briefs, prompts rendered to files (attempt 2)

The first attempt failed on the form of one report line only. This attempt checked its work again, kept the
code, the test, the manifest and all `input`s of the briefs, and corrected five notes (see "Changed in this
attempt"). Because that changes files under `packages/`, the full `pnpm verify` was run again in this attempt;
the run cited below is that one, not the first builder's.

## Done when

### 1. `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts` passes

Exit 0: `Test Files 1 passed (1)`, `Tests 21 passed (21)`.

The set, counted from the files: 60 briefs in 59 trades; google search 14, google performance_max 9,
google demand_gen 7, meta feed 10, microsoft search 8, tiktok feed 6, linkedin feed 6; `variants` 1 / 2 / 3 in
15 / 32 / 13 briefs. The test holds 12 in Spanish, 6 restricted (housing, employment and credit), 6 without a
proven fact, 6 with `earlier` texts. No brief has a `standIn`: no answer was written.

### 2. `recording.ts render --round 1` writes 60 files, twice the same, naming no checker, rule file, path or case id

Run twice, after removing the prompts folder: `round 1: 60 requests written` both times. The hash over all 60
files was `5395b6c5…` both times, and `manifest.json` stayed `e2bd74b9…`.
`grep -rlE 'checkAdText|ads-text/|ads\.text\.|packages/|\.json' .tmp/ads-text/round-1/prompts` finds nothing (exit 1).
The test "says nothing about the case, the checker or the repository" checks a wider list, the case's own id and
its note for every brief. `recorded/round-1/` holds only `manifest.json`.

### 3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`

All three exit 0 (`verify: ok in 30.2 s`, `5.2 s`, `93.8 s`), on the same files as the full run.

### 4. The full `pnpm verify`, last, with the script of the gate note

Verify: exit 0 in 1653.8 s

Files: 1483 passed, 26 skipped (1509). Tests: 56603 passed, 48 skipped (56651), 0 failed.
Proof: `.tmp/tadw-proof/9e04b0d91233d298cbc0e95d64f606bbb6f7cd0f.json`. The gate's own proof command, taken from
`autobuild/plan.json`, was run after it and exits 0. This step's test file has no skipped test; it was not
compared which other files hold the 48. The first builder's run on the earlier files had the same counts.

### DECISIONS lines

Six lines `- TADWS09a: …` stand at the end of the section `## Final build, track TADW`.

## Changed in this attempt

Five `note`s said something their brief does not hold. A note is never part of a request, so no rendered file and
no hash changed.

- `mortgage-broker-first-home`, `used-cars-in-house-financing`: the note claimed one proven claim with a full
  wording of terms; none is proven.
- `kitchen-remodeler`: "one of them proven", while the award and the time frame both are.
- `coffee-roaster-subscription`: called a superlative that is not proven a comparison and a claim.
- `escuela-de-manejo`: named a promise that is not there.

So no `firstTry` brief covers a credit ad whose terms are proven. The brief does not ask for one; TADWS09b can add
it as a scripted case if it is wanted.

## Deviations:

- The case format has `setup` and `seed`, which Q41.314 does not name; the step's brief asks for them (recorded in
  DECISIONS).
- `check` also calls an answer with an extra member "wrong shape", as the JSON Schema in the request does, and names
  a stray file by its file name, because it has no number.
- `assemble` refuses an incomplete round, and one whose hashes are not those of today's requests; it then formats
  the case files with Biome (white space only).
- Existing code (rule 14): no search was made, because the step has only platform-specific cases and small glue.
  It reuses `firstRequest`, `adsTextAnswer`, Zod's `toJSONSchema`, and `adsInput`, `adText`, `stringsOf` of
  `support.ts`. No dependency was added and no file copied.

## Skipped:

None. The step has no live check, no account and no screen (nothing for `UI_DEFERRED.md`).

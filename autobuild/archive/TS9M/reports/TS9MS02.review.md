# TS9MS02 review

This is the independent review that `docs/REQUIREMENTS.md` section 12 requires for design 5.2 (who may get an answer from stored totals). The reviewer did not take part in the build. A Fable look is still owed (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").

## Problems found

1. **SHA-256 was a copied implementation, not the installed package (medium: brief and rule 14).**
   - The brief, and the TS9M plan line in `docs/DECISIONS.md` ("a hand-written SHA-256 would be new code"), both name `@noble/hashes` 2.4.0. TS9MS05 and TS9MS07 also expect it as a dependency of `@erp/records`.
   - The builder copied noble's SHA-256 into `packages/records/src/rollup/sha256.ts` instead. Their reason was that `tools/checks/pins.mjs` is "frozen for this step". It is not: it is not under "Do not change". Adding a major to its list is the wiring T02AS01, T03S14 and TINBS05 already did.
   - The copy's commit hash in `THIRD_PARTY.md` could not be checked (GitHub access to that repository is refused here).
   - Changed:
     - `"@noble/hashes": 2.4.0` added to the catalog in `pnpm-workspace.yaml`.
     - `'@noble/hashes': '2'` added, with a comment, to `tools/checks/pins.mjs`.
     - `"@noble/hashes": "catalog:"` added to `packages/records/package.json`, and `pnpm-lock.yaml` updated by `pnpm install`.
     - `defHash` in `packages/records/src/rollup/match.ts` now computes `bytesToHex(sha256(utf8ToBytes(text)))` from `@noble/hashes/sha2.js` and `/utils.js`.
     - `packages/records/src/rollup/sha256.ts` and its `THIRD_PARTY.md` row are removed.
     - One line is added at the end of `docs/DECISIONS.md`.
   - Tests in `packages/records/test/rollup/def-hash.test.ts`: the two `sha256Hex` tests tested the deleted file and are replaced by one test. It checks that `defHash` equals `node:crypto` SHA-256 of the canonical JSON for multi-byte ids and for a long definition (more than one block). The existing test "is the SHA-256 of the canonical JSON of design 2.7" still checks against `node:crypto`.

## What I checked and found right (no change)

- **Rule 2 range alignment, every operator on both grains.**
  - Grain `day`:
    - `gt D` starts at D+1, `gte D` at D, `lt D` ends at D (exclusive), `lte D` at D+1.
    - Past 9999-12-31 the upper bound is open.
    - `gt 9999-12-31` gives `empty`, but only when no other atom fails.
    - Dates are checked through `dateToDays` (year 1 to 9999) and shifted with `addDays`; there is no hand-written date arithmetic.
  - Grain `hour`: only an inclusive lower bound and an exclusive upper bound pass, and only in the exact stored form `HH:00:00.000Z`. `gt`, `lte`, non-whole hours, a missing `.000` and sets all fail.
  - The unit tests cover each operator, year 1, years below 100, 9999-12-31, a leap day and the A10 example.
- **No plan when any check fails.** Each failing check returns advice before a plan is built. `unknownMembers`, three group keys, an unknown period, a period on a non-date dimension, a dateTime key without a period, and a `sum`/`avg` field the rollup does not measure all give advice.
- **Invalid staff definitions are refused**, in the definition check that runs first:
  - non-groupable dims, `id`, fields the type lacks, more than 4 dims;
  - a grain that does not fit the date field's type, or an unknown grain;
  - non-totalable measured fields, or more than 10.
- **Advice order and attribution.**
  - Order across candidates: `preparing`, `behind`, `scope`, `filter`, `group`, `measure`; `none` only when there is no candidate.
  - The failing atom is attributed to the side holding the set or the surviving bound, compared by value and inclusiveness; a tie goes to `scope`.
  - A `building` state or a stale hash gives `preparing` only after every rule passes.
- **`empty`**: an `'empty'` intersection, or an empty set on either side, skips rules 1 and 2. Rules 3 and 4 and the unmappable checks still apply. The plan has `empty: true`, with no buckets and no dimension sets.
- **The generated test compares honestly with `holds`.**
  - Each rollup is live and carries the current hash, so the plan path is what gets exercised.
  - The record's bucket comes from its stored value, and a missing value is `-infinity`, in no range.
  - Dimension values are compared with `===`, which is stricter than `holds` (a difference would be reported, not hidden).
  - An empty plan selects nothing.
  - It only drops raw date values of another class on the rollup's date field. This is documented, and the count is printed (481).
  - Result: `MATCH: 1791 plans, 42984 pairs, 0 differences`. There are coverage floors for empty, day, hour, days, dimension sets, years below 100 and 9999-12-31.
- **`defHash`.** It hashes exactly the brief's canonical JSON, with `table` null for a `json` type and `null` for a missing field. Tests show it changes on each listed change and not on options, labels, `required`, `indexed`, `unique`, column or key.
- **Scope and files.**
  - The frozen files of TS9MS01 and TS9MS08 are unchanged.
  - The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`).
  - The `packages/formula/src/eval/index.ts` change is the re-export only.
  - `packages/workflow` imports no workspace package, which the dependency-cruiser comment requires.
  - No UI was built, and nothing was copied from n8n or the SPEC section 4 projects.

## Commands run after the fix

- `pg_ctlcluster 16 main start`: "Cluster is already running."
- `pnpm test packages/records/test/rollup`: 5 files, 345 tests passed. There are two fewer tests because two tested the deleted copy, and one new test replaces them.
- The MATCH gate line is unchanged: `MATCH: 1791 plans, 42984 pairs, 0 differences`.
- TS9MS01's browser bundle command (esbuild, `platform: 'browser'`): exit 0.
- `node tools/checks/pins.mjs`: `pins ok: 83 catalog entries, 26 manifests`.
- `node tools/checks/licences.mjs`: `licences ok: 770 packages`.
- `pnpm check:imports`: `imports ok: 2238 files`.
- `pnpm verify`, run in full in the background: `Tests 32759 passed | 30 skipped`, `verify: ok in 845.1 s`, `EXIT 0`.

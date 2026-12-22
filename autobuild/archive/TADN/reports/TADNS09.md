STATUS: DONE

TADNS09, Licences and acceptance, attempt 2. Nothing was repaired and no code, test or tool was changed.

KAD6: signals part: 0 of 10000 cases differ in 5 ways of repeating and 4 runs of the golden file (seed 4106); 1415 of 1415 fixed cases; 0 disagreements with the reference; 0 of 10000 splits break a promise. Target met. KAD6 as a whole is TADP's, so nothing went into `autobuild/kpi.json`.
K6 before: navigation p95 76.2 ms, shell 317.25 kB gzip, pass (`git show 88093ffb:autobuild/kpi.json`). The reading after is the gate's (`pnpm kpi:k6 --gate`); I did not run it.
Copied files: THIRD_PARTY.md: no copied file (step reports and reviews read; `git diff --stat 88093ffb...HEAD -- THIRD_PARTY.md` prints nothing).
Importers: none
Deleted files: none
Deploy: nothing (no variable, start-up check, migration or job; no app imports the package)
For the chain session: notes for later tracks, none blocks this one.
- TADP: `anomaly` says `high` for one lead after 14 days of none (MAD 0); filter this for `leads`.
- TADP: `splitBudget` throws a `TypeError` at `totalMinor` when locked items alone pass it; add them up first.
- TADP: one unit too little for the lower bounds lets every item fall to its minimum at once; lower a total in steps if that is not wanted.
- TADP: keeps design decision A21 (a platform's figures steer only that platform); it also turns stored figures into series and owns KAD6 as a whole.
- TADNS10: do not write in `docs/HOWTO.md` that every change of a default changes `golden.json` (TADNS07 review, finding 1).
- Left as they are: the package's tests add up to about 44 s, above the "about 30 s" of contract section 5; the comment above `isFlat` in `determinism.test.ts` says "at least half" where the code asks for more than half; `source.test.ts` does not see every form of a constant that starts empty (TADNS08 review).
- Left as the spec and contract have them: shares equal in exact arithmetic may differ in the last digit of a double; above 4,503,599,627.37 `round6` returns its input.

Verify: exit 0 in 1507 s
This is attempt 1's full run (started 2026-12-22T06:09:16Z), not a new one. From its proof `autobuild/reports/TADNS09.verify.json`: 54001 tests passed, 0 failed, 46 skipped, 1433 test files, 3563 package tests. The duration is the one the track session gave; the proof does not hold it. The proof still covers the tree: its hash `b31bf59938ea52fe...` equals the hash of the package and the shared files computed now, and `git status` shows no change in either.

Done when:

- `node autobuild/steps/tadn-checks.mjs`, all exit 0:
  - `package`: ok
  - `round6`: ok, 16 values
  - `tables` (nine functions): ok, 102 rows of the spec
  - `cases` (nine functions): ok, 1415 cases hold every row and refusal path
  - `golden`: ok, 90 digests, blocks 0 and 9 repeated
  - `exports`: ok, 10 runtime exports
  - `tests` (25 files with their minimums): ok, 3563 tests
  - `files TADNS09`: ok, 5 changed files
- `pnpm check:licences`: exit 0, `licences ok: 809 packages`.
- `grep -cE '^\| [0-9-]+ \| TADNS09 \| KAD6 \|' docs/KPI_LOG.md`: 1.
- `git grep -n '@erp/ads-signals' -- apps packages ':!packages/ads-signals'`: no output (exit 1, nothing found). `git diff --name-status --diff-filter=D 88093ffb...HEAD -- . ':!autobuild/archive'`: no output.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check ok`, `selftest ok: 201 fixtures of 36 checks`; lint reports 93 warnings and 38 infos, no error).
- The seven report lines: above.
- Full `pnpm verify`: the `Verify:` line above.

The gate command that failed in attempt 1, run again in the now complete clone:
`node tools/db/ensure.mjs && pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0; `check:selftest` pass (41.1 s), `frozen:reviewed` pass, `e2e-gate:reviewed` pass. The earlier failure came from the shallow clone (merge commits missing), which the track session fixed with `git fetch --unshallow origin`.

`node tools/accept/run.mjs --floor`: `accept: floor ok`.

Also read from the verbose package run: determinism `seed 4106: 10000 of 10000 cases`, every difference count 0; reference 1000 of 1000 compared per function, 0 disagreements; `seeds 4106 to 4125: 10000 splits, 0 broken promises`.

Rule 14: nothing to search; this step writes no code. No file copied.

Deviations:

- I ran `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, although the brief says not to run `pnpm accept:run`: the task of attempt 2 asked for exactly this command. It rewrote these three entries of `docs/acceptance/suites.json`, which the step may change.
- No new full `pnpm verify`: the task of attempt 2 allows keeping attempt 1's proof while it covers the tree. The KPI row and the `- TADNS09:` line in `docs/DECISIONS.md` are attempt 1's too; both were checked and kept.

Skipped: none. `pnpm kpi:k6 --gate` is the gate's and `pnpm test:e2e` the track session's, as the brief says.
